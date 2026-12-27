"""Heights and floors of Singapore's tallest buildings, from a published list (data/tall_buildings.csv).

The list has names, the map has outlines. A name leads to the outline or the estate with that name; inside an estate the tallest listed tower goes to the tallest tower drawn.
A match with a very different number of floors is not used.
"""
from __future__ import annotations

import csv
import re
from collections import defaultdict
from pathlib import Path

import numpy as np
import shapely

from . import areas
from .osm_clip import CLIP
from .paths import ROOT

LIST = ROOT / "data" / "tall_buildings.csv"
FROM = "a published list of tall buildings"
# the same building under the name that OpenStreetMap uses
ALSO = {"united overseas bank plaza one": "uob plaza tower 1", "uob plaza two": "uob plaza tower 2", "skysuites anson": "sky suites anson", "frasers tower": "fraser tower", "one raffles place": "one raffles place tower 1",
        "the sail marina bay tower 1": "marina bay tower", "the sail marina bay tower 2": "central park tower", "ioi central boulevard towers west tower": "west tower", "the orchard residences": "ion orchard",
        "one shenton way tower 1": "one shenton tower 1", "ocbc centre": "ocbc bank", "sgx centre one": "unity tower one", "sgx centre two": "unity tower two", "guoco midtown": "guoco midtown office tower", "oasia hotel downtown": "oasia hotel downtown",
        "suntec city tower 1": "suntec tower 1", "suntec city tower 2": "suntec tower 2", "suntec city tower 3": "suntec tower 3", "suntec city tower 4": "suntec tower 4", "16 collyer quay": "cimb plaza", "one pearl bank 1": "one pearl bank", "one pearl bank 2": "one pearl bank",
        "state courts towers": "court tower", "pickering operations complex": "pickering operation complex", "the concourse": "the concourse office tower", "samsung hub": "samsung", "bank of china building": "boc", "one marina boulevard": "ntuc centre", "hong leong finance building": "hong leong building",
        "straits trading building": "myp centre", "hilton singapore orchard tower two": "hilton singapore orchard tower 2", "30 raffles place": "chevron house", "the clift singapore": "the clift", "oue downtown tower two": "oue downtown tower 2", "maybank tower": "maybank",
        "south beach north tower": "", "south beach south tower": "south beach residences", "marina one east tower": "marina one offices", "marina one west tower": "marina one offices", "scotts tower": "the scotts tower",
        "shaw tower": "shaw towers", "mapletree business city ii": "", "duo tower": "duo galleria", "duo residences": "duo residences", "scotts square scotts wing": "", "marina bay sands tower 1": "", "marina bay sands tower 2": "", "marina bay sands tower 3": "",  # the deck on top is drawn by itself
        # no name on the map, but an address: "@number|street"
        "new futura north tower": "@18|leonie hill road", "new futura south tower": "@16|leonie hill road", "commonwealth tower a": "@230|commonwealth avenue", "commonwealth tower b": "@232|commonwealth avenue",
        "canninghill piers tower 1": "@1|clarke quay", "margaret ville": "@20|margaret drive", "twentyone anguilla park": "@21|angullia park", "boulevard view": "@11|cuscaden walk", "the gateway east": "@152|beach road", "the gateway west": "@150|beach road",
        "sculptura ardmore": "the sculptura ardmore"}


def plain(name: str) -> str:
    return re.sub(r"\s+", " ", re.sub(r"[^a-z0-9]+", " ", name.lower().replace("ô", "o"))).strip()


def estate(name: str) -> str:
    return re.sub(r" (north|south|east|west) tower$| (tower|block)( [a-z0-9]{1,3})?$| tower$", "", name)


def read(path: Path = LIST) -> list[dict]:
    with path.open(newline="", encoding="utf8") as f:
        return [{"name": r["name"], "key": plain(r["name"]), "h": float(r["height_m"]), "floors": int(r["floors"]), "year": int(r["year"])} for r in csv.DictReader(f)]


def zones(src: Path = CLIP) -> dict[str, list]:
    out = defaultdict(list)
    for t, g, _ in areas.read(("name",), lambda t: any(k in t for k in ("landuse", "building", "building:part", "tourism", "office", "residential", "shop")) and t.get("landuse") != "construction", src):
        for k in {t.get("name"), t.get("name:en")} - {None}:
            out[plain(k)].append(g)
    return out


def match(rows: list[dict], where: dict[str, list], listed: list[dict]) -> list[tuple[dict, list[int], str]]:
    """(record, rows of its tower, how it went) for every listed building."""
    g = np.array([r["g"] for r in rows], dtype=object)
    mid = shapely.points([(r["e"], r["n"]) for r in rows])
    area = shapely.area(g)
    tree = shapely.STRtree(mid)
    top = np.array([r["h"] for r in rows], float)
    by_block = defaultdict(list)
    for k, r in enumerate(rows):
        if r["block"] and r["source"] == "hdb":
            by_block[r["block"]].append(k)
    groups = defaultdict(list)
    for x in listed:
        key = ALSO.get(x["key"], x["key"])
        if key == "":
            continue
        place = key if key in where else estate(key) if estate(key) in where else re.sub(r"^the ", "", estate(key))
        groups[place].append(x)
    out = []
    for place, xs in list(groups.items()):
        if place.startswith("@"):
            number, road = place[1:].split("|")
            t = [k for k, r in enumerate(rows) if r["source"] != "hdb" and (r["block"] or "") == number and (r["road"] or "").lower() == road and top[k] > 45]
            out += [(x, t, "ok" if t and 0.74 < max(rows[k]["floors"] or x["floors"] for k in t) / x["floors"] < 1.35 else "no tower at this address") for x in xs]
            continue
        inside = set()
        for z in where.get(place, []):
            z = shapely.buffer(z, 2)
            shapely.prepare(z)
            inside |= set(tree.query(z, predicate="intersects").tolist())
        ks = [k for k in inside if area[k] > 120 and top[k] > 45 and rows[k]["style"] not in ("roof", "shell", "tank")]
        if not ks:
            out += [(x, [], "no tower with this name") for x in xs]
            continue
        # rows that touch are one tower
        a, b = shapely.STRtree(g[ks]).query(g[ks], predicate="dwithin", distance=0.5)
        group = list(range(len(ks)))

        def root(i):
            while group[i] != i:
                i = group[i]
            return i
        for i, j in zip(a.tolist(), b.tolist()):
            group[root(i)] = root(j)
        towers = defaultdict(list)
        for i, k in enumerate(ks):
            towers[root(i)].append(k)
        left = sorted(towers.values(), key=lambda t: -max(top[k] for k in t))
        for x in sorted(xs, key=lambda x: -x["h"]):
            block = re.search(r" block ([0-9]+[a-z]?)$", x["key"])
            if block:
                own = [t for t in left if any((rows[k]["block"] or "").lower() == block.group(1) for k in t)]
                t = own[0] if own else None
            else:
                t = left[0] if left else None
            if t is None:
                out.append((x, [], "no tower left"))
                continue
            left.remove(t)
            floors = max((rows[k]["floors"] or 0) if rows[k]["from"].startswith(("OpenStreetMap", "HDB")) else 0 for k in t)  # a guess proves nothing
            if floors and not 0.74 < floors / x["floors"] < 1.35:
                out.append((x, t, f"not used: {floors} floors on the map"))
                continue
            out.append((x, t, "ok"))
    return out


def apply(rows: list[dict], src: Path = CLIP) -> dict:
    result = match(rows, zones(src), read())
    n = {"listed": len(read()), "used": 0, "changed": 0, "not measured": 0}
    for x, ks, how in result:
        if how != "ok":
            continue
        n["used"] += 1
        most = max(rows[k]["h"] for k in ks)
        if any(rows[k]["from"] == "HDB storeys" for k in ks) and abs(x["h"] - 3.5 * x["floors"]) <= 0.51:
            n["not measured"] += 1  # the listed height is just 3.5 m for each storey: HDB's own number of storeys says more
            continue
        f = x["h"] / most
        counted = any(rows[k]["from"] == "OpenStreetMap height" for k in ks)
        if counted and abs(f - 1) < 0.05:
            f = 1.0  # the two agree, and the map knows the steps of the roof
        n["changed"] += f != 1
        for k in ks:
            r = rows[k]
            r["h"] = float(r["h"] * f)
            if (r["low"] or 0) > 45:
                r["low"] = float(r["low"] * f)
            guess = not r["from"].startswith(("OpenStreetMap", "HDB"))
            r["from"] = FROM
            if len(ks) == 1 and (guess or not r["floors"]):
                r["floors"] = x["floors"]
    return n
