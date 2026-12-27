"""3D lines stored in the database: a count, then x, y, z as 32-bit floats (about 2 mm precision)."""
from __future__ import annotations

import numpy as np

Line = np.ndarray  # shape (n, 3): x east, y height, z south, in metres


def pack(points) -> bytes:
    a = np.asarray(points, dtype="<f4").reshape(-1, 3)
    return np.array([len(a)], "<u4").tobytes() + a.tobytes()


def unpack(blob: bytes) -> Line:
    n = int(np.frombuffer(blob, "<u4", 1)[0])
    return np.frombuffer(blob, "<f4", n * 3, 4).reshape(n, 3)


def length(points) -> float:
    a = np.asarray(points, dtype=float)
    return float(np.sqrt((np.diff(a, axis=0) ** 2).sum(axis=1)).sum())


def pack_ids(ids) -> bytes:
    return np.asarray(ids, dtype="<i8").tobytes()


def unpack_ids(blob: bytes) -> np.ndarray:
    return np.frombuffer(blob, "<i8")
