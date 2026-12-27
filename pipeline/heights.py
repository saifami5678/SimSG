"""Tasks 1.10, 1.12 and 1.15: how high every road, path and railway track is.

Everything is solved together, so a flyover, the road under it, the footbridge and the MRT viaduct above
always leave room for each other. Two rules are never traded away: enough room at every crossing, and no slope over the limit.
What a road "would like" (the height of the ground, or a normal bridge height) only decides what is left.
"""
from __future__ import annotations

from dataclasses import dataclass, field

import numpy as np
import shapely
from numba import njit
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components, dijkstra
from scipy.spatial import cKDTree
from shapely import STRtree

STEP_M = 15.0
ROAD, RAIL, PATH = 0, 1, 2
# Design values, in metres.
ROAD_GAP = 6.5  # 5.4 m of clearance and a 1.1 m deck
SMALL_GAP = 4.8  # service roads and car park ramps
RAIL_ABOVE = 7.2
RAIL_BELOW = 7.0
RAIL_HEIGHT = 9.0
RAIL_DEPTH = 14.0
RAIL_CUTTING = 5.6  # a track in an open cutting
FOOTBRIDGE = 6.0
UNDERPASS = 4.0
PORTAL = 5.4  # a road tunnel starts this deep, if the road outside has room to go down
STACKED = 7.5  # one track above the other
LOW_BRIDGE = 0.8  # a bridge that only crosses water
MUST_GAP = 4.5  # the check in the plan


@dataclass
class Line:
    """A road edge, a railway track or a path."""

    points: np.ndarray  # Easting, Northing
    refs: np.ndarray  # shared numbers join lines together
    layer: int
    bridge: bool
    tunnel: bool
    kind: int  # ROAD, RAIL or PATH
    small: bool  # service road
    slope: float  # steepest slope allowed
    soon: bool = False  # not open yet: it moves out of the way of what is open, never the other way round


@dataclass
class Solution:
    points: list[np.ndarray]  # Easting, Northing, height, for each line
    ground: list[np.ndarray]  # height of the ground at the same points
    index: list[np.ndarray]  # numbers of those points: lines that join share a number
    place: np.ndarray  # Easting, Northing, height of every numbered point
    crossings: int
    unclear: int
    tight: list[tuple[int, int, float, float, float]] = field(default_factory=list)  # upper line, lower line, gap, Easting, Northing
    steep: list[tuple[int, float]] = field(default_factory=list)  # line, slope


def level(l: Line) -> float:
    """What passes over what."""
    v = float(l.layer)
    if l.bridge:
        v = max(v, 0.5)
    if l.tunnel and l.layer <= 0:  # a "tunnel" on layer 1 or higher is a track or road through a building
        v = min(v, -0.5)
    if l.kind == RAIL:
        v += 0.25 if v > 0 else -0.25 if v < 0 else 0
    return v


def _gap(u: Line, d: Line, down: float) -> float:
    if u.kind == PATH or d.kind == PATH:
        if u.kind == d.kind:
            return 3.2
        if u.kind == PATH:
            return 5.0 if d.kind == RAIL and down < 0 else FOOTBRIDGE
        return 4.0
    if u.kind == RAIL and d.kind == ROAD:
        return RAIL_ABOVE if down >= 0 else 6.2
    if d.kind == RAIL and down < 0:
        return RAIL_BELOW if d.tunnel or u.kind == RAIL else 6.3
    if u.kind == ROAD and d.kind == ROAD and (u.small or d.small):
        return SMALL_GAP
    return ROAD_GAP if d.kind == ROAD else RAIL_ABOVE


@njit(cache=True)
def _settle(y, want, pull, i, j, most, wi, wj, ua, ub, ut, da, db, dt, gap, wx, ta, tb, tc, tt, stiff, roof, pa, pb, ga, gs, rounds):
    n, m, c, k = len(y), len(i), len(ua), len(ta)
    for r in range(rounds):
        calm = 1.0 if r < rounds * 0.4 else 0.12 if r < rounds * 0.65 else 0.0
        if calm > 0:
            for v in range(n):
                y[v] += (want[v] - y[v]) * pull[v] * calm
            for q in range(k):
                mid = y[ta[q]] * (1 - tt[q]) + y[tc[q]] * tt[q]
                y[tb[q]] += (mid - y[tb[q]]) * stiff[q]
        for _ in range(2):
            for q in range(m):
                e = q if r % 2 else m - 1 - q
                if wi[e] + wj[e] == 0:
                    continue
                d = y[j[e]] - y[i[e]]
                if d > most[e]:
                    s = (d - most[e]) / (wi[e] + wj[e])
                elif d < -most[e]:
                    s = (d + most[e]) / (wi[e] + wj[e])
                else:
                    continue
                y[i[e]] += s * wi[e]
                y[j[e]] -= s * wj[e]
        for q in range(len(pa) if calm > 0 else 0):  # two tracks side by side like to stay at one height
            half = (y[pb[q]] - y[pa[q]]) * 0.12
            y[pa[q]] += half
            y[pb[q]] -= half
        for q in range(len(gs) - 1):  # tracks along a platform are level
            total = 0.0
            for e in range(gs[q], gs[q + 1]):
                total += y[ga[e]]
            total /= gs[q + 1] - gs[q]
            for e in range(gs[q], gs[q + 1]):
                y[ga[e]] += (total - y[ga[e]]) * 0.7
        for v in range(n):
            if y[v] > roof[v]:
                y[v] = roof[v]
        for q in range(c):
            a, b, t, p, s, w = ua[q], ub[q], ut[q], da[q], db[q], dt[q]
            lack = gap[q] - (y[a] * (1 - t) + y[b] * t - y[p] * (1 - w) - y[s] * w)
            if lack <= 0:
                continue
            total = wx[q, 0] * (1 - t) ** 2 + wx[q, 1] * t * t + wx[q, 2] * (1 - w) ** 2 + wx[q, 3] * w * w
            if total < 1e-3:
                continue
            k0 = lack / total
            y[a] += k0 * (1 - t) * wx[q, 0]
            y[b] += k0 * t * wx[q, 1]
            y[p] -= k0 * (1 - w) * wx[q, 2]
            y[s] -= k0 * w * wx[q, 3]


def solve(lines: list[Line], ground=None, apart: set[int] = frozenset(), platforms: list[list[tuple[int, float, float, float]]] = (), rounds: int = 2200) -> Solution:
    """`ground(e, n)` gives the height of the land. `apart` = lifts: lines on different levels do not share a height there.
    `platforms`: groups of (line, Easting, Northing, half length) that must be level and at one height."""
    ground = ground or (lambda e, n: np.zeros(len(e)))
    # ---- vertices: ends are shared, long stretches get extra points
    where: dict = {}
    xy: list[np.ndarray] = []
    index: list[np.ndarray] = []
    count = 0
    for l in lines:
        p, r = l.points, l.refs
        ids = np.empty(len(p), int)
        off = l.kind == RAIL and level(l) != 0
        for k, ref in enumerate(r.tolist()):
            # A few map lines touch by mistake: a tunnel or viaduct track never really joins a street or a path.
            key = (ref, "rail") if off else (ref, l.layer) if ref in apart else ref
            v = where.get(key)
            if v is None:
                v = where[key] = count
                count += 1
                xy.append(p[k])
            ids[k] = v
        size = np.hypot(*np.diff(p, axis=0).T)
        if size.max() > STEP_M * 1.5:
            parts = []
            for k in range(len(p) - 1):
                parts.append(ids[k:k + 1])
                m = int(size[k] // STEP_M)
                if m:
                    t = (np.arange(1, m + 1) / (m + 1))[:, None]
                    xy.extend(p[k] + (p[k + 1] - p[k]) * t)
                    parts.append(np.arange(count, count + m))
                    count += m
            parts.append(ids[-1:])
            ids = np.concatenate(parts)
        index.append(ids)
    pos = np.asarray(xy)
    n = count
    land = np.asarray(ground(pos[:, 0], pos[:, 1]), float)
    base = np.maximum(land, 2.0) if land.any() else land
    floor = np.where(land < -0.5, land - 4, base)  # tunnels pass well below the sea bed
    flat = np.concatenate(index)
    sizes = np.array([len(i) for i in index])
    owner = np.repeat(np.arange(len(lines)), sizes)
    link = np.flatnonzero(owner[:-1] == owner[1:])
    i, j, own = flat[link], flat[link + 1], owner[link]
    run = np.hypot(*(pos[j] - pos[i]).T)
    ok = run > 1e-6
    i, j, own, run = i[ok], j[ok], own[ok], run[ok]
    slope = np.array([l.slope for l in lines])[own]

    # ---- crossings
    lev = np.array([level(l) for l in lines])
    kind = np.array([l.kind for l in lines])
    shapes = shapely.linestrings(pos[flat], indices=owner)
    lo, hi = STRtree(shapes).query(shapes, predicate="intersects")
    keep = lo < hi
    lo, hi = lo[keep], hi[keep]
    pts, which = shapely.get_coordinates(shapely.intersection(shapes[lo], shapes[hi]), return_index=True)
    lo, hi = lo[which], hi[which]
    ends = [set(v.tolist()) for v in index]
    shared = np.zeros(len(pts), bool)
    for k, (a, b) in enumerate(zip(lo.tolist(), hi.tolist())):
        both = ends[a] & ends[b]
        if both:
            shared[k] = np.hypot(*(pos[list(both)] - pts[k]).T).min() < 1.0
    lo, hi, pts = lo[~shared], hi[~shared], pts[~shared]
    unclear = int(((lev[lo] == lev[hi]) & (kind[lo] != PATH) & (kind[hi] != PATH)).sum())
    clear = lev[lo] != lev[hi]
    lo, hi, pts = lo[clear], hi[clear], pts[clear]
    up = np.where(lev[lo] > lev[hi], lo, hi)
    dn = np.where(lev[lo] > lev[hi], hi, lo)

    def locate(ids):
        """The two vertices around a crossing on a line, and how far between them."""
        a, b, t = np.empty(len(ids), int), np.empty(len(ids), int), np.empty(len(ids))
        for k, l in enumerate(ids.tolist()):
            v = index[l]
            q = pos[v]
            d = q[1:] - q[:-1]
            s = np.clip(((pts[k] - q[:-1]) * d).sum(axis=1) / np.maximum((d * d).sum(axis=1), 1e-9), 0, 1)
            m = int(np.hypot(*(q[:-1] + d * s[:, None] - pts[k]).T).argmin())
            a[k], b[k], t[k] = v[m], v[m + 1], s[m]
        return a, b, t

    ua, ub, ut = locate(up)
    da, db, dt = locate(dn)
    gap = np.array([_gap(lines[u], lines[d], lev[d]) for u, d in zip(up.tolist(), dn.tolist())], float)

    # ---- where each vertex would like to be
    raised, sunk = lev > 0, lev < 0
    want = base.copy()
    pull = np.full(n, 0.08)
    on_ground = np.zeros(n, bool)
    on_ground[flat[(lev == 0)[owner]]] = True
    over = np.zeros(len(lines), bool)
    over[up] = True
    small = np.array([l.small for l in lines])
    for part, sign in ((raised, 1), (sunk, -1)):
        s = part[own]
        if not s.any():
            continue
        net = coo_matrix((run[s], (i[s], j[s])), shape=(n, n)).tocsr()
        net = net.maximum(net.T)
        parts, label = connected_components(net, directed=False)
        crosses = np.zeros(parts, bool)
        crosses[label[flat[(part & over)[owner]]]] = True
        long = np.bincount(label[i[s]], weights=run[s], minlength=parts) > 400
        mine = np.zeros(n, bool)
        mine[flat[part[owner]]] = True
        gates = np.flatnonzero(mine & on_ground)
        far = dijkstra(net, directed=False, indices=gates, min_only=True) if len(gates) else np.full(n, np.inf)
        height, ease = np.zeros(n), np.full(n, 0.05)
        for l in np.flatnonzero(part).tolist():
            v, q = index[l], lines[l]
            deep = max(1, abs(q.layer))
            if q.kind == PATH:
                h = (FOOTBRIDGE if sign > 0 else UNDERPASS + 0.5) * deep
                ease[v] = np.maximum(ease[v], q.slope)
                if sign > 0 and not crosses[label[v[0]]]:
                    h = LOW_BRIDGE if deep == 1 else 4.0 * deep
            elif q.kind == RAIL:
                h = RAIL_HEIGHT + ROAD_GAP * (deep - 1) if sign > 0 else RAIL_DEPTH + 5.0 * max(0, deep - 2) if q.tunnel else RAIL_CUTTING * deep
                ease[v] = 0.03
            else:
                h = (SMALL_GAP if small[l] else ROAD_GAP + (0.5 if sign < 0 else 0)) * deep
                if sign > 0 and not (crosses[label[v[0]]] or long[label[v[0]]]):
                    h = LOW_BRIDGE
            height[v] = np.maximum(height[v], h)
        h = np.minimum(height, 0.3 + ease * np.where(np.isinf(far), 1e6, far))
        want[mine] = (base if sign > 0 else floor)[mine] + sign * h[mine]
        pull[mine] = 0.02
    want[on_ground] = base[on_ground]
    pull[on_ground] = 0.08
    pull[flat[(kind == RAIL)[owner]]] = 0.02

    # ---- road tunnels: deep enough at the mouth, as far as the road outside can go down before its first junction
    roof = np.full(n, np.inf)
    dug = np.array([l.kind == ROAD and l.tunnel and l.layer <= 0 and not l.small for l in lines])
    if dug.any():
        road = (kind[own] == ROAD)
        arms = np.bincount(i[road], minlength=n) + np.bincount(j[road], minlength=n)
        plain = road & ~dug[own]
        net = coo_matrix((run[plain], (i[plain], j[plain])), shape=(n, n)).tocsr()
        net = net.maximum(net.T)
        slow = road & (slope > 0.08)  # expressways may split and join on the way down, streets may not
        streets = np.bincount(i[slow], minlength=n) + np.bincount(j[slow], minlength=n)
        fork = np.flatnonzero((arms >= 3) & (streets >= 1) & on_ground)
        room = dijkstra(net, directed=False, indices=fork, min_only=True) if len(fork) else np.full(n, np.inf)
        inside = np.zeros(n, bool)
        inside[flat[dug[owner]]] = True
        outside = np.zeros(n, bool)
        outside[flat[((kind == ROAD) & ~dug)[owner]]] = True
        mouth = np.flatnonzero(inside & outside)
        steep = np.full(n, 0.10)
        np.minimum.at(steep, flat[(kind == ROAD)[owner]], np.array([l.slope for l in lines])[owner][(kind == ROAD)[owner]])
        first = np.minimum(PORTAL, 0.85 * steep * np.where(np.isinf(room), 1e6, room))
        tube = dug[own]
        net = coo_matrix((run[tube], (i[tube], j[tube])), shape=(n, n)).tocsr()
        net = net.maximum(net.T)
        if len(mouth):
            far, _, near = dijkstra(net, directed=False, indices=mouth, min_only=True, return_predecessors=True)
            reach = np.isfinite(far) & inside
            deep = np.minimum(PORTAL, first[near[reach]] + 0.8 * steep[reach] * far[reach])
            roof[reach] = floor[reach] - deep
            want[reach] = np.minimum(want[reach], roof[reach])

    # ---- two tracks of one line drawn on top of each other are one above the other
    stacked: set[tuple[int, int]] = set()
    sleepers = np.flatnonzero((kind[owner] == RAIL) & (lev[owner] < 0))
    if len(sleepers):
        tree = cKDTree(pos[flat[sleepers]])
        pairs = tree.query_pairs(2.2, output_type="ndarray")
        a, b = owner[sleepers[pairs[:, 0]]], owner[sleepers[pairs[:, 1]]]
        va, vb = flat[sleepers[pairs[:, 0]]], flat[sleepers[pairs[:, 1]]]
        same = (a != b) & (lev[a] == lev[b]) & (va != vb)
        for x, y_ in {tuple(sorted(p)) for p in zip(a[same].tolist(), b[same].tolist())}:
            on = ((a == x) & (b == y_)) | ((a == y_) & (b == x))
            both = np.unique(np.where(a[on] == y_, va[on], vb[on]))
            if len(both) >= 8:
                stacked.add((x, y_))
                want[both] = base[both] - RAIL_DEPTH - STACKED
                pull[both] = 0.06

    # ---- the two directions of a line run side by side at one height, and are level along platforms
    pa, pb = np.zeros(0, int), np.zeros(0, int)
    rails = np.flatnonzero(kind[owner] == RAIL)
    if len(rails):
        d, near = cKDTree(pos[flat[rails]]).query(pos[flat[rails]], k=8, distance_upper_bound=9.5)
        got = np.isfinite(d)
        a = np.repeat(np.arange(len(rails)), 8)[got.ravel()]
        b = near.ravel()[got.ravel()]
        la, lb = owner[rails[a]], owner[rails[b]]
        ok = (la < lb) & (lev[la] == lev[lb]) & (flat[rails[a]] != flat[rails[b]]) & (d.ravel()[got.ravel()] > 2.2)
        ok &= ~np.array([(x, z) in stacked for x, z in zip(la.tolist(), lb.tolist())], bool) if stacked else True
        _, first = np.unique(np.column_stack([a[ok], lb[ok]]), axis=0, return_index=True)  # one partner on each other track
        pa, pb = flat[rails[a[ok][first]]], flat[rails[b[ok][first]]]
    groups = []
    for g in platforms:
        v = [index[k][np.hypot(pos[index[k], 0] - e, pos[index[k], 1] - q) <= half] for k, e, q, half in g]
        v = np.unique(np.concatenate(v)) if v else np.zeros(0, int)
        if len(v) > 1:
            groups.append(v)
    ga = np.concatenate(groups) if groups else np.zeros(0, int)
    gs = np.r_[0, np.cumsum([len(g) for g in groups])].astype(int)

    # ---- three points in a row on roads and tracks: keeps the ride smooth
    a = np.flatnonzero((owner[:-2] == owner[2:]) & (kind[owner[:-2]] != PATH))
    ta, tb, tc = flat[a], flat[a + 1], flat[a + 2]
    r1, r2 = np.hypot(*(pos[tb] - pos[ta]).T), np.hypot(*(pos[tc] - pos[tb]).T)
    good = (r1 + r2) > 1e-6
    ta, tb, tc, tt, o = ta[good], tb[good], tc[good], (r1 / np.maximum(r1 + r2, 1e-9))[good], owner[a][good]
    stiff = np.where(kind[o] == RAIL, 0.5, 0.25)

    # ---- who gives way: lines that are not open yet
    soon = np.array([l.soon for l in lines])
    in_use = np.zeros(n, bool)
    in_use[flat[~soon[owner]]] = True
    wi, wj = np.where(soon[own] & in_use[i], 0.0, 1.0), np.where(soon[own] & in_use[j], 0.0, 1.0)
    wx = np.ones((len(up), 4))
    for c, (v, me, other) in enumerate(((ua, up, dn), (ub, up, dn), (da, dn, up), (db, dn, up))):
        wx[(soon[me] & in_use[v]) | (soon[other] & ~soon[me]), c] = 0
        wx[(kind[other] == PATH) & (kind[me] != PATH), c] = 0  # paths fit themselves around roads and tracks
        wx[(kind[me] == RAIL) & (lev[me] < 0) & (kind[other] == ROAD) & small[other] & (lev[other] < 0), c] = 0  # and so do service tunnels
    inner = ~(soon[o] & in_use[tb])
    ta, tb, tc, tt, stiff = ta[inner], tb[inner], tc[inner], tt[inner], stiff[inner]

    y = want.copy()
    limit = slope * run * 0.93  # aim a little under, so that rounding never breaks the limit
    _settle(y, want, pull, i, j, limit, wi, wj, ua, ub, ut, da, db, dt, gap, wx, ta, tb, tc, tt, stiff, roof, pa, pb, ga, gs, rounds)
    # A road that is far too steep now has two rules that cannot both be true: the map says something impossible there.
    # Drop the crossing, keep the road drivable, and list it.
    grade = np.abs(y[j] - y[i]) / run
    odd = np.zeros(len(lines), bool)
    odd[own[(grade > slope * 1.6 + 0.1 / run)]] = True
    drop = (odd[up] | odd[dn]) & (soon[up] | soon[dn] | (kind[up] != RAIL) & (kind[dn] != RAIL))
    if drop.any():
        near = np.zeros(n, bool)
        near[flat[odd[owner]]] = True
        y[near] = want[near]
        k = ~drop
        _settle(y, want, pull, i, j, limit, wi, wj, ua[k], ub[k], ut[k], da[k], db[k], dt[k], gap[k], wx[k], ta, tb, tc, tt, stiff, roof, pa, pb, ga, gs, rounds // 2)

    out = Solution([np.column_stack([pos[v], y[v]]) for v in index], [land[v] for v in index], index, np.column_stack([pos, y]), len(up), unclear)
    now = y[ua] * (1 - ut) + y[ub] * ut - y[da] * (1 - dt) - y[db] * dt
    need = np.where((kind[up] == PATH) | (kind[dn] == PATH), 2.4, MUST_GAP)
    for k in np.flatnonzero(now < need).tolist():
        out.tight.append((int(up[k]), int(dn[k]), float(now[k]), float(pts[k][0]), float(pts[k][1])))
    grade = np.abs(y[j] - y[i]) / run
    worst: dict[int, float] = {}
    for k in np.flatnonzero(grade > slope * 1.05 + 0.03 / run).tolist():
        worst[int(own[k])] = max(worst.get(int(own[k]), 0.0), float(grade[k]))
    out.steep = sorted(worst.items(), key=lambda a: -a[1])
    return out
