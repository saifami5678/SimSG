"""Task 1.16: stations as data: levels, platforms, gates, stairs, lifts and exits.

Where trains stop, which way the track runs and how far apart the tracks are all come from the map. The inside of a station is
not in any open map, so halls, gates and escalators are laid out by rule from those real positions, and marked as "estimated".
"""
from __future__ import annotations

import json
import sqlite3
from collections import defaultdict
from dataclasses import dataclass

import numpy as np
import osmium
import shapely
from scipy.spatial import cKDTree

from . import geo, geom, heights, walk
from .osm_clip import CLIP

SOURCE = "osm"
# Platform length in metres, from the number of cars that stop there: 6, 6, 6, 3, 3, 4 cars of about 23 m, and light rail.
LENGTH = {"NSL": 140, "EWL": 140, "NEL": 140, "CCL": 72, "DTL": 72, "TEL": 94, "BPLRT": 28, "SKLRT": 28, "PGLRT": 28, "SENTOSA": 26, "SKYTRAIN": 28}
PREFIX = {"NS": "NSL", "EW": "EWL", "CG": "EWL", "NE": "NEL", "CC": "CCL", "CE": "CCL", "DT": "DTL", "DE": "DTL", "TE": "TEL", "BP": "BPLRT", "STC": "SKLRT", "SE": "SKLRT", "SW": "SKLRT",
          "PTC": "PGLRT", "PE": "PGLRT", "PW": "PGLRT"}
FLOOR = 1.1  # platform above the rail
HALF_CAR = 1.6
SPECIAL = ("SENTOSA", "SKYTRAIN")


@dataclass
class Stop:
    line: str
    e: float
    n: float
    y: float
    u: np.ndarray  # along the track
    y_line: str  # structure
    track: int


def lines_of(code: str) -> list[str]:
    out = []
    for c in code.split(";"):
        p = "".join(ch for ch in c if ch.isalpha())
        if p in PREFIX and PREFIX[p] not in out:
            out.append(PREFIX[p])
    return out


def _on_track(p: np.ndarray, at) -> tuple[float, float, float, np.ndarray, float]:
    q = p[:, :2]
    d = np.diff(q, axis=0)
    size = np.maximum((d * d).sum(axis=1), 1e-9)
    t = np.clip(((at - q[:-1]) * d).sum(axis=1) / size, 0, 1)
    hit = q[:-1] + d * t[:, None]
    away = np.hypot(*(hit - at).T)
    k = int(away.argmin())
    u = d[k] / np.sqrt(size[k])
    return float(hit[k, 0]), float(hit[k, 1]), float(p[k, 2] + (p[k + 1, 2] - p[k, 2]) * t[k]), u, float(away[k])


def find_stops(con, tracks, src=CLIP) -> tuple[list[Stop], dict]:
    """`tracks`: id -> solved Easting, Northing, height."""
    by_ref = defaultdict(list)
    info = {}
    for i, line, structure, refs, status, kind in con.execute("SELECT id, line, structure, refs, status, kind FROM rail_tracks WHERE status='open'"):
        info[i] = (line, structure, kind)
        for r in geom.unpack_ids(refs).tolist():
            by_ref[r].append(i)
    stops = []
    for o in osmium.FileProcessor(str(src), osmium.osm.NODE).with_filter(osmium.filter.KeyFilter("railway", "public_transport")):
        t = o.tags
        if (t.get("railway") in ("stop", "tram_stop") or t.get("public_transport") == "stop_position") and o.id in by_ref:
            i = next((i for i in by_ref[o.id] if info[i][0]), by_ref[o.id][0])
            if i in tracks:
                e, n, y, u, _ = _on_track(tracks[i], np.array(geo.to_svy21(o.location.lon, o.location.lat)))
                stops.append(Stop(info[i][0] or "", e, n, y, u, info[i][1], i))
    return stops, info


def level_groups(con, lines, parts, src=CLIP) -> list[list[tuple[int, float, float, float]]]:
    """Tracks that must be level along their platforms, for the height solver. Both directions of a line share one height,
    unless they are drawn on top of each other."""
    number = {p.id: k for k, p in enumerate(parts) if p.kind == heights.RAIL}
    flat = {i: np.column_stack([lines[k].points, np.zeros(len(lines[k].points))]) for i, k in number.items()}
    stops, _ = find_stops(con, flat, src)
    stops = [s for s in stops if s.line in LENGTH and s.line not in SPECIAL and s.track in number]
    groups: list[list[Stop]] = []
    for s in stops:
        for g in groups:
            o = g[0]
            side = min(abs((s.e - x.e) * -x.u[1] + (s.n - x.n) * x.u[0]) for x in g)
            if o.line == s.line and np.hypot(o.e - s.e, o.n - s.n) < 70 and lines[number[o.track]].layer == lines[number[s.track]].layer and (side > 2.2 or any(x.track == s.track for x in g)):
                g.append(s)
                break
        else:
            groups.append([s])
    return [[(number[s.track], s.e, s.n, LENGTH[s.line] / 2 + 6) for s in g] for g in groups]


def entrances(src=CLIP) -> list[tuple[float, float, str, int]]:
    out = []
    for o in osmium.FileProcessor(str(src), osmium.osm.NODE).with_filter(osmium.filter.TagFilter(("railway", "subway_entrance"))):
        if "construction" in o.tags or o.tags.get("entrance") == "emergency":
            continue
        out.append((*geo.to_svy21(o.location.lon, o.location.lat), (o.tags.get("ref") or "").strip(), o.id))
    return out


def _outward(e, n, u, others) -> np.ndarray:
    """Unit vector across the track, pointing away from the other track (or to the left when there is none)."""
    left = np.array([-u[1], u[0]])
    if others is None:
        return left
    return left if (others[0] - e) * left[0] + (others[1] - n) * left[1] < 0 else -left


def load(con: sqlite3.Connection, tracks: dict[int, np.ndarray], ground, w: walk.Walk, outlines: list[tuple[str, object]], src=CLIP) -> dict:
    """Fill platforms, station_exits and station_parts, and join them to the walking network."""
    stops, info = find_stops(con, tracks, src)
    rows = con.execute("SELECT code, kind, name_en, x, z FROM stations WHERE status='open' ORDER BY code").fetchall()
    centre = {c: np.array([x + geo.ORIGIN_E, geo.ORIGIN_N - z]) for c, _, _, x, z in rows}
    codes = list(centre)
    at = np.array([centre[c] for c in codes])
    want = {c: lines_of(c) for c in codes}
    # ---- stops to stations: the nearest station that has this line
    mine: dict[str, dict[str, list[Stop]]] = {c: defaultdict(list) for c in codes}
    for s in stops:
        d = np.hypot(at[:, 0] - s.e, at[:, 1] - s.n)
        for k in np.argsort(d)[:6]:
            c = codes[k]
            if d[k] < 320 and (s.line in want[c] or (not want[c] and s.line in SPECIAL)):
                mine[c][s.line].append(s)
                break
    tree = {}
    for line in LENGTH:
        ids = [i for i, (l, _, kind) in info.items() if l == line and i in tracks]
        if ids:
            pts = np.concatenate([tracks[i] for i in ids])
            tree[line] = (cKDTree(pts[:, :2]), np.repeat(ids, [len(tracks[i]) for i in ids]))
    platforms, parts, layouts, guessed = [], [], {}, 0
    hall: dict[str, tuple] = {}
    boxes: dict[str, list] = {}
    for c in codes:
        lines = want[c] or list(mine[c]) or [l for l in SPECIAL if l in tree]
        level_list = []
        for line in lines:
            got = _two(mine[c].get(line, []))
            for apart, reach in ((2.2, 90), (0.4, 40)):  # no stop marked for one direction: use the track that is there, even one drawn almost on top of the first
                if len(got) >= 2 or line not in tree:
                    break
                near = tree[line][0].query_ball_point(centre[c] if not got else [got[0].e, got[0].n], reach)
                for i in dict.fromkeys(tree[line][1][near].tolist()):
                    e, n, y, u, away = _on_track(tracks[i], centre[c] if not got else np.array([got[0].e, got[0].n]))
                    if away < (60 if not got else 30) and all(i != s.track and np.hypot(e - s.e, n - s.n) > apart or abs(y - s.y) > 3 for s in got):
                        got.append(Stop(line, e, n, y, u, info[i][1], i))
                        guessed += 1
                    if len(got) >= 2:
                        break
            for d, s in enumerate(got[:4]):
                other = min((o for o in got if o is not s), key=lambda o: np.hypot(o.e - s.e, o.n - s.n), default=None)
                gap = abs((other.e - s.e) * -s.u[1] + (other.n - s.n) * s.u[0]) if other else 0
                level_with = other is not None and abs(other.y - s.y) < 2.5
                island = level_with and 6.4 < gap < 26
                out = _outward(s.e, s.n, s.u, (other.e, other.n) if other and level_with else None)
                side = -out if island else out
                wide = (gap - 2 * HALF_CAR) / 2 if island else 4.0 if LENGTH[line] > 40 else 2.8
                line3 = _edge(tracks[s.track], np.array([s.e, s.n]), LENGTH[line], side * HALF_CAR)
                platforms.append((c, line, d % 2 + 1, s.y + FLOOR, geom.pack(np.column_stack([line3[:, 0] - geo.ORIGIN_E, line3[:, 2] + FLOOR, geo.ORIGIN_N - line3[:, 1]])),
                                  round(float(wide), 2), json.dumps([round(float(side[0]), 4), round(float(side[1]), 4)]), "island" if island else "side", s.y_line, SOURCE))
                level_list.append((s.y + FLOOR, s, side * (HALF_CAR + wide / 2), island, abs(other.y - s.y) >= 2.5 if other else False))
        if not level_list:
            continue
        land = float(ground(np.array([centre[c][0]]), np.array([centre[c][1]]))[0])
        ys = sorted({round(l[0], 1) for l in level_list})
        under = ys[0] < land - 5
        first = level_list[0]
        layouts[c] = ("interchange" if len(lines) > 1 else "underground stacked" if under and any(l[4] for l in level_list) else "underground island" if under else
                      "elevated island platform" if first[3] else "elevated side platform")
        hall_y = min(land, max(ys) + 5.5) if under and max(ys) < land - 9 else land
        mid = np.mean([[l[1].e + l[2][0], l[1].n + l[2][1]] for l in level_list], axis=0)
        hall[c] = (mid, hall_y, land, level_list)
    con.executemany("INSERT INTO platforms (station_code, line, direction, level, geom3d, width, side, kind, structure, source) VALUES (?,?,?,?,?,?,?,?,?,?)", platforms)
    con.executemany("UPDATE stations SET layout=? WHERE code=?", [(v, k) for k, v in layouts.items()])

    # ---- exits
    exits = defaultdict(list)
    for e, n, ref, node in entrances(src):
        d = np.hypot(at[:, 0] - e, at[:, 1] - n)
        # an exit belongs to the station whose platforms are nearest
        best, far = None, 330.0
        for k in np.argsort(d)[:6]:
            c = codes[k]
            if c not in hall:
                continue
            m = min([d[k]] + [float(np.hypot(l[1].e - e, l[1].n - n)) for l in hall[c][3]])
            if m < far:
                best, far = c, m
        if best:
            exits[best].append((e, n, ref, "mapped"))
    shapes = defaultdict(list)
    for name, g in outlines:
        c = min(codes, key=lambda c: np.hypot(*(centre[c] - [g.centroid.x, g.centroid.y])))
        shapes[c].append(g)
    used = np.unique(np.r_[w.a, w.b])
    low = used[np.abs(w.place[used, 2] - ground(w.place[used, 0], w.place[used, 1])) < 2.0]
    walk_tree = cKDTree(w.place[low, :2])
    estimated = 0
    for c in hall:
        if not exits[c]:
            mid = hall[c][0]
            u = hall[c][3][0][1].u
            for sign in (1, -1):  # one on each side of the track
                across = np.array([-u[1], u[0]]) * sign
                d, k = walk_tree.query(mid + across * 16, k=1)
                p = w.place[low[k], :2]
                if d < 60 and all(np.hypot(p[0] - x[0], p[1] - x[1]) > 8 for x in exits[c]):
                    exits[c].append((float(p[0]), float(p[1]), "AB"[len(exits[c])], "estimated"))
                    estimated += 1
    rows, spare = [], 0
    new_places, joints = [], []  # station points, and links between them
    first_node = {}
    for c, (mid, hall_y, land, level_list) in hall.items():
        base = len(new_places)
        first_node[c] = {"hall": base, "platforms": [], "exits": []}
        new_places.append((*mid, hall_y))
        parts.append((c, "hall", None, *_xyz(mid, hall_y), json.dumps({"estimated": True}), SOURCE))
        for k, line in enumerate(dict.fromkeys(l[1].line for l in level_list)):
            parts.append((c, "gates", line, *_xyz(mid + np.array([3.0 * k, 0]), hall_y), json.dumps({"estimated": True, "count": 6 if LENGTH.get(line, 0) > 40 else 3}), SOURCE))
        for d, (y, s, across, island, stacked) in enumerate(level_list):
            node = len(new_places)
            p = np.array([s.e, s.n]) + across
            new_places.append((*p, y))
            first_node[c]["platforms"].append(node)
            joints.append((base, node, max(np.hypot(*(p - mid)), abs(y - hall_y) * 2)))
            for what, along in (("escalator", 14), ("stairs", -14), ("lift", 0)):
                q = p + s.u * along
                parts.append((c, what, f"{s.line} {d % 2 + 1}", *_xyz(q, y), json.dumps({"estimated": True, "from": round(hall_y, 1), "to": round(y, 1)}), SOURCE))
        seen: set[str] = set()
        for e, n, ref, placed in sorted(exits[c], key=lambda x: (x[2] == "", x[2])):
            if not ref:
                spare += 1
                ref = next(x for x in (f"X{k}" for k in range(1, 99)) if x not in seen)
            label, k = ref, 2
            while label in seen:
                label, k = f"{ref} ({k})", k + 1
            seen.add(label)
            g = float(ground(np.array([e]), np.array([n]))[0])
            node = len(new_places)
            new_places.append((e, n, g))
            first_node[c]["exits"].append((node, label))
            joints.append((base, node, max(np.hypot(e - mid[0], n - mid[1]), abs(g - hall_y) * 2)))
            rows.append((c, label, *_xyz((e, n), g), placed, SOURCE))
            for what in ("escalator", "lift") if hall_y < g - 3 else ():
                parts.append((c, what, f"Exit {label}", *_xyz((e, n), g), json.dumps({"estimated": True, "from": round(hall_y, 1), "to": round(g, 1)}), SOURCE))
    con.executemany("INSERT INTO station_exits (station_code, label, x, y, z, placed, source) VALUES (?,?,?,?,?,?,?)", rows)
    con.executemany("INSERT INTO station_parts (station_code, kind, label, x, y, z, tags_json, source) VALUES (?,?,?,?,?,?,?,?)", parts)
    con.commit()
    start = len(w.place)
    exit_nodes = [n for f in first_node.values() for n, _ in f["exits"]]
    pts = np.array(new_places)
    w.place = np.concatenate([w.place, pts])
    j = np.array(joints)
    w.a, w.b = np.r_[w.a, j[:, 0].astype(int) + start], np.r_[w.b, j[:, 1].astype(int) + start]
    w.kind = np.r_[w.kind, np.full(len(j), walk.KINDS["station"][0])]
    w.size = np.r_[w.size, j[:, 2]]
    # each exit steps out onto the nearest pavement
    d, k = walk_tree.query(pts[exit_nodes][:, :2])
    ok = d < 90
    a = np.array(exit_nodes)[ok] + start
    w.a, w.b = np.r_[w.a, a], np.r_[w.b, low[k[ok]]]
    w.kind = np.r_[w.kind, np.full(ok.sum(), walk.KINDS["link"][0])]
    w.size = np.r_[w.size, d[ok]]
    nodes = {c: {"hall": f["hall"] + start, "platforms": [p + start for p in f["platforms"]], "exits": [(n + start, l) for n, l in f["exits"]]} for c, f in first_node.items()}
    need = {c: [l for l in want[c] if sum(p[0] == c and p[1] == l for p in platforms) < 2] for c in codes}
    return {"nodes": nodes, "platforms": len(platforms), "exits": len(rows), "estimated exits": estimated, "exits without a letter": spare, "guessed tracks": guessed,
            "one platform only": {c: l for c, l in need.items() if l}, "no platform": [c for c in codes if c not in hall]}


def _xyz(p, y) -> tuple[float, float, float]:
    return round(float(p[0]) - geo.ORIGIN_E, 2), round(float(y), 2), round(geo.ORIGIN_N - float(p[1]), 2)


def _two(stops: list[Stop]) -> list[Stop]:
    """Leave out stops marked twice on one track."""
    out: list[Stop] = []
    for s in stops:
        if all(abs((s.e - o.e) * -o.u[1] + (s.n - o.n) * o.u[0]) > 2.2 or abs(s.y - o.y) > 3 for o in out):
            out.append(s)
    return out


def _edge(track: np.ndarray, at: np.ndarray, size: float, across: np.ndarray) -> np.ndarray:
    """The platform edge: the piece of track around the stopping point, moved sideways."""
    run = np.r_[0, np.cumsum(np.hypot(*np.diff(track[:, :2], axis=0).T))]
    k = int(np.hypot(*(track[:, :2] - at).T).argmin())
    d = run[k]
    lo, hi = d - size / 2, d + size / 2
    if lo < 0:
        lo, hi = 0, min(size, run[-1])
    if hi > run[-1]:
        lo, hi = max(0, run[-1] - size), run[-1]
    s = np.linspace(lo, hi, max(2, int((hi - lo) / 12) + 1))
    line = np.column_stack([np.interp(s, run, track[:, c]) for c in range(3)])
    if hi - lo < size - 1:  # the track piece is short: carry on in a straight line
        u = line[-1, :2] - line[0, :2]
        u = u / max(np.hypot(*u), 1e-6)
        mid = line[len(line) // 2]
        line = np.array([[*(at - u * size / 2), mid[2]], [*at, mid[2]], [*(at + u * size / 2), mid[2]]])
    line[:, 2] = np.median(line[:, 2])  # platforms are level
    u = np.gradient(line[:, :2], axis=0)
    u /= np.maximum(np.hypot(*u.T), 1e-9)[:, None]
    left = np.column_stack([-u[:, 1], u[:, 0]])
    side = np.sign((left * across).sum(axis=1))
    line[:, :2] += left * (side * np.hypot(*across))[:, None]
    return line
