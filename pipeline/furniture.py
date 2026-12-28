"""Task 1.22: street furniture. Lamp posts, signals, railings, bollards and gantries are at LTA's real positions."""
from __future__ import annotations

import json
import sqlite3
from collections import Counter, defaultdict

import numpy as np
import osmium
import shapely
from scipy.spatial import cKDTree

from . import geo, geom, heights, solve
from .graph import offset
from .junctions import finish
from .osm_clip import CLIP
from .verify_raw import lta_layers

MAPPED = {("amenity", "bench"): "bench", ("amenity", "waste_basket"): "bin", ("amenity", "vending_machine"): "vending", ("amenity", "post_box"): "post box", ("emergency", "fire_hydrant"): "hydrant",
          ("amenity", "bicycle_parking"): "bicycle rack", ("man_made", "flagpole"): "flagpole", ("amenity", "drinking_water"): "water cooler", ("leisure", "picnic_table"): "picnic table"}


def _records(layer: str):
    found = next(lta_layers({layer}), None)
    if found is None:
        return
    for s in found.reader().iterShapeRecords():
        if s.shape.points:
            yield s.shape, s.record.as_dict()


class Decks:
    """Finds the road surface a lamp post or sign stands beside, when it is not on the ground."""

    def __init__(self, w: dict):
        pts, lev = [], []
        for k, e in enumerate(w["edges"]):
            v = w["road_level"][k]
            if e.status == "open" and (v != 0 or np.abs(w["road_h"][k][:, 2] - w["road_ground"][k]).max() > 1.5):
                p = w["road_h"][k]
                pts.append(p)
                lev.append(np.full(len(p), v))
        self.p, self.lev = np.concatenate(pts), np.concatenate(lev)
        self.high, self.deep = self.lev >= 0, self.lev < 0
        self.up, self.down = cKDTree(self.p[self.high][:, :2]), cKDTree(self.p[self.deep][:, :2])
        self.fit = w["fit"]

    def height(self, e: np.ndarray, n: np.ndarray, level: np.ndarray) -> np.ndarray:
        y = self.fit.at(e, n).astype(float)
        xy = np.column_stack([e, n])
        for mask, tree, z in ((level > 0, self.up, self.p[self.high][:, 2]), (level < 0, self.down, self.p[self.deep][:, 2])):
            if mask.any():
                d, k = tree.query(xy[mask])
                y[mask] = np.where(d < 30, z[k], y[mask])
        return y


def _level(text: str) -> int:
    t = (text or "").lower()
    n = int(t[0]) if t[:1].isdigit() else 0
    return n if "elevated" in t else -n if "depressed" in t else 0


def _road_signs(con: sqlite3.Connection, w: dict) -> dict[str, tuple[list, list, list]]:
    """Speed limits where they change, and "no entry" at the wrong end of one-way roads. Placed by rule, from the limits and
    directions on the map, because LTA's own sign layer is not in its big ZIP."""
    edges, net = w["edges"], w["net"]
    speed = {i: int(round(v)) for i, v in con.execute("SELECT id, speed_kmh FROM roads WHERE speed_kmh IS NOT NULL")}
    into = defaultdict(list)
    for way, nexts in net.turns.items():
        for x in nexts:
            into[x].append(way)
    out = {"speed sign": ([], [], []), "no entry": ([], [], [])}
    seen: dict[str, list] = {"speed sign": [], "no entry": []}

    def put(kind: str, way: int, back: float, facing: float, text, gap: float) -> None:
        e = edges[way >> 1]
        q = e.points[::-1] if way & 1 else e.points
        size = np.r_[0, np.cumsum(np.hypot(*np.diff(q, axis=0).T))]
        d = min(back, size[-1] / 2)
        at = np.array([np.interp(d, size, q[:, c]) for c in (0, 1)])
        u = np.array([np.interp(min(d + 1, size[-1]), size, q[:, c]) for c in (0, 1)]) - at
        u /= max(np.hypot(*u), 1e-9)
        left = np.array([-u[1], u[0]])
        p = at + left * ((e.shift if not way & 1 else -e.shift) + e.width / 2 + 0.7)
        if any(np.hypot(*(p - o)) < gap for o in seen[kind][-400:]):
            return
        seen[kind].append(p)
        out[kind][0].append(p)
        out[kind][1].append(float(np.degrees(np.arctan2(u[0], u[1]))) + facing)
        out[kind][2].append(text)

    for way in np.flatnonzero(net.use).tolist():
        e = edges[way >> 1]
        if e.bridge or w["road_level"][way >> 1] != 0 or e.cls in ("service", "track", "living_street"):
            continue
        limit = speed.get(e.road_id)
        if limit and "maxspeed" in e.tags and any(speed.get(edges[v >> 1].road_id) != limit and edges[v >> 1].cls != "service" for v in into.get(way, ())):
            put("speed sign", way, 9, 180, str(limit), 60)
        # the far end of a one-way road, for somebody who might turn in there
        if e.oneway and not e.cls.startswith("motorway") and e.b in net.groups and any(net.use[2 * k + b] for k, b in _arms(net, e.b) if k != way >> 1 and not edges[k].oneway):
            put("no entry", way ^ 1, 4, 180, None, 9)
    return out


_ARMS: dict[int, dict] = {}


def _arms(net, node: int) -> list[tuple[int, int]]:
    table = _ARMS.get(id(net))
    if table is None:
        table = _ARMS[id(net)] = defaultdict(list)
        for k, e in enumerate(net.edges):
            table[e.a].append((k, 0))
            table[e.b].append((k, 1))
    return [(k, b) for k, b in table[node]]


def load(con: sqlite3.Connection, w: dict, bus_way: dict[str, int], src=CLIP, hide=None) -> dict:
    decks = Decks(w)
    rows: list[tuple] = []
    count = Counter()
    from . import kerbs
    streets = kerbs.Streets()

    def add(kind, pts, level=None, heading=None, tags=None, source="lta"):
        if not len(pts):
            return
        p = np.asarray(pts, float).reshape(-1, 2)
        lev = np.zeros(len(p), int) if level is None else np.asarray(level)
        y = decks.height(p[:, 0], p[:, 1], lev)
        keep = np.ones(len(p), bool)
        if hide is not None and not hide.is_empty and kind not in ("lamp", "signal"):
            keep = ~shapely.intersects(hide, shapely.points(p))
        for k in np.flatnonzero(keep).tolist():
            rows.append((kind, round(p[k, 0] - geo.ORIGIN_E, 2), round(float(y[k]), 2), round(geo.ORIGIN_N - p[k, 1], 2), None if heading is None else round(float(heading[k]) % 360, 1),
                         None if tags is None else tags[k], source))
        count[kind] += int(keep.sum())

    for layer, kind in (("lamp_post", "lamp"), ("bollard", "bollard"), ("control_box", "control box"), ("convex_mirror", "mirror"), ("taxi_stand", "taxi stand"), ("traffic_light", "signal"),
                        ("arrow_marking", "arrow"), ("word_marking", "word")):
        pts, lev, head, tag = [], [], [], []
        for s, r in _records(layer):
            pts.append(s.points[0][:2])
            lev.append(_level(r.get("LVL_NUM_DE")))
            head.append(r.get("BEARG_NUM") or 0.0)
            tag.append(r.get("TYP_CD_DES") if layer in ("traffic_light", "arrow_marking") else r.get("DESC_TXT_D") if layer == "word_marking" else None)
        add(kind, pts, lev, head if layer in ("convex_mirror", "traffic_light", "arrow_marking", "word_marking") else None, tag if layer in ("traffic_light", "arrow_marking", "word_marking") else None)

    # ---- mapped by people
    got = defaultdict(list)
    for o in osmium.FileProcessor(str(src), osmium.osm.NODE).with_filter(osmium.filter.KeyFilter("amenity", "emergency", "man_made", "leisure")):
        for (k, v), kind in MAPPED.items():
            if o.tags.get(k) == v:
                e, n = geo.to_svy21(o.location.lon, o.location.lat)
                if w["fit"].land[int(np.clip((n - 14000) / 10, 0, 3799)), int(np.clip(e / 10, 0, 5999))]:
                    got[kind].append((e, n))
                break
    for kind, p in got.items():
        add(kind, p, source="osm")

    # ---- bus stops: the shelter stands beside the kerb lane, facing it
    edges, road_h = w["edges"], w["road_h"]
    pts, head, tag = [], [], []
    for code, x, z in con.execute("SELECT code, x, z FROM bus_stops"):
        way = bus_way.get(code)
        if way is None:
            continue
        e = edges[way >> 1]
        at = np.array([x + geo.ORIGIN_E, geo.ORIGIN_N - z])
        q = e.points
        d = np.diff(q, axis=0)
        size = np.hypot(*d.T)
        t = np.clip(((at - q[:-1]) * d).sum(axis=1) / size ** 2, 0, 1)
        hit = q[:-1] + d * t[:, None]
        s = int(np.hypot(*(hit - at).T).argmin())
        u = d[s] / size[s] * (-1 if way & 1 else 1)
        left = np.array([-u[1], u[0]])
        out = (e.shift + e.width / 2 if not way & 1 else e.width / 2 - e.shift) + 2.3
        pts.append(hit[s] + left * out)
        head.append(np.degrees(np.arctan2(u[0], u[1])))
        tag.append(code)
    p = np.array(pts)
    # the exact kerb may lie further out, as in a bus bay: the shelter stands behind it
    p = streets.beside(p, 1.9) if streets else p
    add("bus stop", p, None, head, tag, "lta-bus")
    r = np.radians(head)
    u = np.column_stack([np.sin(r), np.cos(r)])
    left = np.column_stack([-u[:, 1], u[:, 0]])
    add("bin", p + u * 5.2 + left * 0.4, None, head, None, "lta-bus")

    # ---- street name signs: one for each road at each junction it meets
    signs, seen = [], defaultdict(list)
    net = w["net"]
    named = defaultdict(float)
    for k, e in enumerate(edges):
        if e.name and e.status == "open" and not solve.real_tunnel(e):
            named[e.name] += 1
            if e.bridge or e.cls.startswith("motorway") or e.cls == "service" and e.name is None:
                continue
            for end, node in ((0, e.a), (1, e.b)):
                if node in net.groups:
                    signs.append((e.name, k, end))
    pts, head, tag = [], [], []

    def sign(k, end, back):
        e = edges[k]
        q = e.points[::-1] if end else e.points
        size = np.r_[0, np.cumsum(np.hypot(*np.diff(q, axis=0).T))]
        d = min(back, size[-1] * 0.45)
        at = np.array([np.interp(d, size, q[:, c]) for c in (0, 1)])
        ahead = np.array([np.interp(min(d + 1, size[-1]), size, q[:, c]) for c in (0, 1)])
        u = ahead - at
        u /= max(np.hypot(*u), 1e-9)
        left = np.array([-u[1], u[0]])
        shift = e.shift if not end else -e.shift
        return at + left * (shift + e.width / 2 + 1.3), float(np.degrees(np.arctan2(u[0], u[1])))

    for name, k, end in signs:
        at, h = sign(k, end, 7)
        if any(np.hypot(*(at - o)) < 45 for o in seen[name]):
            continue
        seen[name].append(at)
        pts.append(at)
        head.append(h)
        tag.append(name)
    for k, e in enumerate(edges):
        if e.name and e.status == "open" and e.name not in seen and not solve.real_tunnel(e):
            at, h = sign(k, 0, float(1e9))
            seen[e.name].append(at)
            pts.append(at)
            head.append(h)
            tag.append(e.name)
    add("name sign", streets.beside(np.array(pts), 0.7) if streets else pts, None, head, tag, "osm")
    for kind, (pts, head, tag) in _road_signs(con, w).items():
        add(kind, streets.beside(np.array(pts), 0.6) if streets and len(pts) else pts, None, head, tag, "osm")
    con.executemany("INSERT INTO furniture (kind, x, y, z, heading, tags_json, source) VALUES (?,?,?,?,?,?,?)", rows)

    # ---- things that are lines
    lines = []
    for layer, kind in (("railing", "railing"), ("guard_rail", "guard rail"), ("erp_gantry", "gantry"), ("retaining_wall", "wall"), ("road_hump", "hump"), ("speed_strip", "speed strip")):
        flat, owner, tags = [], [], []
        for s, r in _records(layer):
            cuts = [*s.parts, len(s.points)]
            for a, b in zip(cuts, cuts[1:]):
                q = np.asarray(s.points[a:b], float)[:, :2]
                q = q[np.r_[True, np.hypot(*np.diff(q, axis=0).T) > 0.02]] if len(q) > 1 else q
                if len(q) > 1:
                    owner.append(len(q))
                    flat.append(q)
                    tags.append(r.get("TYP_CD_DES"))
        for q, t in zip(flat, tags):
            g = shapely.get_coordinates(shapely.simplify(shapely.LineString(q), 0.12))
            y = w["fit"].at(g[:, 0], g[:, 1])
            lines.append((kind, geom.pack(np.column_stack([g[:, 0] - geo.ORIGIN_E, y, geo.ORIGIN_N - g[:, 1]])), t, "lta"))
            count[kind] += 1
    if hide is not None and not hide.is_empty:
        for ring in shapely.get_parts(shapely.get_exterior_ring(shapely.get_parts(hide.simplify(1.5)))):
            g = shapely.get_coordinates(shapely.segmentize(ring, 20))
            y = w["fit"].at(g[:, 0], g[:, 1])
            on = w["fit"].land[np.clip(((g[:, 1] - 14000) / 10).astype(int), 0, 3799), np.clip((g[:, 0] / 10).astype(int), 0, 5999)]
            for run in np.split(np.arange(len(g)), np.flatnonzero(np.diff(on.astype(int))) + 1):
                if on[run[0]] and len(run) > 1:
                    lines.append(("fence", geom.pack(np.column_stack([g[run, 0] - geo.ORIGIN_E, y[run], geo.ORIGIN_N - g[run, 1]])), None, "osm"))
                    count["fence"] += 1
    from . import barriers
    rows, more = barriers.load(con, w, hide)
    lines += rows
    count.update(more)
    con.executemany("INSERT INTO furniture_lines (kind, geom3d, tag, source) VALUES (?,?,?,?)", lines)
    con.commit()
    lost = [n for n in named if n not in seen]
    return {"count": count, "streets": len(named), "streets without a sign": lost}
