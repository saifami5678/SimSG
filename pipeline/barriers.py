"""Task 1.22, second part: fences, walls, hedges and gates.

Three sources, best first:
1. Barriers that mappers drew on OpenStreetMap, as lines (fences, walls, hedges) and as points (gates, car park barriers).
2. The real land parcels of URA's Master Plan. A landed house stands on its own parcel: its garden wall runs along the parcel's edge, with a gate where the parcel meets the road.
3. The outlines of condominiums, schools and factories on OpenStreetMap: a fence along the outline, open wherever a road or a path goes through.

What a fence looks like (its height, bars or mesh) is a rule. Where it runs is real for 1, and the edge of the real plot for 2 and 3."""
from __future__ import annotations

import sqlite3
from collections import Counter
from pathlib import Path

import numpy as np
import osmium
import shapely
import shapely.geometry.polygon
import shapely.ops
from shapely import STRtree

from . import areas, geo, geom
from .osm_clip import CLIP
from .paths import RAW

WAYS = {"fence": "fence", "wall": "wall", "city_wall": "wall", "retaining_wall": "wall", "hedge": "hedge", "guard_rail": "guard rail", "cable_barrier": "guard rail", "handrail": "railing",
        "jersey_barrier": "barrier", "block": "barrier", "net": "net", "line": "railing", "yes": "fence", "gate": "gate"}
GATES = {"gate": "gate", "sliding_gate": "gate", "wicket_gate": "gate", "hampshire_gate": "gate", "kissing_gate": "gate", "full-height_turnstile": "gate", "turnstile": "gate", "entrance": "gate",
         "lift_gate": "boom", "swing_gate": "boom", "toll_booth": "boom", "height_restrictor": "bar"}
STEP = 1.4  # lines are tested in pieces of about this length
SOLID = ("fence", "wall", "hedge", "barrier")


def _mapped(src: Path) -> tuple[list[tuple[str, np.ndarray]], list[tuple[str, float, float]]]:
    lines, points = [], []
    for o in osmium.FileProcessor(str(src)).with_locations().with_filter(osmium.filter.KeyFilter("barrier")):
        b = o.tags.get("barrier")
        if o.is_way() and b in WAYS and o.tags.get("location") != "underground":
            p = [(n.lon, n.lat) for n in o.nodes if n.location.valid()]
            if len(p) > 1:
                a = np.array(p)
                lines.append((WAYS[b], np.column_stack(geo._forward().transform(a[:, 0], a[:, 1]))))
        elif o.is_node() and b in GATES:
            points.append((GATES[b], *geo.to_svy21(o.location.lon, o.location.lat)))
    return lines, points


class Around:
    """What a fence must keep clear of."""

    def __init__(self, con: sqlite3.Connection, edges: list, road_h: list):
        self.edges = [k for k, e in enumerate(edges) if e.status == "open" and not e.tunnel and len(road_h[k]) > 1]
        self.road = np.array([shapely.LineString(road_h[k][:, :2]) for k in self.edges], dtype=object)
        self.half = np.array([edges[k].width / 2 + abs(edges[k].shift) for k in self.edges])
        self.big = np.array([edges[k].cls not in ("service", "track") for k in self.edges])
        path, wide = [], {"cycleway": 1.4, "pedestrian": 2.0, "track": 1.5}
        half = []
        for kind, blob in con.execute("SELECT kind, COALESCE(shape, geom3d) FROM paths WHERE status='open' AND layer=0"):
            p = geom.unpack(blob)
            path.append(shapely.LineString(np.column_stack([p[:, 0] + geo.ORIGIN_E, geo.ORIGIN_N - p[:, 2]])))
            half.append(wide.get(kind, 1.0))
        self.path, self.path_half = np.array(path, dtype=object), np.array(half)
        self.road_tree, self.path_tree = STRtree(self.road), STRtree(self.path)
        self.big_tree = STRtree(self.road[self.big])
        rows = con.execute("SELECT geom, style FROM buildings WHERE COALESCE(low_m,0)<2.5 AND style NOT IN ('roof')").fetchall()
        self.house = shapely.from_wkb(np.array([r[0] for r in rows], dtype=object)) if rows else np.array([], dtype=object)
        self.landed = np.array([r[1] == "landed" for r in rows], bool)
        self.house_tree = STRtree(self.house)

    def blocked(self, p: np.ndarray, house: float = 0.25, gap: float = 0.5) -> np.ndarray:
        """Is there a road, a path or a building here?"""
        q = shapely.points(p)
        out = np.zeros(len(p), bool)
        for tree, shapes, half in ((self.road_tree, self.road, self.half), (self.path_tree, self.path, self.path_half)):
            if not len(shapes):
                continue
            i, k = tree.query(q, predicate="dwithin", distance=float(half.max()) + gap)
            near = shapely.distance(q[i], shapes[k]) < half[k] + gap
            out[i[near]] = True
        if len(self.house):
            out[np.unique(self.house_tree.query(q, predicate="dwithin", distance=house)[0])] = True
        return out


def _pieces(rings: np.ndarray, step: float = STEP) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Cut lines into short pieces: both ends of each piece, and the number of its line."""
    v, own = shapely.get_coordinates(shapely.segmentize(rings, step), return_index=True)
    same = own[:-1] == own[1:]
    return v[:-1][same], v[1:][same], own[:-1][same]


def _join(a: np.ndarray, b: np.ndarray, own: np.ndarray, keep: np.ndarray, least: float = 0.8) -> tuple[list[np.ndarray], list[int]]:
    """Put neighbouring kept pieces back together."""
    k = np.flatnonzero(keep)
    if not len(k):
        return [], []
    cut = np.flatnonzero((np.diff(k) != 1) | (own[k][1:] != own[k][:-1])) + 1
    out, who = [], []
    for run in np.split(k, cut):
        p = np.concatenate([a[run], b[run[-1:]]])
        p = shapely.get_coordinates(shapely.simplify(shapely.LineString(p), 0.06))
        if np.hypot(*np.diff(p, axis=0).T).sum() >= least:
            out.append(p)
            who.append(int(own[run[0]]))
    return out, who


def _cut_out(p: np.ndarray, at: float, wide: float) -> tuple[list[np.ndarray], np.ndarray]:
    """Take a gate of this width out of a line, `at` metres from its start: what is left, and the two ends of the gate."""
    line = shapely.LineString(p)
    whole = line.length
    a, b = max(0.0, at - wide / 2), min(whole, at + wide / 2)
    part = lambda s, t: shapely.get_coordinates(shapely.ops.substring(line, s, t))  # noqa: E731
    left = [q for q in (part(0, a) if a > 0.25 else None, part(b, whole) if whole - b > 0.25 else None) if q is not None and len(q) > 1]
    return left, shapely.get_coordinates(shapely.line_interpolate_point(line, [a, b]))


def garden_walls(around: Around, lots: np.ndarray, roads: np.ndarray) -> list[tuple[str, np.ndarray]]:
    """Walls and gates of landed houses. `lots`: the parcels, `roads`: URA's road parcels."""
    if not len(lots) or not around.landed.any():
        return []
    houses = around.house[around.landed]
    i, k = STRtree(houses).query(lots, predicate="intersects")
    share = shapely.area(shapely.intersection(lots[i], houses[k]))
    has = np.bincount(i, share, len(lots)) > np.minimum(25, shapely.area(lots) * 0.12)
    size = shapely.area(lots)
    lots = lots[has & (size > 40) & (size < 6000)]
    # anticlockwise, so that the garden is on the left of every front wall and the street on its right
    lots = np.array([shapely.geometry.polygon.orient(shapely.Polygon(p.exterior), 1.0) for p in lots], dtype=object)
    rings = shapely.get_exterior_ring(lots)
    a, b, own = _pieces(rings)
    mid = (a + b) / 2
    q = shapely.points(mid)
    front = np.zeros(len(q), bool)
    if len(roads):
        front[np.unique(STRtree(roads).query(q, predicate="dwithin", distance=0.6)[0])] = True
    # a wall between two gardens is one wall
    i, k = STRtree(lots).query(q, predicate="dwithin", distance=0.2)
    twin = np.zeros(len(q), bool)
    twin[i[k < own[i]]] = True
    free = ~around.blocked(mid, house=0.3, gap=0.1)
    out: list[tuple[str, np.ndarray]] = [("yard wall", p) for p in _join(a, b, own, free & ~front & ~twin)[0]]
    lines, who = _join(a, b, own, free & front)
    if not lines:
        return out
    # the gate is in the longest front; of two equal ones, in the one nearest to a street with a name
    middle = shapely.points([shapely.get_coordinates(shapely.line_interpolate_point(shapely.LineString(p), 0.5, normalized=True))[0] for p in lines])
    far = np.full(len(lines), 60.0)
    if around.big.any():
        i, d = around.big_tree.query_nearest(middle, max_distance=60, return_distance=True, all_matches=False)
        far[i[0]] = d
    long = np.array([np.hypot(*np.diff(p, axis=0).T).sum() for p in lines])
    score = np.minimum(long, 14) - far * 0.6
    best: dict[int, int] = {}
    for n, w in enumerate(who):
        if long[n] >= 3.2 and (w not in best or score[n] > score[best[w]]):
            best[w] = n
    gates = set(best.values())
    for n, p in enumerate(lines):
        if n not in gates:
            out.append(("yard rail", p))
            continue
        wide = 3.0 if long[n] < 7 else 3.4
        at = long[n] / 2 if long[n] < 6.5 else long[n] * (0.3 if who[n] % 2 else 0.7)
        rest, gate = _cut_out(p, at, min(wide, long[n] - 0.1))
        out += [("yard rail", r) for r in rest]
        out.append(("gate", gate))
    return out


def estate_fences(around: Around, estates: list[tuple[str, object]], mapped: list[np.ndarray]) -> list[tuple[str, np.ndarray]]:
    """Fences around condominiums, schools and factories, open where roads and paths go through."""
    if not estates:
        return []
    shapes, kinds = [], []
    for kind, g in estates:
        for p in shapely.get_parts(g):
            if p.geom_type == "Polygon" and 500 < p.area < 400_000:
                shapes.append(shapely.Polygon(p.exterior))
                kinds.append(kind)
    shapes = np.array(shapes, dtype=object)
    a, b, own = _pieces(shapely.get_exterior_ring(shapes))
    mid = (a + b) / 2
    q = shapely.points(mid)
    keep = ~around.blocked(mid, house=0.6, gap=0.8)
    i, k = STRtree(shapes).query(q, predicate="dwithin", distance=2.0)
    keep[i[k < own[i]]] = False  # the neighbour's fence is already there
    if mapped:
        keep[np.unique(STRtree([shapely.LineString(p) for p in mapped]).query(q, predicate="dwithin", distance=5.0)[0])] = False
    lines, who = _join(a, b, own, keep, 2.5)
    return [(kinds[w], p) for p, w in zip(lines, who)]


def gates(around: Around, points: list[tuple[str, float, float]]) -> list[tuple[str, np.ndarray]]:
    """A mapped gate is a point on a road or a path. It stands across it."""
    out = []
    if not points:
        return out
    q = shapely.points([(e, n) for _, e, n in points])
    best = [(1e9, None, 0.0)] * len(points)
    for tree, shapes, half, reach in ((around.road_tree, around.road, around.half, 4.0), (around.path_tree, around.path, around.path_half, 2.5)):
        if not len(shapes):
            continue
        (i, k), d = tree.query_nearest(q, max_distance=reach, return_distance=True, all_matches=False)
        for a, b, far in zip(i.tolist(), k.tolist(), d.tolist()):
            if far < best[a][0] - 0.3:
                best[a] = (far, shapes[b], float(half[b]))
    for (kind, e, n), (_, line, half) in zip(points, best):
        if line is None:
            continue
        s = shapely.line_locate_point(line, shapely.Point(e, n))
        c = shapely.get_coordinates(shapely.line_interpolate_point(line, [max(0, s - 0.6), s, min(line.length, s + 0.6)]))
        u = c[2] - c[0]
        size = np.hypot(*u)
        if size < 0.1:
            continue
        across = np.array([-u[1], u[0]]) / size * (half + 0.15)
        out.append((kind, np.array([c[1] + across, c[1] - across])))
    return out


def load(con: sqlite3.Connection, w: dict, hide=None, src: Path = CLIP, raw: Path = RAW) -> tuple[list[tuple], Counter]:
    """Rows for `furniture_lines` (kind, geom3d, tag, source), and how many of each kind."""
    from .buildings import read_landuse

    around = Around(con, w["edges"], w["road_h"])
    lines, points = _mapped(src)
    found = [(k, p, "osm") for k, p in lines]
    lots, roads = [], []
    if (raw / "ura_landuse.geojson").exists():
        for use, ratio, g in read_landuse(raw):
            if use == "ROAD":
                roads.append(g)
            elif use == "RESIDENTIAL" and ratio == "LND":
                lots.append(g)
    one = lambda gs: np.array([p for p in shapely.get_parts(shapely.make_valid(areas.to_metres(np.array(gs, dtype=object)))) if p.geom_type == "Polygon"], dtype=object) if gs else np.array([], dtype=object)  # noqa: E731
    found += [(k, p, "ura") for k, p in garden_walls(around, one(lots), one(roads))]

    def kind(t: dict) -> str | None:
        if t.get("amenity") in ("school", "kindergarten"):
            return "fence"
        if t.get("residential") == "condominium" or t.get("residential") == "apartments" and "name" in t:
            return "estate rail"
        if t.get("landuse") == "industrial" and "name" in t:
            return "fence"
        return None

    estates = [(kind(t), g) for t, g, _ in areas.read(("amenity", "residential", "landuse"), lambda t: kind(t) is not None, src)]
    found += [(k, p, "osm") for k, p in estate_fences(around, estates, [p for k, p in lines if k in SOLID])]
    found += [(k, p, "osm") for k, p in gates(around, points)]
    if hide is not None and not hide.is_empty:
        shapely.prepare(hide)
        out = shapely.intersects(hide, np.array([shapely.LineString(p) for _, p, _ in found], dtype=object))
        found = [f for f, x in zip(found, out) if not x]
    rows, count = [], Counter()
    for k, p, source in found:
        g = shapely.get_coordinates(shapely.segmentize(shapely.LineString(p), 12)) if k not in ("gate", "boom", "bar") else p
        y = w["fit"].at(g[:, 0], g[:, 1])
        if y.min() < 0.2:
            continue
        rows.append((k, geom.pack(np.column_stack([g[:, 0] - geo.ORIGIN_E, y, geo.ORIGIN_N - g[:, 1]])), None, source))
        count[k] += 1
    return rows, count
