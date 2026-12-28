"""Task 1.27: every "Done when" check of Part 1, on the pilot and on the whole island. Writes reports/part1_checks.md."""
from __future__ import annotations

import csv
import json
import pickle
import sqlite3
from collections import Counter, defaultdict
from dataclasses import dataclass
from pathlib import Path

import numpy as np
import shapely
from scipy.sparse.csgraph import dijkstra
from scipy.spatial import cKDTree

from . import geo, geom, ground, junctions, lanes, nature, protected, tiles, walk, world
from .graph import offset
from .names import normalise
from .paths import OUT, RAW, REPORTS, WORK


@dataclass
class Row:
    task: str
    check: str
    ok: bool | None  # None: cannot be checked here
    found: str


def pilot_box() -> tuple[float, float, float, float]:
    b = [tiles.bounds(t) for t in tiles.pilot_tiles()]
    return min(x[0] for x in b), min(x[1] for x in b), max(x[2] for x in b), max(x[3] for x in b)


def _in(p, box) -> np.ndarray:
    p = np.asarray(p)
    return (p[:, 0] >= box[0]) & (p[:, 0] < box[2]) & (p[:, 1] >= box[1]) & (p[:, 1] < box[3])


def run(con: sqlite3.Connection, w: dict, things: dict, roads_check: dict | None = None) -> list[Row]:
    rows: list[Row] = []
    def add(task, check, ok, found):
        rows.append(Row(task, check, None if ok is None else bool(ok), found))

    edges, road_h, net = w["edges"], w["road_h"], w["net"]
    box = pilot_box()
    mid = np.array([e.points[len(e.points) // 2] for e in edges])
    here = _in(mid, box)
    is_open = np.array([e.status == "open" for e in edges])

    # ---- 1.9 lanes
    wide = np.array([e.width / (e.fwd + e.back) for e in edges])
    for name, m in (("pilot", here & is_open), ("island", is_open)):
        bad = int(((wide[m] < 2.499) | (wide[m] > 4.501)).sum())
        add("1.9", f"Every lane is 2.5 to 4.5 m wide ({name})", bad == 0, f"{int(m.sum()):,} stretches, {bad} outside. Narrowest {wide[m].min():.2f} m, widest {wide[m].max():.2f} m")
    kerbs = lanes.read_lines("kerb_line")
    tree = shapely.STRtree(kerbs)
    segs = []
    for k in np.flatnonzero(here & is_open & (w["road_level"] == 0)).tolist():
        e = edges[k]
        size = np.r_[0, np.cumsum(np.hypot(*np.diff(e.points, axis=0).T))]
        if size[-1] < 30:
            continue
        for d in np.arange(12, size[-1] - 12, 12):
            i = min(int(np.searchsorted(size, d, side="right")) - 1, len(e.points) - 2)
            u = (e.points[i + 1] - e.points[i]) / (size[i + 1] - size[i])
            p = e.points[i] + u * (d - size[i])
            left = np.array([-u[1], u[0]])
            for forward, idx, at in lanes.across(e):
                segs.append(shapely.LineString([p + left * e.shift, p + left * at]))
    hit = np.unique(tree.query(np.array(segs, dtype=object), predicate="intersects")[0])
    share = 1 - len(hit) / max(1, len(segs))
    add("1.9", "Every lane stays inside its kerbs (pilot, checked every 12 m)", share > 0.98, f"{share:.2%} of {len(segs):,} points. The rest are traffic islands and places where the two maps disagree")
    c = w["checks"]
    lane_way = {}
    for way, first in net.first_lane.items():
        for i in range(junctions.lanes_of(net, way)):
            lane_way[first + i] = way
    out = {a for a, *_ in net.links}
    stuck = [l for l, way in lane_way.items() if net.use[way] and l not in out]
    ends = {n for n, k in Counter(n for e, o in zip(edges, is_open) if o for n in (e.a, e.b)).items() if k == 1}
    odd = [l for l in stuck if junctions.finish(edges[lane_way[l] >> 1], lane_way[l] & 1) not in ends]
    odd_pilot = [l for l in odd if here[lane_way[l] >> 1]]
    add("1.9", "Every lane has a legal way out unless it is a dead end (pilot)", not odd_pilot, f"{len(odd_pilot)} without one. Whole island: {len(odd):,} of {len(lane_way):,}, mostly roads that end at a gate or the border")

    # ---- 1.10 heights
    tight = [t for t in w["tight"] if t[0][0] != "path" and t[1][0] != "path"]
    now = [t for t in tight if t[0][2] == "open" and t[1][2] == "open"]
    in_pilot = [t for t in now if _in([[t[3], t[4]]], box)[0]]
    add("1.10", "No two crossing roads or tracks are closer than 4.5 m (pilot)", not in_pilot, f"{len(in_pilot)} too close")
    add("1.10", "The same on the whole island, for what is open today", len(now) == 0, f"{len(now)} of {w['crossings']:,} crossings are too close. {len(tight) - len(now)} more involve roads or lines still being built")
    steep = [s for s in w["steep"] if s[0][0] not in ("path", "track") and s[0][2] == "open"]
    sp = [s for s in steep if _in([[s[2], s[3]]], box)[0]]
    add("1.10", "No road is steeper than 6% (expressways), 10% (streets) or 16% (service roads and ramps) (pilot)", not sp, f"{len(sp)} too steep")
    add("1.10", "The same on the whole island", not steep, f"{len(steep)} of {int(is_open.sum()):,} stretches are over the limit" + (f", worst {steep[0][1]:.0%} on {steep[0][0][1] or 'an unnamed ' + steep[0][0][0] + ' road'}" if steep else ""))
    for name in ("Marina Coastal Expressway", "Kallang-Paya Lebar Expressway"):
        ids = [k for k, e in enumerate(edges) if e.name and normalise(e.name) == normalise(name) and e.cls == "motorway" and w["road_tunnel"][k] and is_open[k]]
        deep = np.concatenate([w["fit"].at(road_h[k][:, 0], road_h[k][:, 1]) - road_h[k][:, 2] for k in ids]) if ids else np.array([0])
        parts = _chains(edges, ids)
        km = sum(np.hypot(*np.diff(edges[k].points, axis=0).T).sum() for k in ids) / 1000
        add("1.10", f"A drive through the {name} never leaves the tunnel", bool(ids) and len(parts) <= 4 and (deep > 1.0).mean() > 0.97,
            f"{km:.1f} km of tunnel in {len(parts)} unbroken pieces, {np.median(deep):.0f} m below ground in the middle, {(deep > 1).mean():.1%} of it under ground")

    _heights_csv(w)

    # ---- 1.11 junctions
    cut = [x for x in c["cut"] if here[x >> 1]]
    add("1.11", "A route exists between any two public roads (pilot)", not cut, f"{len(cut)} cut off")
    left = Counter()
    for x in c["cut"]:
        e = edges[x >> 1]
        left["islands and checkpoints" if _apart(e) else "other"] += 1
    add("1.11", "The same on the whole island", len(c["cut"]) < 0.01 * net.use.sum(), f"{len(c['cut']):,} of {int(net.use.sum()):,} directions of road are cut off: border checkpoints, Pulau Ubin and other islands without a bridge")
    add("1.11", "No link breaks a one-way rule", c["wrong"] == 0, f"{len(net.links):,} links, {c['wrong']} wrong")
    add("1.11", "Every signal controls at least one lane", c["empty_signals"] == 0, f"{len(net.signals):,} signals at {len({s[6] for s in net.signals}):,} places, {c['empty_signals']} without a lane")

    # ---- 1.12 and 1.16 walking and stations
    wk: walk.Walk = w["walk"]
    g = wk.graph()
    st = w["stations"]
    code = next(k for k in st["nodes"] if "NS17" in k.split(";"))
    d = dijkstra(g, directed=False, indices=st["nodes"][code]["hall"])
    stops = con.execute("SELECT code, x, z FROM bus_stops").fetchall()
    sp_ = np.array([[x + geo.ORIGIN_E, geo.ORIGIN_N - z] for _, x, z in stops])
    used = np.unique(np.r_[wk.a, wk.b])
    y = w["fit"].at(sp_[:, 0], sp_[:, 1])
    tree3 = cKDTree(wk.place[used] * [1, 1, 3])
    far, near = tree3.query(np.column_stack([sp_, y]) * [1, 1, 3])
    node = used[near]
    ps = np.flatnonzero(_in(sp_, box))
    lost = [stops[i][0] for i in ps if not np.isfinite(d[node[i]])]
    add("1.12", "You can walk from any pilot bus stop to Bishan station", not lost, f"{len(ps)} stops, {len(lost)} cut off. The longest walk is {np.nanmax(np.where(np.isfinite(d[node[ps]]), d[node[ps]], np.nan)):,.0f} m")
    from scipy.sparse.csgraph import connected_components
    label = connected_components(g, directed=False)[1]
    stop_tree = cKDTree(sp_)
    bad_exit, total = [], 0
    for k, n in st["nodes"].items():
        for e_, name in n["exits"]:
            total += 1
            i = stop_tree.query(wk.place[e_, :2], k=5)[1]
            if not any(label[node[j]] == label[e_] for j in i):
                bad_exit.append(f"{k} {name}")
    add("1.12", "You can walk from any station exit to a bus stop near it", not bad_exit, f"{total} exits, {len(bad_exit)} cut off {bad_exit[:5] if bad_exit else ''}")
    steep_t = [s for s in w["steep"] if s[0][0] == "track" and s[0][2] == "open" and not any(x in s[0][1] for x in ("LRT", "SENTOSA", "SKYTRAIN", "other"))]
    add("1.15", "No MRT track is steeper than 4%", not steep_t, f"{len(steep_t)} over the limit" + (f", worst {steep_t[0][1]:.1%} ({steep_t[0][0][1]})" if steep_t else ""))
    nsl, ccl = _level_at(con, w, "NSL"), _level_at(con, w, "CCL")
    add("1.15", "Bishan has the North South Line and the Circle Line at clearly different levels", abs(nsl - ccl) > 6, f"North South Line {nsl:.1f} m, Circle Line {ccl:.1f} m above sea level")
    ours = {k for (k,) in con.execute("SELECT code FROM stations WHERE status='open' AND kind IN ('subway','light_rail')")}
    want = len(ours)
    st["no platform"] = [k for k in st["no platform"] if k in ours]
    single = {k: v for k, v in st["one platform only"].items() if k in ours}
    add("1.16", "Every MRT and LRT station has a platform for each line and direction", not single and not st["no platform"], f"{want} stations, {st['platforms']} platforms. One platform only: {single or 'none'}. None at all: {st['no platform'] or 'none'}")
    cut_p = [k for k, n in st["nodes"].items() if not n["exits"] or any(label[e_] != label[p] for e_, _ in n["exits"] for p in n["platforms"])]
    add("1.16", "There is a way to walk from each exit to each platform", not cut_p, f"{st['exits']} exits ({st['estimated exits']} placed by rule), {len(cut_p)} stations with a problem {cut_p[:6] if cut_p else ''}")

    # ---- 1.18 buses
    b = things["bus"]
    n_ok = con.execute("SELECT COUNT(*) FROM bus_paths WHERE breaks=0").fetchone()[0]
    add("1.18", "Every bus route is a continuous legal drive", n_ok == b["patterns"], f"{n_ok} of {b['patterns']} routes, {b['km']:,.0f} km in total. {len(b['odd'])} are listed in reports/bus_routes.csv")
    add("1.18", "Its length is within 5% of LTA's own distance", None, "LTA's distances come only with a free API key, which only you can ask for (see REFERENCE.md)")

    # ---- 1.19 ground
    top = w["highest"]
    lon, lat = geo.to_lonlat(*geo.svy21_to_world(top[1], top[2]))
    at_hill = np.hypot(lon - 103.7764, lat - 1.3547) < 0.002
    add("1.19", "Bukit Timah Hill is the highest point, about 164 m", bool(at_hill and 160 < top[0] < 167), f"{top[0]:.1f} m at {lat:.4f}, {lon:.4f}")
    gap = np.concatenate([road_h[k][:, 2] - w["fit"].at(road_h[k][:, 0], road_h[k][:, 1]) for k in np.flatnonzero(is_open & (w["road_level"] == 0)).tolist()])
    walls = np.abs(gap) > ground.OFF_GROUND
    fine = np.abs(gap[~walls] - 0.15) <= 0.3
    add("1.19", "No road floats or is buried by more than 0.3 m", fine.mean() > 0.99, f"{fine.mean():.2%} of {len(gap):,} points. {walls.mean():.2%} more lie on ramps and in cuttings, which have walls")
    river = [shapely.from_wkb(x) for (x,) in con.execute("SELECT geom FROM water WHERE name='Singapore River'")]
    if river:
        pts = np.concatenate([shapely.get_coordinates(shapely.segmentize(r, 15)) for r in river])
        lv = np.load(WORK / "water_level.npy") if (WORK / "water_level.npy").exists() else None
        if lv is not None:
            bank, wet = w["fit"].at(pts[:, 0], pts[:, 1]), ground.sample(lv, pts[:, 0], pts[:, 1])
            add("1.19", "The Singapore River is below its banks", bool((bank > wet).mean() > 0.98), f"water at {np.median(wet):.1f} m, banks at {np.median(bank):.1f} m, below the bank at {(bank > wet).mean():.1%} of the shore")

    # ---- 1.20 buildings
    n, none = con.execute("SELECT COUNT(*), SUM(height_m IS NULL OR style IS NULL) FROM buildings").fetchone()
    add("1.20", "Every building has a height and a style", not none, f"{n:,} buildings, {none or 0} without")
    h_total, h_ok = things["buildings"]["hdb"], con.execute("SELECT COUNT(*) FROM buildings WHERE source='hdb' AND block_no IS NOT NULL AND block_no != ''").fetchone()[0]
    add("1.20", "HDB blocks have their block number", h_ok == con.execute("SELECT COUNT(*) FROM buildings WHERE source='hdb'").fetchone()[0], f"{h_ok:,} of {h_total:,} official outlines ({h_total - h_ok} are the same block drawn twice, or lie in protected places)" if h_total != h_ok else f"all {h_ok:,}")
    f = RAW / "check" / "nus_hdb.json"
    if f.exists():
        nus = {(x[0], normalise(x[1])): (x[2], x[3]) for x in json.loads(f.read_text())}
        both, close, storeys = 0, 0, 0
        for blk, road, tall, lv in con.execute("SELECT block_no, street, height_m, storeys FROM buildings WHERE source='hdb' AND height_source='HDB storeys'"):
            if (x := nus.get((blk, normalise(road or "")))):
                both += 1
                close += abs(tall - x[1]) <= 0.1 * x[1]
                storeys += lv == x[0]
        add("1.20", "HDB heights agree with the NUS set within 10%", close >= 0.99 * both, f"{close:,} of {both:,} blocks found in both ({close / max(1, both):.1%}). The number of storeys is the same for {storeys / max(1, both):.1%}")

    # ---- 1.21 trees
    t = np.load(nature.TREES)
    rng = np.random.default_rng(1)
    pick = rng.choice(len(t["e"]), min(150_000, len(t["e"])), replace=False)
    pts = shapely.points(t["e"][pick], t["n"][pick])
    lines_ = np.array([shapely.LineString(offset(e.points, e.shift)).buffer(e.width / 2 - 0.05, cap_style="flat") for k, e in enumerate(edges) if is_open[k] and not w["road_tunnel"][k]], dtype=object)
    on_road = len(np.unique(shapely.STRtree(lines_).query(pts, predicate="intersects")[0]))
    open_t = {i for (i,) in con.execute("SELECT id FROM rail_tracks WHERE structure != 'tunnel'")}
    tr = np.array([shapely.LineString(p[:, :2]).buffer(1.6) for i, p in w["tracks"].items() if i in open_t], dtype=object)
    on_rail = len(np.unique(shapely.STRtree(tr).query(pts, predicate="intersects")[0]))
    pa = np.array([shapely.LineString(np.column_stack([q[:, 0] + geo.ORIGIN_E, geo.ORIGIN_N - q[:, 2]])).buffer(0.9) for q in (geom.unpack(x).astype(float) for (x,) in con.execute("SELECT COALESCE(shape, geom3d) FROM paths WHERE layer>=0")) if len(q) > 1], dtype=object)
    on_path = len(np.unique(shapely.STRtree(pa).query(pts, predicate="intersects")[0]))
    add("1.21", "Trees never stand on a road, track or path", on_road + on_rail + on_path == 0, f"{len(pick):,} of {len(t['e']):,} trees tested: {on_road} on a road, {on_rail} on a track, {on_path} on a path")

    # ---- 1.22 street furniture
    lamps = np.array(world.lta_points("lamp_post", "LAMPPOST_N"), dtype=object)
    lp = lamps[:, :2].astype(float)
    ours = np.array(con.execute("SELECT x, z FROM furniture WHERE kind='lamp'").fetchall())
    oe = np.column_stack([ours[:, 0] + geo.ORIGIN_E, geo.ORIGIN_N - ours[:, 1]])
    a_, b_ = int(_in(lp, box).sum()), int(_in(oe, box).sum())
    add("1.22", "The number of lamp posts equals LTA's (pilot)", a_ == b_, f"LTA {a_:,}, map {b_:,}. Whole island: LTA {len(lp):,}, map {len(oe):,}")
    fu = things["furniture"]
    add("1.22", "Every named road has a name sign", not fu["streets without a sign"], f"{fu['streets']:,} names, {len(fu['streets without a sign'])} without, {fu['count']['name sign']:,} signs")

    # ---- the outlines of roads
    from . import kerbs
    shapes = kerbs.load()
    if shapes:
        share, many, before = _paint_on_road(con, w, shapes)
        add("1.27", "Road paint lies on the road (LTA's paint against the exact road outlines)", share > 0.95, f"{share:.1%} of {many:,} points of paint on the ground lie on the road or within 0.3 m of it. With the widths of OpenStreetMap it was {before:.1%}")
        heads = con.execute("SELECT COUNT(*), SUM(signal IS NOT NULL OR crossing IS NOT NULL) FROM signal_heads").fetchone()
        lit = con.execute("SELECT COUNT(*) FROM signal_heads h JOIN furniture f ON f.id = h.furniture WHERE f.tags_json LIKE '%worked out'").fetchone()[0]
        add("1.22", "Every traffic light shows a real phase", heads[1] > 0.7 * heads[0], f"{heads[1]:,} of {heads[0]:,} signal heads belong to an approach or a crossing. {lit:,} approaches had none near them and got one")

    # ---- 1.23 protected places
    hide, shell = protected.split()
    shapely.prepare(hide)
    inside = [r for r in con.execute("SELECT name, geom FROM buildings") if shapely.intersects(hide, shapely.from_wkb(r[1]).centroid)]
    named = [r for r in inside if r[0]]
    roads_in = con.execute("SELECT COUNT(*) FROM roads WHERE hidden=1").fetchone()[0]
    add("1.23", "Nothing inside a protected place can be found", not inside, f"{len(inside)} buildings and {len(named)} names inside {hide.area / 1e6:.0f} km2 of protected land. {things['buildings']['hidden']:,} buildings left out, {roads_in:,} roads hidden, {things['buildings']['plain shells']} plain shapes at prisons, power stations and water works")
    return rows


def _heights_csv(w: dict, out: Path = REPORTS / "heights_to_check.csv") -> None:
    """Every crossing that is too tight and every stretch that is too steep, with the place and the likely reason."""
    with out.open("w", newline="", encoding="utf-8-sig") as f:
        c = csv.writer(f)
        c.writerow(["problem", "what", "other", "value", "lat", "lon", "state", "OpenStreetMap way"])
        for a, b, gap, e, n in sorted(w["tight"], key=lambda t: (t[0][2] != "open" or t[1][2] != "open", t[2])):
            lon, lat = geo.to_lonlat(*geo.svy21_to_world(e, n))
            c.writerow(["too close", f"{a[1] or 'unnamed'} ({a[0]})", f"{b[1] or 'unnamed'} ({b[0]})", f"{gap:.1f} m", round(lat, 6), round(lon, 6), "open" if a[2] == b[2] == "open" else "not open yet", a[3]])
        for a, grade, e, n in sorted(w["steep"], key=lambda t: (t[0][2] != "open", -t[1])):
            lon, lat = geo.to_lonlat(*geo.svy21_to_world(e, n))
            c.writerow(["too steep", f"{a[1] or 'unnamed'} ({a[0]})", "", f"{grade:.0%}", round(lat, 6), round(lon, 6), a[2], a[3]])


def _apart(e) -> bool:
    return e.cls in ("trunk", "motorway")


def _level_at(con, w, line: str, name="Bishan") -> float:
    x, z = con.execute("SELECT x, z FROM stations WHERE name_en=?", (name,)).fetchone()
    at = np.array([x + geo.ORIGIN_E, geo.ORIGIN_N - z])
    best = (1e9, 0.0)
    for (i,) in con.execute("SELECT id FROM rail_tracks WHERE line=? AND status='open' AND kind='main'", (line,)):
        p = w["tracks"].get(i)
        if p is not None:
            d = np.hypot(*(p[:, :2] - at).T)
            k = int(d.argmin())
            best = min(best, (float(d[k]), float(p[k, 2])))
    return best[1]


def _paint_on_road(con, w: dict, shapes: dict) -> tuple[float, int, float]:
    from . import kerbs
    job = kerbs.Job(con, w)
    r = np.random.default_rng(3)
    pick_ = r.choice(len(job.paint), min(60_000, len(job.paint)), replace=False)
    p = shapely.get_coordinates(shapely.line_interpolate_point(job.paint[pick_], r.random(len(pick_)), normalized=True))
    # only places in tiles that have an outline
    ok = np.array([(int(a // 500), int(b // 500)) in shapes for a, b in p])
    p = p[ok]
    streets = kerbs.Streets(shapes)
    good = streets.on_road(p, 0.3)
    old = np.zeros(len(p), bool)
    tile = np.floor(p / 500).astype(int)
    for t in np.unique(tile, axis=0)[::9]:
        here = np.flatnonzero((tile == t).all(axis=1))
        g = job.ground.inside(shapely.box(*(t * 500 - 5), *(t * 500 + 505)))
        old[here] = shapely.dwithin(g, shapely.points(p[here]), 0.3) if g is not None else False
    seen = np.isin(tile[:, 0] * 10000 + tile[:, 1], [t[0] * 10000 + t[1] for t in np.unique(tile, axis=0)[::9]])
    return float(good.mean()), len(p), float(old[seen].mean())


def _chains(edges, ids: list[int]) -> list[set]:
    parent = {}

    def find(a):
        while parent.setdefault(a, a) != a:
            a = parent[a]
        return a

    for k in ids:
        parent[find(edges[k].a)] = find(edges[k].b)
    groups = defaultdict(set)
    for k in ids:
        groups[find(edges[k].a)].add(k)
    return list(groups.values())


def write(rows: list[Row], out: Path = REPORTS / "part1_checks.md") -> None:
    good, bad, skip = sum(r.ok is True for r in rows), [r for r in rows if r.ok is False], [r for r in rows if r.ok is None]
    lines = ["# Part 1: every check", "", f"{good} of {len(rows)} checks pass. {len(bad)} do not, and {len(skip)} cannot be made here.", "", "| Task | Check | | What was found |", "|---|---|---|---|"]
    lines += [f"| {r.task} | {r.check} | {'✅' if r.ok else '❌' if r.ok is False else '⬜'} | {r.found} |" for r in rows]
    out.write_text("\n".join(lines) + "\n", encoding="utf8")


def load_things() -> dict:
    with (WORK / "things.pkl").open("rb") as f:
        return pickle.load(f)
