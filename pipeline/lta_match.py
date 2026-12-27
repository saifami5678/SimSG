"""Task 1.8: compare the map with LTA's official Road Section Line layer and list anything missing."""
from __future__ import annotations

import csv
import sqlite3
from collections import defaultdict
from dataclasses import dataclass, field
from pathlib import Path
from string import capwords

import numpy as np
import shapely
from scipy.spatial import cKDTree
from shapely import STRtree
from shapely.geometry import LineString
from shapely.ops import substring

from . import geo, geom
from .names import normalise
from .osm_clip import CLIP
from .paths import RAW, REPORTS
from .verify_raw import lta_layers

STEP_M = 10.0  # one check every 10 m along each official road
NEAR_M = 15.0
WIDE_M = 45.0  # LTA draws a wide road as one centre line, OpenStreetMap draws each side: same name, further apart
PATH_M = 10.0
GAP_M = 30.0  # shorter gaps than this are junction corners, not missing roads
ANGLE = np.cos(np.radians(30))
NAME_FIELDS = ("RD_CD_DESC", "RD_NAME", "ROAD_NAME", "RDNAME")
NO_NAME = frozenset({"", ".", "NIL", "SERVICE ROAD", "UNNAMED ROAD", "TRACK"})

ROAD, BUILDING, WALK, MISSING = "road", "being built", "walking street or track", "missing"
ADDED = "only in LTA's file, added to the map"


@dataclass
class Ours:
    name: str | None
    points: np.ndarray  # SVY21 metres, Easting then Northing
    what: str = ROAD
    walkable_street: bool = False  # a pedestrian street or a track, not a footpath beside a road


@dataclass
class Result:
    metres: dict[str, float]
    missing: list[dict]
    gaps: list[tuple[str, np.ndarray]]  # missing stretches: name and points
    other_name: list[tuple[str, str, float]]
    names_total: int
    names_missing: list[str]
    settled: list = field(default_factory=list)  # what was done with each gap

    @property
    def total_m(self) -> float:
        return sum(self.metres.values())

    @property
    def percent(self) -> float:
        return 100 * (1 - self.metres[MISSING] / self.total_m) if self.total_m else 0.0


def _segments(lines: list[np.ndarray]):
    """Split lines into straight parts: start points, end points and the line each part belongs to."""
    a = np.concatenate([p[:-1] for p in lines])
    b = np.concatenate([p[1:] for p in lines])
    owner = np.repeat(np.arange(len(lines)), [len(p) - 1 for p in lines])
    ok = np.hypot(*(b - a).T) > 1e-6
    return a[ok], b[ok], owner[ok]


def _samples(line: np.ndarray):
    """Points every STEP_M along a line, with the direction there and the length each one stands for."""
    a, b = line[:-1], line[1:]
    size = np.hypot(*(b - a).T)
    ok = size > 1e-6
    a, b, size = a[ok], b[ok], size[ok]
    if not len(size):
        return np.empty((0, 2)), np.empty((0, 2)), 0.0
    total = size.sum()
    n = max(1, int(round(total / STEP_M)))
    at = (np.arange(n) + 0.5) * total / n
    start = np.concatenate([[0], np.cumsum(size)[:-1]])
    i = np.searchsorted(start, at, side="right") - 1
    t = ((at - start[i]) / size[i])[:, None]
    return a[i] + (b[i] - a[i]) * t, (b[i] - a[i]) / size[i][:, None], total / n


def compare(official: list[tuple[str, np.ndarray]], ours: list[Ours]) -> Result:
    """Check every 10 m of LTA's roads against the map. Points are in SVY21 metres, Easting then Northing."""
    a, b, owner = _segments([o.points for o in ours])
    d = (b - a) / np.hypot(*(b - a).T)[:, None]
    segs = shapely.linestrings(np.stack([a, b], axis=1))
    ids = {n: i for i, n in enumerate({normalise(o.name) for o in ours if o.name}, start=1)}
    our_name = np.array([ids[normalise(o.name)] if o.name else 0 for o in ours])[owner]
    what = np.array([[ROAD, BUILDING, WALK].index(o.what) for o in ours])[owner]
    street = np.array([o.walkable_street for o in ours])[owner]

    official = [(name, np.asarray(p, float)[:, :2]) for name, p in official]
    parts = [_samples(p) for _, p in official]
    line_of = np.repeat(np.arange(len(parts)), [len(p[0]) for p in parts])
    pts, dirs = np.concatenate([p[0] for p in parts]), np.concatenate([p[1] for p in parts])
    w = np.concatenate([np.full(len(p[0]), p[2]) for p in parts])
    lta_name = np.array([0 if n.strip().upper() in NO_NAME else ids.get(normalise(n), -1) for n, _ in official])[line_of]

    where = shapely.points(pts)
    p, s = STRtree(segs).query(where, predicate="dwithin", distance=WIDE_M)
    ok = np.abs((dirs[p] * d[s]).sum(axis=1)) >= ANGLE
    p, s = p[ok], s[ok]
    far = shapely.distance(where[p], segs[s])
    same = (our_name[s] > 0) & (our_name[s] == lta_name[p])
    good = {
        ROAD: (what[s] == 0) & ((far <= NEAR_M) | same),
        BUILDING: (what[s] == 1) & ((far <= NEAR_M) | same),
        # A named road is not "found" just because a footpath runs beside the place where it should be.
        WALK: (what[s] == 2) & (same | ((far <= PATH_M) & (street[s] | (lta_name[p] == 0)))),
    }
    state = np.full(len(pts), MISSING, dtype=object)
    for label in (WALK, BUILDING, ROAD):
        state[p[good[label]]] = label

    near_named: dict[int, set[int]] = defaultdict(set)
    close = good[ROAD] & (our_name[s] > 0)
    for i, n in set(zip(line_of[p[close]].tolist(), our_name[s[close]].tolist())):
        near_named[i].add(n)
    by_id = {i: n for n, i in ids.items()}
    missing, gaps, renamed = [], [], defaultdict(float)
    edges = np.searchsorted(line_of, np.arange(len(official) + 1))
    for i, (name, line) in enumerate(official):
        lo, hi = edges[i], edges[i + 1]
        if lo == hi:
            continue
        lost = state[lo:hi] == MISSING
        size, step = float(w[lo:hi].sum()), float(w[lo])
        if lost.any():
            runs = np.flatnonzero(np.diff(np.r_[0, lost.astype(int), 0])).reshape(-1, 2)
            shape = LineString(line)
            for r0, r1 in runs:
                if (r1 - r0) * step >= GAP_M or lost.all():
                    gaps.append((name, np.array(substring(shape, r0 * step, r1 * step).coords)))
            mid = pts[lo:hi][lost].mean(axis=0)
            lon, lat = geo.to_lonlat(*geo.svy21_to_world(*mid))
            missing.append({"road": name, "missing_m": round(float(lost.sum()) * step, 1), "length_m": round(size, 1), "lat": round(lat, 6), "lon": round(lon, 6),
                            "same_name_elsewhere": "yes" if lta_name[lo] > 0 else "no",
                            "reason": "not in OpenStreetMap" if lost.mean() > 0.9 else "partly in OpenStreetMap"})
        elif lta_name[lo] != 0 and near_named[i] and lta_name[lo] not in near_named[i]:
            renamed[(name, by_id[min(near_named[i])])] += size
    official_names = {normalise(n): n for n, _ in official if n.strip().upper() not in NO_NAME}
    return Result(
        metres={k: float(w[state == k].sum()) for k in (ROAD, BUILDING, WALK, MISSING)},
        missing=sorted(missing, key=lambda r: -r["missing_m"]), gaps=gaps,
        other_name=sorted(((x, y, round(m, 1)) for (x, y), m in renamed.items()), key=lambda r: -r[2]),
        names_total=len(official_names), names_missing=sorted(v for k, v in official_names.items() if k not in ids))


def read_official(raw: Path = RAW) -> list[tuple[str, np.ndarray]]:
    layer = next(lta_layers({"road_section"}, raw), None)
    if layer is None:
        raise FileNotFoundError("LTA's Road Section Line layer is missing. Run GET_MAP_DATA.bat again and finish its last step.")
    r = layer.reader()
    fields = {f[0].upper(): f[0] for f in r.fields}
    key = next((fields[f] for f in NAME_FIELDS if f in fields), None)
    if key is None:
        raise ValueError(f"No road name column found. The layer has: {', '.join(fields)}")
    out = []
    for sr in r.iterShapeRecords():
        name = str(sr.record[key] or "").strip()
        cuts = [*sr.shape.parts, len(sr.shape.points)]
        for s, e in zip(cuts, cuts[1:]):
            if e - s > 1:
                out.append((name, np.asarray(sr.shape.points[s:e], float)[:, :2]))
    return out


def read_ours(con: sqlite3.Connection) -> list[Ours]:
    def line(blob: bytes) -> np.ndarray:
        p = geom.unpack(blob).astype(float)
        return np.column_stack([p[:, 0] + geo.ORIGIN_E, geo.ORIGIN_N - p[:, 2]])

    out = [Ours(n, line(g), ROAD if s == "open" else BUILDING) for n, s, g in con.execute("SELECT name, status, geom3d FROM roads WHERE source='osm'")]
    out += [Ours(n, line(g), WALK if s == "open" else BUILDING, k in ("pedestrian", "track"))
            for n, k, s, g in con.execute("SELECT name, kind, status, geom3d FROM paths WHERE source='osm'")]
    return out


def why_missing(shapes: np.ndarray, src: Path = CLIP) -> list[tuple[str, str]]:
    """For each stretch that only LTA has: ("real" | "walk" | "gone", reason). Everything around it on the map is the evidence."""
    from . import areas, protected

    def share(lines: np.ndarray, things: list, wide: float = 0.0) -> np.ndarray:
        """Part of each line that lies on any of these shapes."""
        out = np.zeros(len(lines))
        if not things:
            return out
        tree = STRtree(things)
        things = np.array(things, dtype=object)
        l, t = tree.query(lines, predicate="intersects")
        np.add.at(out, l, shapely.length(shapely.intersection(lines[l], things[t])))
        return np.minimum(out / np.maximum(shapely.length(lines), 1e-6), 1)

    from .ground import land_shape
    got = areas.read(("building", "landuse"), lambda t: t.get("building", "no") not in ("no", "roof") or t.get("landuse") in ("construction", "brownfield"), src)
    house = share(shapes, [g for t, g, _ in got if "building" in t])
    site = share(shapes, [g for t, g, _ in got if t.get("landuse") in ("construction", "brownfield")])
    on_land = share(shapes, [land_shape()])
    inside = share(shapes, [protected.areas(src)])
    out = []
    for h, c, l, p in zip(house, site, on_land, inside):
        if p > 0.5:
            out.append(("gone", "inside a protected place, so it is not shown"))
        elif c > 0.3:
            out.append(("gone", "a construction site today"))
        elif h > 0.08:
            out.append(("gone", "a building stands there today"))
        elif l < 0.7:
            out.append(("gone", "drawn over the sea"))
        else:
            out.append(("real", "missing from OpenStreetMap, added from LTA's file"))
    return out


def add_from_lta(con: sqlite3.Connection, gaps: list[tuple[str, np.ndarray]], src: Path = CLIP) -> list[tuple[str, float, str, str, np.ndarray]]:
    """Add the real roads that OpenStreetMap lacks and join them to the roads around them. The doubtful ones are kept as "unconfirmed".
    Returns (name, metres, result, reason, middle) for every stretch."""
    if not gaps:
        return []
    spelling = {normalise(n): n for (n,) in con.execute("SELECT DISTINCT name FROM roads WHERE name IS NOT NULL")}
    shapes = np.array([LineString(p) for _, p in gaps])
    verdicts = why_missing(shapes, src)
    # paths that people walk on: old lanes that are now walking streets
    walks = [LineString(o.points) for o in read_ours(con) if o.what == WALK and len(o.points) > 1]
    tree = STRtree(walks)
    # ends of the new roads snap to a road that is already there
    refs, pts = [], []
    for g, r in con.execute("SELECT geom3d, refs FROM roads WHERE source='osm' AND status='open' AND class NOT LIKE 'motorway%' AND is_tunnel=0 AND is_bridge=0"):
        p = geom.unpack(g).astype(float)
        pts.append(np.column_stack([p[:, 0] + geo.ORIGIN_E, geo.ORIGIN_N - p[:, 2]]))
        refs.append(geom.unpack_ids(r))
    pts, refs = np.concatenate(pts), np.concatenate(refs)
    near = cKDTree(pts)
    new_id = -1
    ends: dict[tuple, int] = {}
    rows, out = [], []
    for (name, p), shape, (result, reason) in zip(gaps, shapes, verdicts):
        plain = name.strip().upper()
        label = None if plain in NO_NAME else spelling.get(normalise(name), capwords(name.strip()))
        if result == "real" and label is None or result == "real" and shape.length < 160:
            around = shape.buffer(5)
            along = sum(around.intersection(walks[k]).length for k in tree.query(around, predicate="intersects"))
            if along > 0.6 * shape.length:
                result, reason = "walk", "a walking street or path today, already on the map"
        out.append((name, float(shape.length), result, reason, np.array(shape.interpolate(0.5, normalized=True).coords[0])))
        if result == "walk":
            continue
        p = p[np.r_[True, np.hypot(*np.diff(p, axis=0).T) > 0.05]].copy()
        if len(p) < 2:
            continue
        ids = []
        for k in range(len(p)):
            key = (round(p[k, 0]), round(p[k, 1]))
            if k in (0, len(p) - 1) and result == "real":
                d, i = near.query(p[k])
                if d < 25:
                    p[k] = pts[i]
                    ids.append(int(refs[i]))
                    continue
                if key in ends:
                    ids.append(ends[key])
                    continue
                ends[key] = new_id
            ids.append(new_id)
            new_id -= 1
        flat = np.column_stack([p[:, 0] - geo.ORIGIN_E, np.zeros(len(p)), geo.ORIGIN_N - p[:, 1]])
        rows.append((label, "service" if plain == "SERVICE ROAD" else "unclassified", round(geom.length(flat), 2), "open" if result == "real" else "unconfirmed", "{}", geom.pack(flat), geom.pack_ids(ids), "lta"))
    con.executemany("INSERT INTO roads (name,class,length_m,status,tags_json,geom3d,refs,source) VALUES (?,?,?,?,?,?,?,?)", rows)
    con.commit()
    return out


def write_missing(res: Result, settled, out: Path) -> None:
    """roads_missing.csv: every stretch of LTA road that OpenStreetMap lacks, what was done, and why."""
    with out.open("w", newline="", encoding="utf-8-sig") as f:
        w = csv.writer(f)
        w.writerow(["road", "metres", "lat", "lon", "result", "reason"])
        words = {"real": "added to the map", "walk": "already on the map", "gone": "left out"}
        for name, size, result, reason, mid in sorted(settled, key=lambda r: (-(r[2] == "gone"), -r[1])):
            lon, lat = geo.to_lonlat(*geo.svy21_to_world(*mid))
            w.writerow([name, round(size, 1), round(lat, 6), round(lon, 6), words[result], reason])
        done = sum(s[1] for s in settled)
        rest = res.metres[MISSING] - done
        if rest > 0:
            w.writerow([f"(short bits under {GAP_M:.0f} m each)", round(rest, 1), "", "", "left out", "the two maps draw the same junction slightly differently"])


def run(con: sqlite3.Connection, raw: Path = RAW, reports: Path = REPORTS, src: Path = CLIP) -> Result:
    res = compare(read_official(raw), read_ours(con))
    settled = add_from_lta(con, res.gaps, src)
    reports.mkdir(exist_ok=True)
    write_missing(res, settled, reports / "roads_missing.csv")
    for result, label in (("real", ADDED), ("walk", WALK)):
        size = min(sum(s[1] for s in settled if s[2] == result), res.metres[MISSING])
        res.metres[label] = res.metres.get(label, 0.0) + size
        res.metres[MISSING] -= size
    res.settled = settled
    return res
