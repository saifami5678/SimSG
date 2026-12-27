"""Cut the Malaysia, Singapore and Brunei file down to Singapore and its surroundings.

The result keeps whole ways and whole multipolygons, so later steps never see a half-finished shape.
"""
from __future__ import annotations

from pathlib import Path

import osmium
from osmium.osm import NODE, RELATION, WAY

from .paths import RAW, WORK

REGION = RAW / "region.osm.pbf"
CLIP = WORK / "singapore.osm.pbf"
# West, south, east, north. Reaches past every Singapore island, and takes in the Johor side of both links.
BOX = (103.55, 1.12, 104.45, 1.50)


def _inside(loc, box) -> bool:
    return loc.valid() and box[0] <= loc.lon <= box[2] and box[1] <= loc.lat <= box[3]


def clip(src: Path = REGION, dst: Path = CLIP, box=BOX) -> dict[str, int]:
    if not src.exists():
        raise FileNotFoundError(f"{src.name} is missing. Run GET_MAP_DATA.bat first (task 1.3).")
    keep = osmium.IdTracker()
    ways: set[int] = set()
    n = {"nodes with tags": 0, "ways": 0, "relations": 0}

    tagged = osmium.filter.EmptyTagFilter().enable_for(NODE)  # plain shape points are added with their way
    for o in osmium.FileProcessor(str(src), NODE | WAY).with_locations().with_filter(tagged):
        if o.is_node():
            if _inside(o.location, box):
                keep.add_node(o.id)
                n["nodes with tags"] += 1
        else:
            r = o.nodes
            k = len(r)
            if k and (_inside(r[0].location, box) or _inside(r[k // 2].location, box) or _inside(r[k - 1].location, box)):
                keep.add_way(o.id)
                keep.add_references(o)
                ways.add(o.id)

    extra: set[int] = set()
    for rel in osmium.FileProcessor(str(src), RELATION):
        members = [m.ref for m in rel.members if m.type == "w"]
        if not any(m in ways for m in members):
            continue
        kind = rel.tags.get("type", "")
        ours = kind != "boundary" or rel.tags.get("ISO3166-1") == "SG" or rel.tags.get("admin_level", "0") > "4"
        if not ours:
            continue  # Johor and Malaysia outlines are huge and not needed
        keep.add_relation(rel.id)
        n["relations"] += 1
        if kind in ("multipolygon", "boundary"):
            extra.update(m for m in members if m not in ways)
    if extra:
        for w in osmium.FileProcessor(str(src), WAY).with_filter(osmium.filter.IdFilter(extra)):
            keep.add_way(w.id)
            keep.add_references(w)
            ways.add(w.id)
    n["ways"] = len(ways)

    dst.parent.mkdir(parents=True, exist_ok=True)
    part = dst.with_name("part_" + dst.name)
    part.unlink(missing_ok=True)
    writer = osmium.SimpleWriter(str(part))
    try:
        for o in osmium.FileProcessor(str(src)).with_filter(keep.id_filter()):
            writer.add(o)
    finally:
        writer.close()
    part.replace(dst)
    return n
