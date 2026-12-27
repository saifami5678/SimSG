"""Write reports/buildings.md: where every building's height and shape comes from, and how good the filled-in ones are.

The test hides the storeys of buildings that are known, fills them in with the same method as the unknown ones, and compares."""
from __future__ import annotations

import sqlite3
from collections import defaultdict

import numpy as np
import shapely

from . import buildings, db
from .paths import REPORTS

EXACT = {"HDB storeys": "Exact number of storeys, from HDB's own list", "OpenStreetMap height": "A height in metres that a mapper wrote down", "OpenStreetMap storeys": "A number of storeys that a mapper counted"}
KINDS = {"condo": "Private flats", "landed": "Houses", "shophouse": "Shophouses", "office": "Offices", "mall": "Malls", "factory": "Factories", "school": "Schools", "public": "Public buildings", "hotel": "Hotels", "carpark": "Car parks", "worship": "Places of worship"}


def test(con: sqlite3.Connection, share: int = 5) -> dict[str, tuple[int, float, float, float]]:
    """For each kind: (buildings tested, exact, at most one storey off, middle error in %). A fifth of the known buildings is hidden at a time."""
    rows = con.execute("SELECT geom, style, storeys, height_m, height_source, COALESCE(low_m,0) FROM buildings").fetchall()
    g = shapely.from_wkb(np.array([r[0] for r in rows], dtype=object))
    e, n = shapely.get_x(shapely.centroid(g)), shapely.get_y(shapely.centroid(g))
    known = np.array([r[4] == "OpenStreetMap storeys" and bool(r[2]) and r[1] in KINDS and r[5] == 0 for r in rows])
    dice = np.random.default_rng(1).integers(0, share, len(rows))
    got = defaultdict(list)
    for turn in range(share):
        copy = []
        for k, r in enumerate(rows):
            hide = known[k] and dice[k] == turn
            copy.append({"t": {}, "g": g[k], "style": r[1], "h": 5.0 if hide else r[3], "floors": 1 if hide else r[2], "from": "usual height for this kind" if hide else r[4], "low": r[5], "e": e[k], "n": n[k], "roof": ("flat", None, None, False),
                         "wall_rgb": None, "roof_rgb": None, "source": "osm", "block": None, "road": None, "year": None})
        buildings.ask_neighbours(copy)
        for k in np.flatnonzero(known & (dice == turn)):
            if copy[k]["from"] == buildings.NEAR:
                got[rows[k][1]].append((rows[k][2], copy[k]["floors"]))
    out = {}
    for style, pairs in got.items():
        p = np.array(pairs, float)
        d = np.abs(p[:, 0] - p[:, 1])
        out[style] = (len(p), float((d == 0).mean()), float((d <= 1).mean()), float(np.median(d / p[:, 0])))
    return out


def write(con: sqlite3.Connection, things: dict | None = None):
    n = dict(con.execute("SELECT height_source, COUNT(*) FROM buildings GROUP BY 1"))
    total = sum(n.values())
    near, usual = n.get(buildings.NEAR, 0), n.get("usual height for this kind", 0)
    solid = sum(n.get(k, 0) for k in EXACT)
    shape = dict(con.execute("SELECT source, COUNT(*) FROM buildings GROUP BY 1"))
    extra = con.execute("SELECT SUM(COALESCE(low_m,0)>0), SUM(roof!='flat'), SUM(roof_m IS NOT NULL), SUM(wall_rgb IS NOT NULL), SUM(roof_rgb IS NOT NULL) FROM buildings").fetchone()
    t = test(con)
    out = [
        "# Buildings: what is exact and what is not", "",
        f"The map has {total:,} building shapes. **All of them stand at their mapped place with their mapped outline. {solid:,} ({solid / total:.0%}) have a recorded height or number of storeys. The other {total - solid:,} do not, because nobody has published it.**", "",
        "## Heights", "", "| Where the height comes from | Buildings | Share | |", "|---|---:|---:|---|",
        *[f"| {k} | {n.get(k, 0):,} | {n.get(k, 0) / total:.0%} | {v} |" for k, v in EXACT.items()],
        f"| {buildings.NEAR[0].upper() + buildings.NEAR[1:]} | {near:,} | {near / total:.0%} | Filled in, see the test below |",
        f"| Usual height for this kind | {usual:,} | {usual / total:.0%} | A guess: no similar building nearby has a known height |",
        f"| Plain shape, protected place | {n.get('plain shape, protected place', 0):,} | | On purpose: prisons, power stations and the like are not shown |", "",
        "Storeys become metres with a usual storey height for each kind of building (2.8 m for HDB flats, 3.2 m for private flats, 4.6 m for offices). A real building can differ by a few metres.", "",
        "## How good are the filled-in heights?", "",
        "Each known building was hidden once, filled in from its neighbours, and compared with the truth.", "",
        "| Kind | Tested | Exactly right | At most one storey off | Middle error |", "|---|---:|---:|---:|---:|",
        *[f"| {KINDS[k]} | {v[0]:,} | {v[1]:.0%} | {v[2]:.0%} | {v[3]:.0%} |" for k, v in sorted(t.items(), key=lambda x: -x[1][0])], "",
        "Houses and shophouses are nearly always right. Offices, hotels, malls and schools are often wrong, because each one is different. The buildings that nobody has mapped may be harder than the ones in this test.", "",
        "## Shapes", "",
        f"- {shape.get('hdb', 0):,} outlines come from HDB, {shape.get('ura', 0):,} from the Urban Redevelopment Authority and {shape.get('osm', 0):,} from OpenStreetMap. They are drawn to within 4 cm of the source.",
        f"- {extra[0]:,} shapes start above the ground: bridges between towers, crowns, overhangs.",
        f"- {extra[1]:,} have a sloping roof. {extra[2]:,} roof shapes are mapped, or copied from the next house in the row. {extra[3]:,} wall colours and {extra[4]:,} roof colours are mapped. Other roofs and colours follow the kind of building.",
        "- Windows, doors, balconies and signs are drawn by rule. No open source records them.",
        "- The ArtScience Museum, the big wheel and the steel trees at Gardens by the Bay are modelled by hand from public facts, because their mapped shapes are only stacks of blocks or are missing.", "",
    ]
    if things:
        out += ["## Cranes, masts and other tall things", "", "| Kind | On the map | With a mapped height |", "|---|---:|---:|", *[f"| {k[0].upper() + k[1:]} | {a:,} | {b:,} |" for k, (a, b) in things.items() if a], "", "The rest have the usual height of their kind. \"Lotus\" is the ArtScience Museum.", ""]
    out += [
        "## Why not all exact?", "",
        "The Singapore Land Authority has measured the whole island from the air, but that model is not open to the public. The NUS Urban Analytics Lab wrote the same in 2019: no public laser survey covers Singapore (https://ual.sg). "
        "The free worldwide height sets are computer estimates that are several metres off, and free satellite radar cannot see single towers: it gives 11 m for Republic Plaza, which is 280 m high.", "",
        "To make the rest exact, put the storeys or the height of a building on OpenStreetMap, or ask the Singapore Land Authority for its 3D data. The build steps pick up both height and storeys by themselves.", "",
    ]
    path = REPORTS / "buildings.md"
    path.write_text("\n".join(out), encoding="utf8")
    return path


if __name__ == "__main__":
    from . import areas, boundary, ground, protected, structures
    con = db.connect()
    g = ground.Ground.load(ground.WORK / "fit.npz")
    print(write(con, structures.load(areas.to_metres(boundary.national()), protected.areas(), g.at)[1]))
