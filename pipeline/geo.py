"""Map positions <-> game positions.

SVY21 (EPSG:3414) metres. World origin is Easting 30000, Northing 30000.
x = east, y = height, z = south.
"""
from functools import lru_cache

from pyproj import Transformer

ORIGIN_E = 30000.0
ORIGIN_N = 30000.0


@lru_cache(maxsize=None)
def _forward() -> Transformer:
    return Transformer.from_crs(4326, 3414, always_xy=True)


@lru_cache(maxsize=None)
def _inverse() -> Transformer:
    return Transformer.from_crs(3414, 4326, always_xy=True)


def to_svy21(lon: float, lat: float) -> tuple[float, float]:
    """Longitude, latitude -> Easting, Northing."""
    return _forward().transform(lon, lat)


def svy21_to_world(e: float, n: float) -> tuple[float, float]:
    return e - ORIGIN_E, -(n - ORIGIN_N)


def world_to_svy21(x: float, z: float) -> tuple[float, float]:
    return x + ORIGIN_E, ORIGIN_N - z


def to_world(lon: float, lat: float) -> tuple[float, float]:
    return svy21_to_world(*to_svy21(lon, lat))


def to_lonlat(x: float, z: float) -> tuple[float, float]:
    return _inverse().transform(*world_to_svy21(x, z))
