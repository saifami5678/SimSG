"""The tile file format, and the packs that hold 100 tiles each.

A tile is: uint32 header length, a JSON header, then raw arrays. The header lists every array as
[name, type, first byte, count, step]. step > 0 means the numbers are stored as differences from the value `step` places earlier.
Lengths are in units of 2 cm from the south-west corner of the tile: x east, z north (the game turns it to -z), y up from sea level.
Tiles are compressed with gzip. A pack is a small script that hands its tiles to the game, so the map also opens
with a double click, without a web server.
"""
from __future__ import annotations

import base64
import gzip
import json
import struct
from pathlib import Path

import numpy as np

UNIT = 0.02
PACK_TILES = 10  # a pack is 10 x 10 tiles


class Writer:
    def __init__(self):
        self.arrays: list[tuple[str, np.ndarray, int]] = []
        self.meta: dict = {}

    def add(self, name: str, values, kind: str, step: int = 0) -> None:
        a = np.asarray(values)
        if a.size == 0:
            return
        if a.dtype.kind == "f":
            a = np.rint(a)
        info = np.iinfo(np.dtype(kind))
        a = np.clip(a, info.min, info.max).astype(np.int64).ravel()
        if step:
            b = a.copy()
            b[step:] -= a[:-step]
            a = b & (2 ** (8 * np.dtype(kind).itemsize) - 1)  # wraps round, and unwraps the same way
            a = a.astype("<u" + kind[-1]).view("<" + kind if kind[-1] != "1" else kind)
        self.arrays.append((name, a.astype("<" + kind if kind[-1] != "1" else kind), step))

    def to_bytes(self) -> bytes:
        body, table = bytearray(), []
        for name, a, step in self.arrays:
            while len(body) % 4:
                body.append(0)
            table.append([name, a.dtype.kind + str(a.dtype.itemsize), len(body), int(a.size), step])
            body += a.tobytes()
        head = json.dumps({**self.meta, "arrays": table}, ensure_ascii=False, separators=(",", ":")).encode("utf8")
        head += b" " * (-(len(head) + 4) % 4)
        return struct.pack("<I", len(head)) + head + bytes(body)


def read(data: bytes) -> tuple[dict, dict[str, np.ndarray]]:
    n = struct.unpack_from("<I", data)[0]
    head = json.loads(data[4:4 + n])
    out = {}
    for name, kind, start, count, step in head.pop("arrays"):
        a = np.frombuffer(data, "<" + kind if kind[-1] != "1" else kind, count, 4 + n + start)
        if step:
            b = a.astype(np.int64).copy()
            for s in range(step):
                b[s::step] = np.cumsum(b[s::step])
            a = b.astype("<" + kind if kind[-1] != "1" else kind)  # wraps back
        out[name] = a
    return head, out


def pack_of(tile: tuple[int, int]) -> tuple[int, int]:
    return tile[0] // PACK_TILES, tile[1] // PACK_TILES


def write_pack(path: Path, tiles: dict[str, bytes]) -> int:
    """Returns the size of the pack in bytes."""
    items = ",\n".join(f'"{k}":"{base64.b64encode(gzip.compress(v, 9, mtime=0)).decode()}"' for k, v in sorted(tiles.items()))
    text = f'sgPack("{path.stem}",{{\n{items}\n}});\n'
    path.write_text(text, encoding="ascii")
    return len(text)


def read_pack(path: Path) -> dict[str, bytes]:
    text = path.read_text(encoding="ascii")
    body = json.loads(text[text.index("{"):text.rindex("}") + 1])
    return {k: gzip.decompress(base64.b64decode(v)) for k, v in body.items()}
