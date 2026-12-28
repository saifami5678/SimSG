"""Part 2: the data the game needs besides the map itself.

* `game/data/play.bin`: stations, platforms, exits, where trains and buses stop along their lines, bus stops, and places (shops, hawker centres, clinics...).
* `city_data/{bx}_{by}.js`: for every 500 m tile, the lanes with their links and lights, crossings, the walking network and the doors. Same packs as the map tiles.

Shops keep only their kind and place. Their names are brands, so the game invents its own.
"""
from __future__ import annotations

import gzip
import json
import re
import struct
import time
from collections import Counter, defaultdict
from pathlib import Path

import numpy as np
import osmium
import shapely

from . import db, geo, geom, ground, kerbs, tilefile, travel
from .osm_clip import CLIP
from .paths import ROOT, WORK
from .viewer_pack import _thin

OUT = ROOT / "game" / "data" / "play.bin"
PACKS = ROOT / "city_data"
DM = 0.1
CLASSES = ["motorway", "motorway_link", "trunk", "trunk_link", "primary", "primary_link", "secondary", "secondary_link", "tertiary", "tertiary_link", "unclassified", "residential", "living_street", "road"]
TURNS = "SLRU"
# kind of place: how it is found in OpenStreetMap
KINDS = ["hawker", "food", "cafe", "supermarket", "convenience", "clothes", "electronics", "pharmacy", "clinic", "cinema", "gym", "library", "atm", "hotel", "park", "school", "community", "petrol", "bakery", "books", "mall", "museum", "attraction",
         "worship", "police", "hospital", "bar", "salon", "sports", "toilets", "home goods", "office"]
TAGS = {("amenity", "food_court"): "hawker", ("amenity", "marketplace"): "hawker", ("amenity", "restaurant"): "food", ("amenity", "fast_food"): "food", ("amenity", "cafe"): "cafe", ("amenity", "ice_cream"): "cafe", ("shop", "supermarket"): "supermarket",
        ("shop", "convenience"): "convenience", ("shop", "clothes"): "clothes", ("shop", "shoes"): "clothes", ("shop", "electronics"): "electronics", ("shop", "mobile_phone"): "electronics", ("shop", "computer"): "electronics", ("amenity", "pharmacy"): "pharmacy",
        ("shop", "chemist"): "pharmacy", ("amenity", "clinic"): "clinic", ("amenity", "doctors"): "clinic", ("amenity", "dentist"): "clinic", ("amenity", "cinema"): "cinema", ("leisure", "fitness_centre"): "gym", ("amenity", "library"): "library", ("amenity", "atm"): "atm",
        ("amenity", "bank"): "atm", ("tourism", "hotel"): "hotel", ("leisure", "park"): "park", ("amenity", "school"): "school", ("amenity", "community_centre"): "community", ("amenity", "fuel"): "petrol", ("shop", "bakery"): "bakery", ("shop", "pastry"): "bakery",
        ("shop", "books"): "books", ("shop", "mall"): "mall", ("tourism", "museum"): "museum", ("tourism", "attraction"): "attraction", ("tourism", "viewpoint"): "attraction", ("amenity", "place_of_worship"): "worship", ("amenity", "police"): "police",
        ("amenity", "hospital"): "hospital", ("amenity", "bar"): "bar", ("amenity", "pub"): "bar", ("shop", "hairdresser"): "salon", ("shop", "beauty"): "salon", ("leisure", "sports_centre"): "sports", ("amenity", "toilets"): "toilets", ("shop", "furniture"): "home goods",
        ("shop", "hardware"): "home goods", ("shop", "variety_store"): "home goods"}
# real names are kept only for public places
NAMED = {"park", "library", "community", "museum", "mall", "hospital", "attraction"}
HAWKER_NAME = re.compile(r"(market|food cent|hawker|cooked food)", re.I)


def map_lines(name: str, unit: float) -> list[np.ndarray]:
    """The lines the game draws rides along, read back from map.bin so that the stops fit them exactly."""
    raw = gzip.decompress((ROOT / "game" / "data" / "map.bin").read_bytes())
    n = struct.unpack_from("<I", raw, 4)[0]
    head = json.loads(raw[8:8 + n])
    base = 8 + n
    parts = {p[0]: p for p in head["parts"]}
    def part(k):
        _, kind, at, count = parts[k]
        return np.frombuffer(raw, "<" + kind, count, base + at) if base + at + count * int(kind[1]) <= len(raw) else np.frombuffer(raw, "<" + kind, count, at)
    d, size = part(name).reshape(-1, 3).astype(np.int64), part(name + "Size").astype(int)
    out, at = [], 0
    for s in size:
        out.append(np.cumsum(d[at:at + s], axis=0) * unit)
        at += s
    return out, head


def metres(p: np.ndarray) -> np.ndarray:
    return np.r_[0, np.cumsum(np.hypot(*np.diff(p[:, [0, 2]], axis=0).T))]


def project(p: np.ndarray, m: np.ndarray, x: float, z: float, start: float = 0, stop: float = 1e12) -> tuple[float, float, float, np.ndarray]:
    """Nearest point of a line: metres along it, distance, height, direction."""
    a, b = p[:-1], p[1:]
    d = b[:, [0, 2]] - a[:, [0, 2]]
    q = np.array([x, z]) - a[:, [0, 2]]
    t = np.clip((q * d).sum(1) / np.maximum((d * d).sum(1), 1e-9), 0, 1)
    gap = np.hypot(*(q - d * t[:, None]).T)
    at = m[:-1] + t * np.diff(m)
    gap[(at < start) | (at > stop)] = 1e9
    k = int(gap.argmin())
    if gap[k] < 150 and (at[k] < 0.01 or at[k] > m[-1] - 0.01):  # just past the end of the line: only the distance to the side counts
        u = d[k] / max(np.hypot(*d[k]), 1e-9)
        gap[k] = abs(q[k][0] * u[1] - q[k][1] * u[0])
    return float(at[k]), float(gap[k]), float(a[k, 1] + t[k] * (b[k, 1] - a[k, 1])), d[k] / max(np.hypot(*d[k]), 1e-9)


def extend(con, lines: list[np.ndarray], rides: list[dict]) -> None:
    """Two lines grew on 26 December 2026. The new tracks are on the map, but not yet in the route lists, so they are joined on here."""
    for line, start, finish in (("TEL", "Bayshore", "Sungei Bedok"), ("DTL", "Expo", "Sungei Bedok")):
        track = [geom.unpack(g).astype(float) for (g,) in con.execute("SELECT shape FROM rail_tracks WHERE line=? AND status='open' AND kind='main'", (line,))]
        for i, r in enumerate(rides):
            if r["line"] != line or start not in (r["from"], r["to"]):
                continue
            ahead = r["to"] == start
            for _ in range(2):
                p = lines[i] if ahead else lines[i][::-1]
                gap = lambda q: np.hypot(*(q - p[-1])[[0, 2]])  # noqa: B023, E731
                way = p[-1] - p[-2]
                fresh = lambda q: np.hypot(*(p - q[-1])[:, [0, 2]].T).min() > 150  # noqa: B023, E731  (not a track we came from)
                near = [q for t in track for q in (t, t[::-1]) if gap(q[0]) < 45 and ((q[1] - q[0]) * way).sum() > 0 and fresh(q)]
                if not near:
                    break
                q = min(near, key=lambda q: gap(q[0]))
                p = np.concatenate([p, q[1:]])
                lines[i] = p if ahead else p[::-1]
            r["name"] = r["name"].replace(start, finish)


def trains(con, w: tilefile.Writer) -> None:
    lines, head = map_lines("ride", 0.1)
    extend(con, lines, head["rides"])
    st = con.execute("SELECT code, name_en, name_zh, name_ms, name_ta, x, z, layout, status FROM stations").fetchall()
    number = {r[0]: i for i, r in enumerate(st)}
    w.meta["stations"] = [[r[0], r[1], r[2] or r[1], r[3] or r[1], r[4] or r[1], round(r[5], 1), round(r[6], 1), r[7] or "", int(r[8] == "open")] for r in st]
    w.meta["exits"] = [[number[c], l, round(x, 1), round(y, 2), round(z, 1)] for c, l, x, y, z in con.execute("SELECT station_code, label, x, y, z FROM station_exits") if c in number]
    plats, pts, size = [], [], []
    for code, line, direction, level, g, width, side, kind, structure in con.execute("SELECT station_code, line, direction, level, geom3d, width, side, kind, structure FROM platforms"):
        p = geom.unpack(g).astype(float)
        s = json.loads(side)
        plats.append([number[code], line, direction, round(level, 2), round(width, 2), s[0], s[1], kind, structure])
        pts.append(p)
        size.append(len(p))
    w.meta["platforms"] = plats
    w.add("plat", np.rint(np.concatenate(pts) / DM), "i4", 3)
    w.add("platSize", size, "u1")
    out = []
    for i, r in enumerate(head["rides"]):
        p = lines[i]
        m = metres(p)
        stops = {}
        for k, q in enumerate(plats):
            if q[1] != r["line"]:
                continue
            mid = pts[k][len(pts[k]) // 2] if len(pts[k]) % 2 else (pts[k][len(pts[k]) // 2 - 1] + pts[k][len(pts[k]) // 2]) / 2
            ends = [mid]
            for e in ends:
                at, gap, y, d = project(p, m, e[0], e[2])
                if gap < 2.9 and abs(y - q[3]) < 4.5:
                    # is the platform on the left (0) or the right (1), looking ahead?
                    right = int(d[0] * q[6] - d[1] * q[5] > 0)
                    found = [(at, k, right, gap)]
                    if m[-1] - m[0] > 3000 and np.hypot(*(p[0] - p[-1])[[0, 2]]) < 400:  # a loop may pass twice, at both ends
                        for lo, hi in ((0, at - 400), (at + 400, 1e12)):
                            a2, g2, y2, _ = project(p, m, e[0], e[2], lo, hi)
                            if g2 < 2.9 and abs(y2 - q[3]) < 4.5:
                                found.append((a2, k, right, g2))
                    for f in found:
                        key = (q[0], round(f[0] / 300))
                        near = [s for s in stops if s[0] == q[0] and abs(stops[s][0] - f[0]) < 300]
                        if near and stops[near[0]][3] <= f[3]:
                            continue
                        for s in near:
                            del stops[s]
                        stops[key] = f
        row = sorted((v[0], s[0], v[1], v[2]) for s, v in stops.items())
        if row and m[-1] > 1500 and np.hypot(*(p[0] - p[-1])[[0, 2]]) < 400 and (row[0][1] != row[-1][1]) and row[0][0] < 1500:
            row.append((float(m[-1]) + min(0.0, row[0][0] - 1), *row[0][1:]))  # a loop comes back to where it started
        out.append({"ride": i, "line": r["line"], "name": r["name"], "stops": [[s, round(at, 1), k, right] for at, s, k, right in row], "km": round(float(m[-1]) / 1000, 2)})
        print(f"  {r['line']:9}{r['name'][:52]:54}{len(row):3} stops")
    w.meta["trains"] = out
    w.add("train", np.rint(np.concatenate(lines) / DM), "i4", 3)
    w.add("trainSize", [len(p) for p in lines], "u2")


def in_order(p: np.ndarray, m: np.ndarray, points: list[tuple[float, float]]) -> list[tuple[float, float] | None]:
    """Match every stop to a place on the line so that they stay in order and close to it. A road can be used twice."""
    a, b = p[:-1], p[1:]
    d = b[:, [0, 2]] - a[:, [0, 2]]
    dd = np.maximum((d * d).sum(1), 1e-9)
    best = [(0.0, -1.0, None, None)]  # cost, metres, way back, what was chosen
    for x, z in points:
        q = np.array([x, z]) - a[:, [0, 2]]
        t = np.clip((q * d).sum(1) / dd, 0, 1)
        gap = np.hypot(*(q - d * t[:, None]).T)
        at = m[:-1] + t * np.diff(m)
        choice = []
        for k in np.argsort(gap)[:400]:
            if gap[k] > 90 or len(choice) >= 7:
                break
            if all(abs(at[k] - c[0]) > 120 for c in choice):
                choice.append((float(at[k]), float(gap[k]), float(a[k, 1] + t[k] * (b[k, 1] - a[k, 1]))))
        new = [(c + 120, last, (c, last, back, what), None) for c, last, back, what in best]  # leave this stop out
        for where, off, y in choice:
            ok = [s for s in best if s[1] < where - 1 or s[1] < 0]
            if ok:
                s = min(ok, key=lambda s: s[0])
                new.append((s[0] + off, where, s, (where, y)))
        new.sort(key=lambda s: s[0])
        best = new[:24]
    s, out = best[0], []
    while s[2] is not None:
        out.append(s[3])
        s = s[2]
    return out[::-1]


def buses(con, w: tilefile.Writer) -> None:
    lines, head = map_lines("bus", 0.2)
    stops = con.execute("SELECT code, name, road, x, z FROM bus_stops ORDER BY code").fetchall()
    number = {r[0]: i for i, r in enumerate(stops)}
    heights = np.zeros(len(stops))
    order, at, size = [], [], []
    bad, missed = 0, defaultdict(int)
    for i, (service, direction, *_ ) in enumerate(head["buses"]):
        p = lines[i]
        m = metres(p)
        codes = [number[c] for (c,) in con.execute("SELECT stop_code FROM bus_patterns WHERE service=? AND direction=? ORDER BY seq", (service, direction)) if c in number]
        got = in_order(p, m, [(stops[k][3], stops[k][4]) for k in codes])
        n = 0
        for k, hit in zip(codes, got):
            if hit is None:
                bad += 1
                missed[service] += 1
                continue
            order.append(k)
            at.append(round(hit[0]))
            heights[k] = hit[1]
            n += 1
        size.append(n)
    w.add("busStop", order, "u2")
    w.add("busAt", at, "i4", 1)
    w.add("busStops", size, "u1")
    who = operators(sorted({b[0] for b in head["buses"]}))
    w.meta["operators"] = who
    print(f"  {len(who)} of {len({b[0] for b in head['buses']})} bus services with a known company: {Counter(who.values())}")
    w.meta["stops"] = [[c, n, r, round(x, 1), round(float(h), 1), round(z, 1)] for (c, n, r, x, z), h in zip(stops, heights)]
    print(f"  {len(order):,} bus stop calls placed, {bad} not: {sorted(missed.items(), key=lambda t: -t[1])[:12]}")


def operators(services: list[str], src: Path = CLIP) -> dict[str, str]:
    """Which company runs each bus service, as mapped on OpenStreetMap."""
    short = {"sbs transit": "SBS Transit", "smrt buses": "SMRT Buses", "smrt": "SMRT Buses", "tower transit singapore": "Tower Transit", "tower transit": "Tower Transit", "go-ahead singapore": "Go-Ahead Singapore", "go ahead singapore": "Go-Ahead Singapore"}
    votes: dict[str, Counter] = defaultdict(Counter)
    for r in osmium.FileProcessor(str(src), osmium.osm.RELATION).with_filter(osmium.filter.TagFilter(("route", "bus"))):
        name = short.get((r.tags.get("operator") or "").split(";")[0].strip().lower())
        if name and r.tags.get("ref"):
            votes[r.tags["ref"].strip().upper()][name] += 1
    return {s: votes[s.upper()].most_common(1)[0][0] for s in services if s.upper() in votes}


def places(con, w: tilefile.Writer) -> None:
    rows = con.execute("SELECT id, name, geom, door_x, door_z, base_m, style FROM buildings WHERE style<>'shell' AND geom IS NOT NULL").fetchall()
    shape = shapely.from_wkb(np.array([r[2] for r in rows], dtype=object))
    tree = shapely.STRtree(shape)
    secret = [shapely.from_wkb(g) for (g,) in con.execute("SELECT geom FROM buildings WHERE style='shell'")]
    hide = shapely.STRtree(secret) if secret else None
    seen, inside = [], defaultdict(list)
    fp = osmium.FileProcessor(str(CLIP)).with_locations().with_filter(osmium.filter.KeyFilter("shop", "amenity", "leisure", "tourism"))
    for o in fp:
        kind = next((TAGS[(k, o.tags.get(k))] for k in ("amenity", "shop", "leisure", "tourism") if (k, o.tags.get(k)) in TAGS), None)
        if not kind or o.tags.get("access") in ("private", "no"):
            continue
        if o.is_node():
            lon, lat = o.location.lon, o.location.lat
        elif o.is_way():
            q = [(n.location.lon, n.location.lat) for n in o.nodes if n.location.valid()]
            if not q:
                continue
            lon, lat = np.mean(q, axis=0)
        else:
            continue
        e, n = geo.to_svy21(float(lon), float(lat))
        name = o.tags.get("name:en") or o.tags.get("name") or ""
        if kind == "hawker" and not HAWKER_NAME.search(name):
            name = ""
        elif kind not in NAMED and kind != "hawker":
            name = ""
        pt = shapely.Point(e, n)
        if hide is not None and len(hide.query(pt.buffer(15), predicate="intersects")):
            continue
        hit = tree.query(pt, predicate="intersects")
        b = int(hit[0]) if len(hit) else -1
        if b < 0 and kind not in ("park", "attraction", "toilets", "petrol", "school", "sports"):
            near = tree.query_nearest(pt, max_distance=25)
            b = int(near[0]) if len(near) else -1
        seen.append([kind, float(e), float(n), name, b])
        if b >= 0:
            inside[b].append(len(seen) - 1)
    out, names = [], {"": 0}
    def text(s):
        return names.setdefault(s, len(names))
    for b, list_ in inside.items():
        what = [seen[i] for i in list_]
        shops = [s for s in what if s[0] not in ("atm", "toilets", "park", "school", "mall")]
        mall = next((s for s in what if s[0] == "mall"), None)
        edge = shape[b].exterior if shape[b].geom_type == "Polygon" else max(shape[b].geoms, key=lambda g: g.area).exterior
        if mall or len(shops) >= 5:
            r = rows[b]
            name = (mall and mall[3]) or r[1] or ""
            x, z = r[3], r[4]
            if x is None:
                q = edge.interpolate(0)
                x, z = q.x - geo.ORIGIN_E, geo.ORIGIN_N - q.y
            content = sum(1 << KINDS.index(k) for k in {s[0] for s in what if KINDS.index(s[0]) < 31})
            out.append((KINDS.index("mall"), x, z, text(name), content, min(255, len(shops))))
            for s in what:
                if s[0] == "hawker" and s[3]:
                    out.append((KINDS.index("hawker"), s[1] - geo.ORIGIN_E, geo.ORIGIN_N - s[2], text(s[3]), 0, 0))
            continue
        for s in what:
            q = edge.interpolate(edge.project(shapely.Point(s[1], s[2])))
            c = shapely.centroid(shape[b])
            d = np.array([q.x - s[1], q.y - s[2]])
            if np.hypot(*d) < 0.05:
                d = np.array([q.x - c.x, q.y - c.y])
            d = d / max(np.hypot(*d), 1e-6)
            if not shapely.contains(shape[b], shapely.Point(s[1], s[2])):
                d = -d
            out.append((KINDS.index(s[0]), q.x + d[0] * 0.9 - geo.ORIGIN_E, geo.ORIGIN_N - q.y - d[1] * 0.9, text(s[3]), 0, 0))
    out += [(KINDS.index(s[0]), s[1] - geo.ORIGIN_E, geo.ORIGIN_N - s[2], text(s[3]), 0, 0) for s in seen if s[4] < 0]
    a = np.array(out, float)
    w.add("placeKind", a[:, 0], "u1")
    w.add("placeXZ", np.rint(a[:, 1:3] / DM), "i4", 2)
    w.add("placeName", a[:, 3], "u2")
    w.add("placeHas", a[:, 4], "u4")
    w.add("placeShops", a[:, 5], "u1")
    w.meta["placeNames"] = list(names)
    w.meta["placeKinds"] = KINDS
    print("  " + ", ".join(f"{k} {int((a[:, 0] == i).sum())}" for i, k in enumerate(KINDS)))


def lanes(con) -> dict[tuple[int, int], tilefile.Writer]:
    """Everything that belongs to one tile."""
    tiles: dict[tuple[int, int], dict] = defaultdict(lambda: defaultdict(list))
    where = lambda x, z: (int((x + geo.ORIGIN_E) // 500), int((geo.ORIGIN_N - z) // 500))  # noqa: E731
    local = lambda p, t: np.column_stack([np.rint((p[:, 0] + geo.ORIGIN_E - t[0] * 500) / DM), np.rint((geo.ORIGIN_N - p[:, 2] - t[1] * 500) / DM), np.rint(p[:, 1] / DM)]).astype(int)  # noqa: E731
    signal, group = {}, {}
    masks = defaultdict(int)
    raw = con.execute("SELECT x, y, z, lanes_json, phase, junction, heading, id FROM signals").fetchall()
    for x, y, z, ls, phase, junction, heading, _ in raw:
        j = group.setdefault(junction, len(group))
        masks[j] |= 1 << (ord(phase) - 65)
    lamp, green = {}, {}  # what a signal and a crossing show
    for x, y, z, ls, phase, junction, heading, number in raw:
        j = group[junction]
        lamp[number] = (j, masks[j], ord(phase) - 65)
        t = where(x, z)
        row = tiles[t]
        row["signal"] += local(np.array([[x, y, z]]), t)[0].tolist()
        row["signalInfo"] += [j, masks[j], ord(phase) - 65, int(round((heading or 0) / 360 * 256)) % 256]
        for l in json.loads(ls):
            signal[l] = (j, ord(phase) - 65, masks[j], x, z)
    zebra = {}
    for x, y, z, kind, ls, number in con.execute("SELECT x, y, z, kind, lanes_json, id FROM crossings"):
        ls = json.loads(ls)
        t = where(x, z)
        s = next((signal[l] for l in ls if l in signal), None)
        if s:
            green[number] = (s[0], s[2], s[1])
        tiles[t]["cross"] += local(np.array([[x, y, z]]), t)[0].tolist()
        tiles[t]["crossInfo"] += [{"plain": 0, "signals": 1, "zebra": 2}[kind], s[0] if s else 0, s[1] if s else 255, s[2] if s else 0]
        if kind == "zebra":
            for l in ls:
                zebra[l] = (x, z)
    for x, y, z, face, kind, sig, cross in con.execute("SELECT f.x, f.y, f.z, f.heading, h.kind, h.signal, h.crossing FROM signal_heads h JOIN furniture f ON f.id = h.furniture"):
        show = lamp.get(sig) or green.get(cross)
        if show:
            row = tiles[where(x, z)]
            row["head"] += local(np.array([[x, y, z]]), where(x, z))[0].tolist()
            row["headInfo"] += [kind, *show, int(round((face or 0) / 360 * 256)) % 256]
    links = defaultdict(list)
    good = {}
    for i, c, speed, name in con.execute("SELECT id, class, speed_kmh, name FROM roads WHERE status='open' AND hidden=0"):
        if c in CLASSES:
            good[i] = (CLASSES.index(c), speed or 50)
    keep = {i: r for i, r in con.execute("SELECT id, road_id FROM lanes") if r in good}
    for a, b, turn in con.execute("SELECT from_lane, to_lane, turn FROM lane_links"):
        if a in keep and b in keep:
            links[a].append((b, TURNS.index(turn)))
    count = 0
    for i, road, idx, kind, g in con.execute("SELECT id, road_id, idx, kind, geom3d FROM lanes ORDER BY id"):
        if i not in keep:
            continue
        p = geom.unpack(g).astype(float)
        if len(p) > 2:
            p = p[_thin(p, np.array([0, len(p)]), 0.15)]
        p = p[:250]
        t = where(p[0, 0], p[0, 2])
        r = tiles[t]
        r["lane"].append(local(p, t))
        r["laneSize"].append(len(p))
        r["laneId"].append(i)
        c, speed = good[road]
        r["laneInfo"] += [c, int(speed), idx, 1 if kind == "bus" else 0]
        s = signal.get(i)
        m = metres(p)
        q = 65535
        if s:
            q = int(round(project(p, m, s[3], s[4])[0] * 10))
            if m[-1] * 10 - q < 80:
                q = max(0, int(m[-1] * 10) - 5)
        elif i in zebra:
            q = int(round(project(p, m, *zebra[i])[0] * 10))
        r["laneStop"].append(min(q, 65535))
        r["laneLight"] += [s[0], s[2], s[1]] if s else [0, 0, 254 if i in zebra else 255]
        l = links.get(i, [])[:15]
        r["linkCount"].append(len(l))
        for b, turn in l:
            r["linkTo"].append(b)
            r["linkTurn"].append(turn)
        count += 1
    print(f"  {count:,} lanes, {len(group):,} junctions with lights")
    return tiles, where, local


def walking(tiles, where, local) -> None:
    """Join the many short links of the walking network into longer lines between forks."""
    d = np.load(WORK / "walk.npz")
    raw = d["place"].astype(float)  # easting, northing, height
    place = np.column_stack([raw[:, 0] - geo.ORIGIN_E, raw[:, 2], geo.ORIGIN_N - raw[:, 1]])
    a, b, kind = d["a"].astype(np.int64), d["b"].astype(np.int64), d["kind"]
    n = len(place)
    # people walk on the real pavement: points of footpaths that lie beside it move onto it
    streets = kerbs.Streets()
    if streets:
        plain = np.ones(n, bool)
        for e in (a, b):
            plain[e[~np.isin(kind & 15, (0, 2, 7))]] = False
        # subways and bridges stay where they are
        level = np.abs(ground.Ground.load(ground.WORK / "fit.npz").at(raw[:, 0], raw[:, 1]) - raw[:, 2]) < 0.6
        deep = ~level
        for e, f in ((a, b), (b, a)):  # nor do the ends of their ramps
            plain[e[deep[f]]] = False
        foot = np.flatnonzero(plain & level & (np.bincount(np.r_[a, b], minlength=n) > 0))
        moved = streets.onto_pavement(raw[foot, :2])
        far = np.hypot(*(moved - raw[foot, :2]).T)
        place[foot, 0], place[foot, 2] = moved[:, 0] - geo.ORIGIN_E, geo.ORIGIN_N - moved[:, 1]
        print(f"  {np.count_nonzero(far > 0.05):,} of {len(foot):,} points of footpaths moved onto the pavement, {far[far > 0.05].mean():.1f} m on average")
    deg = np.bincount(np.r_[a, b], minlength=n)
    ends = np.r_[a, b]
    other = np.r_[b, a]
    edge = np.r_[np.arange(len(a)), np.arange(len(a))]
    order = np.argsort(ends, kind="stable")
    first = np.r_[0, np.cumsum(deg)]
    other, edge = other[order].tolist(), edge[order].tolist()
    first_, deg_, kind_ = first.tolist(), deg.tolist(), kind.tolist()
    # an anchor is a fork, an end, or a place where the kind of way changes
    k0 = kind[np.array(edge)[np.minimum(first[:-1], len(edge) - 1)]]
    k1 = kind[np.array(edge)[np.minimum(first[:-1] + 1, len(edge) - 1)]]
    anchor = ((deg != 2) | (k0 != k1)).tolist()
    used = bytearray(len(a))
    chains, total = 0, 0
    small, seats = [], []  # streets with only a middle line, and where their numbers go
    for s in range(n):
        if not anchor[s]:
            continue
        for q in range(first_[s], first_[s + 1]):
            e = edge[q]
            if used[e]:
                continue
            used[e] = 1
            v = other[q]
            line = [s, v]
            while not anchor[v]:
                f = first_[v]
                g = f if edge[f] != e else f + 1
                e = edge[g]
                if used[e]:
                    break
                used[e] = 1
                v = other[g]
                line.append(v)
            p = place[line]
            if len(p) > 2:
                p = p[_thin(p, np.array([0, len(p)]), 0.2)]
            for c in range(0, len(p) - 1, 200):
                piece = p[c:c + 201]
                t = where(piece[0, 0], piece[0, 2])
                r = tiles[t]
                r["walk"].append(local(piece, t))
                r["walkSize"].append(len(piece))
                r["walkKind"].append(kind_[e])
                r["walkOff"] += [0, 0]
                if kind_[e] & 15 == 4:
                    small.append(np.column_stack([piece[:, 0] + geo.ORIGIN_E, geo.ORIGIN_N - piece[:, 2]]))
                    seats.append((r["walkOff"], len(r["walkOff"]) - 2))
                chains += 1
                total += len(piece)
    off, safe = streets.sides(small)
    for (row, at), o, k in zip(seats, off, safe, strict=True):
        for way in (0, 1):  # decimetres; odd numbers say that there is a pavement
            row[at + way] = int(round(o[way] * 5)) * 2 + int(k[way])
    print(f"  {len(small):,} walking links along streets without a drawn footpath: {safe[:, 0].mean():.0%} have a pavement beside them")
    print(f"  {chains:,} walking links with {total:,} points")


def doors(con, tiles, where, local) -> None:
    for name, block, street, style, storeys, x, z, y, use in con.execute("SELECT name, block_no, street, style, storeys, door_x, door_z, base_m, use FROM buildings WHERE door_x IS NOT NULL AND style NOT IN ('shell','roof','tank')"):
        t = where(x, z)
        r = tiles[t]
        r["door"] += local(np.array([[x, y, z]]), t)[0].tolist()
        label = f"Blk {block} {nice(street)}" if block and street and style.startswith("hdb") else (name or (f"{block} {nice(street)}" if block and street else ""))
        r["names"].append(label)
        r["doorStyle"].append(STYLES.index(style) if style in STYLES else 15)
        r["doorStoreys"].append(min(255, storeys or 1))


STYLES = ["hdb slab", "hdb point", "condo", "landed", "shophouse", "office", "mall", "factory", "school", "worship", "public", "hotel", "carpark", "roof", "station", "small"]  # the same numbers as in the map tiles


def nice(street: str) -> str:
    return " ".join(w if any(c.isdigit() for c in w) else w.capitalize() for w in street.split()) if street.isupper() else street


def run(small: bool = False) -> None:
    """`small`: only play.bin, not the packs of the tiles."""
    con = db.connect()
    start = time.time()
    w = tilefile.Writer()
    trains(con, w)
    buses(con, w)
    places(con, w)
    travel.add(w, con)
    OUT.write_bytes(gzip.compress(w.to_bytes(), 9, mtime=0))
    print(f"  play.bin {OUT.stat().st_size / 1e6:.2f} MB, {time.time() - start:.0f} s")
    if small:
        return
    tiles, where, local = lanes(con)
    walking(tiles, where, local)
    doors(con, tiles, where, local)
    PACKS.mkdir(exist_ok=True)
    packs = defaultdict(dict)
    for t, r in tiles.items():
        w = tilefile.Writer()
        names = {"": 0}
        if r["names"]:
            w.meta["names"] = names
            w.add("doorName", [names.setdefault(s, len(names)) for s in r["names"]], "u2")
            w.meta["names"] = list(names)[1:]
        else:
            w.meta["names"] = []
        join = lambda k: np.concatenate(r[k]) if r[k] else []  # noqa: E731
        w.add("lane", join("lane"), "i2", 3)
        w.add("laneId", r["laneId"], "i4", 1)
        w.add("linkTo", r["linkTo"], "i4", 1)
        w.add("walk", join("walk"), "i2", 3)
        w.add("walkOff", r["walkOff"], "i1", 2)
        w.add("door", r["door"], "i2", 3)
        w.add("signal", r["signal"], "i2", 3)
        w.add("cross", r["cross"], "i2", 3)
        w.add("head", r["head"], "i2", 3)
        w.add("headInfo", r["headInfo"], "u2", 5)
        for k, kind in (("laneSize", "u1"), ("laneInfo", "u1"), ("laneStop", "u2"), ("laneLight", "u2"), ("linkCount", "u1"), ("linkTurn", "u1"), ("walkSize", "u1"), ("walkKind", "u1"), ("doorStyle", "u1"), ("doorStoreys", "u1"), ("signalInfo", "u2"), ("crossInfo", "u2")):
            w.add(k, r[k], kind)
        packs[tilefile.pack_of(t)][f"{t[0]}_{t[1]}"] = w.to_bytes()
    total = 0
    for old in PACKS.glob("*.js"):
        old.unlink()
    for name, group in packs.items():
        path = PACKS / f"{name[0]}_{name[1]}.js"
        total += tilefile.write_pack(path, group)
        path.write_text(path.read_text(encoding="ascii").replace("sgPack(", "sgData(", 1), encoding="ascii")
    print(f"  {len(packs)} packs, {total / 1e6:.1f} MB, {time.time() - start:.0f} s")


if __name__ == "__main__":
    import sys
    run("--small" in sys.argv)
