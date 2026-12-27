"""Task 1.11: junctions, every legal turn from lane to lane, traffic lights and crossings.

Traffic keeps left. Lane 0 is always the lane next to the left kerb.
A "way" here is one direction of one road edge, written as 2 * edge + (0 = as drawn, 1 = against).
"""
from __future__ import annotations

import json
import sqlite3
from collections import Counter, defaultdict
from dataclasses import dataclass, field

import numpy as np
import osmium
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components
from scipy.spatial import cKDTree

from . import geo, geom, lanes as lane_rules
from .graph import Edge, lengths, offset
from .osm_clip import CLIP

SOURCE = "osm"
PRIVATE = ("no", "private", "permit", "customers", "delivery", "destination", "military")
CAR_LIGHTS = ("Ground Signal", "Overhead Signal", "Green Filter Arrow Signal", "RAG", "Ground Signal (with Green Man +)", "Ovelhead Signal Centre Median", "B-Signal", "Miniature Ground Signal")
WALK_LIGHTS = ("Pedestrian Signal", "Pedestrian Signal with Intergrated Count Down Timer", "Bicycle Crossing Signal")


@dataclass
class Net:
    edges: list[Edge]
    use: np.ndarray  # which ways can be driven
    turns: dict[int, dict[int, str]]  # way -> {next way: L S R U}
    bans: dict[tuple[int, int], set[int]]  # (way, next way) -> ways that may not follow
    lane_rows: list[tuple] = field(default_factory=list)
    first_lane: dict[int, int] = field(default_factory=dict)  # way -> id of its lane 0
    links: list[tuple] = field(default_factory=list)
    groups: dict[int, int] = field(default_factory=dict)  # graph node -> junction number
    signals: list[tuple] = field(default_factory=list)
    bus_only: list[tuple[int, int]] = field(default_factory=list)  # turns that only buses may make
    report: dict = field(default_factory=dict)


def start(e: Edge, back: int) -> int:
    return e.b if back else e.a


def finish(e: Edge, back: int) -> int:
    return e.a if back else e.b


def heading(p: np.ndarray, at_end: bool, reach: float = 12.0) -> float:
    """Direction of travel in radians near one end of a line, looking a few metres along it."""
    q = p[::-1] if at_end else p
    size = np.cumsum(lengths(q))
    k = min(int(np.searchsorted(size, reach)) + 1, len(q) - 1)
    d = q[0] - q[k] if at_end else q[k] - q[0]
    return float(np.arctan2(d[1], d[0]))


def turn_kind(before: float, after: float) -> tuple[str, float]:
    a = np.degrees((after - before + np.pi) % (2 * np.pi) - np.pi)
    return ("U" if abs(a) > 155 else "L" if a > 35 else "R" if a < -35 else "S"), a


def restrictions(src=CLIP):
    """Turn rules at one node, and rules that run through one or two short connecting roads."""
    at_node, through = [], []
    for r in osmium.FileProcessor(str(src), osmium.osm.RELATION).with_filter(osmium.filter.TagFilter(("type", "restriction"))):
        kind = r.tags.get("restriction") or r.tags.get("restriction:motorcar")
        if not kind:
            continue
        got = defaultdict(list)
        for m in r.members:
            got[m.role].append((m.type, m.ref))
        frm, to = [i for t, i in got["from"] if t == "w"], [i for t, i in got["to"] if t == "w"]
        node, ways = [i for t, i in got["via"] if t == "n"], [i for t, i in got["via"] if t == "w"]
        if not frm or not to:
            continue
        free = {x.strip() for x in r.tags.get("except", "").split(";")}
        buses = bool(free & {"bus", "psv"})
        for f in frm:
            for t in to:
                if node:
                    at_node.append((f, node[0], t, kind, buses))
                elif ways:
                    through.append((f, tuple(ways), t, kind))
    return at_node, through


def build(edges: list[Edge], src=CLIP) -> Net:
    m = len(edges)
    use = np.zeros(2 * m, bool)
    into, out_of = defaultdict(list), defaultdict(list)
    for k, e in enumerate(edges):
        if e.status != "open":
            continue
        for back in (0, 1):
            if back and e.oneway:
                continue
            use[2 * k + back] = True
            out_of[start(e, back)].append(2 * k + back)
            into[finish(e, back)].append(2 * k + back)
    first = [None] * (2 * m)
    last = [None] * (2 * m)
    for w in np.flatnonzero(use).tolist():
        e = edges[w >> 1]
        p = e.points[::-1] if w & 1 else e.points
        first[w], last[w] = heading(p, False), heading(p, True)

    rules, through = restrictions(src)
    by_node = defaultdict(list)
    for f, n, t, kind, buses in rules:
        by_node[n].append((f, t, kind, buses))

    turns: dict[int, dict[int, str]] = {}
    blocked = Counter()
    bus_only: list[tuple[int, int]] = []
    for n, ways in into.items():
        nexts = out_of.get(n, [])
        here = by_node.get(n, ())
        for w in ways:
            f = edges[w >> 1].osm_id
            only = {t: free for a, t, kind, free in here if a == f and kind.startswith("only_")}
            never = {t: free for a, t, kind, free in here if a == f and kind.startswith("no_")}
            found, back_again = {}, None
            for x in nexts:
                t = edges[x >> 1].osm_id
                if x == w ^ 1:
                    back_again = x
                    continue
                if (only and t not in only and t != f) or (t in never and not (t == f and turn_kind(last[w], first[x])[0] != "U")):
                    blocked["by a turn rule"] += 1
                    if never.get(t) or (t not in never and any(only.values())):
                        bus_only.append((w, x))
                    continue
                found[x] = turn_kind(last[w], first[x])[0]
            if not found and back_again is not None:
                found[back_again] = "U"  # the end of the road: turn round
            turns[w] = found
    # ---- rules that run through a connecting road
    parts = defaultdict(list)
    for w in np.flatnonzero(use).tolist():
        parts[edges[w >> 1].osm_id].append(w)
    bans: dict[tuple[int, int], set[int]] = defaultdict(set)
    longer = 0
    for f, via, t, kind in through:
        if len(via) != 1 or not kind.startswith("no_"):
            longer += 1
            continue
        for w in parts.get(f, ()):
            for v in turns.get(w, ()):
                if edges[v >> 1].osm_id == via[0]:
                    for x in turns.get(v, ()):
                        if edges[x >> 1].osm_id == t:
                            bans[(w, v)].add(x)
    net = Net(edges, use, turns, dict(bans), bus_only=bus_only)
    net.report = {"turn rules used": blocked["by a turn rule"], "rules through a connecting road": len(bans), "longer rules left out": longer}
    _join_nodes(net, into, out_of)
    return net


def _join_nodes(net: Net, into, out_of) -> None:
    """One real junction is often many map nodes. Put them together."""
    parent: dict[int, int] = {}

    def find(a):
        while parent.setdefault(a, a) != a:
            parent[a] = parent[parent[a]]
            a = parent[a]
        return a

    arms = defaultdict(set)
    for n in set(into) | set(out_of):
        arms[n] = {w >> 1 for w in into.get(n, [])} | {w >> 1 for w in out_of.get(n, [])}
    small = ("service", "living_street", "track", "busway")
    big = {n: sum(net.edges[k].cls not in small for k in a) for n, a in arms.items()}
    for k, e in enumerate(net.edges):
        if e.status != "open" or e.cls in small or e.a == e.b:
            continue
        size = float(lengths(e.points).sum())
        limit = 32 if e.cls.replace("_link", "") in ("primary", "secondary", "trunk", "tertiary", "motorway") else 14
        if size <= limit and big.get(e.a, 0) >= 3 and big.get(e.b, 0) >= 3:
            parent[find(e.a)] = find(e.b)
    net.groups = {n: find(n) for n, a in arms.items() if len(a) >= 3 or n in parent}


# ------------------------------------------------------------------ lanes

def add_lanes(net: Net, heights: list[np.ndarray]) -> None:
    """One centre line per lane. `heights` holds Easting, Northing, height along each edge."""
    number = 1
    for k, e in enumerate(net.edges):
        p3 = heights[k]
        flat = p3[:, :2]
        bus = {True: lane_rules.bus_lane(e, True), False: lane_rules.bus_lane(e, False)}
        marks = {True: lane_rules.turns(e, True), False: lane_rules.turns(e, False)}
        wide = round(e.width / (e.fwd + e.back), 2)
        for forward, idx, left in lane_rules.across(e):
            q = offset(flat, left)
            line = np.column_stack([q[:, 0] - geo.ORIGIN_E, p3[:, 2], geo.ORIGIN_N - q[:, 1]])
            if not forward:
                line = line[::-1]
            way = 2 * k + (0 if forward else 1)
            if idx == 0:
                net.first_lane[way] = number
            n = e.fwd if forward else e.back
            kind = "bus" if bus[forward] and idx == 0 and n > 1 else "drive"
            net.lane_rows.append((number, e.road_id, idx, int(forward), kind, wide, geom.pack(line), e.id, marks[forward][idx], SOURCE))
            number += 1


def lanes_of(net: Net, way: int) -> int:
    e = net.edges[way >> 1]
    return e.back if way & 1 else e.fwd


def add_links(net: Net) -> None:
    """Join lanes across junctions. Left turns leave from the left lane, right turns from the right lane, unless the arrows say otherwise."""
    dropped = 0
    for w, nexts in net.turns.items():
        n = lanes_of(net, w)
        marks = lane_rules.turns(net.edges[w >> 1], not w & 1)
        marked = all(marks) and n > 0
        kinds = Counter(nexts.values())
        for x, kind in nexts.items():
            to = lanes_of(net, x)
            use = [i for i in range(n) if kind in marks[i]] if marked else []
            if marked and not use:
                if len(nexts) > 1 and any(any(k in m for m in marks) for k in kinds) and kind != "S":
                    use = [0] if kind == "L" else [n - 1]
                    dropped += 1  # no arrow shows this turn, but no rule forbids it either
                else:
                    use = list(range(n))
            elif not marked:
                if len(nexts) == 1 or kind == "S":
                    use = list(range(n))
                else:
                    use = [0] if kind == "L" else [n - 1]
            for j, i in enumerate(use):
                if kind == "L":
                    t = min(j, to - 1)
                elif kind in "RU":
                    t = max(0, to - len(use) + j)
                else:  # straight on: keep to the side that stays
                    t = min(i, to - 1) if to >= n or i < to else to - 1
                    if to < n and kinds.get("L") and not kinds.get("R"):
                        t = max(0, i - (n - to))
                net.links.append((net.first_lane[w] + i, net.first_lane[x] + t, kind, SOURCE))
    # A lane whose arrow fits none of the roads ahead still has to go somewhere: it follows the lane beside it.
    have = {a for a, *_ in net.links}
    helped = 0
    for w, nexts in net.turns.items():
        if not nexts:
            continue
        x, kind = min(nexts.items(), key=lambda n: "SLRU".index(n[1]))
        for i in range(lanes_of(net, w)):
            if net.first_lane[w] + i not in have:
                net.links.append((net.first_lane[w] + i, net.first_lane[x] + min(i, lanes_of(net, x) - 1), kind, SOURCE))
                helped += 1
    net.report["lanes with an arrow that fits no road"] = helped
    net.links = list({(a, b): (a, b, k, s) for a, b, k, s in net.links}.values())
    net.report["turns with no arrow"] = dropped


# ------------------------------------------------------------------ traffic lights

def add_signals(net: Net, heights: list[np.ndarray], lights: list[tuple] = (), src=CLIP) -> None:
    """`lights`: LTA signal heads as (Easting, Northing, type). Every approach gets one signal, and each junction gets phases."""
    tagged: dict[int, str] = {}
    for o in osmium.FileProcessor(str(src), osmium.osm.NODE).with_filter(osmium.filter.KeyFilter("highway", "crossing")):
        t = o.tags
        if t.get("highway") == "traffic_signals" or (t.get("highway") == "crossing" and (t.get("crossing") == "traffic_signals" or t.get("crossing:signals") == "yes")):
            tagged[o.id] = t.get("traffic_signals:direction", "")
    hits: dict[int, float] = {}  # way -> metres from the light to the end of the way
    for k, e in enumerate(net.edges):
        if e.status != "open":
            continue
        size = None
        for i, ref in enumerate(e.refs.tolist()):
            if ref not in tagged:
                continue
            if size is None:
                size = np.r_[0, np.cumsum(lengths(e.points))]
            to_end, to_start, side = size[-1] - size[i], size[i], tagged[ref]
            for back, ahead, behind in ((0, to_end, to_start), (1, to_start, to_end)):
                w = 2 * k + back
                if not net.use[w] or (side == ("backward" if back == 0 else "forward")):
                    continue
                if behind < 0.5 and ahead > 0.5:
                    continue  # this light stands at the start: it belongs to the road before
                node = finish(e, back)
                if ahead <= 60 or node not in net.groups or behind > ahead:
                    hits[w] = min(hits.get(w, 1e9), ahead)
    # LTA lights: a junction with car signals controls every main approach, even if OpenStreetMap forgot one.
    cars = np.array([(a, b) for a, b, t in lights if t in CAR_LIGHTS]).reshape(-1, 2)
    where: dict[int, list] = defaultdict(list)
    for k, e in enumerate(net.edges):
        if e.status == "open":
            for n, p in ((e.a, e.points[0]), (e.b, e.points[-1])):
                if n in net.groups:
                    where[net.groups[n]].append(p)
    centre = {g: np.mean(p, axis=0) for g, p in where.items()}
    near = {}
    if len(cars):
        tree = cKDTree(cars)
        keys = list(centre)
        for g, found in zip(keys, tree.query_ball_point(np.array([centre[g] for g in keys]), 32)):
            near[g] = len(found)
    lit = {net.groups[finish(net.edges[w >> 1], w & 1)] for w in hits if finish(net.edges[w >> 1], w & 1) in net.groups}
    added = 0
    small = ("service", "living_street")
    for w in np.flatnonzero(net.use).tolist():
        e = net.edges[w >> 1]
        g = net.groups.get(finish(e, w & 1))
        if g is None or w in hits or e.cls in small or e.cls.startswith("motorway"):
            continue
        if net.groups.get(start(e, w & 1)) == g:
            continue  # inside the junction
        if (g in lit and near.get(g, 0) >= 2) or near.get(g, 0) >= 6:
            hits[w] = 3.0
            added += 1
    # ---- one row per approach and phase
    by_group = defaultdict(list)
    for w, ahead in hits.items():
        e = net.edges[w >> 1]
        node = finish(e, w & 1)
        inside = net.groups.get(node) is not None and net.groups.get(start(e, w & 1)) == net.groups.get(node)
        if inside and lengths(e.points).sum() < 32:
            continue
        by_group[net.groups.get(node, node) if ahead <= 60 else -w].append((w, ahead))
    # Lights that stand close together work as one: a crossing on both sides of a divided road, for example.
    spots = {g: np.mean([heights[w >> 1][0 if w & 1 else -1][:2] if a < 1 else np.array(_back(heights[w >> 1], w & 1, a)) for w, a in list_], axis=0) for g, list_ in by_group.items()}
    keys = list(spots)
    if keys:
        lead = {g: g for g in keys}

        def top(a):
            while lead[a] != a:
                a = lead[a]
            return a

        for a, b in cKDTree(np.array([spots[g] for g in keys])).query_pairs(38):
            a, b = top(keys[a]), top(keys[b])
            if a != b:
                lead[max(a, b)] = min(a, b)
        merged = defaultdict(list)
        for g, list_ in by_group.items():
            merged[top(g)] += list_
        by_group = merged
    number = 1
    for g, list_ in sorted(by_group.items(), key=lambda a: str(a[0])):
        axes: list[float] = []
        for w, ahead in sorted(list_, key=lambda a: -lanes_of(net, a[0])):
            e = net.edges[w >> 1]
            p = heights[w >> 1][::-1] if w & 1 else heights[w >> 1]
            h = heading(p[:, :2], True)
            half = h % np.pi
            axis = next((i for i, a in enumerate(axes) if min(abs(half - a), np.pi - abs(half - a)) < np.radians(40)), None)
            if axis is None:
                axes.append(half)
                axis = len(axes) - 1
            size = np.r_[0, np.cumsum(np.hypot(*np.diff(p[:, :2], axis=0).T))]
            d = max(0.0, size[-1] - ahead)
            at = [float(np.interp(d, size, p[:, c])) for c in range(3)]
            marks = lane_rules.turns(e, not w & 1)
            ids = [net.first_lane[w] + i for i in range(lanes_of(net, w))]
            right = [i for i, mark in zip(ids, marks) if mark == "R"]
            other = [i for i in ids if i not in right]
            for part, letter in ((other, "ACEGIKM"[min(axis, 6)]), (right, "BDFHJLN"[min(axis, 6)])):
                if part:
                    net.signals.append((number, at[0] - geo.ORIGIN_E, at[2], geo.ORIGIN_N - at[1], json.dumps(part), letter, int(g), round(float(np.degrees(np.pi / 2 - h)) % 360, 1), SOURCE))
                    number += 1
    net.report.update({"signal approaches": len(hits), "approaches added from LTA lights": added, "junctions with lights": len({s[6] for s in net.signals})})


def _back(p: np.ndarray, reverse: int, ahead: float):
    """The point `ahead` metres before the end of a line."""
    q = p[::-1] if reverse else p
    size = np.r_[0, np.cumsum(np.hypot(*np.diff(q[:, :2], axis=0).T))]
    d = max(0.0, size[-1] - ahead)
    return float(np.interp(d, size, q[:, 0])), float(np.interp(d, size, q[:, 1]))


def crossings(net: Net, heights: list[np.ndarray], src=CLIP) -> list[tuple]:
    kinds = {}
    for o in osmium.FileProcessor(str(src), osmium.osm.NODE).with_filter(osmium.filter.TagFilter(("highway", "crossing"))):
        t = o.tags
        c = t.get("crossing")
        kinds[o.id] = ("signals" if c == "traffic_signals" or t.get("crossing:signals") == "yes" else
                       "zebra" if c in ("zebra", "marked", "uncontrolled") or t.get("crossing:markings") in ("zebra", "yes") else "plain")
    found: dict[int, list] = {}
    for k, e in enumerate(net.edges):
        if e.status != "open":
            continue
        for i, ref in enumerate(e.refs.tolist()):
            if ref in kinds:
                row = found.setdefault(ref, [e.points[i], heights[k], set()])
                for back in (0, 1):
                    if net.use[2 * k + back]:
                        row[2].update(net.first_lane[2 * k + back] + j for j in range(lanes_of(net, 2 * k + back)))
    out = []
    for ref, (p, h, lanes) in found.items():
        z = h[np.hypot(*(h[:, :2] - p).T).argmin(), 2]
        out.append((len(out) + 1, float(p[0] - geo.ORIGIN_E), float(z), float(geo.ORIGIN_N - p[1]), kinds[ref], json.dumps(sorted(lanes)), SOURCE))
    return out


# ------------------------------------------------------------------ checks and saving

def is_public(e: Edge) -> bool:
    t = e.tags
    return e.cls not in ("service", "busway", "track") and t.get("access") not in PRIVATE and t.get("motor_vehicle") not in PRIVATE and t.get("vehicle") not in PRIVATE


def groups_of_ways(net: Net) -> np.ndarray:
    """Number of the strongly connected part each way belongs to: inside one part you can drive from anywhere to anywhere."""
    rows = [(w, x) for w, nexts in net.turns.items() for x in nexts]
    n = 2 * len(net.edges)
    a = np.array(rows).reshape(-1, 2)
    return connected_components(coo_matrix((np.ones(len(a)), (a[:, 0], a[:, 1])), shape=(n, n)), directed=True, connection="strong")[1]


def check(net: Net) -> dict:
    part = groups_of_ways(net)
    used = np.flatnonzero(net.use)
    main = np.bincount(part[used]).argmax()
    cut = [int(w) for w in used if part[w] != main and is_public(net.edges[w >> 1]) and not (not net.edges[w >> 1].oneway and part[w ^ 1] == main)]
    lane_way = {}
    for w, first in net.first_lane.items():
        for i in range(lanes_of(net, w)):
            lane_way[first + i] = w
    wrong = sum(1 for a, b, _, _ in net.links if not (net.use[lane_way[a]] and net.use[lane_way[b]]
                and finish(net.edges[lane_way[a] >> 1], lane_way[a] & 1) == start(net.edges[lane_way[b] >> 1], lane_way[b] & 1)))
    empty = sum(1 for s in net.signals if not json.loads(s[4]))
    out = {a for a, *_ in net.links}
    stuck = sum(1 for l, w in lane_way.items() if net.use[w] and l not in out)
    return {"cut": cut, "wrong": wrong, "empty_signals": empty, "stuck_lanes": stuck, "main": int(main), "part": part}


def store(con: sqlite3.Connection, net: Net, heights: list[np.ndarray], cross: list[tuple]) -> None:
    con.executemany("INSERT INTO lanes (id, road_id, idx, forward, kind, width_m, geom3d, edge, turns, source) VALUES (?,?,?,?,?,?,?,?,?,?)", net.lane_rows)
    con.executemany("INSERT INTO lane_links (from_lane, to_lane, turn, source) VALUES (?,?,?,?)", net.links)
    con.executemany("INSERT INTO signals (id, x, y, z, lanes_json, phase, junction, heading, source) VALUES (?,?,?,?,?,?,?,?,?)", net.signals)
    con.executemany("INSERT INTO crossings (id, x, y, z, kind, lanes_json, source) VALUES (?,?,?,?,?,?,?)", cross)
    con.executemany("INSERT INTO turn_bans VALUES (?,?,?,?)", [(a, v, x, SOURCE) for (a, v), xs in net.bans.items() for x in xs])
    lit = {s[6] for s in net.signals}
    seen = {}
    for k, e in enumerate(net.edges):
        for n, p in ((e.a, heights[k][0]), (e.b, heights[k][-1])):
            if n not in seen:
                g = net.groups.get(n)
                seen[n] = (n, float(p[0] - geo.ORIGIN_E), float(p[2]), float(geo.ORIGIN_N - p[1]), "signals" if g in lit else "junction" if g is not None else "join", g, SOURCE)
    con.executemany("INSERT INTO road_nodes (osm_id, x, y, z, kind, junction, source) VALUES (?,?,?,?,?,?,?)", seen.values())
    con.commit()
