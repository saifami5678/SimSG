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

from . import areas, geo, geom, published, storeys, structures
from .names import normalise
from .osm_clip import CLIP
from .paths import RAW, WORK

HDB_FLOOR, HDB_GROUND, HDB_TOP = 2.8, 3.6, 1.2  # a normal floor, the open ground floor, and the edge of the roof
FLOOR = {"office": 4.6, "mall": 5.0, "factory": 6.0, "hotel": 3.8, "school": 3.8, "condo": 3.4, "landed": 3.3, "shophouse": 3.8, "worship": 5.0, "public": 4.0, "carpark": 3.0, "roof": 4.0, "hdb slab": 2.85, "hdb point": 2.85}
# Styles are shared with game/src/buildings.ts
STYLES = ("hdb slab", "hdb point", "condo", "landed", "shophouse", "office", "mall", "factory", "school", "worship", "public", "hotel", "carpark", "roof", "station", "small", "shell", "tank")
ROOFS = ("flat", "hip", "gable", "pyramid", "dome", "skillion", "round")
# what OpenStreetMap calls a roof, and which of ours that is
_ROOF = {"gabled": "gable", "gambrel": "gable", "saltbox": "gable", "double_saltbox": "gable", "hipped": "hip", "equal_hipped": "hip", "side_hipped": "hip", "half-hipped": "hip", "hipped-and-gabled": "hip", "mansard": "hip",
         "pyramidal": "pyramid", "cone": "pyramid", "conical": "pyramid", "dome": "dome", "onion": "dome", "skillion": "skillion", "lean_to": "skillion", "round": "round", "round_gabled": "round", "flat": "flat"}
_COLOUR = {"white": 0xF4F3EE, "black": 0x2A2B2D, "grey": 0x8E9092, "gray": 0x8E9092, "lightgrey": 0xC9CBCB, "lightgray": 0xC9CBCB, "darkgrey": 0x5E6163, "darkgray": 0x5E6163, "silver": 0xBFC3C5, "red": 0xB0402F, "brown": 0x86513A, "maroon": 0x6E2B2A,
           "orange": 0xD07B35, "yellow": 0xE3C04F, "beige": 0xE3D8BC, "cream": 0xF0E7CF, "tan": 0xC9A77C, "green": 0x4E7F53, "darkgreen": 0x2F5A3C, "lightgreen": 0xA6C79A, "blue": 0x3F6FA5, "lightblue": 0xA6C6DC, "navy": 0x2B3E63, "cyan": 0x7FB4C2, "teal": 0x3B7D80,
           "pink": 0xDDA9A9, "purple": 0x76558A, "gold": 0xC8A24A, "copper": 0x8F6A4C}


def colour(text: str | None) -> int | None:
    """A colour tag as a number. Very strong screen colours are toned down to paint and tiles."""
    t = (text or "").strip().lower().replace(" ", "").replace("_", "")
    if t in _COLOUR:
        return _COLOUR[t]
    m = re.fullmatch(r"#?([0-9a-f]{6}|[0-9a-f]{3})", t)
    if not m:
        return None
    h = m.group(1)
    rgb = np.array([int(h[i:i + 2], 16) if len(h) == 6 else int(h[i] * 2, 16) for i in ((0, 2, 4) if len(h) == 6 else (0, 1, 2))], float)
    grey = rgb.mean()
    spread = np.ptp(rgb)
    if spread > 120:
        rgb = grey + (rgb - grey) * 120 / spread
    r, g, b = np.clip(np.rint(rgb), 12, 246).astype(int).tolist()
    return r << 16 | g << 8 | b


def roof_of(t: dict, style: str, area: float) -> tuple[str, float | None, float | None, bool]:
    """Shape, height, direction, and whether it was mapped."""
    tag = _ROOF.get(t.get("roof:shape", ""))
    if tag:
        high = number(t.get("roof:height"))
        if high is None and number(t.get("roof:levels")):
            high = number(t["roof:levels"]) * 2.6
        return tag, min(high, 60) if high else None, number(t.get("roof:direction")), True
    usual = "hip" if style == "landed" and area < 900 else "gable" if style == "shophouse" and area < 500 else "hip" if style == "worship" and area < 900 else "flat"
    return usual, None, None, False


def ridge(r: dict, roof: str) -> tuple[str, float | None]:
    """Which way a sloping roof falls, in degrees, when its ridge does not simply follow the long side.

    Shophouses and terrace houses share their long walls. Their roofs fall to the street and to the back, so one ridge runs along the whole row."""
    t, style = r["t"], r["style"]
    c = shapely.get_coordinates(shapely.minimum_rotated_rectangle(r["g"]))
    if len(c) < 4:
        return roof, None
    a, b = c[1] - c[0], c[2] - c[1]
    long, wide = (a, np.hypot(*b)) if np.hypot(*a) >= np.hypot(*b) else (b, np.hypot(*a))
    in_row = style in ("shophouse", "landed") and wide < 9.5 and np.hypot(*long) > (1.15 if style == "shophouse" else 1.5) * wide
    if t.get("roof:orientation") == "across" or (in_row and t.get("roof:orientation") != "along"):
        return "gable" if in_row else roof, float(np.degrees(np.arctan2(long[0], long[1])) % 180)
    return roof, None


NEAR = "storeys worked out from similar buildings"


def copy_roofs(rows: list[dict]) -> int:
    """Houses in one row have the same roof: a house without a mapped roof takes the one next door, if that is mapped."""
    from scipy.spatial import cKDTree

    done = 0
    for style, scale in (("landed", 25), ("shophouse", 60)):
        ks = [k for k, r in enumerate(rows) if r["style"] == style]
        spot = lambda k: (rows[k]["e"], rows[k]["n"], np.log(max(rows[k]["g"].area, 4)) * scale)
        seen, blank = [k for k in ks if rows[k]["roof"][3]], [k for k in ks if not rows[k]["roof"][3]]
        if len(seen) <= 30 or not blank:
            continue
        d, i = cKDTree([spot(k) for k in seen]).query([spot(k) for k in blank], k=1)
        for k, far, near in zip(blank, d, i):
            if far < 45:
                a = rows[seen[near]]
                rows[k]["roof"] = (*a["roof"][:2], None, True)
                rows[k]["roof_rgb"] = rows[k]["roof_rgb"] or a["roof_rgb"]
                done += 1
    return done


_HOMES = re.compile(r"\b(residences?|residency|suites|apartments?|condominium|mansions?|lofts?)\b", re.I)
_HOTEL = re.compile(r"\b(hotel|hilton|marriott|hyatt|mercure|sheraton|ibis|inn)\b", re.I)
_LANDED = ("house", "detached", "semidetached_house", "terrace", "bungalow", "villa", "residential;house", "cabin")
_WORSHIP = ("temple", "church", "mosque", "cathedral", "chapel", "shrine", "religious", "monastery", "synagogue")


TOWERS = ("storage_tank", "gasometer", "silo", "tower", "chimney", "lighthouse", "cooling_tower", "water_tower")  # closed shapes that are often not tagged as buildings


def number(text, default=None) -> float | None:
    m = re.search(r"\d+(?:\.\d+)?", text or "")
    return float(m.group()) if m else default


TODAY = 2026.99
SITE = "under construction: a guess of how far it is"


def progress(t: dict) -> float:
    """How much of a building under construction stands today. The frame is normally up about a year before a tower opens, and takes about two years."""
    m = re.search(r"(20\d\d)(?:-Q([1-4])|-(\d\d))?", t.get("opening_date") or t.get("start_date") or t.get("construction:end_date") or "")
    if not m:
        return 0.5
    opens = int(m.group(1)) + ((int(m.group(2)) - 0.5) / 4 if m.group(2) else (int(m.group(3)) - 0.5) / 12 if m.group(3) else 0.5)
    return float(np.clip((TODAY - (opens - 2.9)) / 2.0, 0.08, 1.0))


def tower_style(style: str, t: dict, floors: float | None, use: str | None) -> str:
    """A tower on a mall is not a mall: flats, a hotel or offices, as its name and tags say."""
    name = t.get("name:en") or t.get("name") or ""
    if style == "office" and _HOMES.search(name):
        return "condo"
    if style == "mall" and (floors or 0) - (number(t.get("building:min_level")) or 0) >= 8:
        return "hotel" if _HOTEL.search(name) else "condo" if _HOMES.search(name) or t.get("building:part") in ("apartments", "residential") or use == "homes" else "office"
    return style


def style_of(t: dict, area: float, floors: float | None, height: float | None, use: str | None) -> str:
    b, a = t.get("building", t.get("building:part", "yes")), t.get("amenity", "")
    tall = (floors or 0) >= 5 or (height or 0) >= 16
    deep = (height or (floors or 0) * 3.4) - (number(t.get("min_height")) or (number(t.get("building:min_level")) or 0) * 3.4)
    if (b in ("roof", "canopy", "carport", "shelter") or a == "shelter" or t.get("building:part") == "roof") and deep < 14:
        return "roof"
    if t.get("man_made") in ("storage_tank", "gasometer") or b in ("storage_tank", "silo", "tank") or t.get("man_made") in ("silo", "chimney", "cooling_tower", "water_tower"):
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
        return "mall" if area > 700 else "shophouse"
    if b in ("office", "commercial"):
        return "office" if tall or area > 700 else "shophouse"
    # nothing useful on the building itself: ask the land
    if use == "landed":
        return "landed" if not tall else "condo"
    if use == "homes":
        return "condo" if tall or area > 260 else "landed" if area > 40 else "small"
    if use == "shops":
        return "office" if tall else "mall" if area > 1500 else "shophouse"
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


def hdb_streets(blocks: list[tuple[str, str]], property_rows: list[dict], away=None) -> dict[str, str]:
    """HDB outlines have a street code, HDB's list has a street name. The set of block numbers shows which is which.

    Two streets can have the same block numbers. `away(code, street)` gives the metres between the blocks and a road of that name, or None when there is no such road: a street far from its blocks is wrong."""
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
        for best in sorted(score, key=lambda s: (-score[s] / len(nums | by_street[s]), -score[s], s)):
            if score[best] / len(nums) < 0.5:
                continue
            far = away(code, best) if away else None
            if far is None or far < 500:
                out[code] = best
                break
    return out


def street_finder(con: sqlite3.Connection, codes: list[str], spots: np.ndarray):
    """For hdb_streets: how far the blocks of a code are from the road with a name."""
    points, of = defaultdict(list), defaultdict(list)
    for name, g in con.execute("SELECT name, geom3d FROM roads WHERE name IS NOT NULL"):
        p = geom.unpack(g)
        points[normalise(name)].append(np.column_stack([p[:, 0] + geo.ORIGIN_E, geo.ORIGIN_N - p[:, 2]]))
    for code, p in zip(codes, spots):
        of[code].append(p)

    def away(code: str, street: str) -> float | None:
        road = points.get(normalise(street))
        if not road:
            return None
        road = np.concatenate(road)
        return float(np.median([np.hypot(*(road - p).T).min() for p in of[code]]))
    return away


def stand(rows: list[dict]) -> int:
    """No tower hangs in the air. When what lies below a raised part is not mapped, the part reaches down to the next thing under it, or to the ground.

    Bridges between towers stay: they touch a building that is as high as they are. So do small roofs.
    """
    g = np.array([r["g"] for r in rows], dtype=object)
    low, high, area = np.array([r["low"] or 0 for r in rows], float), np.array([r["h"] for r in rows]), shapely.area(g)
    up = [k for k in np.flatnonzero(low > 2.5).tolist() if not (rows[k]["style"] == "roof" and high[k] - low[k] < 6)]
    if not up:
        return 0
    a, b = shapely.STRtree(g).query(g[up], predicate="dwithin", distance=0.7)
    under, held, carry = defaultdict(float), set(), defaultdict(list)
    for x, y in zip(a.tolist(), b.tolist()):
        k = up[x]
        if y == k:
            continue
        if low[y] <= low[k] - 1 and high[y] >= high[k] - 1 and area[y] > area[k] and shapely.intersection(g[k], g[y]).area < 0.2 * area[k]:
            held.add(k)  # a bridge or a balcony on the side of a building
        if low[y] >= low[k]:
            continue
        shared = shapely.intersection(g[k], g[y]).area
        if high[y] >= low[k] - 1.5 and shared > min(0.06 * area[k], 80):
            under[k] = low[k]  # it stands on this one, perhaps together with others
        elif shared > 0.03 * area[k]:
            carry[k].append((min(high[y], low[k]), shared))
    for k, below in carry.items():  # several towers can carry one deck together
        for top, _ in below:
            if top > under[k] and sum(s for h, s in below if h >= top - 4) > 0.25 * area[k]:
                under[k] = top
    n = 0
    for k in up:
        if k not in held and low[k] - under[k] > 0.3:
            if under[k] > 2.5 and high[k] - low[k] < 12 and rows[k]["from"] != "OpenStreetMap height":
                rows[k]["h"] = float(high[k] - low[k] + under[k])  # a thin deck comes down as a whole
            rows[k]["low"] = round(under[k], 1) if under[k] > 2.5 else 0.0
            n += 1
        if k not in held and area[k] < 60 and low[k] > 30 and under[k] <= 2.5:
            rows[k]["lost"] = True  # the crown of a tower that is not on the map: a thin needle would be worse than nothing
    return n


def untangle(rows: list[dict], base: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """Two sources often draw the same place twice. Where buildings overlap, no wall is drawn twice in the same spot:

    a building that is hidden inside another one goes, a tower inside a podium starts on the podium's roof, and otherwise the lower building ends at the wall of the higher one.
    Nothing that can be seen from outside changes. Gives (which rows go, the ground under each building)."""
    g = np.array([r["g"] for r in rows], dtype=object)
    area, base = shapely.area(g), base.copy()
    low, high = np.array([r["low"] or 0 for r in rows], float), np.array([r["h"] for r in rows], float)
    gone = np.zeros(len(rows), bool)
    a, b = shapely.STRtree(g).query(g, predicate="intersects")
    k = (a != b) & ((area[a] < area[b]) | ((area[a] == area[b]) & (a < b)))  # a is the smaller one
    a, b = a[k], b[k]
    shared = shapely.area(shapely.intersection(g[a], g[b]))
    k = np.flatnonzero(shared > 1.5)
    for i, j, s in zip(a[k].tolist(), b[k].tolist(), shared[k].tolist()):
        if gone[i] or gone[j] or "shell" in (rows[i]["style"], rows[j]["style"]):
            continue
        official = rows[i]["source"] == "hdb"  # HDB's own outlines are never left out
        if s > 0.93 * area[i] and base[j] + low[j] <= base[i] + low[i] + 0.1 and not (official and base[i] + high[i] <= base[j] + high[j] + 0.5):
            if base[i] + high[i] <= base[j] + high[j] + 0.5:
                gone[i] = True
                for key in ("block", "road"):
                    rows[j][key] = rows[j][key] or rows[i][key]
                if not rows[j]["t"].get("name") and rows[i]["t"].get("name"):
                    rows[j]["t"] = {**rows[j]["t"], "name": rows[i]["t"]["name"]}
            elif base[i] + low[i] < base[j] + high[j] - 0.05 and high[i] > 3:
                top = base[j] + high[j]
                high[i] += base[i] - base[j]
                base[i], low[i] = base[j], top - base[j]
                rows[i]["low"], rows[i]["h"] = float(low[i]), float(high[i])
        elif low[i] < 1 and low[j] < 1:
            less, more = (i, j) if base[i] + high[i] <= base[j] + high[j] else (j, i)
            if rows[less]["source"] == "hdb" != rows[more]["source"]:
                less, more = more, less
            left = shapely.make_valid(shapely.difference(rows[less]["g"], rows[more]["g"]))
            parts = [p for p in shapely.get_parts(left) if p.geom_type == "Polygon" and p.area > 3 and p.buffer(-0.25).area > 1]
            if not parts:
                gone[less] = True
            else:
                rows[less]["g"] = shapely.MultiPolygon(parts) if len(parts) > 1 else parts[0]
    return gone, base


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
                     or t.get("man_made") in TOWERS and not structures.is_mast(t), src)
    # the big wheel is mapped as 29 upright slices: it is drawn as a wheel instead (structures.py)
    wheels = [shapely.box(*g.buffer(60).bounds) for t, g, _ in osm if t.get("attraction") == "big_wheel"]
    around = shapely.union_all(wheels) if wheels else shapely.Polygon()
    osm = [(t, g, i) for t, g, i in osm if not (t.get("attraction") == "big_wheel" or ("building" not in t and "building:part" in t and number(t.get("height"), 0) > 100 and around.contains(g))) and not structures.is_supertree(t, i // 2 if i % 2 == 0 else -1)]
    for m in structures.NOTES["landmarks"]:
        place = areas.to_metres(shapely.Point(m["lon"], m["lat"])).buffer(m["radius"])
        osm = [(t, g, i) for t, g, i in osm if not (place.contains(g.centroid) and (number(t.get("height")) or 0) <= 30 and g.area < 1500)]
    osm = [(t, g, i) for t, g, i in osm if g.area >= 6 and t.get("building") != "demolished"]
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
    street = hdb_streets(hdb_tag, prop, street_finder(con, [c for _, c in hdb_tag], shapely.get_coordinates(shapely.centroid(hdb_shape))))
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
        rows.append({"t": t, "g": g, "block": block, "road": road, "style": style, "h": float(height), "floors": floors, "source": source, "from": came, "low": low, "e": e, "n": n, "year": year,
                     "roof": roof_of(t, style, g.area), "wall_rgb": colour(t.get("building:colour")), "roof_rgb": colour(t.get("roof:colour"))})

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
        elif road is None:
            add(t, g, blk, None, "public", 2 * FLOOR["public"], 2, "hdb", "usual height for this kind")  # holiday chalets and the like: HDB lists no flats in this street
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
        # a part under a canopy belongs to the building, not to the canopy, and inside a complex to the smallest building around it
        parent = {}
        for x, y in sorted(zip(a.tolist(), b.tolist()), key=lambda q: (osm[whole[q[1]]][0].get("building") in ("roof", "canopy", "bridge"), osm_area[whole[q[1]]])):
            parent.setdefault(int(parts[x]), int(whole[y]))
        crown = defaultdict(list)  # building -> its parts, where the parts cover only some of it
        for x, y in zip(a, b):
            if whole[y] not in split:
                crown[int(whole[y])].append(int(parts[x]))
    else:
        split, parent, crown = set(), {}, {}

    def top_of(t: dict, style: str) -> float | None:
        return number(t.get("height")) or (number(t["building:levels"]) * FLOOR.get(style, 3.4) + 1 if number(t.get("building:levels")) else None)

    for k in keep.tolist():
        t, g, _ = osm[k]
        if k in split:
            continue
        if is_part[k]:
            up = parent.get(k)
            if up is None:
                continue
            if up not in split and top_of(t, "public") is None:
                continue  # it says nothing that the whole building does not say
            t = {**{a: v for a, v in osm[up][0].items() if a not in ("building:levels", "height", "min_height", "building:min_level", "roof:shape", "roof:height", "roof:levels", "roof:direction", "addr:housenumber")}, **t}
        if t.get("location") == "underground" or (number(t.get("layer"), 0) or 0) and t.get("layer", "").startswith("-"):
            how["underground, not shown"] += 1
            continue
        site = t.get("building") == "construction"
        if site:
            t = {**t, "building": t.get("construction") if t.get("construction") not in (None, "yes", "building") else "yes"}
        floors, tall = number(t.get("building:levels")), number(t.get("height"))
        if floors and floors > 80:
            floors = None
        if tall and tall > 320:
            tall = None
        j = land_of.get(k)
        use, gpr = (use_kind[j], ratio[j]) if j is not None else (None, 0.0)
        area = osm_area[k]
        style = style_of(t, area, floors, tall, use)
        style = tower_style(style, t, floors, use)
        if style == "condo" and (floors or 0) >= 7 and not t.get("name") and re.fullmatch(r"[1-9]\d\d[A-D]", t.get("addr:housenumber") or ""):
            style = "hdb point" if area < 1000 else "hdb slab"  # a new HDB block that HDB's own list does not have yet: only HDB numbers its blocks 123A
        low = number(t.get("min_height")) or (number(t.get("building:min_level")) or 0) * FLOOR.get(style, 3.4)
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
        if k in crown:
            # the outline of the whole often carries the height of its highest part: the rest of it is lower
            tops = [x for x in (top_of(osm[q][0], style) for q in crown[k]) if x]
            if tops and h_ >= max(tops) - 1 and min(tops) < h_ - 3:
                h_, came = min(tops), came
        if site and style != "roof":
            done = progress(t)
            h_, floors, came = max(3.0, h_ * done), max(1, round(floors * done)) if floors else None, SITE
            if done < 0.97:
                style, t = "carpark" if h_ > 9 else "factory", {**t, "building:colour": "#a7a6a1"}  # open floors of bare concrete
            low = min(low, h_ * 0.3) if low else low
        if h_ <= low:
            h_ = low + 3
        add(t, g, t.get("addr:housenumber"), t.get("addr:street"), style, h_, floors, "osm", came, low)
        rows[-1]["lot"] = j

    # ---- URA landmarks and campuses that neither source has
    have = shapely.STRtree(np.array([r["g"] for r in rows], dtype=object))
    a, b = have.query(ura_shape, predicate="intersects")
    seen = np.bincount(a, minlength=len(ura_shape))
    for k in np.flatnonzero(seen == 0).tolist():
        if ura_shape[k].area < 30 or not shapely.intersects(land, ura_shape[k].centroid):
            continue
        kind = ura[k]["properties"]["BLDG_TYPE"].strip()
        add({}, ura_shape[k], None, None, "hdb slab" if kind == "HDB" else "public", 36.6 if kind == "HDB" and ura_shape[k].area > 350 else 12, None, "ura", "usual height for this kind")

    table = storeys.Table(rows, use_kind, ratio, use_tree.geometries, storeys.unit_floors(src))
    (WORK / "storeys_test.json").write_text(json.dumps(storeys.judge(table)), encoding="utf8")
    asked = storeys.fill(rows, table, FLOOR, NEAR)
    asked["roofs"] = copy_roofs(rows)
    for r in rows:
        if r["from"] == NEAR and r["style"] in ("mall", "shophouse") and r["floors"] >= 9:  # so high, it is an office tower
            r["style"], r["h"] = "office", r["floors"] * FLOOR["office"] + 1
    towers = published.apply(rows, src)
    stood = stand(rows)
    how["crowns without a tower, not shown"] = sum(r.get("lost", False) for r in rows)
    rows = [r for r in rows if not r.get("lost")]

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
    for r in rows:
        roof, roof_m, turn, mapped = r["roof"]
        if r["style"] in ("shell", "roof") and not mapped:
            roof, roof_m, turn = "flat", None, None
        if mapped and roof != "flat" and roof_m is None:
            box = shapely.get_coordinates(shapely.minimum_rotated_rectangle(r["g"]))
            short = min(np.hypot(*(box[1] - box[0])), np.hypot(*(box[2] - box[1]))) if len(box) >= 4 else 4.0
            tall = r["h"] - float(r["low"] or 0)
            roof_m = round(float(min(short / 2, 0.72 * tall) if roof == "dome" else min(short * {"pyramid": 0.35, "round": 0.22, "skillion": 0.2}.get(roof, 0.28), 0.4 * tall)), 1)
        if roof in ("gable", "hip") and turn is None:
            roof, turn = ridge(r, roof)
        if r["from"] == "OpenStreetMap height" and mapped and roof != "flat" and roof_m:
            r["h"] = max(r["h"] - roof_m, float(r["low"] or 0) + 0.3)  # their height counts the roof, ours ends at the walls
        how["roof shape mapped"] += mapped
        r["roof"] = roof, roof_m, turn, mapped
    gone, base = untangle(rows, base)
    how["hidden inside another building"] = int(gone.sum())
    data = []
    for r, y, x in zip(rows, base, gone):
        if x:
            continue
        t = r["t"]
        roof, roof_m, turn, _ = r["roof"]
        name = t.get("name:en") or t.get("name")
        how[r["from"]] += 1
        data.append((name, r["block"], r["road"], t.get("building") or t.get("building:part"), round(r["h"], 1), int(r["floors"]) if r["floors"] else None, r["from"], r["style"], shapely.to_wkb(r["g"]),
                     round(float(max(y, 0.3)), 2), round(float(r["low"] or 0), 1), roof, int(r["year"]) if r["year"] else None, r["source"], roof_m, turn, r["wall_rgb"] if r["style"] != "shell" else None, r["roof_rgb"] if r["style"] != "shell" else None))
    con.executemany("INSERT INTO buildings (name, block_no, street, use, height_m, storeys, height_source, style, geom, base_m, low_m, roof, year, source, roof_m, roof_turn, wall_rgb, roof_rgb) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)", data)
    con.commit()
    return {"buildings": len(data), "heights": how, "hdb": len(feats), "hdb linked to storeys": linked, "hidden": hidden, "plain shells": plain, "asked": asked, "published": towers, "styles": Counter(r["style"] for r, x in zip(rows, gone) if not x)}
