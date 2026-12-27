"""Task 1.19: the real ground.

The satellite heights include treetops and some roofs. This step takes those out, gives every listed hill its known height,
and keeps one height every 10 m. Later the ground is fitted to the roads (see `fit`).
"""
from __future__ import annotations

import csv
import json
from dataclasses import dataclass
from pathlib import Path

import numpy as np
import osmium
import shapely
from numba import njit
from scipy import ndimage as nd
from shapely.geometry import shape
from shapely.ops import unary_union

from . import areas, geo, tiles
from .osm_clip import CLIP
from .paths import RAW, ROOT, WORK

CELL = 10.0
E0, N0, E1, N1 = 0.0, 14000.0, 60000.0, 52000.0  # Pedra Branca, far to the east, is left out
FILE = WORK / "ground.npz"
SEA_BED = -4.0
LOWEST_LAND = 2.0
OFF_GROUND = 1.5  # a road further than this from the ground has walls or a bridge
HILLS = ROOT / "data" / "hills.csv"
HIGHEST_M = 163.63  # Bukit Timah: nothing on the island is higher
USUAL_CANOPY_M = 9.0  # what a forest adds to the height that the satellite sees


@dataclass
class Ground:
    """Heights in metres at the corners of a 10 m grid. Row 0 is the south edge."""

    z: np.ndarray
    land: np.ndarray  # True on land

    def at(self, e, n) -> np.ndarray:
        return sample(self.z, np.asarray(e, float), np.asarray(n, float))

    def save(self, path: Path = FILE) -> None:
        np.savez_compressed(path, z=np.rint(self.z * 100).astype("<i2" if np.abs(self.z).max() < 327 else "<i4"), land=np.packbits(self.land), shape=self.land.shape)

    @staticmethod
    def load(path: Path = FILE) -> "Ground":
        d = np.load(path)
        s = tuple(d["shape"])
        return Ground(d["z"].astype("f4") / 100, np.unpackbits(d["land"])[: s[0] * s[1]].reshape(s).astype(bool))


def sample(z: np.ndarray, e: np.ndarray, n: np.ndarray, cell: float = CELL) -> np.ndarray:
    c = np.clip((e - E0) / cell, 0, z.shape[1] - 1.001)
    r = np.clip((n - N0) / cell, 0, z.shape[0] - 1.001)
    i, j = r.astype(int), c.astype(int)
    u, v = r - i, c - j
    return (z[i, j] * (1 - u) * (1 - v) + z[i + 1, j] * u * (1 - v) + z[i, j + 1] * (1 - u) * v + z[i + 1, j + 1] * u * v)


def grid(cell: float = CELL) -> tuple[int, int]:
    return round((N1 - N0) / cell) + 1, round((E1 - E0) / cell) + 1


def raster(shapes, cell: float = CELL, values=None, touched: bool = False, dtype="u1") -> np.ndarray:
    """Paint shapes on the grid. Row 0 is south."""
    from rasterio.features import rasterize
    from rasterio.transform import Affine

    rows, cols = grid(cell)
    shapes = [s for s in shapes]
    values = [1] * len(shapes) if values is None else values
    if not shapes:
        return np.zeros((rows, cols), dtype)
    t = Affine(cell, 0, E0 - cell / 2, 0, cell, N0 - cell / 2)
    return rasterize(zip(shapes, values), out_shape=(rows, cols), transform=t, all_touched=touched, dtype=dtype, fill=0)


def land_shape(boundary: Path = tiles.BOUNDARY):
    data = json.loads(boundary.read_text(encoding="utf8"))
    land = unary_union([shapely.make_valid(shape(f["geometry"])) for f in data["features"]])
    return areas.to_metres(land).buffer(2).buffer(-2)


def peaks(src: Path = CLIP) -> list[tuple[float, float, float]]:
    out = []
    for o in osmium.FileProcessor(str(src), osmium.osm.NODE).with_filter(osmium.filter.KeyFilter("natural")):
        if o.tags.get("natural") not in ("peak", "hill"):
            continue
        try:
            out.append((*geo.to_svy21(o.location.lon, o.location.lat), float(o.tags.get("ele", "").replace("m", "").strip())))
        except ValueError:
            continue
    for r in csv.DictReader(HILLS.open(encoding="utf-8")) if HILLS.exists() else ():  # summits that the map does not have
        out.append((*geo.to_svy21(float(r["lon"]), float(r["lat"])), float(r["height_m"])))
    return out


def surface(cell: float, raw: Path = RAW) -> np.ndarray:
    """The satellite heights on our grid, roofs and trees included."""
    import rasterio
    from rasterio.merge import merge

    files = [rasterio.open(p) for p in sorted((raw / "dem").glob("*.tif"))]
    if not files:
        raise FileNotFoundError("The ground height files are missing. Run GET_MAP_DATA.bat first (task 1.3).")
    (w, s), (e, n) = geo._inverse().transform(E0 - 500, N0 - 500), geo._inverse().transform(E1 + 500, N1 + 500)
    data, t = merge(files, bounds=(w, s, e, n))
    rows, cols = grid(cell)
    ee, nn = np.meshgrid(E0 + np.arange(cols) * cell, N0 + np.arange(rows) * cell)
    lon, lat = geo._inverse().transform(ee.ravel(), nn.ravel())
    at = np.array([(np.asarray(lat) - t.f) / t.e - 0.5, (np.asarray(lon) - t.c) / t.a - 0.5])
    return nd.map_coordinates(data[0], at, order=1, mode="nearest").reshape(rows, cols).astype("f4")


def known_hills(top: np.ndarray, land: np.ndarray, src: Path = CLIP) -> np.ndarray:
    """(Easting, Northing, height) of the summits with a listed height that can be right: the satellite sees them, with some trees on top."""
    out = []
    for e, n, h in peaks(src):
        i, j = round((n - N0) / CELL), round((e - E0) / CELL)
        if not (40 <= i < top.shape[0] - 40 and 40 <= j < top.shape[1] - 40 and land[i, j]):
            continue
        if -12 < top[i - 10:i + 11, j - 10:j + 11].max() - h < 32:
            out.append((e, n, h))
    return np.array(out, float).reshape(-1, 3)


def summit(z: np.ndarray, e: float, n: float, r: int = 9) -> tuple[float, int, int]:
    """The highest point within 90 m: height, row, column. Hill names on a map are rarely on the very top."""
    i, j = round((n - N0) / CELL), round((e - E0) / CELL)
    y, x = np.mgrid[-r:r + 1, -r:r + 1]
    w = z[i - r:i + r + 1, j - r:j + r + 1] - 1e3 * (np.hypot(y, x) > r)
    a = np.unravel_index(w.argmax(), w.shape)
    return float(w.max()), int(i + a[0] - r), int(j + a[1] - r)


def spread(points: np.ndarray, values: np.ndarray, shape: tuple[int, int], scale: float, loose: float, usual: float = 0.0, step: int = 10) -> np.ndarray:
    """A smooth field that goes through the values at the points and returns to `usual` further than `scale` metres away."""
    d = np.hypot(*(points[:, None, :2] - points[None, :, :2]).transpose(2, 0, 1))
    a = np.linalg.solve(np.exp(-d / scale) + loose * np.eye(len(points)), values - usual)
    r, c = np.arange(0, shape[0] + step, step), np.arange(0, shape[1] + step, step)
    ee, nn = np.meshgrid(E0 + c * CELL, N0 + r * CELL)
    f = np.zeros(ee.shape)
    for (e, n), q in zip(points[:, :2], a):
        f += q * np.exp(-np.hypot(ee - e, nn - n) / scale)
    at = np.meshgrid(np.arange(shape[0]) / step, np.arange(shape[1]) / step, indexing="ij")
    return (nd.map_coordinates(f, at, order=1) + usual).astype("f4")


@dataclass
class Sight:
    """What the satellite saw, and what stood there."""

    top: np.ndarray
    land: np.ndarray
    wood: np.ndarray
    clear: np.ndarray  # grass, runways, car parks: here it saw the ground
    built: np.ndarray

    @staticmethod
    def read(raw: Path = RAW, src: Path = CLIP) -> "Sight":
        found = areas.read(("natural", "landuse", "leisure", "aeroway", "amenity"), lambda t: True, src)
        paint = lambda ok: raster([g for t, g, _ in found if ok(t)]).astype(bool)
        houses = [g for _, g, _ in areas.read(("building",), lambda t: t["building"] != "no", src)]
        return Sight(
            top=surface(CELL, raw),
            land=raster([land_shape(raw / tiles.BOUNDARY.name)]).astype(bool),
            wood=paint(lambda t: t.get("natural") == "wood" or t.get("landuse") == "forest"),
            clear=paint(lambda t: t.get("landuse") in ("grass", "recreation_ground", "meadow", "farmland", "brownfield", "construction", "railway") or t.get("natural") in ("grassland", "sand", "beach")
                        or t.get("leisure") in ("golf_course", "pitch", "track") or t.get("aeroway") in ("runway", "taxiway", "apron", "aerodrome") or t.get("amenity") == "parking"),
            built=nd.uniform_filter(raster(houses, CELL / 2).astype("f4"), 2)[::2, ::2] if houses else np.zeros(grid(), "f4"))


def bare(s: Sight, hills: np.ndarray) -> np.ndarray:
    """The ground without trees and roofs, at its known height on every listed summit.

    1. Forest: the height that the leaves add is measured at the summits in the forest, where the ground is known. Around Bukit Timah it is about 15 m, in the west only a few.
    2. The rest is found from coarse to fine. What sticks out above the ground counts for little, what lies low counts in full. In forest the fine shape of ridges and valleys is kept,
       between houses it stops at about 60 m, because the satellite cannot tell a small hill from a big roof there.
    3. Every listed summit gets its listed height, and its surroundings move along.
    """
    wood = np.clip(nd.gaussian_filter(s.wood.astype("f4"), 2.0) * 1.25 - 0.12, 0, 1)
    leaves = np.full(s.top.shape, USUAL_CANOPY_M, "f4")
    row = lambda e, n: (round((n - N0) / CELL), round((e - E0) / CELL))
    inside = np.array([wood[row(e, n)] > 0.8 for e, n, _ in hills], bool)
    if inside.sum() >= 3:
        soft = nd.gaussian_filter(s.top.astype("f4"), 1.4)
        add = np.array([summit(soft, e, n)[0] - h for e, n, h in hills[inside]])
        leaves = np.clip(spread(hills[inside], add, s.top.shape, 2500.0, 0.6, float(np.median(add))), 2, 22)
    seen = s.top - leaves * wood
    # land below the sea: the pits of building sites on the day the satellite passed, and faults in its data. Pits in the forest are old quarries, and stay
    pit = s.land & (s.top < -1) & (nd.uniform_filter(s.wood.astype("f4"), 41) < 0.2)
    rim = nd.grey_closing(s.top, size=(15, 15)) - s.top > 6
    pit = nd.binary_dilation(nd.binary_propagation(nd.binary_dilation(pit, iterations=2), mask=rim | nd.binary_dilation(pit, iterations=2)), iterations=1)
    trust = np.where(wood > 0.5, 0.8, np.where(s.clear, 1.0, 0.6)).astype("f4") * np.clip(1 - nd.uniform_filter(s.built.astype("f4"), 3) * 2.2, 0, 1) * (s.land & ~pit) + 1e-6
    above = np.maximum(0.5 * wood + 0.05 * (1 - wood), 0.05).astype("f4")
    z = None
    for size, open_, forest in ((16, 1, 1), (9, 1, 1), (6, 0.8, 1), (3, 0, 1), (1.5, 0, 0.8)):
        smooth = lambda a: nd.gaussian_filter(a, size, truncate=3)
        follow = forest * wood + open_ * (1 - wood)
        if z is None:
            z = smooth(seen * trust) / smooth(trust)
        for _ in range(4):
            miss = seen - z
            w = trust * np.where(miss > 0, above, 1.0)
            z = z + follow * smooth(w * miss) / (smooth(w) + 0.02)
    z = nd.gaussian_filter(z, 0.8)
    if len(hills):
        top = [summit(z, e, n) for e, n, _ in hills]
        spot = np.array([(E0 + j * CELL, N0 + i * CELL) for _, i, j in top])
        z = z + spread(spot, hills[:, 2] - np.array([t[0] for t in top]), z.shape, 260.0, 0.02)
        for _ in range(2):
            z = z + spread(spot, hills[:, 2] - np.array([summit(z, e, n)[0] for e, n, _ in hills]), z.shape, 160.0, 0.02, step=2)
    return np.minimum(z, HIGHEST_M)


def build(raw: Path = RAW, src: Path = CLIP) -> Ground:
    s = Sight.read(raw, src)
    z = bare(s, known_hills(s.top, s.land, src))
    # the coast
    inland = nd.distance_transform_edt(s.land) * CELL
    offshore = nd.distance_transform_edt(~s.land) * CELL
    z = np.where(s.land, np.maximum(z, np.minimum(LOWEST_LAND, 0.6 + inland * 0.05)), np.maximum(SEA_BED, -0.6 - offshore * 0.08))
    return Ground(z.astype("f4"), s.land)


def hide_hills(raw: Path = RAW, src: Path = CLIP, folds: int = 6) -> dict:
    """How good is a hill whose height nobody has listed? Each listed hill is left out once and found again."""
    s = Sight.read(raw, src)
    hills = known_hills(s.top, s.land, src)
    turn = np.random.default_rng(3).permutation(len(hills)) % folds
    miss = np.zeros(len(hills))
    for f in range(folds):
        z = bare(s, hills[turn != f])
        for k in np.flatnonzero(turn == f):
            miss[k] = summit(z, *hills[k, :2])[0] - hills[k, 2]
    return {"hills": len(hills), "middle": round(float(np.median(np.abs(miss))), 1), "mean": round(float(np.abs(miss).mean()), 1), "nine of ten within": round(float(np.percentile(np.abs(miss), 90)), 1)}


@njit(cache=True)
def _press(num, den, near, e, n, y, half, reach):
    rows, cols = num.shape
    for k in range(len(e)):
        r = half[k] + reach
        c, w = (e[k] - E0) / CELL, (n[k] - N0) / CELL
        m = r / CELL
        for i in range(max(0, int(w - m)), min(rows, int(w + m) + 2)):
            for j in range(max(0, int(c - m)), min(cols, int(c + m) + 2)):
                d = np.hypot((j - c) * CELL, (i - w) * CELL) - half[k]
                if d > reach:
                    continue
                if d < 0:
                    d = 0.0
                q = 1.0 / (d + 0.6) ** 3
                num[i, j] += q * y[k]
                den[i, j] += q
                if d < near[i, j]:
                    near[i, j] = d


def fit(g: Ground, lines: list[tuple[np.ndarray, float]], reach: float = 15.0, below: float = 0.15) -> Ground:
    """Press the ground onto roads that lie on it. `lines` = (Easting, Northing, height) and half the width.
    Parts that ride high above the ground or lie in a cutting are left alone: they get walls instead."""
    pts, half = [], []
    for p, h in lines:
        size = np.r_[0, np.cumsum(np.hypot(*np.diff(p[:, :2], axis=0).T))]
        d = np.linspace(0, size[-1], max(2, int(size[-1] / 4) + 1))
        pts.append(np.column_stack([np.interp(d, size, p[:, c]) for c in range(3)]))
        half.append(np.full(len(d), h))
    q, half = np.concatenate(pts), np.concatenate(half)
    keep = np.abs(q[:, 2] - np.maximum(g.at(q[:, 0], q[:, 1]), LOWEST_LAND)) < OFF_GROUND
    q, half = q[keep], half[keep]
    num, den, near = np.zeros(g.z.shape), np.zeros(g.z.shape), np.full(g.z.shape, 1e9)
    _press(num, den, near, q[:, 0], q[:, 1], q[:, 2], half, reach)
    t = np.clip(1 - (near - 7) / (reach - 7), 0, 1)
    t = t * t * (3 - 2 * t)
    z = np.where(den > 0, t * (num / np.maximum(den, 1e-12) - below) + (1 - t) * g.z, g.z)
    return Ground(z.astype("f4"), g.land | (near < 5))


def follow(g: Ground, roads: np.ndarray, built: np.ndarray, hills: np.ndarray, near: float = 60.0) -> Ground:
    """What the roads say about the ground. A street on the ground cannot be steeper than a street may be: where the satellite's ground is, the satellite is wrong, not the street.

    `roads`: (Easting, Northing, height) of points of roads that lie on the ground. `built`: places of bridges, ramps and tunnels, where a road leaves the ground on purpose."""
    from scipy.spatial import cKDTree

    if not len(roads):
        return g
    q = roads
    if len(built):
        q = q[cKDTree(built[:, :2]).query(q[:, :2], distance_upper_bound=near)[0] > near]
    q = q[g.at(q[:, 0], q[:, 1]) > LOWEST_LAND]
    miss, count = np.zeros(g.z.shape), np.zeros(g.z.shape)
    i, j = np.rint((q[:, 1] - N0) / CELL).astype(int), np.rint((q[:, 0] - E0) / CELL).astype(int)
    np.add.at(miss, (i, j), q[:, 2] - g.at(q[:, 0], q[:, 1]))
    np.add.at(count, (i, j), 1.0)
    miss, w = np.where(count > 0, miss / np.maximum(count, 1), 0), (count > 0).astype(float)
    off = np.zeros(g.z.shape)
    for size in (5.0, 2.5):  # first the hillside as a whole, then the bench that the street lies on
        off += nd.gaussian_filter((miss - off) * w, size, truncate=3) / (nd.gaussian_filter(w, size, truncate=3) + 0.02)
    # listed summits keep their height
    keep = np.ones(g.z.shape)
    for e, n, _ in hills:
        _, a, b = summit(g.z, e, n)
        y, x = np.mgrid[max(0, a - 12):a + 13, max(0, b - 12):b + 13]
        part = keep[max(0, a - 12):a + 13, max(0, b - 12):b + 13]
        part[:] = np.minimum(part, 1 - np.exp(-(((y - a)[:part.shape[0], :part.shape[1]]) ** 2 + ((x - b)[:part.shape[0], :part.shape[1]]) ** 2) / (2 * 3.5**2)))
    z = np.where(g.land, np.maximum(g.z + off * keep, np.minimum(g.z, LOWEST_LAND)), g.z)
    return Ground(np.minimum(z, np.maximum(g.z, HIGHEST_M)).astype("f4"), g.land)


def highest(g: Ground) -> tuple[float, float, float]:
    i, j = np.unravel_index(g.z.argmax(), g.z.shape)
    return float(g.z[i, j]), E0 + j * CELL, N0 + i * CELL
