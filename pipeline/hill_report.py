"""Write reports/hills.md: how good the ground is. Run it after `python -m pipeline world`."""
from __future__ import annotations

import csv
from pathlib import Path

import numpy as np
import osmium
import shapely

from . import geo, ground, protected
from .osm_clip import CLIP
from .paths import REPORTS, WORK


def named(src: Path = CLIP) -> list[tuple[str, float, float, float]]:
    """(name, Easting, Northing, listed height) of the hills with a name and a height."""
    out = []
    for o in osmium.FileProcessor(str(src), osmium.osm.NODE).with_filter(osmium.filter.KeyFilter("natural")):
        t = o.tags
        name = t.get("name:en") or t.get("name")
        try:
            h = float(t.get("ele", "").replace("m", "").strip())
        except ValueError:
            continue
        if name and t.get("natural") in ("peak", "hill"):
            out.append((name, *geo.to_svy21(o.location.lon, o.location.lat), h))
    for r in csv.DictReader(ground.HILLS.open(encoding="utf-8")):
        out.append((r["name"], *geo.to_svy21(float(r["lon"]), float(r["lat"])), float(r["height_m"])))
    return out


def write(hidden: dict | None = None) -> Path:
    fit = ground.Ground.load(WORK / "fit.npz")
    hills = ground.known_hills(ground.surface(ground.CELL), fit.land)
    used = {(round(e), round(n)) for e, n, _ in hills}
    rows, left, hide = [], [], protected.areas()
    for name, e, n, h in sorted(named(), key=lambda x: -x[3]):
        inside = 200 < e - ground.E0 < 59000 and 400 < n - ground.N0 < 37000
        if not inside or not fit.land[int((n - ground.N0) / ground.CELL), int((e - ground.E0) / ground.CELL)]:
            continue
        if shapely.intersects(hide, shapely.Point(e, n)):
            continue  # like everything else inside a protected place, it is not named
        (rows if (round(e), round(n)) in used else left).append((name, h, ground.summit(fit.z, e, n)[0]))
    miss = np.array([ground.summit(fit.z, e, n)[0] - h for e, n, h in hills])
    hidden = hidden or ground.hide_hills()
    out = [
        "# Hills: how good the ground is", "",
        f"**{len(hills)} hills have a listed height. In the game they are {np.abs(miss).mean():.1f} m off on average, after the roads are pressed into the ground.** Most of the listed heights come from OpenStreetMap.", "",
        f"**Hills that nobody has listed are about {hidden['mean']:.0f} m off on average.** This was tested by hiding each listed hill and finding it again: half of them came back within {hidden['middle']:.0f} m, and nine of ten within {hidden['nine of ten within']:.0f} m. The method used before 28 December was 14 m off in the same test. It also rounded off the ridges and lost the quarries.", "",
        "## The hills with a name", "", "Hills inside protected places are left out of this table.", "", "| Hill | Listed height | In the game |", "|---|---:|---:|", *[f"| {a} | {b:.0f} m | {c:.0f} m |" for a, b, c in rows], "",
        *(["Not used, because the satellite sees another height there: " + ", ".join(f"{a} ({b:.0f} m)" for a, b, _ in left) + ".", ""] if left else []),
        "## How it is made", "",
        "1. The European satellite height set (one point every 30 m) sees treetops in forests and some roofs in town.",
        "2. The height of the trees is measured where the real ground is known: on the listed hills in the forest. It is about 15 m around Bukit Timah and only a few metres in the west.",
        "3. In forests the fine shape of ridges, valleys and old quarries is kept. Between buildings the ground is smoother, because the satellite cannot tell a small hill from a big roof there.",
        "4. Every listed hill gets its listed height, and nothing is higher than Bukit Timah, 163.63 m.", "",
        "## What would make it better", "",
        "The Singapore Land Authority publishes contour lines of the whole island on data.gov.sg (\"National Map Line\"). They would replace the guess on every slope. The build could not download that file, because its workspace has no access to data.gov.sg.", "",
    ]
    path = REPORTS / "hills.md"
    path.write_text("\n".join(out), encoding="utf8")
    return path


if __name__ == "__main__":
    print(write())
