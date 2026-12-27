"""Task 1.9: how wide each road really is, how many lanes it has, and where each lane runs.

Width comes from LTA's kerbs. Lane numbers come from OpenStreetMap, then from the painted lines, then from the width.
"""
from __future__ import annotations

from collections import Counter

import numpy as np
import shapely
from shapely import STRtree

from .graph import Edge, lengths

RAY_M = 22.0
EVERY_M = 12.0
MIN_LANE, MAX_LANE = 2.5, 4.5
# Lane width used when the kerbs cannot be measured (design values).
USUAL = {"motorway": 3.7, "motorway_link": 3.8, "trunk": 3.5, "trunk_link": 3.6, "primary": 3.4, "primary_link": 3.6, "secondary": 3.4, "tertiary": 3.3, "service": 2.8}
# Most lanes one direction can have when we have to guess.
LIMIT = {"motorway": 5, "trunk": 5, "primary": 5, "secondary": 4, "tertiary": 3, "service": 1, "residential": 1, "living_street": 1, "unclassified": 2}
_DIVIDERS = ("A4 ", "B ", "B1 ", "B2 ", "C ", "E ", "F ", "H ", "L ", "A3 ", "Q ", "Q1 ")
_TURN = {"left": "L", "slight_left": "L", "sharp_left": "L", "through": "S", "right": "R", "slight_right": "R", "sharp_right": "R", "reverse": "U",
         "merge_to_left": "S", "merge_to_right": "S", "none": "", "": ""}


def read_lines(layer: str, keep=None, shortest: float = 0.0, raw=None) -> np.ndarray:
    """An LTA line layer as shapes. `keep` chooses by the start of the type name."""
    from .paths import RAW
    from .verify_raw import lta_layers

    found = next(lta_layers({layer}, raw or RAW), None)
    if found is None:
        return np.array([], dtype=object)
    flat, owner, k = [], [], 0
    for sr in found.reader().iterShapeRecords():
        if keep and not str(sr.record["TYP_CD_DES"]).startswith(keep):
            continue
        cuts = [*sr.shape.parts, len(sr.shape.points)]
        for s, e in zip(cuts, cuts[1:]):
            if e - s > 1:
                flat.append(np.asarray(sr.shape.points[s:e], float)[:, :2])
                owner.append(np.full(e - s, k))
                k += 1
    if not flat:
        return np.array([], dtype=object)
    lines = shapely.linestrings(np.concatenate(flat), indices=np.concatenate(owner))
    return lines[shapely.length(lines) >= shortest]


def _samples(edges: list[Edge]):
    """Points along each edge away from its junctions, with the direction to the left."""
    at, left, owner = [], [], []
    for i, e in enumerate(edges):
        size = lengths(e.points)
        total = size.sum()
        margin = min(14.0, total * 0.3)
        n = int(np.clip(round((total - 2 * margin) / EVERY_M), 1, 12))
        d = margin + (np.arange(n) + 0.5) * (total - 2 * margin) / n
        start = np.r_[0, np.cumsum(size)[:-1]]
        k = np.searchsorted(start, d, side="right") - 1
        u = (e.points[k + 1] - e.points[k]) / size[k][:, None]
        at.append(e.points[k] + u * (d - start[k])[:, None])
        left.append(np.column_stack([-u[:, 1], u[:, 0]]))
        owner.append(np.full(n, i))
    return np.concatenate(at), np.concatenate(left), np.concatenate(owner)


def _nearest(at: np.ndarray, way: np.ndarray, lines: np.ndarray, tree: STRtree) -> np.ndarray:
    """Distance from each point to the first line in one direction. NaN when there is none within reach."""
    out = np.full(len(at), np.inf)
    rays = shapely.linestrings(np.stack([at + way * 0.3, at + way * RAY_M], axis=1))
    for k in range(0, len(at), 100_000):
        r, l = tree.query(rays[k:k + 100_000], predicate="intersects")
        r += k
        hit = shapely.distance(shapely.points(at[r]), shapely.intersection(rays[r], lines[l]))
        np.minimum.at(out, r, hit)
    out[np.isinf(out)] = np.nan
    return out


def _median(values: np.ndarray, owner: np.ndarray, n: int) -> np.ndarray:
    """Middle value per edge, when at least half of its points found a line."""
    out = np.full(n, np.nan)
    order = np.lexsort((values, owner))  # NaN sorts last
    v, o = values[order], owner[order]
    start = np.searchsorted(o, np.arange(n))
    size = np.bincount(owner, minlength=n)
    good = np.bincount(owner, weights=~np.isnan(values), minlength=n).astype(int)
    ok = (good > 0) & (good * 2 >= size)
    out[ok] = v[start[ok] + (good[ok] - 1) // 2]
    return out


def painted_lanes(at, left, owner, lines: np.ndarray, near_left: np.ndarray, near_right: np.ndarray, n: int) -> np.ndarray:
    """Number of lanes shown by the lane lines between the kerbs. 0 = no lines found."""
    out = np.zeros(n, int)
    if not len(lines):
        return out
    rays = shapely.linestrings(np.stack([at - left * RAY_M, at + left * RAY_M], axis=1))
    tree = STRtree(lines)
    ray, side = [], []
    for k in range(0, len(at), 100_000):
        r, l = tree.query(rays[k:k + 100_000], predicate="intersects")
        r += k
        p = shapely.get_coordinates(shapely.point_on_surface(shapely.intersection(rays[r], lines[l])))
        ray.append(r)
        side.append(((p - at[r]) * left[r]).sum(axis=1))
    r, s = np.concatenate(ray), np.concatenate(side)
    o = owner[r]
    inside = (s < near_left[o] - 1.6) & (s > -(near_right[o] - 1.6))
    r, s, o = r[inside], s[inside], o[inside]
    order = np.lexsort((s, o))
    s, o, r = s[order], o[order], r[order]
    size = np.bincount(owner, minlength=n)
    if not len(s):
        return out
    new = np.r_[True, (np.diff(o) != 0) | (np.diff(s) > 1.0)]  # a gap of a metre starts another line
    group = np.cumsum(new) - 1
    hits = np.bincount(group)
    seen = hits >= np.maximum(1, 0.4 * size[o[new]])
    np.add.at(out, o[new][seen], 1)
    return np.where(out > 0, out + 1, 0)


def measure(edges: list[Edge], raw=None) -> dict:
    """Set width, shift and lane numbers on every edge. Returns what was used, for the report."""
    kerbs = read_lines("kerb_line", raw=raw)
    n = len(edges)
    at, left, owner = _samples(edges)
    flat = np.array([e.layer == 0 and not e.bridge and not e.tunnel for e in edges])
    use = flat[owner]
    to_left, to_right = np.full(len(at), np.nan), np.full(len(at), np.nan)
    if len(kerbs):
        tree = STRtree(kerbs)
        to_left[use] = _nearest(at[use], left[use], kerbs, tree)
        to_right[use] = _nearest(at[use], -left[use], kerbs, tree)
    L, R = _median(to_left, owner, n), _median(to_right, owner, n)
    paint = painted_lanes(at[use], left[use], owner[use], read_lines("lane_marking", _DIVIDERS, 8.0, raw), np.nan_to_num(L, nan=9), np.nan_to_num(R, nan=9), n)

    how: Counter = Counter()
    agree = total = 0
    for i, e in enumerate(edges):
        base = e.cls.replace("_link", "")
        usual = USUAL.get(e.cls, USUAL.get(base, 3.1))
        kerb = L[i] + R[i]
        # --- number of lanes
        if e.oneway:
            if e.fwd:
                how["lanes from OpenStreetMap"] += 1
                if paint[i] and base in _MAIN and flat[i]:
                    total += 1
                    agree += paint[i] == e.fwd
            elif paint[i]:
                e.fwd = int(min(paint[i], 6))
                how["lanes from painted lines"] += 1
            else:
                e.fwd = int(np.clip(round(kerb / 3.5), 1, LIMIT.get(base, 2))) if kerb == kerb else 1
                how["lanes from width"] += 1
            e.back = 0
        else:
            if e.fwd and e.back:
                how["lanes from OpenStreetMap"] += 1
            else:
                both = paint[i] if paint[i] >= 2 else (round(kerb / 3.3) if kerb == kerb else 2)
                each = int(np.clip(both // 2, 1, LIMIT.get(base, 2)))
                how["lanes from painted lines" if paint[i] >= 2 else "lanes from width"] += 1
                e.fwd, e.back = e.fwd or each, e.back or each
        lanes = e.fwd + e.back
        # --- width and position
        if kerb == kerb and lanes * MIN_LANE <= kerb <= lanes * MAX_LANE + 1.0:
            e.width = float(min(kerb, lanes * MAX_LANE))
            e.shift = float((L[i] - R[i]) / 2)
            how["width from both kerbs"] += 1
        elif L[i] == L[i]:
            # Parking bays, bus bays or an open side: keep to the left kerb, as traffic does.
            e.width = lanes * usual if kerb != kerb or kerb > lanes * MAX_LANE else max(kerb, lanes * MIN_LANE)
            e.shift = float(np.clip(L[i] - e.width / 2 - 0.2, -3, 3)) if e.oneway else 0.0
            how["width from the left kerb"] += 1
        else:
            e.width = lanes * usual
            how["usual width"] += 1
        e.shift = float(np.clip(e.shift, -6, 6))
    return {"how": how, "paint_agrees": agree / total if total else None, "paint_checked": total}


_MAIN = frozenset(("motorway", "trunk", "primary", "secondary", "tertiary"))


def turns(e: Edge, forward: bool) -> list[str]:
    """Allowed turns for each lane, from the kerb outwards: L, S, R, U. Empty = nothing is marked."""
    n = e.fwd if forward else e.back
    t = e.tags
    text = t.get("turn:lanes") if e.oneway else t.get("turn:lanes:forward" if forward else "turn:lanes:backward")
    if not text:
        return [""] * n
    parts = ["".join(dict.fromkeys(_TURN.get(x.strip(), "S") for x in p.split(";"))) for p in text.split("|")]
    return parts if len(parts) == n else [""] * n


def bus_lane(e: Edge, forward: bool) -> bool:
    t = e.tags
    if t.get("lanes:bus") or "lane" in (t.get("busway:left"), t.get("busway"), t.get("busway:both")):
        return forward or t.get("busway:right") == "lane" or t.get("busway:both") == "lane"
    return False


def across(e: Edge) -> list[tuple[bool, int, float]]:
    """Each lane as (forward, number from the kerb, distance to the left of the drawn line)."""
    w = e.width / (e.fwd + e.back)
    left_edge = e.shift + e.width / 2
    out = [(True, k, left_edge - (k + 0.5) * w) for k in range(e.fwd)]
    out += [(False, k, e.shift - e.width / 2 + (k + 0.5) * w) for k in range(e.back)]
    return out
