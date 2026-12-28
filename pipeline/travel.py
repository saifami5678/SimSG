"""Changi Airport and the harbours: runways, taxiways, stands, jet bridges and ferry routes, all from OpenStreetMap at their real places. Goes into play.bin.

Military and private airfields are left out: only what a passenger sees is named."""
from __future__ import annotations

from collections import Counter, defaultdict

import numpy as np
import osmium
import shapely
from scipy.spatial import cKDTree

from . import geo
from .osm_clip import CLIP
from .paths import WORK

AIRPORT = (14000, 18400, -11600, -3400)  # x from, to, z from, to: the public side of Changi
RUNWAYS = {"02L/20R", "02C/20C"}
# ferry routes that people can ride: name in the map, and what the game calls the two ends
FERRIES = {
    "Pulau Ubin - Changi Village": ("Changi Point", "Pulau Ubin"),
    "Marina South Pier - St John's Island": ("Marina South Pier", "St John's Island"),
    "St John's Island - Kusu Island": ("St John's Island", "Kusu Island"),
    "Kusu Island - Marina South Pier": ("Kusu Island", "Marina South Pier"),
    "Tanah Merah (Singapore) - Desaru Coast Ferry Terminal (Desaru, Johor, Malaysia)": ("Tanah Merah", "Desaru, Malaysia"),
    "Batam Centre (Kota Batam, Indonesia) - Harbourfront (Singapore)": ("HarbourFront", "Batam, Indonesia"),
}


def _xy(nodes) -> np.ndarray:
    e, n = geo.to_svy21(np.array([v.lon for v in nodes]), np.array([v.lat for v in nodes]))
    return np.column_stack([np.asarray(e) - geo.ORIGIN_E, geo.ORIGIN_N - np.asarray(n)])


def _even(p: np.ndarray, step: float) -> np.ndarray:
    d = np.r_[0, np.cumsum(np.hypot(*np.diff(p, axis=0).T))]
    n = max(1, int(round(d[-1] / step)))
    at = np.linspace(0, d[-1], n + 1)
    return np.column_stack([np.interp(at, d, p[:, 0]), np.interp(at, d, p[:, 1])])


def read(src=CLIP) -> dict:
    ways = defaultdict(list)
    for o in osmium.FileProcessor(str(src)).with_locations():
        t = o.tags
        if o.is_node():
            if t.get("man_made") == "crane":
                ways["crane"].append(_xy([o.location])[0])
            if t.get("aeroway") == "gate" and "ref" in t:
                ways["gate"].append((t["ref"], _xy([o.location])[0]))
            continue
        if not o.is_way():
            continue
        nodes = [n for n in o.nodes if n.location.valid()]
        if len(nodes) < 2:
            continue
        kind = t.get("aeroway")
        if kind in ("runway", "taxiway", "taxilane", "parking_position", "jet_bridge", "terminal"):
            ways[kind].append((t.get("ref") or t.get("name") or "", _xy(nodes), [n.ref for n in nodes], t.get("width")))
        elif (t.get("man_made") == "pier" or t.get("amenity") == "ferry_terminal" or t.get("floating") == "yes") and len(nodes) > 1:
            ways["pier"].append((_xy(nodes), o.is_closed()))
        elif t.get("seamark:type") == "anchorage" and o.is_closed():
            ways["anchorage"].append(_xy(nodes))
        elif t.get("route") == "ferry" and t.get("name") in FERRIES:
            ways["ferry"].append((t["name"], _xy(nodes)))
    return ways


def inside(p: np.ndarray, box=AIRPORT) -> bool:
    return bool(((p[:, 0] > box[0]) & (p[:, 0] < box[1]) & (p[:, 1] > box[2]) & (p[:, 1] < box[3])).all())


def build(ways: dict) -> dict:
    # ---- taxiways: a net of points
    spot: dict[int, int] = {}
    place: list = []
    edges: list[tuple[int, int, int]] = []

    def node(ref, p) -> int:
        k = spot.get(ref)
        if k is None:
            k = spot[ref] = len(place)
            place.append(p)
        return k

    runways = [(ref, p) for ref, p, _, _ in ways["runway"] if ref in RUNWAYS]
    for kind, code in (("taxiway", 0), ("taxilane", 0), ("runway", 1), ("parking_position", 2)):
        for ref, p, refs, _ in ways[kind]:
            if not inside(p) or (code == 1 and ref not in RUNWAYS):
                continue
            ids = [node(r, q) for r, q in zip(refs, p, strict=True)]
            edges += [(a, b, code) for a, b in zip(ids, ids[1:], strict=False) if a != b]
    place = np.array(place)
    # only the part that hangs together with the runways counts
    near = defaultdict(list)
    for a, b, c in edges:
        near[a].append((b, c))
        near[b].append((a, c))
    first = next(a for a, _, c in edges if c == 1)
    seen, todo = {first}, [first]
    while todo:
        for b, _ in near[todo.pop()]:
            if b not in seen:
                seen.add(b)
                todo.append(b)
    edges = [e for e in edges if e[0] in seen]
    # ---- stands: a parking line has one end on the taxiway. The nose stops at the other
    on_way = Counter()
    for a, b, c in edges:
        if c < 2:
            on_way[a] += 1
            on_way[b] += 1
    gates = ways["gate"]
    tree = cKDTree([g[1] for g in gates]) if gates else None
    stands = []
    for ref, p, refs, _ in ways["parking_position"]:
        if not ref or not inside(p) or refs[0] not in spot or spot[refs[0]] not in seen:
            continue
        a, b = spot[refs[0]], spot[refs[-1]]
        if on_way[b] and not on_way[a]:
            p, a, b = p[::-1], b, a
        elif not on_way[a]:
            continue
        run = p[-1] - p[-2] if np.hypot(*(p[-1] - p[-2])) > 3 else p[-1] - p[max(0, len(p) - 3)]
        gate = ""
        if tree:
            d, k = tree.query(p[-1])
            gate = gates[k][0] if d < 60 else ""
        stands.append({"ref": gate or ref, "bridge": bool(gate), "x": float(p[-1][0]), "z": float(p[-1][1]), "h": float(np.degrees(np.arctan2(run[0], -run[1])) % 360), "node": b, "way": a})
    # how much room there is decides how large a plane may be
    at = np.array([(s["x"], s["z"]) for s in stands])
    gap = cKDTree(at).query(at, k=2)[0][:, 1]
    keep, used = [], set()
    for s, g in zip(stands, gap, strict=True):
        s["wide"] = int(g > 52)
        if g < 26 and any(np.hypot(s["x"] - q["x"], s["z"] - q["z"]) < 26 for q in keep):
            continue  # two lines for different planes on one stand: one is enough
        if s["ref"] in used:
            s["ref"] = ""
        used.add(s["ref"])
        keep.append(s)
    # ---- jet bridges
    bridges = [_even(p, 15) for _, p, _, _ in ways["jet_bridge"] if inside(p) and np.hypot(*np.diff(p, axis=0).T).sum() > 8 and not np.allclose(p[0], p[-1])]
    # ---- ferry routes, in the direction of their name
    ferries = []
    for name, p in ways["ferry"]:
        a, b = FERRIES[name]
        ferries.append((a, b, p))
    return {"place": place, "edges": edges, "stands": keep, "runways": [(r, p[0], p[-1]) for r, p in runways], "bridges": bridges, "ferries": ferries,
            "terminals": [(r, p.mean(axis=0)) for r, p, _, _ in ways["terminal"] if r.startswith("Changi Airport Terminal") and not r.endswith("5")]}


def harbour(ways: dict, sea) -> dict:
    """Cranes on the quays, the ships that lie under them, and the ships that wait at anchor. `sea(p)` says which places are open water."""
    p = np.array(ways["crane"]).reshape(-1, 2)
    cranes, ships = [], []
    left = set(range(len(p)))
    tree = cKDTree(p) if len(p) else None
    while left:
        row, todo = [], [left.pop()]
        while todo:
            k = todo.pop()
            row.append(k)
            for j in tree.query_ball_point(p[k], 170):
                if j in left:
                    left.remove(j)
                    todo.append(j)
        q = p[row]
        mid = q.mean(axis=0)
        if len(q) < 3:
            continue
        u = np.linalg.svd(q - mid)[2][0]
        if np.abs((q - mid) @ [-u[1], u[0]]).max() > 60:
            continue  # not in one row along a quay
        out = np.array([-u[1], u[0]])
        wet = [sea(q + s * out * 55).mean() for s in (1, -1)]
        if max(wet) < 0.5:
            continue
        out = out if wet[0] >= wet[1] else -out
        h = float(np.degrees(np.arctan2(out[0], -out[1])) % 360)  # the arm points to the water
        cranes += [(float(a), float(b), h) for a, b in q]
        along = np.sort((q - mid) @ u)
        # one ship for every four cranes or so, side on to the quay
        for at in np.arange(along[0] + 130, along[-1] - 60, 370):
            ships.append((*(float(v) for v in mid + u * at + out * 52), float(np.degrees(np.arctan2(u[0], -u[1])) % 360), 0))
    r = np.random.default_rng(5)
    for a in ways["anchorage"]:
        box = np.r_[a.min(axis=0), a.max(axis=0)]
        shape = shapely.Polygon(a)
        if not shape.is_valid or shape.area < 3e5:
            continue
        x, z = np.meshgrid(np.arange(box[0] + 300, box[2], 720), np.arange(box[1] + 300, box[3], 720))
        q = np.column_stack([x.ravel(), z.ravel()]) + r.uniform(-170, 170, (x.size, 2))
        ok = shapely.contains_xy(shape, q[:, 0], q[:, 1]) & sea(q) & (r.random(len(q)) < 0.62)
        ships += [(float(x), float(z), float(r.normal(65, 16) % 360), int(r.integers(1, 4))) for x, z in q[ok]]
    # none on top of another
    keep: list = []
    for s in ships:
        if all(np.hypot(s[0] - q[0], s[1] - q[1]) > 260 for q in keep):
            keep.append(s)
    return {"cranes": cranes, "ships": keep}


def stacks(cranes: list, con, src=CLIP) -> np.ndarray:
    """Containers in the yards behind the quays, in rows along the quay. Which box stands where is made up: only the yards are real. x, z, direction, kind."""
    from . import areas, kerbs
    if not cranes:
        return np.zeros((0, 4))
    yards = [g for _, g, _ in areas.read(("industrial",), lambda t: t.get("industrial") in ("port", "container_terminal"), src)]
    c = np.array(cranes)
    tree = cKDTree(c[:, :2])
    streets = kerbs.Streets()
    houses = [shapely.from_wkb(g) for (g,) in con.execute("SELECT geom FROM buildings WHERE style NOT IN ('roof')")]
    built = shapely.STRtree(houses)
    wet = [shapely.from_wkb(g) for (g,) in con.execute("SELECT geom FROM water")]
    pools = shapely.STRtree(wet)
    r = np.random.default_rng(11)
    out: list = []
    seen: set = set()
    for g in yards:
        m = g.centroid
        d, _ = tree.query([m.x - geo.ORIGIN_E, geo.ORIGIN_N - m.y])
        near = [k for k in range(len(c)) if g.buffer(60).contains(shapely.Point(c[k, 0] + geo.ORIGIN_E, geo.ORIGIN_N - c[k, 1]))]
        if len(near) < 3:
            continue
        h = np.radians(np.median(c[near, 2]) + 90)
        u, v = np.array([np.sin(h), np.cos(h)]), np.array([np.cos(h), -np.sin(h)])
        inner = shapely.make_valid(g).buffer(-14)
        if inner.is_empty:
            continue
        box = shapely.get_coordinates(inner)
        a, b = box @ u, box @ v
        # blocks of four pieces along the quay, with a lane for the lorries after every block and between the rows
        for q in np.arange(b.min() + 75, b.max(), 27.0):
            for k, s in enumerate(np.arange(a.min(), a.max(), 39.0)):
                if k % 5 == 4 or r.random() < 0.24:
                    continue
                p = u * s + v * q
                spot = (round(p[0] / 25), round(p[1] / 25))
                if spot in seen:
                    continue
                piece = shapely.LineString([p - u * 18.5, p + u * 18.5]).buffer(8, cap_style="flat")
                if not inner.contains(piece):
                    continue
                if len(built.query(piece, predicate="intersects")) or len(pools.query(piece, predicate="intersects")) or len(streets.road_tree.query(piece, predicate="intersects")):
                    continue
                e = np.column_stack([[p[0] - geo.ORIGIN_E], [geo.ORIGIN_N - p[1]]])
                if len(tree.query_ball_point(e[0], 38)):
                    continue
                seen.add(spot)
                out.append((e[0, 0], e[0, 1], np.degrees(h) % 360, int(r.integers(0, 4))))
    return np.array(out).reshape(-1, 4)


def _sea():
    """Open water from the picture of the land that the ground step made: 10 m cells."""
    d = np.load(WORK / "fit.npz")
    land = np.unpackbits(d["land"], count=int(np.prod(d["shape"]))).reshape(d["shape"]).astype(bool)

    def sea(p: np.ndarray) -> np.ndarray:
        i = np.clip(((geo.ORIGIN_N - p[:, 1] - 14000) / 10).astype(int), 0, land.shape[0] - 1)
        j = np.clip(((p[:, 0] + geo.ORIGIN_E) / 10).astype(int), 0, land.shape[1] - 1)
        return ~land[i, j]
    return sea


def moor(p: np.ndarray, piers: list, sea) -> np.ndarray:
    """Cut a ferry route where the boat reaches the pier: from there on, the line of the map runs over the pier or the land."""
    solid = shapely.union_all([shapely.Polygon(q).buffer(0) if closed and len(q) > 3 else shapely.LineString(q).buffer(2) for q, closed in piers])
    q = _even(p, 2.0)
    pts = shapely.points(q)
    clear = shapely.distance(pts, solid) > 5.5
    n = len(q)
    out = []
    for order in (range(n), range(n - 1, -1, -1)):
        hit = order[0]
        for free in (sea(q) & clear, clear):  # a creek is too narrow for the picture of the land: there only the piers count
            k = next((k for k in order if free[k]), None)
            if k is not None and abs(k - order[0]) * 2 < 70:
                hit = k
                break
        out.append(hit)
    return _thin(q[out[0]:out[1] + 1])


def _thin(q: np.ndarray, slack: float = 1.0) -> np.ndarray:
    return shapely.get_coordinates(shapely.simplify(shapely.LineString(q), slack))


def add(w, con, say=print) -> None:
    ways = read()
    sea = _sea()
    ways["ferry"] = [(name, moor(p, ways["pier"], sea)) for name, p in ways["ferry"]]
    r = build(ways)
    pick = sorted({k for a, b, _ in r["edges"] for k in (a, b)})
    new = {k: i for i, k in enumerate(pick)}
    w.add("taxiAt", np.rint(r["place"][pick] * 2).astype(int), "i4", 2)
    w.add("taxiWay", [(new[a], new[b]) for a, b, _ in r["edges"]], "u2", 2)
    w.add("taxiKind", [c for _, _, c in r["edges"]], "u1")
    w.add("bridgeAt", np.rint(np.concatenate(r["bridges"]) * 2).astype(int), "i4", 2)
    w.add("bridgeSize", [len(b) for b in r["bridges"]], "u1")
    w.add("ferryAt", np.rint(np.concatenate([p for *_, p in r["ferries"]])).astype(int), "i4", 2)
    w.add("ferrySize", [len(p) for *_, p in r["ferries"]], "u2")
    w.meta["air"] = {
        "runways": [[ref, *(round(float(v), 1) for v in (*a, *b))] for ref, a, b in r["runways"]],
        "stands": [[s["ref"], round(s["x"], 1), round(s["z"], 1), round(s["h"], 1), new[s["node"]], new[s["way"]], s["wide"], int(s["bridge"])] for s in r["stands"] if s["node"] in new and s["way"] in new],
        "terminals": [[ref, *(round(float(v), 1) for v in p)] for ref, p in r["terminals"]],
    }
    port = harbour(ways, sea)
    w.meta["port"] = {"cranes": [[round(a, 1), round(b, 1), round(h)] for a, b, h in port["cranes"]], "ships": [[round(x), round(z), round(h), k] for x, z, h, k in port["ships"]]}
    yard = stacks(port["cranes"], con)
    w.add("stackAt", np.rint(yard[:, :2]).astype(int), "i2", 2)
    w.add("stackTurn", np.rint(yard[:, 2] / 360 * 256).astype(int) % 256, "u1")
    w.add("stackKind", yard[:, 3].astype(int), "u1")
    say(f"  harbour: {len(port['cranes'])} cranes, {len(port['ships'])} ships, {len(yard):,} blocks of containers")
    w.meta["ferries"] = [[a, b] for a, b, _ in r["ferries"]]
    say(f"  airport: {len(r['runways'])} runways, {len(pick):,} points of taxiways, {len(w.meta['air']['stands'])} stands, {sum(s['bridge'] for s in r['stands'])} at a gate, {len(r['bridges'])} jet bridges; {len(r['ferries'])} ferry routes")
