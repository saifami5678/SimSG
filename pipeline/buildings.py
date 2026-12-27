"""Task 1.20: every building, with a height, where that height came from, and a style."""
from __future__ import annotations

import csv
import json
import re
import sqlite3
from collections import Counter, defaultdict
from pathlib import Path

import numpy as np
import shapely
from shapely.geometry import shape
from shapely.ops import unary_union

from . import areas, geo
from .names import normalise
from .osm_clip import CLIP
from .paths import RAW

HDB_FLOOR, HDB_GROUND, HDB_TOP = 2.8, 3.6, 1.2  # a normal floor, the open ground floor, and the edge of the roof
FLOOR = {"office": 4.0, "mall": 5.0, "factory": 6.0, "hotel": 3.4, "school": 3.8, "condo": 3.2, "landed": 3.3, "shophouse": 3.8, "worship": 5.0, "public": 4.0, "carpark": 3.0, "roof": 4.0}
# Styles are shared with game/src/buildings.ts
STYLES = ("hdb slab", "hdb point", "condo", "landed", "shophouse", "office", "mall", "factory", "school", "worship", "public", "hotel", "carpark", "roof", "station", "small", "shell", "tank")
ROOFS = ("flat", "hip", "gable")
_LANDED = ("house", "detached", "semidetached_house", "terrace", "bungalow", "villa", "residential;house", "cabin")
_WORSHIP = ("temple", "church", "mosque", "cathedral", "chapel", "shrine", "religious", "monastery", "synagogue")


def number(text, default=None) -> float | None:
    m = re.search(r"\d+(?:\.\d+)?", text or "")
    return float(m.group()) if m else default


def style_of(t: dict, area: float, floors: float | None, height: float | None, use: str | None) -> str:
    b, a = t.get("building", t.get("building:part", "yes")), t.get("amenity", "")
    tall = (floors or 0) >= 5 or (height or 0) >= 16
    if b in ("roof", "canopy", "carport", "shelter") or a == "shelter" or t.get("building:part") == "roof":
        return "roof"
    if t.get("man_made") in ("storage_tank", "gasometer") or b in ("storage_tank", "silo", "tank"):
        return "tank"
    if b in _WORSHIP or a == "place_of_worship":
        return "worship"
    if b in ("train_station", "transportation", "station") or "station" in (t.get("railway"), t.get("public_transport")):
        return "station"
    if b in ("parking", "garage", "garages") or a == "parking":
        return "carpark"
    if b == "hotel" or t.get("tourism") in ("hotel", "hostel"):
        return "hotel"
    if t.get("shop") in ("mall", "department_store", "supermarket") or b in ("mall", "supermarket"):
        return "mall"
    if b in ("school", "university", "college", "kindergarten") or a in ("school", "university", "college", "kindergarten"):
        return "school"
    if b in ("shophouse",) or t.get("building:use") == "shophouse":
        return "shophouse"
    if b in ("industrial", "warehouse", "factory", "manufacture", "hangar", "workshop", "depot"):
        return "factory"
    if b in _LANDED:
        return "condo" if tall and area > 250 else "landed"
    if b in ("apartments", "condominium", "dormitory"):
        return "condo"
    if b == "residential":
        return "condo" if tall or area > 500 else "landed"
    if b in ("hospital", "public", "civic", "government", "fire_station", "museum", "community_centre", "stadium", "sports_hall", "sports_centre", "library", "police", "terminal"):
        return "public"
    if b == "retail":
        return "mall" if area > 2500 else "shophouse"
    if b in ("office", "commercial"):
        return "office" if tall or area > 1200 else "shophouse"
    # nothing useful on the building itself: ask the land
    if use == "landed":
        return "landed" if not tall else "condo"
    if use == "homes":
        return "condo" if tall or area > 260 else "landed" if area > 40 else "small"
    if use == "shops":
        return "office" if tall else "mall" if area > 3500 else "shophouse"
    if use == "industry":
        return "factory"
    if use == "school":
        return "school"
    if use == "worship":
        return "worship"
    return "office" if tall else "small" if area < 60 else "public"


_USE = {"RESIDENTIAL": "homes", "RESIDENTIAL WITH COMMERCIAL AT 1ST STOREY": "shops", "COMMERCIAL & RESIDENTIAL": "shops", "COMMERCIAL": "shops", "HOTEL": "shops", "WHITE": "shops",
        "BUSINESS PARK": "shops", "BUSINESS 1": "industry", "BUSINESS 2": "industry", "PORT / AIRPORT": "industry", "UTILITY": "industry", "EDUCATIONAL INSTITUTION": "school",
        "PLACE OF WORSHIP": "worship", "BUSINESS 1 - WHITE": "industry", "BUSINESS 2 - WHITE": "industry"}


def read_landuse(raw: Path = RAW):
    """URA's plan, one record at a time (the file is 190 MB): (land use, plot ratio, shape in longitude and latitude)."""
    buf, inside = [], False
    with (raw / "ura_landuse.geojson").open(encoding="utf8") as f:
        for line in f:
            if not inside:
                if line == "\t\t{\n":
                    inside, buf = True, ["{"]
                continue
            if line in ("\t\t},\n", "\t\t}\n"):
                d = json.loads("".join(buf) + "}")
                inside = False
                if d.get("geometry"):
                    yield d["properties"]["LU_DESC"], d["properties"].get("GPR"), shape(d["geometry"])
            else:
                buf.append(line.strip())


def hdb_streets(blocks: list[tuple[str, str]], property_rows: list[dict]) -> dict[str, str]:
    """HDB outlines have a street code, HDB's list has a street name. The set of block numbers shows which is which."""
    by_street, by_code = defaultdict(set), defaultdict(set)
    for r in property_rows:
        by_street[r["street"]].add(r["blk_no"].strip())
    for blk, code in blocks:
        by_code[code].add(blk)
    has = defaultdict(set)
    for street, nums in by_street.items():
        for n in nums:
            has[n].add(street)
    out = {}
    for code, nums in by_code.items():
        score = Counter(s for n in nums for s in has.get(n, ()))
        if score:
            best = max(score, key=lambda s: (score[s] / len(nums | by_street[s]), score[s]))
            if score[best] / len(nums) >= 0.5:
                out[code] = best
    return out


def clear_tracks(con: sqlite3.Connection, tracks: dict[int, np.ndarray]) -> int:
    """No train drives through a wall: a building drawn across an open track becomes a roof above it."""
    open_air = {i for (i,) in con.execute("SELECT id FROM rail_tracks WHERE status='open' AND structure IN ('surface','viaduct')")}
    pieces, high = [], []
    for i, p in tracks.items():
        if i in open_air:
            for a, b in zip(p, p[1:]):
                pieces.append(shapely.LineString([a[:2], b[:2]]))
                high.append(max(a[2], b[2]))
    if not pieces:
        return 0
    tree, high = shapely.STRtree(pieces), np.array(high)
    rows = con.execute("SELECT id, geom, base_m, low_m, height_m FROM buildings").fetchall()
    b, t = tree.query(np.array([shapely.from_wkb(r[1]) for r in rows], dtype=object), predicate="dwithin", distance=1.7)
    top, bottom = {}, {}
    for k, y in zip(b.tolist(), high[t].tolist()):
        top[k] = max(top.get(k, -99), y)
        bottom[k] = min(bottom.get(k, 999), y)
    out = []
    for k, y in top.items():
        _, _, base, low, tall = rows[k]
        if base + tall < bottom[k] - 1.3 or base + low > y + 4.5:
            continue  # the track runs over it or under it
        lift = round(max(0.0, y + 5.0 - base), 1)
        out.append((lift, round(max(tall, lift + 0.8), 1), rows[k][0]))
    con.executemany("UPDATE buildings SET low_m=?, height_m=? WHERE id=?", out)
    con.commit()
    return len(out)


def load(con: sqlite3.Connection, ground, land, src: Path = CLIP, raw: Path = RAW, hide=None, shell=None) -> dict:
    """`hide`: protected places with nothing inside. `shell`: places where only a plain shape is kept."""
    osm = areas.read(("building", "building:part", "man_made"), lambda t: t.get("building", "no") != "no" or t.get("building:part", "no") not in ("no",)
                     or t.get("man_made") in ("storage_tank", "gasometer"), src)
    osm = [(t, g, i) for t, g, i in osm if g.area >= 6]
    shapes = np.array([g for _, g, _ in osm], dtype=object)
    on = shapely.intersects(land, shapely.centroid(shapes)) if shapely.prepare(land) is None else None
    osm = [o for o, k in zip(osm, on) if k]
    shapes = shapes[on]
    is_part = np.array(["building" not in t and "building:part" in t for t, *_ in osm])

    # ---- HDB: official outlines, block numbers and storeys
    feats = json.loads((raw / "hdb_buildings.geojson").read_text(encoding="utf8"))["features"]
    hdb_shape = areas.to_metres(np.array([shapely.make_valid(shape(f["geometry"])) for f in feats], dtype=object))
    hdb_tag = [(f["properties"]["BLK_NO"].strip(), f["properties"]["ST_COD"]) for f in feats]
    with (raw / "hdb_property.csv").open(newline="", encoding="utf-8-sig") as f:
        prop = list(csv.DictReader(f))
    street = hdb_streets(hdb_tag, prop)
    facts = {(r["blk_no"].strip(), r["street"]): r for r in prop}
    # OpenStreetMap buildings on top of an HDB outline give way to it, but lend it their name
    tree = shapely.STRtree(shapes)
    h, o = tree.query(hdb_shape, predicate="intersects")
    cover = shapely.area(shapely.intersection(hdb_shape[h], shapes[o]))
    replaced = np.zeros(len(osm), bool)
    osm_area = shapely.area(shapes)
    hit = cover > 0.5 * osm_area[o]
    replaced[o[hit]] = True
    lend: dict[int, dict] = {}
    order = np.argsort(-cover)
    for k in order.tolist():
        if cover[k] > 0.4 * hdb_shape[h[k]].area:
            lend.setdefault(int(h[k]), osm[o[k]][0])

    # ---- the land each building stands on
    use_shape, use_kind, ratio = [], [], []
    for lu, gpr, g in read_landuse(raw):
        if lu in _USE:
            use_shape.append(g)
            use_kind.append("landed" if gpr == "LND" else _USE[lu])
            ratio.append(number(gpr, 0.0) or 0.0)
    use_tree = shapely.STRtree(areas.to_metres(np.array(use_shape, dtype=object)))
    ura = json.loads((raw / "ura_buildings.geojson").read_text(encoding="utf8"))["features"]
    ura_shape = areas.to_metres(np.array([shapely.make_valid(shape(f["geometry"])) for f in ura], dtype=object))

    rows, how = [], Counter()

    def add(t, g, block, road, style, height, floors, source, came, low=0.0, year=None):
        e, n = g.centroid.x, g.centroid.y
        rows.append({"t": t, "g": g, "block": block, "road": road, "style": style, "h": float(height), "floors": floors, "source": source, "from": came, "low": low, "e": e, "n": n, "year": year})

    linked = 0
    for k, (g, (blk, code)) in enumerate(zip(hdb_shape, hdb_tag)):
        road = street.get(code)
        r = facts.get((blk, road))
        t = lend.get(k, {})
        if r and (number(r["max_floor_lvl"]) or 0) > 0:
            floors = int(number(r["max_floor_lvl"]))
            linked += 1
            if r["multistorey_carpark"] == "Y" and r["residential"] != "Y":
                add(t, g, blk, road, "carpark", floors * 3.0 + 1, floors, "hdb", "HDB storeys", year=r["year_completed"])
            elif floors <= 3 and r["residential"] != "Y":
                add(t, g, blk, road, "shophouse" if r["commercial"] == "Y" else "public", floors * 3.2 + 1, floors, "hdb", "HDB storeys", year=r["year_completed"])
            else:
                box = shapely.minimum_rotated_rectangle(g)
                c = shapely.get_coordinates(box)
                sides = sorted(np.hypot(*np.diff(c[:3], axis=0).T)) if len(c) >= 4 else [1, 1]
                add(t, g, blk, road, "hdb point" if sides[1] < 2.0 * sides[0] and g.area < 1300 else "hdb slab", HDB_GROUND + (floors - 1) * HDB_FLOOR + HDB_TOP, floors, "hdb", "HDB storeys",
                    year=r["year_completed"])
            continue
        floors, tall = number(t.get("building:levels")), number(t.get("height"))
        if floors or tall:
            add(t, g, blk, road, "hdb slab" if (floors or tall / 2.8) > 4 else "public", tall or floors * HDB_FLOOR + 3, floors, "hdb", "OpenStreetMap height" if tall else "OpenStreetMap storeys")
        else:
            add(t, g, blk, road, "hdb slab" if g.area > 350 else "public", 3 + 12 * HDB_FLOOR if g.area > 350 else 5, None, "hdb", "usual height for this kind")

    keep = np.flatnonzero(~replaced)
    mid = shapely.point_on_surface(shapes)
    p, u = use_tree.query(mid, predicate="intersects")
    land_of = {}
    for a, b in zip(p.tolist(), u.tolist()):
        land_of.setdefault(a, b)
    # parts belong to a building: a building that is drawn in parts is shown by its parts
    parts = np.flatnonzero(is_part & ~replaced)
    whole = np.flatnonzero(~is_part & ~replaced)
    if len(parts):
        wt = shapely.STRtree(shapes[whole])
        a, b = wt.query(mid[parts], predicate="intersects")
        filled = np.bincount(b, weights=osm_area[parts[a]], minlength=len(whole))
        split = set(whole[filled > 0.6 * osm_area[whole]].tolist())
        parent = {int(parts[x]): int(whole[y]) for x, y in zip(a, b)}
    else:
        split, parent = set(), {}
    for k in keep.tolist():
        t, g, _ = osm[k]
        if k in split:
            continue
        if is_part[k]:
            up = parent.get(k)
            if up is None or up not in split:
                continue
            t = {**{a: v for a, v in osm[up][0].items() if a not in ("building:levels", "height", "min_height", "building:min_level")}, **t}
        if t.get("location") == "underground" or (number(t.get("layer"), 0) or 0) and t.get("layer", "").startswith("-"):
            how["underground, not shown"] += 1
            continue
        floors, tall = number(t.get("building:levels")), number(t.get("height"))
        if floors and floors > 80:
            floors = None
        if tall and tall > 320:
            tall = None
        j = land_of.get(k)
        use, gpr = (use_kind[j], ratio[j]) if j is not None else (None, 0.0)
        area = osm_area[k]
        style = style_of(t, area, floors, tall, use)
        low = number(t.get("min_height")) or (number(t.get("building:min_level")) or 0) * 3.5
        if tall:
            h_, came = tall, "OpenStreetMap height"
        elif floors:
            h_, came = floors * FLOOR.get(style, 3.4) + 1, "OpenStreetMap storeys"
        else:
            # Guess: a normal building of this kind, never bigger than the plot ratio allows.
            guess = {"condo": 10, "office": 6, "mall": 4, "factory": 2 if area > 1500 else 1, "hotel": 8, "school": 4, "landed": 2, "shophouse": 3, "worship": 2, "public": 3, "carpark": 4 if area > 600 else 1,
                     "station": 2, "roof": 1, "small": 1, "tank": 3, "shell": 2}[style]
            if gpr:
                guess = min(guess, max(1, round(gpr / 0.35)))
            if style == "condo" and area < 300:
                guess = min(guess, 4)
            h_, came, floors = guess * FLOOR.get(style, 3.4) + (1 if style != "roof" else 0), "usual height for this kind", guess
        if style == "shophouse" and (h_ > 24 or (floors or 0) > 6):
            style = "office"
        if h_ <= low:
            h_ = low + 3
        add(t, g, t.get("addr:housenumber"), t.get("addr:street"), style, h_, floors, "osm", came, low)

    # ---- URA landmarks and campuses that neither source has
    have = shapely.STRtree(np.array([r["g"] for r in rows], dtype=object))
    a, b = have.query(ura_shape, predicate="intersects")
    seen = np.bincount(a, minlength=len(ura_shape))
    for k in np.flatnonzero(seen == 0).tolist():
        if ura_shape[k].area < 30 or not shapely.intersects(land, ura_shape[k].centroid):
            continue
        kind = ura[k]["properties"]["BLDG_TYPE"].strip()
        add({}, ura_shape[k], None, None, "hdb slab" if kind == "HDB" else "public", 36.6 if kind == "HDB" and ura_shape[k].area > 350 else 12, None, "ura", "usual height for this kind")

    # ---- protected places
    hidden = 0
    if hide is not None and not hide.is_empty:
        shapely.prepare(hide)
        out = shapely.intersects(hide, shapely.points([(r["e"], r["n"]) for r in rows]))
        hidden = int(out.sum())
        rows = [r for r, x in zip(rows, out) if not x]
    plain = 0
    if shell is not None and not shell.is_empty:
        shapely.prepare(shell)
        for r, x in zip(rows, shapely.intersects(shell, shapely.points([(r["e"], r["n"]) for r in rows]))):
            if x:
                r["t"], r["block"], r["road"], r["style"], r["from"] = {}, None, None, "shell", "plain shape, protected place"
                r["h"], r["low"], r["floors"] = min(max(r["h"], 6), 15), 0, None
                plain += 1
    # ---- the ground under each building
    base = np.zeros(len(rows))
    for k, r in enumerate(rows):
        c = shapely.get_coordinates(r["g"].convex_hull)
        base[k] = float(np.min(ground(c[:, 0], c[:, 1])))
    data = []
    for r, y in zip(rows, base):
        t = r["t"]
        roof = "hip" if r["style"] in ("landed",) and r["g"].area < 900 else "gable" if r["style"] in ("shophouse",) and r["g"].area < 500 else "hip" if r["style"] == "worship" and r["g"].area < 900 else "flat"
        name = t.get("name:en") or t.get("name")
        how[r["from"]] += 1
        data.append((name, r["block"], r["road"], t.get("building") or t.get("building:part"), round(r["h"], 1), int(r["floors"]) if r["floors"] else None, r["from"], r["style"], shapely.to_wkb(r["g"]),
                     round(float(max(y, 0.3)), 2), round(float(r["low"] or 0), 1), roof, int(r["year"]) if r["year"] else None, r["source"]))
    con.executemany("INSERT INTO buildings (name, block_no, street, use, height_m, storeys, height_source, style, geom, base_m, low_m, roof, year, source) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)", data)
    con.commit()
    return {"buildings": len(data), "heights": how, "hdb": len(feats), "hdb linked to storeys": linked, "hidden": hidden, "plain shells": plain, "styles": Counter(r["style"] for r in rows)}
