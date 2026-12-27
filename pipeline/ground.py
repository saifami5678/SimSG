"""Task 1.19: the real ground.

The satellite heights include roofs and treetops. This step takes those out, ties the hills to known hill heights,
and gives one height every 10 m. Later the ground is fitted to the roads (see `fit`).
"""
from __future__ import annotations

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
from .paths import RAW, WORK

CELL = 10.0
E0, N0, E1, N1 = 0.0, 14000.0, 60000.0, 52000.0  # Pedra Branca, far to the east, is left out
FILE = WORK / "ground.npz"
SEA_BED = -4.0
LOWEST_LAND = 2.0
OFF_GROUND = 1.5  # a road further than this from the ground has walls or a bridge
CANOPY_M = 17.0  # typical height of the forest roof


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


def build(raw: Path = RAW, src: Path = CLIP) -> Ground:
    cell = 20.0
    top = surface(cell, raw)
    land_poly = land_shape(raw / tiles.BOUNDARY.name)
    land = raster([land_poly], cell).astype(bool)
    woods = [g for _, g, _ in areas.read(("natural", "landuse"), lambda t: t.get("natural") == "wood" or t.get("landuse") == "forest", src)]
    houses = [g for _, g, _ in areas.read(("building",), lambda t: t["building"] != "no", src)]
    forest = nd.gaussian_filter(raster(woods, cell).astype("f4"), 1.5)
    built = nd.gaussian_filter(raster(houses, cell / 2)[::2, ::2].astype("f4"), 0.8) if houses else np.zeros_like(top)

    # 1. Forget the places where we would measure a roof, and fill them from the nearest open ground.
    open_ground = (built < 0.12) & land
    _, near = nd.distance_transform_edt(~open_ground, return_indices=True)
    z = top[tuple(near)]
    # 2. Forest: take the height of the leaves off.
    z = z - CANOPY_M * np.clip(forest * 1.2 - 0.1, 0, 1)
    # 3. Small bumps that are left are trees and small roofs: keep the low part of each neighbourhood, but follow the slope of the land.
    trend = nd.gaussian_filter(nd.percentile_filter(z, 25, size=9), 8)
    rest = z - trend
    low = nd.percentile_filter(rest, 22, size=7)
    calm = np.clip(forest * 1.5, 0, 1)
    z = trend + nd.gaussian_filter(low * (1 - 0.6 * calm) + nd.gaussian_filter(rest, 1) * 0.6 * calm, 1.6)
    # 4. Tie the hills to their known heights.
    rows, cols = z.shape
    fix, weight = np.zeros_like(z), np.full_like(z, 0.15)
    r = 14
    yy, xx = np.mgrid[-r:r + 1, -r:r + 1]
    bell = np.exp(-(xx ** 2 + yy ** 2) / (2 * 6.0 ** 2)).astype("f4")
    sharp = np.exp(-(xx ** 2 + yy ** 2) / (2 * 3.0 ** 2)).astype("f4")
    for e, n, height in peaks(src):
        i, j = round((n - N0) / cell), round((e - E0) / cell)
        if not (r + 4 <= i < rows - r - 4 and r + 4 <= j < cols - r - 4 and land[i, j]):
            continue
        part = z[i - 4:i + 5, j - 4:j + 5]
        a, b = np.unravel_index(part.argmax(), part.shape)
        miss = float(height - part.max())
        if abs(miss) > 45:
            continue  # the listed height or place is wrong
        i, j = i + a - 4, j + b - 4
        w = (bell if abs(miss) < 15 else sharp)
        fix[i - r:i + r + 1, j - r:j + r + 1] += miss * w * w
        weight[i - r:i + r + 1, j - r:j + r + 1] += w * w
    z = z + nd.gaussian_filter(fix / np.maximum(weight, 0.6), 1)
    # 5. From 20 m to 10 m.
    want = grid(CELL)
    ee = np.linspace(0, z.shape[1] - 1, want[1])
    nn = np.linspace(0, z.shape[0] - 1, want[0])
    z10 = nd.map_coordinates(z, np.meshgrid(nn, ee, indexing="ij"), order=1).astype("f4")
    land10 = raster([land_poly], CELL).astype(bool)
    # 6. The coast.
    inland = nd.distance_transform_edt(land10) * CELL
    z10 = np.where(land10, np.maximum(z10, np.minimum(LOWEST_LAND, 0.6 + inland * 0.05)), SEA_BED)
    offshore = nd.distance_transform_edt(~land10) * CELL
    z10 = np.where(land10, z10, np.maximum(SEA_BED, -0.6 - offshore * 0.08))
    return Ground(z10.astype("f4"), land10)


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


def highest(g: Ground) -> tuple[float, float, float]:
    i, j = np.unravel_index(g.z.argmax(), g.z.shape)
    return float(g.z[i, j]), E0 + j * CELL, N0 + i * CELL
