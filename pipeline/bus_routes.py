"""Task 1.18: put every bus stop on the right lane and drive every bus service along real roads, turn by legal turn.

Each stop has a few roads it could stand on. For a whole service the best set of roads is chosen together,
so one stop beside two parallel roads never sends the bus on a detour.
"""
from __future__ import annotations

import csv
import heapq
import sqlite3
from collections import Counter, defaultdict
from pathlib import Path

import numpy as np
import shapely
from numba import njit

from . import geo, geom
from .graph import lengths, offset
from .junctions import Net, finish, lanes_of, start
from .names import normalise
from .paths import REPORTS

SOURCE = "lta-bus"
REACH = 45.0
FAR_REACH = 130.0  # for a stop that stands far from every road on the map
CLASS_COST = {"service": 1.5, "motorway": 1.0, "residential": 1.1, "living_street": 2.0, "busway": 0.8}


@njit(cache=True)
def _drive(ptr, to, cost, size, first, first_cost, goals, limit):
    """Cheapest drive from the end of one way to the end of each goal way. Returns costs and the way before each one."""
    best = {first: first_cost}
    prev = {first: np.int64(-1)}
    done = {np.int64(-1): True}
    heap = [(first_cost, first)]
    left = len(goals)
    want = {np.int64(-2): True}
    for g in goals:
        want[g] = True
    while heap and left > 0:
        c, w = heapq.heappop(heap)
        if w in done:
            continue
        done[w] = True
        if w in want and w != first:
            left -= 1
        if c > limit:
            break
        for k in range(ptr[w], ptr[w + 1]):
            x = to[k]
            n = c + cost[k]
            if x not in best or n < best[x]:
                best[x] = n
                prev[x] = w
                heapq.heappush(heap, (n, x))
    out = np.full(len(goals), np.inf)
    paths = []
    for i, g in enumerate(goals):
        chain = [np.int64(0)]
        chain.pop()
        if g in done and g in best:
            out[i] = best[g]
            w = g
            while w != -1:
                chain.append(w)
                w = prev[w]
        paths.append(chain[::-1])
    return out, paths


class Roads:
    def __init__(self, net: Net, strict: bool = True):
        self.net = net
        self.swap: dict[tuple[int, int], int] = {}
        m = 2 * len(net.edges)
        self.size = np.repeat([float(lengths(e.points).sum()) for e in net.edges], 2)
        weigh = np.repeat([self._weight(e) for e in net.edges], 2)
        rows = [(w, x, k) for w, n in net.turns.items() for x, k in n.items()] + [(w, x, "B") for w, x in net.bus_only]
        self.legal = {(w, x) for w, x, _ in rows}
        # A rule through a connecting road: a second copy of that road, entered only from the first road, without the forbidden way out.
        copies: dict[int, int] = {}
        if strict:
            for (w, v), never in net.bans.items():
                copy = m + len(copies)
                copies[copy] = v
                self.swap[(w, v)] = copy
                rows += [(copy, x, k) for x, k in net.turns.get(v, {}).items() if x not in never]
            rows = [(w, self.swap.get((w, x), x), k) for w, x, k in rows]
        self.way = np.r_[np.arange(m), np.array(list(copies.values()), int)]
        n = len(self.way)
        self.size, weigh = self.size[self.way], weigh[self.way]
        # U-turns: only where nothing else is possible, but buses do turn round inside terminals.
        rows.sort()
        src = np.array([r[0] for r in rows])
        self.to = np.array([r[1] for r in rows], np.int64)
        extra = np.array([{"S": 0, "L": 8, "R": 18, "U": 120, "B": 5}[r[2]] for r in rows], float)
        self.cost = self.size[self.to] * weigh[self.to] + extra
        self.ptr = np.r_[0, np.cumsum(np.bincount(src, minlength=n))].astype(np.int64)
        self.weigh = weigh

    @staticmethod
    def _weight(e) -> float:
        t = e.tags
        if t.get("bus") in ("yes", "designated") or t.get("psv") in ("yes", "designated") or t.get("highway") == "busway" or t.get("service") == "bus":
            return 0.7
        w = CLASS_COST.get(e.cls, 1.0)
        if t.get("access") in ("no", "private") or t.get("motor_vehicle") in ("no", "private") or t.get("bus") == "no":
            w *= 3
        return w


def candidates(net: Net, stops: list[tuple], reach: float = REACH) -> dict[str, list[tuple[int, float, float]]]:
    """For each stop: (way, metres along it, penalty). The stop must be on the left-hand side of the way."""
    ok = [k for k, e in enumerate(net.edges) if e.status == "open" and not e.cls.startswith("motorway") and e.cls != "motorway"]
    fast = [k for k, e in enumerate(net.edges) if e.status == "open" and e.cls.startswith("motorway")]
    out: dict[str, list] = defaultdict(list)
    names = [normalise(e.name) if e.name else "" for e in net.edges]
    pts = np.array([[s[2] + geo.ORIGIN_E, geo.ORIGIN_N - s[3]] for s in stops])
    for ids, extra in ((ok, 0.0), (fast, 25.0)):
        shapes = np.array([shapely.LineString(net.edges[k].points) for k in ids])
        tree = shapely.STRtree(shapes)
        p, l = tree.query(shapely.points(pts), predicate="dwithin", distance=reach)
        for i, j in zip(p.tolist(), l.tolist()):
            k = ids[j]
            e = net.edges[k]
            q = e.points
            d = np.diff(q, axis=0)
            size = np.hypot(*d.T)
            t = np.clip(((pts[i] - q[:-1]) * d).sum(axis=1) / size ** 2, 0, 1)
            hit = q[:-1] + d * t[:, None]
            away = np.hypot(*(hit - pts[i]).T)
            s = int(away.argmin())
            along = float(size[:s].sum() + t[s] * size[s])
            left = d[s, 0] * (pts[i, 1] - hit[s, 1]) - d[s, 1] * (pts[i, 0] - hit[s, 0]) > 0
            same = names[k] and names[k] == normalise(stops[i][1] or "")
            total = float(size.sum())
            for back in (0, 1):
                w = 2 * k + back
                if not net.use[w]:
                    continue
                good = left != bool(back)
                cost = float(away[s]) * 3 + (0 if good else 60 if away[s] > 3 else 15) + (0 if same else 25) + extra + (20 if e.cls == "service" and not same else 0)
                out[stops[i][0]].append((w, along if not back else total - along, cost))
    for c in out:
        out[c] = sorted(out[c], key=lambda a: a[2])[:6]
    if reach < FAR_REACH:
        lost = [s for s in stops if s[0] not in out]
        if lost:
            out.update(candidates(net, lost, FAR_REACH))
    return out


def match(con: sqlite3.Connection, net: Net, road_h: list[np.ndarray] | None = None, abroad=None) -> dict:
    """`abroad(x, z)`: true for stops across the border, where the map has no roads."""
    roads, loose = Roads(net), Roads(net, strict=False)
    stops = con.execute("SELECT code, road, x, z FROM bus_stops").fetchall()
    where = {s[0]: (s[2], s[3]) for s in stops}
    cand = candidates(net, stops)
    legs: dict[tuple, tuple] = {}

    def leg(a: str, b: str):
        """Costs and paths between every road stop `a` may stand on and every road stop `b` may stand on."""
        if (a, b) in legs:
            return legs[a, b]
        ca, cb = cand.get(a, []), cand.get(b, [])
        cost = np.full((len(ca), len(cb)), np.inf)
        paths: dict[tuple, list[int]] = {}
        straight = float(np.hypot(where[a][0] - where[b][0], where[a][1] - where[b][1]))
        goals = np.array([w for w, *_ in cb], np.int64)
        if len(ca) and len(cb):
            for i, (w, p, _) in enumerate(ca):
                c, chains = _drive(roads.ptr, roads.to, roads.cost, roads.size, np.int64(w), 0.0, goals, straight * 3 + 2500)
                if not np.isfinite(c).any() or (len(goals) and not np.isfinite(c[0])):
                    c2, chains2 = _drive(loose.ptr, loose.to, loose.cost, loose.size, np.int64(w), 60.0, goals, straight * 5 + 6000)
                    chains = [a if np.isfinite(x) else b for x, a, b in zip(c, chains, chains2)]
                    c = np.where(np.isfinite(c), c, c2)
                for j, (x, q, _) in enumerate(cb):
                    if x == w and q > p + 1:
                        cost[i, j] = (q - p) * roads.weigh[w]
                        paths[i, j] = [w]
                    elif x != w and np.isfinite(c[j]):
                        cost[i, j] = c[j] + (roads.size[w] - p) * roads.weigh[w] - (roads.size[x] - q) * roads.weigh[x]
                        paths[i, j] = [int(roads.way[v]) for v in chains[j]]
        legs[a, b] = cost, paths, straight
        return legs[a, b]

    votes: dict[str, Counter] = defaultdict(Counter)
    rows, shapes, odd = [], {}, []
    patterns = defaultdict(list)
    for service, d, code in con.execute("SELECT service, direction, stop_code FROM bus_patterns ORDER BY service, direction, seq"):
        patterns[service, d].append(code)
    for (service, d), codes in patterns.items():
        codes = [c for k, c in enumerate(codes) if k == 0 or c != codes[k - 1]]
        breaks, score, back = [], None, []
        for k, c in enumerate(codes):
            here = np.array([x[2] for x in cand.get(c, [])]) if cand.get(c) else np.array([np.inf])
            if k == 0:
                score = here
                back.append(None)
                continue
            cost, _, straight = leg(codes[k - 1], c)
            if not cost.size or not np.isfinite(score[:, None] + cost).any():
                breaks.append(k)
                score = here
                back.append(None)
                continue
            total = score[:, None] + cost
            prev = total.argmin(axis=0)
            score = total[prev, np.arange(total.shape[1])] + here
            back.append(prev)
        # read the best choice backwards
        pick = [0] * len(codes)
        pick[-1] = int(np.argmin(score))
        for k in range(len(codes) - 1, 0, -1):
            if back[k] is not None:
                pick[k - 1] = int(back[k][pick[k]])
            else:
                pick[k - 1] = 0
        for k, c in enumerate(codes):
            if cand.get(c):
                votes[c][cand[c][pick[k]][0]] += 1
        ways, metres, notes, crossed = [], 0.0, [], 0
        for k in range(1, len(codes)):
            if k in breaks:
                far = abroad is not None and (abroad(*where[codes[k - 1]]) or abroad(*where[codes[k]]))
                notes.append(f"stop {codes[k]} or the one before it is in Malaysia, off this map" if far else f"no legal road from stop {codes[k - 1]} to {codes[k]}")
                crossed += far
                ways.append(-1)
                continue
            cost, paths, straight = leg(codes[k - 1], codes[k])
            i, j = pick[k - 1], pick[k]
            chain = paths[i, j]
            wa, pa, _ = cand[codes[k - 1]][i]
            wb, pb, _ = cand[codes[k]][j]
            size = pb - pa if len(chain) == 1 else roads.size[wa] - pa + sum(roads.size[w] for w in chain[1:-1]) + pb
            metres += size
            if size > straight * 3 + 900:
                notes.append(f"long way round from stop {codes[k - 1]} to {codes[k]}: {size:,.0f} m for {straight:,.0f} m")
            ways += chain if not ways or ways[-1] != chain[0] else chain[1:]
        bad = sum(1 for a, b in zip(ways, ways[1:]) if a >= 0 and b >= 0 and (a, b) not in roads.legal)
        banned = sum(1 for a, b, c in zip(ways, ways[1:], ways[2:]) if c in net.bans.get((a, b), ()))
        if bad:
            notes.append(f"{bad} illegal turns")
        if banned:
            notes.append(f"{banned} turns against a rule that runs through a connecting road")
        rows.append((service, d, np.array(ways, "<i4").tobytes(), round(metres, 1), len(breaks) - crossed, "; ".join(notes) or None, _world_line(shape_of(net, road_h, ways)) if road_h else None, SOURCE))
        shapes[service, d] = ways
        if notes:
            odd.append((service, d + 1, round(metres / 1000, 2), "; ".join(notes)))
    con.executemany("INSERT INTO bus_paths (service, direction, ways, length_m, breaks, note, shape, source) VALUES (?,?,?,?,?,?,?,?)", rows)
    lane = {c: v.most_common(1)[0][0] for c, v in votes.items()}
    for c in cand:
        lane.setdefault(c, cand[c][0][0])
    con.executemany("UPDATE bus_stops SET lane_id=? WHERE code=?", [(net.first_lane[w], c) for c, w in lane.items()])
    con.commit()
    right = sum(1 for c, w in lane.items() if next(x[2] for x in cand[c] if x[0] == w) < 60 + 25 + 20 + 1)
    return {"patterns": len(rows), "whole": sum(1 for r in rows if not r[4]), "clean": sum(1 for r in rows if not r[5]), "odd": odd, "km": sum(r[3] for r in rows) / 1000,
            "stops": len(lane), "without road": [s[0] for s in stops if s[0] not in lane], "paths": shapes, "stop_way": lane}


def write_report(res: dict, out: Path = REPORTS / "bus_routes.csv") -> None:
    with out.open("w", newline="", encoding="utf-8-sig") as f:
        w = csv.writer(f)
        w.writerow(["service", "direction", "km", "what to look at"])
        w.writerows(sorted(res["odd"], key=lambda r: ("no legal" not in r[3], r[0])))


def _world_line(p: np.ndarray) -> bytes | None:
    return geom.pack(np.column_stack([p[:, 0] - geo.ORIGIN_E, p[:, 2], geo.ORIGIN_N - p[:, 1]])) if len(p) else None


def shape_of(net: Net, heights: list[np.ndarray], ways: list[int]) -> np.ndarray:
    """The line a bus drives, along the kerb lane: Easting, Northing, height."""
    out = []
    for w in ways:
        if w < 0:
            continue
        e = net.edges[w >> 1]
        p = heights[w >> 1]
        n = e.fwd + e.back
        left = e.shift + (e.width - e.width / n) / 2 * (-1 if w & 1 else 1)  # the middle of the kerb lane
        q = np.column_stack([offset(p[:, :2], left), p[:, 2]])
        out.append(q[::-1] if w & 1 else q)
    return np.concatenate(out) if out else np.empty((0, 3))
