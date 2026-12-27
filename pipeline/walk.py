"""Task 1.12: one network for everything you can walk on.

Every point of every path and walkable street is a node. Lifts join levels. Short links close the small gaps in the map
(a pavement drawn 2 m away from the crossing, a bus stop beside the path).
"""
from __future__ import annotations

import sqlite3
from dataclasses import dataclass, field
from pathlib import Path

import numpy as np
import shapely
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components, dijkstra
from scipy.spatial import cKDTree

from . import geo, geom, heights, solve
from .graph import Edge
from .paths import WORK

FILE = WORK / "walk.npz"
# How each kind of edge is walked: number, and how much longer it feels.
KINDS = {"footway": (0, 1.0), "steps": (1, 1.6), "cycleway": (2, 1.1), "track": (3, 1.2), "street": (4, 1.25), "main road": (5, 2.2), "lift": (6, 1.0), "link": (7, 1.0), "station": (8, 1.0)}
COVERED = 16
NO_WALK = ("motorway", "motorway_link")


@dataclass
class Walk:
    place: np.ndarray  # Easting, Northing, height
    a: np.ndarray
    b: np.ndarray
    kind: np.ndarray  # number from KINDS, plus COVERED
    size: np.ndarray  # metres
    links: list[tuple] = field(default_factory=list)

    def graph(self):
        cost = np.array([c for _, c in KINDS.values()])[self.kind & 15] * self.size + 0.01
        n = len(self.place)
        return coo_matrix((np.r_[cost, cost], (np.r_[self.a, self.b], np.r_[self.b, self.a])), shape=(n, n)).tocsr()

    def save(self, path: Path = FILE) -> None:
        used = np.zeros(len(self.place), bool)
        used[self.a] = used[self.b] = True
        new = np.cumsum(used) - 1
        np.savez_compressed(path, place=self.place[used].astype("f4"), a=new[self.a].astype("u4"), b=new[self.b].astype("u4"), kind=self.kind.astype("u1"), size=self.size.astype("f4"))


def extra_paths(con: sqlite3.Connection, lta: np.ndarray, apart: float = 7.0) -> int:
    """Add official LTA footpaths where OpenStreetMap shows nothing within a few metres."""
    have = [solve._line(g, r)[0] for g, r in con.execute("SELECT geom3d, refs FROM paths WHERE source='osm'")]
    walk_roads = [solve._line(g, r)[0] for g, r in con.execute("SELECT geom3d, refs FROM roads WHERE source='osm' AND class IN ('pedestrian','living_street')")]
    tree = shapely.STRtree([shapely.LineString(p) for p in have + walk_roads if len(p) > 1])
    lta = shapely.segmentize(shapely.simplify(lta, 0.3), 10)
    pts, owner = shapely.get_coordinates(lta, return_index=True)
    near = tree.query_nearest(shapely.points(pts), return_distance=True, all_matches=False)[1]
    rows = []
    start = np.r_[0, np.flatnonzero(np.diff(owner)) + 1, len(owner)]
    for s, e in zip(start, start[1:]):
        far = near[s:e] > apart
        if not far.any():
            continue
        k = 0
        while k < e - s:
            if not far[k]:
                k += 1
                continue
            j = k
            while j + 1 < e - s and far[j + 1]:
                j += 1
            q = pts[s + max(0, k - 1):s + min(e - s, j + 2)]  # reach over to the path that is there
            size = np.hypot(*np.diff(q, axis=0).T).sum()
            if size >= 8:
                rows.append((None, None, "footway", 0, 0, float(size), "open", "{}", geom.pack(np.column_stack([q[:, 0] - geo.ORIGIN_E, np.zeros(len(q)), geo.ORIGIN_N - q[:, 1]])), b"", "lta"))
            k = j + 1
    con.executemany("INSERT INTO paths (osm_id, name, kind, covered, layer, length_m, status, tags_json, geom3d, refs, source) VALUES (?,?,?,?,?,?,?,?,?,?,?)", rows)
    con.commit()
    return len(rows)


def build(con: sqlite3.Connection, edges: list[Edge], lines, parts, sol: heights.Solution, ground, lifts: set[int], shelters=None) -> Walk:
    place = [sol.place]
    count = len(sol.place)
    kind_of = {i: (k, bool(c), s, h) for i, k, c, s, h in con.execute("SELECT id, kind, covered, status, hidden FROM paths")}
    a, b, kind = [], [], []

    def add(v, k):
        a.append(v[:-1])
        b.append(v[1:])
        kind.append(np.full(len(v) - 1, k))

    levels: dict[int, set[int]] = {}
    for l, part, v in zip(lines, parts, sol.index):
        if part.kind == heights.RAIL:
            continue
        if part.kind == heights.ROAD:
            e = edges[part.id]
            if e.status != "open" or e.cls in NO_WALK or e.tags.get("foot") == "no" or l.tunnel:
                continue
            add(v, KINDS["street" if e.cls in ("service", "residential", "living_street", "unclassified", "pedestrian") else "main road"][0])
        else:
            k, covered, status, hidden = kind_of[part.id]
            if status != "open" or hidden:
                continue
            add(v, KINDS.get(k, KINDS["footway"])[0] | (COVERED if covered else 0))
        for ref, w in ((int(l.refs[0]), v[0]), (int(l.refs[-1]), v[-1])):
            if ref in lifts:
                levels.setdefault(ref, set()).add(int(w))
        for ref in lifts.intersection(l.refs.tolist()):
            at = l.points[np.flatnonzero(l.refs == ref)[0]]
            levels.setdefault(ref, set()).add(int(v[np.hypot(*(sol.place[v, :2] - at).T).argmin()]))
    for v in levels.values():
        v = sorted(v)
        if len(v) > 1:
            add(np.array(v), KINDS["lift"][0])
    # ---- LTA footpaths
    new = []
    for i, g in con.execute("SELECT id, geom3d FROM paths WHERE source='lta' AND hidden=0"):
        p = geom.unpack(g).astype(float)
        q = np.column_stack([p[:, 0] + geo.ORIGIN_E, geo.ORIGIN_N - p[:, 2], np.zeros(len(p))])
        add(np.arange(count, count + len(q)), KINDS["footway"][0])
        count += len(q)
        new.append(q)
    if new:
        q = np.concatenate(new)
        q[:, 2] = ground(q[:, 0], q[:, 1])
        place.append(q)
    w = Walk(np.concatenate(place), np.concatenate(a), np.concatenate(b), np.concatenate(kind), np.zeros(0))
    if shelters is not None and len(shelters):
        mid = (w.place[w.a, :2] + w.place[w.b, :2]) / 2
        hit = shapely.STRtree(shelters).query(shapely.points(mid), predicate="intersects")[0]
        w.kind[np.unique(hit)] |= COVERED
    _close_gaps(w)
    w.size = np.linalg.norm(w.place[w.a] - w.place[w.b], axis=1)
    return w


def _close_gaps(w: Walk, reach: float = 16.0) -> None:
    """Join separate pieces to their neighbours where only a few metres are missing."""
    n = len(w.place)
    for _ in range(3):
        net = coo_matrix((np.ones(len(w.a)), (w.a, w.b)), shape=(n, n))
        parts, label = connected_components(net, directed=False)
        used = np.zeros(n, bool)
        used[w.a] = used[w.b] = True
        ids = np.flatnonzero(used)
        size = np.bincount(label[ids], minlength=parts)
        main = size.argmax()
        loose = ids[label[ids] != main]
        if not len(loose):
            return
        # height counts three times as much, so a bridge is never joined to the road below
        scale = np.array([1, 1, 4.0])
        tree = cKDTree(w.place[ids] * scale)
        dist, near = tree.query(w.place[loose] * scale, k=12, distance_upper_bound=reach)
        near = np.where(np.isinf(dist), 0, near)
        other = (label[ids[near]] != label[loose][:, None]) & np.isfinite(dist)
        first = np.where(other.any(axis=1), other.argmax(axis=1), -1)
        ok = first >= 0
        f, t, d, c = loose[ok], ids[near[ok, first[ok]]], dist[ok, first[ok]], label[loose[ok]]
        order = np.lexsort((d, c))
        f, t, c = f[order], t[order], c[order]
        # the two shortest links of each piece
        rank = np.arange(len(c)) - np.r_[0, np.flatnonzero(np.diff(c)) + 1][np.cumsum(np.r_[0, np.diff(c) != 0])]
        take = rank < 2
        if not take.any():
            return
        w.a, w.b = np.r_[w.a, f[take]], np.r_[w.b, t[take]]
        w.kind = np.r_[w.kind, np.full(take.sum(), KINDS["link"][0])]


def attach(w: Walk, points: np.ndarray, reach: float, kind: str = "link") -> np.ndarray:
    """Add places (bus stops, exits) and join each to the nearest walkable point. Returns their node numbers."""
    net = coo_matrix((np.ones(len(w.a)), (w.a, w.b)), shape=(len(w.place), len(w.place)))
    label = connected_components(net, directed=False)[1]
    used = np.unique(np.r_[w.a, w.b])
    main = np.bincount(label[used]).argmax()
    ids = used[label[used] == main]
    scale = np.array([1, 1, 3.0])
    d, k = cKDTree(w.place[ids] * scale).query(points * scale)
    d2, k2 = cKDTree(w.place[used] * scale).query(points * scale)
    far = d > reach
    target = np.where(far, used[k2], ids[k])
    new = np.arange(len(w.place), len(w.place) + len(points))
    ok = np.where(far, d2, d) <= reach * 2
    w.place = np.concatenate([w.place, points])
    w.a, w.b = np.r_[w.a, new[ok]], np.r_[w.b, target[ok]]
    w.kind = np.r_[w.kind, np.full(ok.sum(), KINDS[kind][0])]
    w.size = np.r_[w.size, np.linalg.norm(w.place[new[ok]] - w.place[target[ok]], axis=1)]
    return new


def reachable(w: Walk, start: int, limit: float = np.inf) -> np.ndarray:
    return dijkstra(w.graph(), directed=False, indices=start, limit=limit)
