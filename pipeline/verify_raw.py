"""Task 1.3: open every raw file, count what is inside, and report what is missing."""
from __future__ import annotations

import csv
import hashlib
import io
import json
import re
import zipfile
from dataclasses import dataclass, field
from datetime import datetime
from pathlib import Path

import shapefile

from .fetch_open import mark_downloaded
from .manifest import FILES, LTA_LAYERS, RawFile
from .paths import RAW, REPORTS

_FEATURE = re.compile(rb'"type"\s*:\s*"Feature"')


@dataclass
class Check:
    name: str
    what: str
    task: str
    state: str  # ok | missing | broken
    count: int = 0
    size: int = 0
    sha256: str = ""
    note: str = ""


def sha256(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        while chunk := f.read(1 << 20):
            h.update(chunk)
    return h.hexdigest()


def count_geojson(path: Path) -> int:
    """Count features without loading the file: the land use layer is about 190 MB."""
    total, tail = 0, b""
    with path.open("rb") as f:
        while chunk := f.read(1 << 22):
            data = tail + chunk
            ends = [m.end() for m in _FEATURE.finditer(data)]
            total += len(ends)
            keep = max(ends[-1] if ends else 0, len(data) - 64)
            tail = data[keep:]
    return total


def count_osm(path: Path) -> int:
    """Number of road, path and rail lines in the file."""
    import osmium

    ways = osmium.FileProcessor(str(path), osmium.osm.WAY).with_filter(osmium.filter.KeyFilter("highway", "railway"))
    return sum(1 for _ in ways)


def count(f: RawFile, path: Path) -> int:
    if f.kind == "osm":
        return count_osm(path)
    if f.kind == "geojson":
        return count_geojson(path)
    if f.kind == "csv":
        with path.open(newline="", encoding="utf-8-sig") as fh:
            return max(0, sum(1 for _ in csv.reader(fh)) - 1)
    if f.kind == "json":
        return len(json.loads(path.read_text(encoding="utf8")))
    if f.kind == "tif":
        with path.open("rb") as fh:
            if fh.read(4) not in (b"II*\0", b"MM\0*", b"II+\0", b"MM\0+"):
                raise ValueError("this is not a TIFF image")
        return 1
    raise ValueError(f"unknown kind {f.kind}")


def check_file(f: RawFile, raw: Path = RAW) -> Check:
    path = raw / f.path
    c = Check(f.path, f.what, f.task, "missing", note=f.page)
    if not path.exists():
        return c
    c.size = path.stat().st_size
    try:
        c.count = count(f, path)
        c.sha256 = sha256(path)
        c.state = "ok" if c.count else "broken"
        c.note = "" if c.count else "The file opened but is empty"
    except Exception as err:  # a damaged download can fail in many ways
        c.state, c.note = "broken", f"Could not be read: {err}"[:160]
    return c


@dataclass
class LtaLayer:
    id: str
    shp_name: str
    shp: bytes = field(repr=False)
    shx: bytes = field(repr=False)
    dbf: bytes = field(repr=False)

    def reader(self) -> shapefile.Reader:
        return shapefile.Reader(shp=io.BytesIO(self.shp), shx=io.BytesIO(self.shx), dbf=io.BytesIO(self.dbf),
                                encoding="utf8", encodingErrors="replace")


def _walk_zip(data: zipfile.ZipFile, prefix: str):
    """Yield (full name, zip, member) for shapefiles, including ZIPs inside ZIPs."""
    for name in data.namelist():
        low = name.lower()
        if low.endswith(".zip"):
            with zipfile.ZipFile(io.BytesIO(data.read(name))) as inner:
                yield from _walk_zip(inner, f"{prefix}/{name}")
        elif low.endswith(".shp"):
            yield f"{prefix}/{name}", data, name


def lta_layers(wanted: set[str] | None = None, raw: Path = RAW):
    """Yield each wanted LTA layer once. Newer ZIP files win over older ones."""
    done: set[str] = set()
    zips = sorted((raw / "lta").glob("*.zip"), key=lambda p: p.stat().st_mtime, reverse=True)
    for z in zips:
        with zipfile.ZipFile(z) as data:
            for full, holder, member in _walk_zip(data, z.name):
                if "planned map update" in full.lower():
                    continue
                for layer, (pattern, _) in LTA_LAYERS.items():
                    if layer in done or (wanted and layer not in wanted):
                        continue
                    if re.search(pattern, full.replace("_", " "), re.I):
                        names = {n.lower(): n for n in holder.namelist()}
                        stem = member[:-4].lower()
                        parts = [holder.read(names[stem + ext]) for ext in (".shp", ".shx", ".dbf")]
                        done.add(layer)
                        yield LtaLayer(layer, full, *parts)
                        break


def check_lta(raw: Path = RAW) -> list[Check]:
    found: dict[str, Check] = {}
    note = ""
    try:
        for layer in lta_layers(raw=raw):
            n = len(layer.reader())
            found[layer.id] = Check(f"lta: {layer.id}", layer.shp_name.split("/")[-1], LTA_LAYERS[layer.id][1],
                                    "ok" if n else "broken", n, len(layer.shp))
    except (zipfile.BadZipFile, KeyError) as err:
        note = f"A ZIP in data/raw/lta is damaged: {err}"
    return [found.get(k) or Check(f"lta: {k}", k.replace("_", " "), t, "missing", note=note) for k, (_, t) in LTA_LAYERS.items()]


def report(checks: list[Check]) -> str:
    ok = sum(c.state == "ok" for c in checks)
    mark = {"ok": "✅ ready", "missing": "⬜ not downloaded", "broken": "❌ damaged"}
    lines = ["# Raw map data", "", f"Checked {datetime.now():%d %B %Y, %H:%M}. **{ok} of {len(checks)} ready.**", "",
             "| File or layer | What it is | Needed by | State | Items | Size |", "|---|---|---|---|---:|---:|"]
    for c in checks:
        size = f"{c.size / 1e6:.1f} MB" if c.size else ""
        lines.append(f"| `{c.name}` | {c.what} | {c.task} | {mark[c.state]} | {f'{c.count:,}' if c.count else ''} | {size} |")
    bad = [c for c in checks if c.state == "broken"]
    if bad:
        lines += ["", "## Problems", ""] + [f"- `{c.name}`: {c.note}. Delete it and run `GET_MAP_DATA.bat` again." for c in bad]
    sums = [c for c in checks if c.sha256]
    if sums:
        lines += ["", "## Checksums (SHA-256)", ""] + [f"- `{c.name}` {c.sha256}" for c in sums]
    return "\n".join(lines) + "\n"


def run() -> list[Check]:
    checks = [check_file(f) for f in FILES] + check_lta()
    for f, c in zip(FILES, checks):
        if c.state == "ok":
            mark_downloaded(f.source, datetime.fromtimestamp((RAW / f.path).stat().st_mtime).date())
    zips = list((RAW / "lta").glob("*.zip"))
    if zips:
        mark_downloaded("lta", datetime.fromtimestamp(max(z.stat().st_mtime for z in zips)).date())
    REPORTS.mkdir(exist_ok=True)
    (REPORTS / "raw_data.md").write_text(report(checks), encoding="utf8")
    return checks
