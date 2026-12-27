"""The road network as a graph: roads cut into edges between junctions. Lanes and turns hang on these edges."""
from __future__ import annotations

import json
import sqlite3
from collections import Counter
from dataclasses import dataclass, field

import numpy as np

from . import geo, geom


@dataclass
class Edge:
    """A stretch of road between two graph nodes, in the direction it was drawn."""

    id: int
    road_id: int
    osm_id: int
    cls: str
    name: str | None
    a: int  # OpenStreetMap node at the start
    b: int  # and at the end
    points: np.ndarray  # Easting, Northing
    refs: np.ndarray
    oneway: bool
    layer: int
    bridge: bool
    tunnel: bool
    status: str
    fwd: int | None
    back: int | None
    tags: dict = field(repr=False, default_factory=dict)
    width: float = 0.0  # whole carriageway
    shift: float = 0.0  # how far the middle of the lanes lies to the left of the drawn line


def read_edges(con: sqlite3.Connection) -> list[Edge]:
    """Cut every road wherever it meets another road. Roads that only cross on a bridge share no node, so they are not cut."""
    rows = con.execute("SELECT id, osm_id, class, name, geom3d, refs, oneway, layer, is_bridge, is_tunnel, status, lanes_fwd, lanes_back, tags_json"
                       " FROM roads WHERE status != 'unconfirmed' ORDER BY id").fetchall()
    use: Counter = Counter()
    data = []
    for r in rows:
        refs = geom.unpack_ids(r[5])
        use.update(refs.tolist())
        use[int(refs[0])] += 1  # ends always count as nodes
        use[int(refs[-1])] += 1
        data.append(refs)
    edges: list[Edge] = []
    for r, refs in zip(rows, data):
        p = geom.unpack(r[4]).astype(float)
        pts = np.column_stack([p[:, 0] + geo.ORIGIN_E, geo.ORIGIN_N - p[:, 2]])
        cut = [i for i, n in enumerate(refs.tolist()) if use[n] > 1]
        tags = json.loads(r[13] or "{}")
        for i, j in zip(cut, cut[1:]):
            q = pts[i:j + 1]
            keep = np.r_[True, (np.diff(q, axis=0) != 0).any(axis=1)]
            if keep.sum() < 2:
                continue
            edges.append(Edge(len(edges) + 1, r[0], r[1], r[2], r[3], int(refs[i]), int(refs[j]), q[keep], refs[i:j + 1][keep], bool(r[6]), r[7],
                              bool(r[8]), bool(r[9]), r[10], r[11], r[12], tags))
    return edges


def lengths(p: np.ndarray) -> np.ndarray:
    return np.hypot(*np.diff(p, axis=0).T)


def offset(p: np.ndarray, left: float) -> np.ndarray:
    """Move a line sideways: positive = to the left of its direction. Sharp corners are kept from spiking."""
    if abs(left) < 1e-9:
        return p.copy()
    d = np.diff(p, axis=0)
    d /= np.hypot(*d.T)[:, None]
    n = np.column_stack([-d[:, 1], d[:, 0]])
    first, last = n[:1], n[-1:]
    mid = n[:-1] + n[1:]
    size = np.hypot(*mid.T)
    ok = size > 1e-6
    mid[ok] /= size[ok][:, None]
    mid[~ok] = n[1:][~ok]
    stretch = 1 / np.clip((mid * n[1:]).sum(axis=1), 0.5, 1)
    return p + np.concatenate([first, mid * stretch[:, None], last]) * left
