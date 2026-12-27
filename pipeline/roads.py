"""Task 1.7: every road, street and path in Singapore."""
from __future__ import annotations

import json
import re
import sqlite3
from collections import Counter
from pathlib import Path

import numpy as np
import osmium
import shapely

from . import geo, geom
from .osm_clip import CLIP

SOURCE = "osm"
_CLASSES = ("motorway", "trunk", "primary", "secondary", "tertiary")
ROADS = frozenset(_CLASSES) | {f"{c}_link" for c in _CLASSES} | {"unclassified", "residential", "living_street", "service", "road", "busway", "escape"}
PATHS = frozenset({"pedestrian", "footway", "cycleway", "path", "steps", "track", "bridleway"})
# Not a street you can use today, or not a line at all.
FUTURE = frozenset({"construction", "proposed", "planned"})
SKIPPED = frozenset({"abandoned", "disused", "razed", "demolished", "no", "corridor", "elevator",
                     "platform", "bus_stop", "rest_area", "services", "raceway", "via_ferrata", "ladder", "emergency_bay"})
_NAME = re.compile(r"^(name|alt_name|old_name|official_name|short_name|loc_name|int_name)(:|$)")
_NO = (None, "no", "false", "0")


def whole(v: str | None) -> int | None:
    m = re.match(r"\s*(\d+)", v or "")
    return int(m.group(1)) if m else None


def metres(v: str | None) -> float | None:
    m = re.match(r"\s*(\d+(?:\.\d+)?)\s*(m\b|$)", v or "")
    return float(m.group(1)) if m else None


def speed(v: str | None) -> float | None:
    m = re.match(r"\s*(\d+(?:\.\d+)?)\s*(mph)?", v or "")
    return round(float(m.group(1)) * (1.609344 if m.group(2) else 1), 1) if m else None


def layer_of(t: dict) -> int:
    m = re.match(r"-?\d+", t.get("layer", ""))
    return int(m.group()) if m else (1 if t.get("bridge") not in _NO else -1 if t.get("tunnel") not in _NO else 0)


def direction(t: dict) -> int:
    """1 = one way as drawn, -1 = one way against the drawing, 0 = both ways."""
    v = t.get("oneway")
    if v in ("yes", "true", "1"):
        return 1
    if v in ("-1", "reverse"):
        return -1
    if v is None and (t.get("junction") in ("roundabout", "circular") or t["highway"] in ("motorway", "motorway_link")):
        return 1
    return 0


def lanes(t: dict, way: int) -> tuple[int | None, int | None]:
    """Lanes along and against the road, only where the map really says so. Task 1.9 fills in the rest."""
    total = whole(t.get("lanes"))
    if way:
        return total, 0 if total is not None else None
    f, b = whole(t.get("lanes:forward")), whole(t.get("lanes:backward"))
    if total is not None and f is None and b is None and total % 2 == 0:
        f = b = total // 2
    elif total is not None:
        f = total - b if f is None and b is not None else f
        b = total - f if b is None and f is not None else b
    return f, b


def names(t: dict) -> tuple[str | None, str | None]:
    all_names = {k: v for k, v in t.items() if _NAME.match(k)}
    return t.get("name") or t.get("name:en"), json.dumps(all_names, ensure_ascii=False) if all_names else None


def read_ways(src: Path, key: str):
    """Yield (id, tags, node ids, lon/lat array) for every way with this key."""
    fp = osmium.FileProcessor(str(src)).with_locations()
    for w in fp.with_filter(osmium.filter.EntityFilter(osmium.osm.WAY)).with_filter(osmium.filter.KeyFilter(key)):
        nodes = [(n.ref, n.lon, n.lat) for n in w.nodes if n.location.valid()]
        if len(nodes) > 1:
            a = np.array(nodes, dtype=float)
            yield w.id, dict(w.tags), [n[0] for n in nodes], a[:, 1:]


def world(lonlat: np.ndarray) -> np.ndarray:
    e, n = geo._forward().transform(lonlat[:, 0], lonlat[:, 1])
    return np.column_stack([e - geo.ORIGIN_E, np.zeros(len(lonlat)), geo.ORIGIN_N - n])


def load(con: sqlite3.Connection, area, src: Path = CLIP) -> dict[str, Counter]:
    """Fill `roads` and `paths`. Nothing is dropped for being short, private or unnamed.

    Streets still being built are kept with status "future"."""
    kept: Counter = Counter()
    skipped: Counter = Counter()
    unknown: Counter = Counter()
    road_rows, path_rows = [], []
    for wid, t, refs, ll in read_ways(src, "highway"):
        kind = tagged = t["highway"]
        if not area.intersects(shapely.linestrings(ll)):
            continue
        if kind in SKIPPED:
            skipped[kind] += 1
            continue
        status = "open"
        if kind in FUTURE:
            status = "future"
            kind = t.get(kind) if t.get(kind) in ROADS or t.get(kind) in PATHS else "road"
        if kind not in ROADS and kind not in PATHS:
            unknown[kind] += 1  # kept as a path, and listed in the report so a person can look
        kept[tagged] += 1
        pts = world(ll)
        name, all_names = names(t)
        rest = json.dumps({k: v for k, v in t.items() if not _NAME.match(k) and k != "highway"}, ensure_ascii=False)
        size = round(geom.length(pts), 2)
        if kind in ROADS:
            way = direction(t)
            if way < 0:
                pts, refs = pts[::-1], refs[::-1]
            f, b = lanes(t, way)
            road_rows.append((wid, name, all_names, kind, f, b, metres(t.get("width")), speed(t.get("maxspeed")), int(way != 0), layer_of(t),
                              int(t.get("bridge") not in _NO), int(t.get("tunnel") not in _NO), size, status, rest, geom.pack(pts), geom.pack_ids(refs), SOURCE))
        else:
            path_rows.append((wid, name, kind, int(t.get("covered") not in _NO), layer_of(t), size, status, rest, geom.pack(pts), geom.pack_ids(refs), SOURCE))
    con.executemany(
        "INSERT INTO roads (osm_id,name,names_json,class,lanes_fwd,lanes_back,width_m,speed_kmh,oneway,layer,is_bridge,is_tunnel,length_m,status,tags_json,geom3d,refs,source)"
        " VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)", road_rows)
    con.executemany("INSERT INTO paths (osm_id,name,kind,covered,layer,length_m,status,tags_json,geom3d,refs,source) VALUES (?,?,?,?,?,?,?,?,?,?,?)", path_rows)
    con.commit()
    return {"kept": kept, "skipped": skipped, "unknown": unknown}


def expected(area, src: Path = CLIP) -> Counter:
    """A second, separate count straight from the source file, to prove nothing was lost."""
    kinds, lines = [], []
    for w in osmium.FileProcessor(str(src), osmium.osm.NODE | osmium.osm.WAY).with_locations():
        if w.is_way() and "highway" in w.tags and w.tags["highway"] not in SKIPPED:
            pts = [(n.location.lon, n.location.lat) for n in w.nodes if n.location.valid()]
            if len(pts) > 1:
                kinds.append(w.tags["highway"])
                lines.append(pts)
    if not lines:
        return Counter()
    flat = np.concatenate([np.asarray(p) for p in lines])
    owner = np.repeat(np.arange(len(lines)), [len(p) for p in lines])
    inside = shapely.intersects(area, shapely.linestrings(flat, indices=owner))
    return Counter("being built" if k in FUTURE else k for k, ok in zip(kinds, inside) if ok)


def check(con: sqlite3.Connection, area, src: Path = CLIP) -> list[tuple[str, int, int]]:
    """(class, number in the source file, number in the map) for every class."""
    got: Counter = Counter()
    for table, column in (("roads", "class"), ("paths", "kind")):
        got.update(dict(con.execute(f"SELECT {column}, COUNT(*) FROM {table} WHERE source='osm' AND status='open' GROUP BY 1")))
        got["being built"] += con.execute(f"SELECT COUNT(*) FROM {table} WHERE source='osm' AND status='future'").fetchone()[0]
    got += Counter()  # drops zeros
    want = expected(area, src)
    return [(k, want[k], got[k]) for k in sorted(set(want) | set(got), key=lambda k: -want[k])]
