"""Write reports/buildings.md: where every building's height and shape comes from, and how good the filled-in ones are.

The numbers of the test come from the building step (storeys.judge): every known building is judged by a model that never saw its square kilometre,
with its counted neighbours as far away as they are for the unknown ones."""
from __future__ import annotations

import json
import sqlite3

import shapely

from . import buildings, db, published
from .paths import REPORTS, WORK

EXACT = {"HDB storeys": "Exact number of storeys, from HDB's own list", published.FROM: "Height in metres and floors, from Wikipedia's list of the tallest buildings", "OpenStreetMap height": "A height in metres that a mapper wrote down", "OpenStreetMap storeys": "A number of storeys that a mapper counted"}
KINDS = {"condo": "Private flats", "landed": "Houses", "shophouse": "Shophouses", "office": "Offices", "mall": "Malls", "factory": "Factories", "school": "Schools", "public": "Public buildings", "hotel": "Hotels", "carpark": "Car parks", "worship": "Places of worship", "small": "Small sheds"}


def write(con: sqlite3.Connection, things: dict | None = None):
    n = dict(con.execute("SELECT height_source, COUNT(*) FROM buildings GROUP BY 1"))
    total = sum(n.values())
    near, usual = n.get(buildings.NEAR, 0), n.get("usual height for this kind", 0)
    solid = sum(n.get(k, 0) for k in EXACT)
    shape = dict(con.execute("SELECT source, COUNT(*) FROM buildings GROUP BY 1"))
    extra = con.execute("SELECT SUM(COALESCE(low_m,0)>0), SUM(roof!='flat'), SUM(roof_m IS NOT NULL), SUM(wall_rgb IS NOT NULL), SUM(roof_rgb IS NOT NULL) FROM buildings").fetchone()
    t = json.loads((WORK / "storeys_test.json").read_text(encoding="utf8"))
    weigh = lambda way, i: sum(v[way][i] * v["unknown"] for v in t.values()) / max(1, sum(v["unknown"] for v in t.values()))
    sites = n.get(buildings.SITE, 0)
    share = lambda x: f"{x / total:.0%}" if x / total > 0.0095 else f"{x / total:.1%}"
    out = [
        "# Buildings: what is exact and what is not", "",
        f"The map has {total:,} building shapes. **All of them stand at their mapped place with their mapped outline. {solid:,} ({solid / total:.0%}) have a recorded height or number of storeys. The other {total - solid:,} do not, because nobody has published it.**", "",
        "## Heights", "", "| Where the height comes from | Buildings | Share | |", "|---|---:|---:|---|",
        *[f"| {k[0].upper() + k[1:]} | {n.get(k, 0):,} | {share(n.get(k, 0))} | {v} |" for k, v in EXACT.items()],
        f"| {buildings.NEAR[0].upper() + buildings.NEAR[1:]} | {near:,} | {near / total:.0%} | Filled in, see the test below |",
        f"| Usual height for this kind | {usual:,} | {usual / total:.0%} | A guess for sheds, roofs and the like |",
        f"| Under construction | {sites:,} | {share(sites)} | A guess of how far the work is, from the opening year on the map. Drawn as bare concrete with a crane |",
        f"| Plain shape, protected place | {n.get('plain shape, protected place', 0):,} | | On purpose: prisons, power stations and the like are not shown |", "",
        "Storeys become metres with a usual storey height for each kind of building (2.8 m for HDB flats, 3.4 m for private flats, 4.6 m for offices). A real building can differ by a few metres.", "",
        "## How good are the filled-in heights?", "",
        "The filled-in storeys come from a small program that learned from the counted buildings. It looks at the shape, the kind, the counted buildings around it, how much the Urban Redevelopment Authority allows on that land, and known unit numbers such as #05-12.", "",
        "The test is a hard one on purpose. Each known building was judged without its own square kilometre, and with its counted neighbours pushed as far away as they are for the unknown buildings.", "",
        f"**Over all buildings with unknown storeys, about {weigh('now', 0):.0%} should be exactly right and {weigh('now', 1):.0%} at most one storey off.** The method used before reaches {weigh('before', 0):.0%} and {weigh('before', 1):.0%} in the same test.", "",
        "| Kind | Unknown | Tested | Exactly right | At most one storey off | Far off (by more than half) |", "|---|---:|---:|---:|---:|---:|",
        *[f"| {KINDS[k]} | {v['unknown']:,} | {v['tested']:,} | {v['now'][0]:.0%} | {v['now'][1]:.0%} | {v['now'][2]:.0%} |" for k, v in sorted(t.items(), key=lambda x: -x[1]["unknown"])], "",
        "Houses and shophouses are mostly right. Offices, hotels, malls and factories are often wrong, because each one is different.", "",
        "An earlier version of this report said that 88% of the houses were exactly right. That test was too easy: it let each hidden building ask the counted house next door, which the unknown buildings usually do not have.", "",
        "## Shapes", "",
        f"- {shape.get('hdb', 0):,} outlines come from HDB, {shape.get('ura', 0):,} from the Urban Redevelopment Authority and {shape.get('osm', 0):,} from OpenStreetMap. They are drawn to within 4 cm of the source.",
        f"- {extra[0]:,} shapes start above the ground: bridges between towers, crowns, overhangs.",
        f"- {extra[1]:,} have a sloping roof. {extra[2]:,} roof shapes are mapped, or copied from the next house in the row. {extra[3]:,} wall colours and {extra[4]:,} roof colours are mapped. Other roofs and colours follow the kind of building.",
        "- Windows, doors, balconies and signs are drawn by rule. No open source records them.",
        "- The ArtScience Museum, the big wheel and the steel trees at Gardens by the Bay are modelled by hand from public facts, because their mapped shapes are only stacks of blocks or are missing.", "",
    ]
    if things:
        out += ["## Cranes, masts and other tall things", "", "| Kind | On the map | With a mapped height |", "|---|---:|---:|", *[f"| {k[0].upper() + k[1:]} | {a:,} | {b:,} |" for k, (a, b) in things.items() if a], "", "The rest have the usual height of their kind. Harbour cranes and radio masts stand at their mapped place. Tower cranes are put on building sites by rule. \"Lotus\" is the ArtScience Museum.", ""]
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
    things = structures.load(areas.to_metres(boundary.national()), protected.areas(), g.at)[1]
    sites = con.execute("SELECT id, geom, base_m, height_m FROM buildings WHERE height_source=?", (buildings.SITE,)).fetchall()
    things["tower crane"] = [len(structures.site_cranes([(k, shapely.from_wkb(a), b, h) for k, a, b, h in sites])), 0]
    print(write(con, things))
