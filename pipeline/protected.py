"""Task 1.23: protected places. Their inside is never shown or searchable."""
from __future__ import annotations

import re
import sqlite3
from pathlib import Path

import numpy as np
import osmium
import shapely
from shapely.ops import unary_union

from . import geo, geom
from .osm_clip import CLIP

# Public main roads that run past or through these places stay on the map.
_MAIN = ("motorway", "motorway_link", "trunk", "trunk_link", "primary", "primary_link", "secondary", "secondary_link", "tertiary", "tertiary_link")


def is_checkpoint(tags) -> bool:
    return tags.get("barrier") == "border_control" or bool(re.match(r"(Woodlands|Tuas)( Train)? Checkpoint(?! Extension)", tags.get("name", "")))


def is_protected(tags) -> bool:
    return (is_checkpoint(tags) or tags.get("landuse") == "military" or "military" in tags or tags.get("amenity") == "prison"
            or tags.get("power") == "plant" or tags.get("man_made") == "water_works")


def split(src: Path = CLIP):
    """(military places: nothing inside is shown, other protected places: only plain shapes are shown)."""
    return areas(src, lambda t: t.get("landuse") == "military" or "military" in t), areas(src, lambda t: is_protected(t) and not (t.get("landuse") == "military" or "military" in t))


def areas(src: Path = CLIP, want=is_protected):
    """All protected places as one shape in SVY21 metres."""
    make = osmium.geom.WKBFactory()
    found = []
    keys = osmium.filter.KeyFilter("landuse", "military", "amenity", "power", "man_made", "barrier", "name")
    for o in osmium.FileProcessor(str(src)).with_areas().with_filter(keys):
        if o.is_area() and want(o.tags):
            try:
                found.append(shapely.make_valid(shapely.from_wkb(make.create_multipolygon(o))))
            except RuntimeError:
                continue  # a broken outline in the source file
    if not found:
        return shapely.Polygon()
    return unary_union([shapely.transform(g, lambda a: np.column_stack(geo._forward().transform(a[:, 0], a[:, 1]))) for g in found])


def to_lines(blobs) -> np.ndarray:
    pts = [geom.unpack(b) for b in blobs]
    flat = np.concatenate([np.column_stack([p[:, 0] + geo.ORIGIN_E, geo.ORIGIN_N - p[:, 2]]).astype(float) for p in pts])
    return shapely.linestrings(flat, indices=np.repeat(np.arange(len(pts)), [len(p) for p in pts]))


def mark(con: sqlite3.Connection, places) -> int:
    """Set hidden = 1 on every minor road and path that is mostly inside a protected place."""
    if places.is_empty:
        return 0
    shapely.prepare(places)
    total = 0
    for table, column in (("roads", "class"), ("paths", "kind")):
        rows = [r for r in con.execute(f"SELECT id, {column}, geom3d FROM {table}") if r[1] not in _MAIN]
        if not rows:
            continue
        lines = to_lines([r[2] for r in rows])
        near = np.flatnonzero(shapely.intersects(places, lines))
        inside = shapely.length(shapely.intersection(lines[near], places)) >= 0.5 * shapely.length(lines[near])
        ids = [(rows[i][0],) for i in near[inside]]
        con.executemany(f"UPDATE {table} SET hidden = 1 WHERE id = ?", ids)
        total += len(ids)
    con.commit()
    return total
