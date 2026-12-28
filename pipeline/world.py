"""Everything that turns flat map lines into a world: ground, lanes, heights, junctions, walking, stations and buses.

Each stage saves its result in data/work, so a stopped build carries on where it was.
"""
from __future__ import annotations

import pickle
import sqlite3
import time

import numpy as np
import shapely

from . import buildings, bus_routes, furniture, geo, geom, graph, ground, heights, junctions, lanes, nature, osm_clip, protected, solve, stations, walk
from .paths import WORK
from .verify_raw import lta_layers

NET = WORK / "net.pkl"


def lta_points(layer: str, field: str = "TYP_CD_DES") -> list[tuple]:
    found = next(lta_layers({layer}), None)
    if found is None:
        return []
    return [(*s.shape.points[0][:2], s.record[field]) for s in found.reader().iterShapeRecords() if s.shape.points]


def polygons(layer: str, fields=("TYP_CD_DES",)) -> list[tuple]:
    """An LTA polygon layer as (fields..., shape)."""
    found = next(lta_layers({layer}), None)
    out = []
    if found is None:
        return out
    for s in found.reader().iterShapeRecords():
        cuts = [*s.shape.parts, len(s.shape.points)]
        rings = [np.asarray(s.shape.points[a:b])[:, :2] for a, b in zip(cuts, cuts[1:]) if b - a > 3]
        if rings:
            g = shapely.Polygon(rings[0])
            for r in rings[1:]:
                g = g.symmetric_difference(shapely.make_valid(shapely.Polygon(r)))
            g = shapely.make_valid(g)
            out.append((*(s.record[f] for f in fields), g))
    return out


def build(con: sqlite3.Connection, say=print) -> dict:
    t = time.time()
    if ground.FILE.exists() and ground.FILE.stat().st_mtime > max(p.stat().st_mtime for p in (osm_clip.CLIP, ground.HILLS)):
        land = ground.Ground.load()
    else:
        land = ground.build()
        land.save()
    top = ground.highest(land)
    say(f"ground: highest point {top[0]:.0f} m")
    edges = graph.read_edges(con)
    widths = lanes.measure(edges)
    say(f"lanes: {len(edges):,} stretches of road measured")
    lines, parts = solve.gather(con, edges)
    lifts = solve.lifts()
    sol = heights.solve(lines, land.at, lifts, stations.level_groups(con, lines, parts))
    say(f"heights: {sol.crossings:,} crossings, {len(sol.tight)} too tight, {len(sol.steep)} too steep")
    on_land = [(sol.points[k], max(1.5, edges[p.id].width / 2)) for k, p in enumerate(parts) if p.kind == heights.ROAD and heights.level(lines[k]) == 0 and edges[p.id].status == "open"]
    rails = [(sol.points[k] - [0, 0, 0.25], 2.2) for k, p in enumerate(parts) if p.kind == heights.RAIL and heights.level(lines[k]) == 0 and not lines[k].soon]
    apart = [sol.points[k][:, :2] for k, p in enumerate(parts) if p.kind == heights.ROAD and heights.level(lines[k]) != 0]
    land = ground.follow(land, np.concatenate([q for q, _ in on_land]), np.concatenate(apart), ground.known_hills(ground.surface(ground.CELL), land.land))
    fit = ground.fit(ground.fit(land, rails, reach=11.0), on_land)
    fit.save(WORK / "fit.npz")
    road_h = [sol.points[k] for k, p in enumerate(parts) if p.kind == heights.ROAD]
    tracks = {p.id: sol.points[k] for k, p in enumerate(parts) if p.kind == heights.RAIL}
    # paths that lie on the ground follow the ground after it is fitted to the roads
    for k, p in enumerate(parts):
        if p.kind == heights.PATH and heights.level(lines[k]) == 0:
            q = sol.points[k]
            g = fit.at(q[:, 0], q[:, 1])
            near = np.abs(q[:, 2] - g) < 1.2
            q[near, 2] = g[near] + 0.12
            sol.place[sol.index[k][near], 2] = g[near] + 0.12
    _save_heights(con, parts, sol, edges)
    say("heights stored")
    net = junctions.build(edges)
    junctions.add_lanes(net, road_h)
    junctions.add_links(net)
    junctions.add_signals(net, road_h, lta_points("traffic_light"))
    cross = junctions.crossings(net, road_h)
    checks = junctions.check(net)
    junctions.store(con, net, road_h, cross)
    say(f"junctions: {len(net.lane_rows):,} lanes, {len(net.links):,} legal turns, {len(net.signals):,} signals, {len(cross):,} crossings")
    con.execute("DELETE FROM paths WHERE source='lta'")
    added = walk.extra_paths(con, lanes.read_lines("footpath"))
    shelters = [g for *_, g in polygons("covered_linkway", ())]
    w = walk.build(con, edges, lines, parts, sol, fit.at, lifts, shelters)
    say(f"walking: {len(w.a):,} pieces, {added:,} footpaths added from LTA")
    outlines = [(n, g) for n, g in polygons("train_station", ("STN_NAM_DE",)) if "DEPOT" not in n]
    st = stations.load(con, tracks, fit.at, w, outlines)
    say(f"stations: {st['platforms']} platforms, {st['exits']} exits")
    # LTA footpaths and exits lie on the ground
    rows = []
    for i, g in con.execute("SELECT id, geom3d FROM paths WHERE source='lta'"):
        p = geom.unpack(g).copy()
        p[:, 1] = fit.at(p[:, 0] + geo.ORIGIN_E, geo.ORIGIN_N - p[:, 2]) + 0.12
        rows.append((geom.pack(p), i))
    con.executemany("UPDATE paths SET geom3d=? WHERE id=?", rows)
    con.commit()
    # what the next stages need, and nothing more: the whole island has to fit in memory
    n = len(edges)
    out = {"fit": fit, "edges": edges, "widths": widths, "net": net, "checks": checks, "walk": w, "stations": st, "lta_paths": added, "road_h": road_h, "tracks": tracks, "highest": top,
           "road_ground": [sol.ground[k] for k in range(n)], "road_level": np.array([heights.level(lines[k]) for k in range(n)]), "road_layer": np.array([lines[k].layer for k in range(n)]),
           "road_tunnel": np.array([lines[k].tunnel for k in range(n)]), "crossings": sol.crossings,
           "tight": [(_name(lines, parts, edges, con, a), _name(lines, parts, edges, con, b), g, e, nn) for a, b, g, e, nn in sol.tight],
           "steep": [(_name(lines, parts, edges, con, a), g, *sol.points[a][len(sol.points[a]) // 2][:2]) for a, g in sol.steep]}
    with NET.open("wb") as f:
        pickle.dump(out, f, protocol=5)
    say(f"world stage finished in {time.time() - t:.0f} s")
    return out


def _name(lines, parts, edges, con, k: int) -> tuple[str, str, str, int]:
    """What a line is, for the report: kind, name, open or future, OpenStreetMap number."""
    p = parts[k]
    if p.kind == heights.ROAD:
        e = edges[p.id]
        return e.cls, e.name or "", e.status, e.osm_id
    if p.kind == heights.RAIL:
        r = con.execute("SELECT line, structure, status, osm_id FROM rail_tracks WHERE id=?", (p.id,)).fetchone()
        return "track", f"{r[0] or 'other'} {r[1]}", r[2], r[3]
    r = con.execute("SELECT kind, status, osm_id FROM paths WHERE id=?", (p.id,)).fetchone()
    return "path", r[0], r[1], r[2] or 0


def things(con: sqlite3.Connection, w: dict, say=print) -> dict:
    """Buses on the roads, then everything that stands beside them."""
    from . import boundary
    border = boundary.national()
    bus = bus_routes.match(con, w["net"], w["road_h"], lambda x, z: not border.contains(shapely.Point(geo.to_lonlat(x, z))))
    bus_routes.write_report(bus)
    say(f"buses: {bus['patterns']} routes, {bus['whole']} unbroken, {len(bus['odd'])} to look at, {bus['km']:,.0f} km")
    land = ground.land_shape()
    hide, shell = protected.split()
    b = buildings.load(con, w["fit"].at, land, hide=hide, shell=shell)
    say(f"buildings: {b['buildings']:,}, {b['hdb linked to storeys']:,} of {b['hdb']:,} HDB blocks with official storeys")
    lifted = buildings.clear_tracks(con, w["tracks"])
    say(f"buildings over open tracks, now roofs: {lifted}")
    doors = add_doors(con, w["walk"])
    say(f"doors: {doors:,}")
    f = furniture.load(con, w, bus["stop_way"], hide=hide)
    say(f"street furniture: {sum(f['count'].values()):,} pieces")
    w["walk"].save()
    count = plants(con, {k: w[k] for k in ("edges", "road_h", "tracks", "road_tunnel", "road_level")}, hide)
    say(f"trees: {count:,}")
    out = {"bus": bus, "buildings": b, "doors": doors, "furniture": f, "trees": count}
    with (WORK / "things.pkl").open("wb") as fh:
        pickle.dump(out, fh, protocol=5)
    return out


def plants(con: sqlite3.Connection, w: dict, hide) -> int:
    c = nature.cover(ground.land_shape(), hide)
    np.savez_compressed(nature.COVER, c=c)
    room = {"lamp": 2.6, "signal": 5.0, "bus stop": 6.5, "taxi stand": 4.0, "name sign": 2.2, "speed sign": 3.0, "no entry": 3.0, "station sign": 4.0, "control box": 1.5, "mirror": 2.0, "bench": 1.2, "vending": 1.5}
    posts = np.array([(x + geo.ORIGIN_E, geo.ORIGIN_N - z, room[k]) for k, x, z in con.execute("SELECT kind, x, z FROM furniture") if k in room])
    exits = [(x + geo.ORIGIN_E, geo.ORIGIN_N - z, 7.0) for x, z in con.execute("SELECT x, z FROM station_exits")]
    doors = [(x + geo.ORIGIN_E, geo.ORIGIN_N - z, 3.0) for x, z in con.execute("SELECT door_x, door_z FROM buildings WHERE door_x IS NOT NULL")]
    posts = np.array([*posts, *exits, *doors])
    trees = nature.trees(c, w["edges"], w["road_h"], nature.no_tree_shapes(con, w), posts=posts)
    np.savez_compressed(nature.TREES, **trees)
    return len(trees["e"])


def add_doors(con: sqlite3.Connection, w: walk.Walk, reach: float = 70.0) -> int:
    """One front door per building, on the side of the nearest path or street. It joins the walking network."""
    rows = con.execute("SELECT id, geom, base_m FROM buildings WHERE low_m < 3 AND style NOT IN ('roof','tank','shell')").fetchall()
    shapes = np.array([shapely.from_wkb(g) for _, g, _ in rows], dtype=object)
    used = np.unique(np.r_[w.a, w.b])
    z = w.place[used]
    tree = shapely.STRtree(shapely.points(z[:, :2]))
    base = np.array([b for *_, b in rows])
    # nearest walkable point that is not inside the building and not on a bridge above it
    i, k = tree.query_nearest(shapely.boundary(shapes), max_distance=reach, all_matches=False)
    on = shapely.get_coordinates(shapely.get_point(shapely.shortest_line(shapely.boundary(shapes[i]), shapely.points(z[k, :2])), 0))
    place = np.column_stack([on, base[i]])
    ok = np.abs(z[k, 2] - base[i]) < 6
    con.executemany("UPDATE buildings SET door_x=?, door_z=? WHERE id=?", [(round(float(p[0]) - geo.ORIGIN_E, 2), round(geo.ORIGIN_N - float(p[1]), 2), rows[a][0]) for p, a in zip(on[ok], i[ok].tolist())])
    con.commit()
    n = len(w.place)
    w.place = np.concatenate([w.place, place[ok]])
    new = np.arange(n, n + ok.sum())
    w.a, w.b = np.r_[w.a, new], np.r_[w.b, used[k[ok]]]
    w.kind = np.r_[w.kind, np.full(len(new), walk.KINDS["link"][0])]
    w.size = np.r_[w.size, np.linalg.norm(place[ok] - z[k[ok]], axis=1)]
    return int(ok.sum())


def load() -> dict:
    with NET.open("rb") as f:
        return pickle.load(f)


def _save_heights(con, parts, sol, edges) -> None:
    """Put the solved heights back on roads, tracks and paths."""
    rail, path, road = [], [], {}
    for part, p in zip(parts, sol.points):
        q = np.column_stack([p[:, 0] - geo.ORIGIN_E, p[:, 2], geo.ORIGIN_N - p[:, 1]])
        if part.kind == heights.RAIL:
            rail.append((part.id, q))
        elif part.kind == heights.PATH:
            path.append((geom.pack(q), part.id))
        else:
            road.setdefault(edges[part.id].road_id, []).append(q)
    # `refs` of tracks and paths stay as they were; geom3d gets extra points, so it is stored beside them
    con.executemany("UPDATE rail_tracks SET shape=? WHERE id=?", [(geom.pack(q), i) for i, q in rail])
    con.executemany("UPDATE paths SET shape=? WHERE id=?", path)
    con.executemany("UPDATE roads SET shape=? WHERE id=?", [(geom.pack(np.concatenate([q if k == 0 else q[1:] for k, q in enumerate(qs)])), i) for i, qs in road.items()])
    con.commit()
