"""The 500 m tile grid, and cutting map features along it."""
from __future__ import annotations

import json
import math
from dataclasses import dataclass
from pathlib import Path
from typing import Iterable, Sequence

from shapely.geometry import box, shape
from shapely.ops import transform, unary_union
from shapely.prepared import prep

from . import geo
from .paths import RAW

TILE_M = 500.0
BLOCK_M = 5000.0
EDGE_M = 1000.0  # how far the island area reaches past the coast
PILOT_X = range(58, 62)
PILOT_Y = range(73, 77)
BOUNDARY = RAW / "ura_boundary.geojson"

Tile = tuple[int, int]


def tile_of(e: float, n: float, size: float = TILE_M) -> Tile:
    return math.floor(e / size), math.floor(n / size)


def block_of(tile: Tile) -> Tile:
    k = int(BLOCK_M // TILE_M)
    return tile[0] // k, tile[1] // k


def key(tile: Tile) -> str:
    return f"{tile[0]}_{tile[1]}"


def parse_key(text: str) -> Tile:
    a, b = text.split("_")
    return int(a), int(b)


def bounds(tile: Tile) -> tuple[float, float, float, float]:
    """Easting and Northing limits: e0, n0, e1, n1."""
    return (tile[0] * TILE_M, tile[1] * TILE_M, (tile[0] + 1) * TILE_M, (tile[1] + 1) * TILE_M)


def pilot_tiles() -> list[Tile]:
    return [(x, y) for y in PILOT_Y for x in PILOT_X]


def tiles_touching(geom) -> list[Tile]:
    """Every tile that a shape (in SVY21 metres) touches."""
    if geom.is_empty:
        return []
    e0, n0, e1, n1 = geom.bounds
    x0, y0 = tile_of(e0, n0)
    x1, y1 = tile_of(e1, n1)
    fast = prep(geom)
    return [(x, y) for y in range(y0, y1 + 1) for x in range(x0, x1 + 1) if fast.intersects(box(*bounds((x, y))))]


def island_tiles(boundary: Path = BOUNDARY) -> list[Tile]:
    """Tiles covering all of Singapore's land plus a 1 km edge."""
    if not boundary.exists():
        raise FileNotFoundError(
            f"The Singapore boundary is missing: {boundary}. Run GET_MAP_DATA.bat first (task 1.3)."
        )
    data = json.loads(boundary.read_text(encoding="utf8"))
    land = unary_union([shape(f["geometry"]).buffer(0) for f in data["features"]])
    metres = transform(lambda x, y, z=None: geo.to_svy21(x, y), land)
    return tiles_touching(metres.buffer(EDGE_M, quad_segs=4))


def tiles_for(area: str) -> list[Tile]:
    if area == "pilot":
        return pilot_tiles()
    if area == "island":
        return island_tiles()
    raise ValueError(f"Unknown area '{area}'. Use 'pilot' or 'island'.")


@dataclass(frozen=True)
class Piece:
    """Part of a line inside one tile. `id` stays the same in every tile."""

    tile: Tile
    id: str
    seq: int
    coords: tuple[tuple[float, ...], ...]


def _grid_crossings(a: float, b: float, size: float) -> Iterable[tuple[float, float]]:
    """(position along the segment, exact grid value) for each grid line crossed."""
    if a == b:
        return
    lo, hi = min(a, b), max(a, b)
    k = math.floor(lo / size) + 1
    while k * size < hi:
        g = k * size
        yield (g - a) / (b - a), g
        k += 1


def cut_line(line_id: str, coords: Sequence[Sequence[float]], size: float = TILE_M) -> list[Piece]:
    """Cut a line at the edges of a grid (500 m tiles, unless another size is given).

    Neighbouring pieces share exactly the same edge point, so nothing can gap.
    Extra values per point (such as height) are interpolated.
    """
    pieces: list[Piece] = []
    current: list[tuple[float, ...]] = []
    current_tile: Tile | None = None

    def close() -> None:
        if current_tile is not None and len(current) > 1:
            pieces.append(Piece(current_tile, line_id, len(pieces), tuple(current)))

    for p, q in zip(coords, coords[1:]):
        p, q = tuple(map(float, p)), tuple(map(float, q))
        if p == q:
            continue
        cuts: dict[float, dict[int, float]] = {}
        for axis in (0, 1):
            for t, g in _grid_crossings(p[axis], q[axis], size):
                cuts.setdefault(t, {})[axis] = g
        points = [p]
        for t in sorted(cuts):
            if 0.0 < t < 1.0:
                pt = [a + (b - a) * t for a, b in zip(p, q)]
                for axis, g in cuts[t].items():
                    pt[axis] = g  # land exactly on the grid line
                points.append(tuple(pt))
        points.append(q)
        for a, b in zip(points, points[1:]):
            if a == b:
                continue
            tile = tile_of((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, size)
            if tile != current_tile:
                close()
                current = [a]
                current_tile = tile
            current.append(b)
    close()
    return pieces
