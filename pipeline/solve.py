"""Puts every road, path and track into the height solver and keeps track of which line is which."""
from __future__ import annotations

import sqlite3
from dataclasses import dataclass

import numpy as np
import osmium

from . import geo, geom, heights
from .graph import Edge
from .osm_clip import CLIP

FAST = ("motorway", "motorway_link", "trunk", "trunk_link")
STEEP = {"steps": 0.75, "footway": 0.25, "path": 0.45, "track": 0.35, "cycleway": 0.15, "bridleway": 0.35, "pedestrian": 0.15, "corridor": 0.15}


@dataclass
class Part:
    kind: int
    id: int  # edge number, or row in rail_tracks or paths


def real_tunnel(e: Edge) -> bool:
    return e.tunnel and e.tags.get("tunnel") != "building_passage"


def lifts(src=CLIP) -> set[int]:
    return {o.id for o in osmium.FileProcessor(str(src), osmium.osm.NODE).with_filter(osmium.filter.TagFilter(("highway", "elevator")))}


def _line(blob, refs):
    p = geom.unpack(blob).astype(float)
    q = np.column_stack([p[:, 0] + geo.ORIGIN_E, geo.ORIGIN_N - p[:, 2]])
    r = geom.unpack_ids(refs)
    k = np.r_[True, (np.diff(q, axis=0) != 0).any(axis=1)]
    return q[k], r[k]


def gather(con: sqlite3.Connection, edges: list[Edge], paths: bool = True) -> tuple[list[heights.Line], list[Part]]:
    lines, parts = [], []
    for k, e in enumerate(edges):
        t = real_tunnel(e)
        lines.append(heights.Line(e.points, e.refs, 0 if e.tunnel and not t else e.layer, e.bridge, t, heights.ROAD, e.cls in ("service", "living_street"),
                                  0.06 if e.cls in FAST else 0.16 if e.cls == "service" else 0.10, soon=e.status != "open"))
        parts.append(Part(heights.ROAD, k))
    for i, line, st, layer, g, r, status in con.execute("SELECT id, line, structure, layer, geom3d, refs, status FROM rail_tracks WHERE structure != 'cable'"):
        p, refs = _line(g, r)
        if len(p) > 1:
            lines.append(heights.Line(p, refs, layer, st == "viaduct", st == "tunnel", heights.RAIL, False, 0.06 if line and ("LRT" in line or line in ("SENTOSA", "SKYTRAIN")) else 0.04,
                                      soon=status != "open"))
            parts.append(Part(heights.RAIL, i))
    if paths:
        for i, kind, layer, g, r, status in con.execute("SELECT id, kind, layer, geom3d, refs, status FROM paths WHERE source='osm'"):
            p, refs = _line(g, r)
            if len(p) > 1:
                lines.append(heights.Line(p, refs, layer, layer > 0, layer < 0, heights.PATH, True, STEEP.get(kind, 0.25), soon=status != "open"))
                parts.append(Part(heights.PATH, i))
    return lines, parts
