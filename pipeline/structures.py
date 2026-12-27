"""Tall things that are not buildings: cranes, chimneys, masts, cable car towers, the big wheel and the steel trees. Places come from OpenStreetMap.

Singapore has no power lines above the ground: every mapped pylon stands in Johor.

Heights are used where they are mapped. Most are not, so the rest get the usual height of their kind. The count of both is in reports/buildings.md.
"""
from __future__ import annotations

import json
import math
import re
from pathlib import Path

import numpy as np
import osmium
import shapely

from . import geo
from .osm_clip import CLIP
from .paths import ROOT

KINDS = ("crane", "chimney", "mast", "cable car tower", "big wheel", "light mast", "supertree", "lotus", "tower crane")  # the order is shared with game/src/structures.ts
USUAL = {"crane": 42.0, "chimney": 40.0, "mast": 40.0, "cable car tower": 45.0, "big wheel": 165.0, "light mast": 30.0, "supertree": 30.0, "lotus": 60.0, "tower crane": 50.0}
NOTES = json.loads((ROOT / "data" / "overrides.json").read_text(encoding="utf8"))
_TREES = set(NOTES["supertrees"]["ways"])
WHEEL = "big_wheel"


def _kind(t: dict) -> str | None:
    m = t.get("man_made", "")
    if t.get("aerialway") == "pylon":
        return "cable car tower"
    if m == "crane":
        return "crane"
    if m == "chimney":
        return "chimney"
    if m in ("mast", "tower", "communications_tower") and t.get("tower:type", "") not in ("minaret", "bell_tower", "climbing", "observation", "aircraft_control"):
        return "light mast" if t.get("tower:type") == "lighting" else "mast"
    return None


def is_mast(t: dict) -> bool:
    """A radio mast that is mapped with its outline: open steelwork, not a building."""
    return t.get("man_made") in ("tower", "mast", "communications_tower") and t.get("tower:type") == "communication" and "building" not in t


def is_supertree(tags: dict, way: int) -> bool:
    """The steel trees of Gardens by the Bay, mapped as stacks of green rings. They are drawn as trees instead."""
    return way in _TREES or (tags.get("building:material") == "grass" and tags.get("building:colour") == "#76c82e")


def _number(text) -> float | None:
    m = re.search(r"\d+(?:\.\d+)?", text or "")
    return float(m.group()) if m else None


def read(src: Path = CLIP) -> list[dict]:
    """Things with lon, lat, kind, height and turn."""
    things: list[dict] = []
    rings: list[tuple[float, float, float, float]] = []
    for o in osmium.FileProcessor(str(src)).with_locations().with_filter(osmium.filter.KeyFilter("man_made", "aerialway", "attraction", "building:material", "building")):
        t = dict(o.tags)
        if o.is_node():
            kind = _kind(t)
            if kind and o.location.valid():
                high = _number(t.get("height"))
                things.append({"lon": o.location.lon, "lat": o.location.lat, "kind": kind, "high": high or USUAL[kind], "known": bool(high), "turn": _number(t.get("direction"))})
        elif o.is_way():
            if is_supertree(t, o.id):
                e, n = geo._forward().transform([q.lon for q in o.nodes], [q.lat for q in o.nodes])
                x, y = (min(e) + max(e)) / 2, (min(n) + max(n)) / 2
                rings.append((x, y, max(max(e) - min(e), max(n) - min(n)) / 2, _number(t.get("height")) or 0))
            elif is_mast(t) and o.nodes[0].location.valid():
                high = _number(t.get("height"))
                things.append({"lon": sum(n.lon for n in o.nodes) / len(o.nodes), "lat": sum(n.lat for n in o.nodes) / len(o.nodes), "kind": "mast", "high": high or USUAL["mast"], "known": bool(high), "turn": None})
            elif t.get("man_made") == "crane" or t.get("attraction") == WHEEL:
                p = [(n.lon, n.lat) for n in o.nodes if n.location.valid()]
                if len(p) < 4:
                    continue
                kind = "crane" if t.get("man_made") == "crane" else "big wheel"
                p = np.array(p[:-1] if p[0] == p[-1] else p)
                e, n = geo._forward().transform(p[:, 0], p[:, 1])
                d = np.column_stack([np.diff(np.append(e, e[0])), np.diff(np.append(n, n[0]))])
                long = d[np.hypot(*d.T).argmax()]
                high = _number(t.get("height")) or None
                things.append({"lon": p[:, 0].mean(), "lat": p[:, 1].mean(), "kind": kind, "high": high or USUAL[kind], "known": bool(high) or kind == "big wheel", "turn": math.degrees(math.atan2(long[0], long[1])) % 360})
    while rings:
        x, y = rings[0][:2]
        mine = [r for r in rings if math.hypot(r[0] - x, r[1] - y) < 5]
        rings = [r for r in rings if r not in mine]
        lon, lat = geo._inverse().transform(x, y)
        high = max(r[3] for r in mine)
        things.append({"lon": lon, "lat": lat, "kind": "supertree", "high": high if high > 5 else USUAL["supertree"], "known": high > 5, "turn": max(r[2] for r in mine)})  # a tree has no direction: the place holds its radius
    for m in NOTES["landmarks"]:
        things.append({"lon": m["lon"], "lat": m["lat"], "kind": m["kind"], "high": m["height"], "known": True, "turn": 0.0})
    return things


def _to_water(e: float, n: float, water) -> float | None:
    """The direction of the nearest water, for cranes on a quay."""
    for d in range(10, 130, 10):
        for a in range(0, 360, 15):
            if water(e + math.sin(math.radians(a)) * d, n + math.cos(math.radians(a)) * d):
                # the middle of all the directions that reach water
                wet = [b for b in range(0, 360, 15) if water(e + math.sin(math.radians(b)) * (d + 25), n + math.cos(math.radians(b)) * (d + 25))]
                x, y = sum(math.sin(math.radians(b)) for b in wet), sum(math.cos(math.radians(b)) for b in wet)
                return math.degrees(math.atan2(x, y)) % 360 if wet and math.hypot(x, y) > 0.5 else float(a)
    return None


def load(land, hide, ground, src: Path = CLIP, water=None) -> tuple[np.ndarray, dict]:
    """(x, z, ground, height, turn, kind) for everything on Singapore's land and water that is not protected; counts."""
    things = read(src)
    if not things:
        return np.zeros((0, 6)), {}
    e, n = geo._forward().transform([t["lon"] for t in things], [t["lat"] for t in things])
    e, n = np.asarray(e), np.asarray(n)
    p = shapely.points(e, n)
    for a in (land, hide):
        shapely.prepare(a)
    ok = shapely.dwithin(land, p, 120) & ~shapely.intersects(hide, p)
    turn = np.array([np.nan if t["turn"] is None else t["turn"] for t in things])
    if water is not None:
        for k in np.flatnonzero(np.isnan(turn) & ok & np.array([t["kind"] == "crane" for t in things])):
            a = _to_water(e[k], n[k], water)
            turn[k] = np.nan if a is None else (a + 180) % 360  # the arm of the drawn crane points along +z, which is backwards
    turn = np.nan_to_num(turn)
    out = np.column_stack([e - geo.ORIGIN_E, geo.ORIGIN_N - n, np.maximum(ground(e, n), 0), [t["high"] for t in things], turn, [KINDS.index(t["kind"]) for t in things]])[ok]
    counts = {k: [0, 0] for k in KINDS}
    for t, x in zip(things, ok):
        if x:
            counts[t["kind"]][0] += 1
            counts[t["kind"]][1] += t["known"]
    return out, counts


def site_cranes(rows: list[tuple], apart: float = 38.0) -> np.ndarray:
    """A tower crane on every larger building that is going up, as (x, z, ground, height, turn, kind). That there are cranes is certain, where each one stands is a guess.

    `rows`: (id, shape, ground, height) of the buildings under construction."""
    out: list[tuple] = []
    for k, g, base, high in sorted(rows, key=lambda r: -r[3]):
        if high < 9 or g.area < 250:
            continue
        p = g.point_on_surface()
        x, z = p.x - geo.ORIGIN_E, geo.ORIGIN_N - p.y
        if all(math.hypot(x - o[0], z - o[1]) > apart for o in out):
            arm = high + 11 + k % 4 * 4  # how high the arm turns above the ground. In the drawing it is at 44 of 50 m, and only the top of the mast shows above a tall building
            out.append((x, z, base + max(0, arm - 44), min(50, arm / 0.88), k * 47 % 360, KINDS.index("tower crane")))
    return np.array(out, float).reshape(-1, 6)
