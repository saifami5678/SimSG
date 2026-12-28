"""The exact outline of every road on the ground, and of the pavement beside it, from LTA's own kerb and footpath lines.

OpenStreetMap says where the middle of a road runs, but not where its edges are: bus bays, turning pockets, traffic islands and wide corners are missing, and paint ended up
on the grass. LTA's kerb lines show the real edges, but they are loose lines, not shapes. So the land beside the roads is cut into pieces along the kerbs, and every piece is
road or not, depending on what lies in it: the middle line of a road, LTA's paint, and how much of it OpenStreetMap's road covers.
"""
from __future__ import annotations

import pickle
import time
from collections import defaultdict

import numpy as np
import shapely
from shapely import STRtree

from . import lanes, tiles
from .paths import WORK

FILE = WORK / "kerbs.pkl"

REACH = 9.0  # how far from OpenStreetMap's road its real edge may be
CELL = 100.0  # every decision is made inside a square of this size, so that one gap in a kerb cannot spoil more than that
GAP = 7.0  # loose ends of kerbs are joined to what lies this near


def _parts(lines: np.ndarray) -> np.ndarray:
    p = shapely.get_parts(shapely.force_2d(lines))
    return p[(shapely.get_type_id(p) == 1) & (shapely.length(p) > 0.05)]


class Kerbs:
    def __init__(self, raw=None):
        read = lambda layer: _parts(np.array(lanes.read_lines(layer, raw=raw), dtype=object))
        self.kerb, self.foot = read("kerb_line"), read("footpath")
        self.kerb_tree, self.foot_tree = STRtree(self.kerb), STRtree(self.foot)

    def road(self, area, g0, middle: np.ndarray, marks: np.ndarray, raised=None):
        """The road inside a tile. `g0`: road by OpenStreetMap, `middle`: middle lines, `marks`: paint, `raised`: bridges, whose kerbs are not on the ground."""
        wide = area.buffer(12, cap_style="square", join_style="mitre")
        hit = self.kerb_tree.query(wide, predicate="intersects")
        if not len(hit):
            return self._painted(g0, marks), 0
        kerb = self.kerb[hit]
        near = g0.buffer(REACH, quad_segs=3)
        kerb = shapely.intersection(kerb, near)
        if raised is not None and not raised.is_empty:
            shade = raised.buffer(2.5, quad_segs=2)
            kerb = shapely.difference(kerb, shade)
            edge = shapely.intersection(shapely.boundary(g0), shade)
        else:
            edge = None
        kerb = _parts(kerb)
        kerb = kerb[~shapely.is_empty(kerb)]
        if not len(kerb):
            return self._painted(g0, marks), 0
        ties = self._ties(kerb, shapely.boundary(g0))
        rim = shapely.boundary(near.intersection(area))
        web = shapely.union_all([*kerb, *ties, *_grid(area), rim, *([edge] if edge is not None and not edge.is_empty else [])], grid_size=0.01)
        faces = shapely.get_parts(shapely.polygonize([web]))
        inner = shapely.point_on_surface(faces)
        shapely.prepare(near)
        faces = faces[shapely.intersects(near, inner) & shapely.intersects(area, inner) & (shapely.area(faces) > 0.3)]
        if not len(faces):
            return self._painted(g0, marks), 0
        size = shapely.area(faces)
        share = shapely.area(shapely.intersection(faces, g0)) / size
        through = self._length(faces, middle)
        painted = self._length(shapely.buffer(faces, -0.25), marks)
        ring = np.zeros(len(faces), bool)
        small = np.flatnonzero(size < 700)
        if len(small):  # an island: a small piece with a kerb all the way round
            all_kerb = shapely.union_all(shapely.buffer(kerb, 0.05, quad_segs=1))
            border = shapely.boundary(faces[small])
            ring[small] = shapely.length(shapely.intersection(border, all_kerb)) > 0.97 * shapely.length(border)
        across = np.sqrt(size)
        whole = ((through > 0.45 * across) & (share > 0.5)) | ((painted > 0.6 * across) & (share > 0.3)) | ((share > 0.82) & (through > 1))
        whole &= ~(ring & (painted < 0.3 * across) & (through < 1.6 * across))
        # a gap in a kerb lets the road flow out over the land beside it: then only what is certainly road counts
        check = np.flatnonzero(whole & (size - share * size > 60))
        if len(check):
            sure = self._painted(g0, marks).buffer(4.0, quad_segs=2)
            leak = shapely.area(shapely.difference(faces[check], sure)) / size[check] > 0.1
            whole[check[leak]] = False
        part = ~whole & (through > 0.3 * across) & ~ring
        out = [*faces[whole]]
        if part.any():
            out += [g for g in shapely.intersection(faces[part], self._painted(g0, marks)) if not g.is_empty]
        if not out:
            return g0, 0
        road = shapely.union_all(out, grid_size=0.01)
        # small slits between pieces, and kerbs that stick into the road
        road = road.buffer(0.2, join_style="mitre", quad_segs=1).buffer(-0.2, join_style="mitre", quad_segs=1)
        return shapely.make_valid(road).intersection(area), float(size[whole].sum())

    @staticmethod
    def _painted(g0, marks):
        """Without kerbs: paint always has road under it."""
        return g0 if not len(marks) else g0.union(shapely.intersection(shapely.union_all(shapely.buffer(marks, 0.7, cap_style="flat", quad_segs=1)), g0.buffer(3, quad_segs=1)))

    @staticmethod
    def _length(faces, lines) -> np.ndarray:
        out = np.zeros(len(faces))
        if len(lines):
            f, l = STRtree(lines).query(faces, predicate="intersects")
            np.add.at(out, f, shapely.length(shapely.intersection(faces[f], lines[l])))
        return out

    @staticmethod
    def _ties(kerb, edge) -> list:
        """Short lines from the loose ends of kerbs to the next kerb, or to the edge of the road that joins there."""
        first, last = shapely.get_point(kerb, 0), shapely.get_point(kerb, -1)
        ends = np.concatenate([first, last])
        own = np.r_[np.arange(len(kerb)), np.arange(len(kerb))]
        tree = STRtree(kerb)
        e, k = tree.query(ends, predicate="dwithin", distance=0.12)
        touching = np.bincount(e[own[e] != k], minlength=len(ends)) > 0
        closed = shapely.is_closed(kerb)[own]
        loose = np.flatnonzero(~touching & ~closed)
        if not len(loose):
            return []
        out = []
        e, k = tree.query(ends[loose], predicate="dwithin", distance=GAP)
        d = shapely.distance(ends[loose][e], kerb[k])
        mine = own[loose][e] == k
        d[mine] = np.inf
        best = np.full(len(loose), np.inf)
        to = np.full(len(loose), -1)
        for i, q, v in zip(e, k, d):
            if v < best[i]:
                best[i], to[i] = v, q
        for n, i in enumerate(loose):
            p = ends[i]
            line = shapely.shortest_line(p, kerb[to[n]]) if to[n] >= 0 else None
            if line is None or best[n] > 2.5:
                other = shapely.shortest_line(p, edge)
                if other is not None and shapely.length(other) < min(GAP, best[n]):
                    line = other
            if line is not None and 0.001 < shapely.length(line) <= GAP:
                # a little longer on both sides, so that it really touches
                a, b = shapely.get_coordinates(line)[[0, -1]]
                u = (b - a) / max(np.hypot(*(b - a)), 1e-9) * 0.03
                out.append(shapely.LineString([a - u, b + u]))
        return out

    def pavement(self, area, road):
        """The paved strip between the kerb and LTA's footpath line."""
        hit = self.foot_tree.query(area.buffer(8, cap_style="square"), predicate="intersects")
        if not len(hit) or road is None or road.is_empty:
            return None
        near = road.buffer(7.5, quad_segs=2)
        foot = _parts(shapely.intersection(self.foot[hit], near))
        if not len(foot):
            return None
        ends = np.concatenate([shapely.get_point(foot, 0), shapely.get_point(foot, -1)])
        edge = shapely.boundary(road)
        d = shapely.distance(ends, edge)
        # at both ends of a footpath line the strip is closed straight to the kerb
        ties = [shapely.shortest_line(p, edge) for p, q in zip(ends, d) if 0.05 < q < 7.5]
        lines, kerb = shapely.union_all(shapely.buffer(foot, 0.05, quad_segs=1)), edge.buffer(0.05, quad_segs=1)
        fixed = [*foot, *ties, edge, shapely.boundary(near.intersection(area))]
        shapely.prepare(road)
        # twice, with the squares moved by half their size: a strip that is missed at the end of one square is found in the other
        found = [self._strips(area, road, [*fixed, *_grid(area, shift)], lines, kerb) for shift in (0.0, 0.5)]
        found = [f for g in found for f in g]
        return shapely.union_all(found, grid_size=0.01) if found else None

    @staticmethod
    def _strips(area, road, web, lines, kerb) -> list:
        web = shapely.union_all(web, grid_size=0.01)
        faces = shapely.get_parts(shapely.polygonize([web]))
        inner = shapely.point_on_surface(faces)
        ok = ~shapely.intersects(road, inner) & shapely.intersects(area, inner)
        faces = faces[ok]
        if not len(faces):
            return []
        size = shapely.area(faces)
        # a strip: it has footpath line on one side and kerb on the other, and it is narrow
        border = shapely.boundary(faces)
        a, b, c = shapely.length(shapely.intersection(border, lines)), shapely.length(shapely.intersection(border, kerb)), shapely.length(border)
        long = np.minimum(a, b)
        good = (size > 0.6) & (long > 0.22 * c) & (size / np.maximum(long, 0.1) < 6.5)
        return list(faces[good])


def _grid(area, shift: float = 0.0) -> list:
    """The sides of the tile and the squares inside it. The sides never move, so two tiles agree about their border."""
    x0, y0, x1, y1 = area.bounds
    at = lambda a, b: [a, *[v for v in np.arange(a + CELL * (shift or 1), b - 1, CELL)], b]
    return [shapely.LineString([(x, y0), (x, y1)]) for x in at(x0, x1)] + [shapely.LineString([(x0, y), (x1, y)]) for y in at(y0, y1)]


_job = None


class Job:
    """Works through the tiles one by one. Needs the road surfaces and the paint that tiles3d.py makes too."""

    def __init__(self, con, w):
        from . import tiles3d as t3
        self.t3, self.w, self.con = t3, w, con
        self.hidden_roads = {i for (i,) in con.execute("SELECT id FROM roads WHERE hidden=1")}
        groups = defaultdict(list)
        self.surface_of = {}
        for k, e in enumerate(w["edges"]):
            if e.status == "open" and e.road_id not in self.hidden_roads:
                v = w["road_level"][k]
                kind = t3.TUNNEL if w["road_tunnel"][k] and v < 0 else t3.RAISED if v > 0 else t3.CUT if v < 0 else t3.GROUND
                groups[kind].append(k)
                self.surface_of[k] = (kind, 0)
        self.ground = t3.Surface(t3.GROUND, 0, groups[t3.GROUND], w)
        others = groups[t3.RAISED] + groups[t3.CUT]
        self.raised = t3.Surface(t3.RAISED, 0, others, w)
        self.middle = np.array([shapely.LineString(t3.offset(w["road_h"][k][:, :2], w["edges"][k].shift)) for k in groups[t3.GROUND]], dtype=object)
        self.middle_tree = STRtree(self.middle)
        t3.World._joints(self, w["edges"])
        t3.World._markings(self)
        flat = np.flatnonzero(self.mark_level == 0)
        self.paint, self.paint_tree = self.marks[flat], STRtree(self.marks[flat])
        self.lta = Kerbs()

    def tile(self, t):
        area = shapely.box(*tiles.bounds(t))
        wide = area.buffer(25, cap_style="square", join_style="mitre")
        g0 = self.ground.inside(wide)
        if g0 is None:
            return None
        near = self.junction.query(wide, predicate="intersects")
        if len(near):  # round off the corners of junctions
            spots = shapely.union_all(self.junction.geometries[near])
            g0 = g0.union(shapely.intersection(g0.buffer(3.2, quad_segs=3).buffer(-3.2, quad_segs=3), spots))
        g0 = shapely.make_valid(g0)
        if not g0.intersects(area):
            return None
        road, sure = self.lta.road(area, g0, self.middle[self.middle_tree.query(wide)], self.paint[self.paint_tree.query(wide)], self.raised.inside(wide))
        road = shapely.make_valid(shapely.simplify(road.intersection(area), 0.06))
        pave = self.lta.pavement(area, road)
        if pave is not None:
            pave = shapely.make_valid(shapely.simplify(shapely.difference(pave, road), 0.08))
        return road, pave, sure


def _one(t):
    try:
        return t, _job.tile(t)
    except shapely.errors.GEOSException as err:
        return t, str(err)


def build(con, w, area: str, say=print, workers: int = 1) -> dict:
    global _job
    _job = Job(con, w)
    todo = tiles.tiles_for(area)
    say(f"kerbs: {len(_job.lta.kerb):,} lines, footpaths: {len(_job.lta.foot):,}, tiles: {len(todo):,}")
    out, wrong, start = {}, 0, time.time()

    def note(r):
        nonlocal wrong
        t, v = r
        if isinstance(v, str):
            wrong += 1
        elif v is not None:
            out[t] = (shapely.to_wkb(v[0]), None if v[1] is None else shapely.to_wkb(v[1]), v[2])
    if workers > 1:
        import multiprocessing as mp
        with mp.get_context("fork").Pool(workers) as pool:
            for n, r in enumerate(pool.imap_unordered(_one, todo, chunksize=8)):
                note(r)
                if n % 400 == 399:
                    say(f"{n + 1:,} tiles, {time.time() - start:.0f} s")
    else:
        for t in todo:
            note(_one(t))
    FILE.write_bytes(pickle.dumps(out))
    return {"tiles": len(out), "failed": wrong}


def load() -> dict | None:
    """Road and pavement of every tile, or None when this step has not run."""
    if not FILE.exists():
        return None
    return {t: (shapely.from_wkb(a), None if b is None else shapely.from_wkb(b)) for t, (a, b, _) in pickle.loads(FILE.read_bytes()).items()}


class Streets:
    """Asks where the road and the pavement are. Made from what `build` has saved."""

    def __init__(self, shapes: dict | None = None):
        shapes = load() if shapes is None else shapes
        shapes = shapes or {}
        self.road = np.array([p for r, _ in shapes.values() for p in shapely.get_parts(r) if p.geom_type == "Polygon"], dtype=object)
        self.pave = np.array([p for _, q in shapes.values() if q is not None for p in shapely.get_parts(q) if p.geom_type == "Polygon"], dtype=object)
        self.road_tree, self.pave_tree = STRtree(self.road), STRtree(self.pave)
        self.pictures: dict[tuple, bytes] = {}

    def __bool__(self) -> bool:
        return len(self.road) > 0

    def on_road(self, p: np.ndarray, gap: float = 0.0) -> np.ndarray:
        out = np.zeros(len(p), bool)
        if self and len(p):
            out[np.unique(self.road_tree.query(shapely.points(p[:, :2]), predicate="dwithin", distance=max(gap, 1e-3))[0])] = True
        return out

    def beside(self, p: np.ndarray, gap: float, most: float = 7.0) -> np.ndarray:
        """Move points off the road, or away from it, until there is `gap` metres between them and the kerb. Points that would have to go too far stay."""
        p = np.array(p, float)
        for i in np.flatnonzero(self.on_road(p, gap)):
            q = shapely.Point(p[i, :2])
            around = q.buffer(most + gap + 3)
            road = shapely.union_all(self.road[self.road_tree.query(around, predicate="intersects")]).intersection(around).buffer(gap, quad_segs=2)
            free = around.buffer(-0.5).difference(road)
            if free.is_empty:
                continue
            pave = self.pave_tree.query(around, predicate="intersects")
            best = shapely.shortest_line(q, free)
            if len(pave):  # better on the pavement than on the grass
                strip = shapely.union_all(self.pave[pave]).intersection(free)
                if not strip.is_empty and strip.distance(q) < best.length + 1.5:
                    best = shapely.shortest_line(q, strip)
            if best.length <= most:
                p[i, :2] = shapely.get_coordinates(best)[-1]
        return p

    def onto_pavement(self, p: np.ndarray, reach: float = 3.2, inside: float = 0.55) -> np.ndarray:
        """Where people walk: points on the grass or on the road that lie near a pavement move onto it."""
        p = np.array(p, float)
        if not len(self.pave):
            return p
        pts = shapely.points(p[:, :2])
        # the middle of a crossing stays where it is
        i, k = self.road_tree.query(pts, predicate="intersects")
        deep = np.zeros(len(p), bool)
        deep[i[shapely.distance(pts[i], shapely.boundary(self.road)[k]) > 1.7]] = True
        slim = shapely.buffer(self.pave, -inside, quad_segs=1)
        slim = np.where(shapely.is_empty(slim), shapely.buffer(self.pave, -0.15, quad_segs=1), slim)
        tree = STRtree(slim)
        i, k = tree.query_nearest(pts, max_distance=reach, all_matches=False)
        i, k = i[~deep[i]], k[~deep[i]]
        to = shapely.get_coordinates(shapely.get_point(shapely.shortest_line(pts[i], slim[k]), 1))
        p[i, :2] = to
        return p

    def kinds(self, p: np.ndarray, cell: float = 0.5) -> np.ndarray:
        """What lies under many points: 0 anything else, 1 road, 2 pavement. To about half a metre."""
        import zlib

        import cv2
        out = np.zeros(len(p), np.uint8)
        t = np.floor(p / 500).astype(np.int64)
        order = np.lexsort((t[:, 1], t[:, 0]))
        t = t[order]
        cuts = np.flatnonzero(np.any(np.diff(t, axis=0) != 0, axis=1)) + 1
        size = round(500 / cell)
        for a, b in zip(np.r_[0, cuts], np.r_[cuts, len(t)], strict=True):
            if a == b:
                continue
            corner = t[a] * 500.0
            key = (int(t[a, 0]), int(t[a, 1]), cell)
            if key in self.pictures:
                img = np.frombuffer(zlib.decompress(self.pictures[key]), np.uint8).reshape(size, size)
            else:
                box = shapely.box(*corner, *(corner + 500))
                img = np.zeros((size, size), np.uint8)
                for polygons, tree, colour in ((self.road, self.road_tree, 1), (self.pave, self.pave_tree, 2)):
                    for k in tree.query(box):
                        rings = [np.round((shapely.get_coordinates(r) - corner) / cell * 16).astype(np.int32) for r in (polygons[k].exterior, *polygons[k].interiors)]
                        cv2.fillPoly(img, rings, colour, cv2.LINE_8, 4)
                self.pictures[key] = zlib.compress(img.tobytes(), 1)
            at = order[a:b]
            q = np.minimum(((p[at] - corner) / cell).astype(int), size - 1)
            out[at] = img[q[:, 1], q[:, 0]]
        return out

    def sides(self, lines: list[np.ndarray]) -> tuple[np.ndarray, np.ndarray]:
        """How people walk along streets that have only a middle line. For every line, going forward and going back: metres to the left of the middle (negative: to the right), and
        whether there is a pavement. Without one they keep to the edge of the road."""
        steps = np.arange(1.5, 10.6, 0.5)
        pts, nor, who = [], [], []
        for i, v in enumerate(lines):
            v = v[:, :2]
            d = np.r_[0, np.cumsum(np.hypot(*np.diff(v, axis=0).T))]
            if d[-1] < 0.5:
                continue
            at = np.linspace(0, d[-1], min(12, max(1, int(d[-1] / 7))) + 2)[1:-1]
            k = np.clip(np.searchsorted(d, at, side="right") - 1, 0, len(v) - 2)
            run = v[k + 1] - v[k]
            size = np.maximum(np.hypot(*run.T), 1e-6)
            pts.append(v[k] + run * ((at - d[k]) / size)[:, None])
            nor.append(np.column_stack([-run[:, 1], run[:, 0]]) / size[:, None])  # to the left
            who.append(np.full(len(at), i))
        off, safe = np.full((len(lines), 2), 2.3), np.zeros((len(lines), 2), bool)
        if not pts or not self:
            return off, safe
        pts, nor, who = np.concatenate(pts), np.concatenate(nor), np.concatenate(who)
        count = np.maximum(np.bincount(who, minlength=len(lines)), 1)
        share = np.zeros((2, 2, len(steps), len(lines)))  # side, road or pavement, distance, line
        for s, sign in enumerate((1, -1)):
            for j, far in enumerate(steps):
                kind = self.kinds(pts + nor * far * sign)
                for what in (1, 2):
                    share[s, what - 1, j] = np.bincount(who, weights=kind == what, minlength=len(lines)) / count
        good = share[:, 1] >= 0.6
        has = good.any(axis=1)
        pave = np.where(has, steps[np.argmax(good, axis=1)] + 0.35, 0)
        # the last place outwards that is still road
        road = share[:, 0] >= 0.6
        edge = np.where(road.any(axis=1), steps[len(steps) - 1 - np.argmax(road[:, ::-1], axis=1)] - 0.45, 1.2)
        for way, (own, other) in enumerate(((0, 1), (1, 0))):
            off[:, way] = np.where(has[own], pave[own], np.where(has[other], -pave[other], np.clip(edge[own], 1.0, 9)))
            safe[:, way] = has[own] | has[other]
        return off, safe
