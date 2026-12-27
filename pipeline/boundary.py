"""Where Singapore ends: the national outline from OpenStreetMap, and the land outline from URA."""
from __future__ import annotations

from pathlib import Path

import osmium
import shapely
from shapely.geometry import LineString
from shapely.ops import polygonize, unary_union

from .osm_clip import CLIP


def national(src: Path = CLIP):
    """Singapore's border as a shape in longitude and latitude. It runs along the middle of the Johor Strait."""
    outer: set[int] = set()
    for rel in osmium.FileProcessor(str(src), osmium.osm.RELATION).with_filter(osmium.filter.TagFilter(("boundary", "administrative"))):
        if rel.tags.get("admin_level") == "2" and rel.tags.get("ISO3166-1") == "SG":
            outer = {m.ref for m in rel.members if m.type == "w" and m.role != "inner"}
    if not outer:
        raise ValueError("The OpenStreetMap file has no Singapore border in it.")
    lines = []
    for w in osmium.FileProcessor(str(src)).with_locations().with_filter(osmium.filter.EntityFilter(osmium.osm.WAY)).with_filter(osmium.filter.IdFilter(outer)):
        pts = [(n.lon, n.lat) for n in w.nodes if n.location.valid()]
        if len(pts) > 1:
            lines.append(LineString(pts))
    shapes = list(polygonize(unary_union(lines)))
    if not shapes:
        raise ValueError("Singapore's border does not close. The OpenStreetMap file may be damaged.")
    area = unary_union(shapes)
    shapely.prepare(area)
    return area
