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


def inlets(con: sqlite3.Connection, src: Path = CLIP) -> dict[str, float]:
    """Creeks, harbour basins and marinas that belong to the sea. The official outline of the island is drawn across them; OpenStreetMap's coastline follows the quays.
    They are stored like other water, with their own kind, because they lie at the level of the sea."""
    from . import ground
    land = ground.land_shape()
    lines = []
    for o in osmium.FileProcessor(str(src), osmium.osm.NODE | osmium.osm.WAY).with_locations().with_filter(osmium.filter.TagFilter(("natural", "coastline"))):
        if o.is_way():
            p = [(n.lon, n.lat) for n in o.nodes if n.location.valid()]
            if len(p) > 1:
                e, n = geo.to_svy21(*np.array(p).T)
                lines.append(shapely.LineString(np.column_stack([e, n])))
    if not lines:
        return {"shapes": 0, "km2": 0}
    frame = shapely.box(*shapely.total_bounds(lines)).buffer(100)
    faces = np.array(shapely.get_parts(shapely.polygonize([shapely.union_all([*lines, frame.exterior])])), dtype=object)
    tree = shapely.STRtree(faces)
    votes = np.zeros(len(faces))
    for ln in lines:  # the sea lies to the right of a coastline
        p = shapely.get_coordinates(ln)
        d = np.diff(p, axis=0)
        size = np.hypot(*d.T)
        ok = size > 1
        mid, side = ((p[1:] + p[:-1]) / 2)[ok], np.column_stack([d[:, 1], -d[:, 0]])[ok] / size[ok, None]
        for sign in (1, -1):
            i, k = tree.query(shapely.points(mid + side * 0.8 * sign), predicate="intersects")
            np.add.at(votes, k, sign * size[ok][i])
    sea = shapely.union_all(faces[votes > 0])
    found = shapely.intersection(sea, land).buffer(-2.5).buffer(2.5)
    # land that was won from the sea since then has streets and houses on it
    built = [shapely.from_wkb(g) for (g,) in con.execute("SELECT geom FROM buildings WHERE style NOT IN ('roof', 'small', 'station')")]
    houses = shapely.STRtree(built) if built else None
    rows, total = [], 0.0
    for p in shapely.get_parts(found):
        if p.geom_type != "Polygon" or p.area < 300 or p.area > 9e5:
            continue
        inside = [built[k] for k in houses.query(p, predicate="intersects")] if houses else []
        if sum(shapely.intersection(p, b).area for b in inside) > 0.04 * p.area:
            continue
        rows.append((None, INLET, shapely.to_wkb(p), SOURCE))
        total += p.area
    con.execute("DELETE FROM water WHERE kind = ?", (INLET,))
    con.executemany("INSERT INTO water (name, kind, geom, source) VALUES (?,?,?,?)", rows)
    con.commit()
    return {"shapes": len(rows), "km2": round(total / 1e6, 2)}


INLET = "inlet"
SEA = -0.4  # level of the sea in the game
