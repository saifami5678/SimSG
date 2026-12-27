"""Task 1.19, first part: bays, reservoirs, rivers, canals and ponds as flat shapes."""
from __future__ import annotations

import sqlite3
from pathlib import Path

import numpy as np
import osmium
import shapely

from . import geo
from .osm_clip import CLIP

SOURCE = "osm"
MIN_M2 = 150.0


def load(con: sqlite3.Connection, area, src: Path = CLIP) -> dict[str, float]:
    make = osmium.geom.WKBFactory()
    rows, total = [], 0.0
    for o in osmium.FileProcessor(str(src)).with_areas().with_filter(osmium.filter.KeyFilter("natural", "waterway", "landuse")):
        t = o.tags
        if not o.is_area() or not (t.get("natural") == "water" or t.get("waterway") in ("riverbank", "dock") or t.get("landuse") in ("reservoir", "basin")):
            continue
        if t.get("intermittent") == "yes" or t.get("covered") == "yes" or t.get("tunnel") not in (None, "no"):
            continue
        try:
            g = shapely.from_wkb(make.create_multipolygon(o))
        except RuntimeError:
            continue  # a broken outline in the source file
        if not area.intersects(g):
            continue
        g = shapely.make_valid(shapely.transform(g, lambda a: np.column_stack(geo._forward().transform(a[:, 0], a[:, 1]))))
        if g.area < MIN_M2:
            continue
        total += g.area
        rows.append((t.get("name:en") or t.get("name"), t.get("water") or t.get("landuse") or "water", shapely.to_wkb(g), SOURCE))
    con.executemany("INSERT INTO water (name, kind, geom, source) VALUES (?,?,?,?)", rows)
    con.commit()
    return {"shapes": len(rows), "km2": round(total / 1e6, 1)}
