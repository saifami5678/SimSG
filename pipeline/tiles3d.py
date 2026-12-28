"""Tasks 1.13, 1.17 and 1.24: cut the world into 500 m tiles that the game can draw.

Shapes are stored, not triangles: the outline of the road surface with its height at every corner, and what stands on each side of it
(a kerb, a wall, a parapet). The game turns them into triangles when a tile is loaded. That keeps the files about ten times smaller.
"""
from __future__ import annotations

import json
import re
import sqlite3
from collections import Counter, defaultdict

import numpy as np
import shapely
from scipy import ndimage as nd
from shapely import STRtree
from shapely.geometry import box

from . import airfield, geo, geom, ground, kerbs, nature, published, tilefile, tiles, water
from .buildings import STYLES as BUILDING_STYLES
from .buildings import NEAR, ROOFS, SITE
from .graph import offset
from .paths import WORK
from .lanes import bus_lane
from .names import normalise
from .verify_raw import lta_layers
from .viewer_pack import PATH_STYLE, FOOT, RAIL_STYLE, OTHER_RAIL, ROAD_STYLE, STREET, spellings

T = tiles.TILE_M
U = tilefile.UNIT
# What stands on a piece of the outline of a surface.
NOTHING, KERB, WALL_DOWN, PARAPET, WALL_UP, TUNNEL_WALL = 0, 1, 2, 3, 4, 5
GROUND, CUT, RAISED, TUNNEL, RAIL_CUT = 0, 1, 2, 3, 4
TUNNEL_HIGH = 5.0  # a track this deep has ground above it
FURNITURE = ("lamp", "bollard", "control box", "mirror", "taxi stand", "signal", "bench", "bin", "vending", "post box", "hydrant", "bicycle rack", "flagpole", "water cooler", "picnic table", "bus stop", "name sign",
             "arrow", "word", "zebra", "station sign", "speed sign", "no entry")
LINES = ("railing", "guard rail", "gantry", "wall", "hump", "speed strip", "fence", "hedge", "yard wall", "yard rail", "gate", "boom", "estate rail", "barrier", "net", "bar")
BOXES = ("concrete", "platform", "canopy", "glass", "steel", "pier", "wall", "light")
PATH_WIDE = {"steps": 2.2, "cycleway": 2.6, "track": 3.0, "pedestrian": 4.0, "path": 1.5, "corridor": 3.0, "footway": 2.0}


def marking_styles(names: list[str]) -> list[list]:
    """LTA's own words for each marking, as [colour, width in m, dash in m, gap in m, lines, name]. Colour 0 white, 1 yellow, 2 red."""
    out = []
    for n in names:
        code = n.split(" ")[0]
        dash = re.search(r"([\d.]+)m, int ([\d.]+)m", n)
        wide = re.search(r"([\d.]+)m width", n) or re.search(r"int [\d.]+m, ([\d.]+)m", n)
        colour = 2 if "Red" in n and "Yellow" not in n else 1 if "Yellow" in n else 0
        out.append([colour, float(wide.group(1)) if wide else 0.15, float(dash.group(1)) if dash else 0, float(dash.group(2)) if dash else 0, 2 if "Double" in n else 1, code])
    return out


def _segments(p: np.ndarray):
    return p[:-1], p[1:]


class Surface:
    """All road edges of one kind on one layer, and the height of their middle line."""

    def __init__(self, kind: int, layer: int, ids: list[int], w: dict, lines: list | None = None):
        """`lines`: (Easting, Northing, height) and width, for surfaces that are not roads."""
        self.kind, self.layer = kind, layer
        shapes, a, b, za, zb = [], [], [], [], []
        if lines is None:
            lines = [(np.column_stack([offset(w["road_h"][k][:, :2], w["edges"][k].shift), w["road_h"][k][:, 2]]), w["edges"][k].width) for k in ids]
        for h, wide in lines:
            shapes.append(shapely.LineString(h[:, :2]).buffer(wide / 2, cap_style="round" if kind in (GROUND, CUT) else "flat", join_style="round", quad_segs=3))
            a.append(h[:-1, :2])
            b.append(h[1:, :2])
            za.append(h[:-1, 2])
            zb.append(h[1:, 2])
        self.shapes = np.array(shapes, dtype=object)
        self.tree = STRtree(self.shapes)
        self.a, self.b, self.za, self.zb = np.concatenate(a), np.concatenate(b), np.concatenate(za), np.concatenate(zb)
        self.lines = STRtree(shapely.linestrings(np.stack([self.a, self.b], axis=1)))

    def height(self, p: np.ndarray, reach: float | None = None) -> np.ndarray:
        """Height of the nearest middle line. NaN beyond reach."""
        out = np.full(len(p), np.nan)
        if not len(p):
            return out
        q, s = self.lines.query_nearest(shapely.points(p), max_distance=reach, all_matches=False)
        d = self.b[s] - self.a[s]
        t = np.clip(((p[q] - self.a[s]) * d).sum(axis=1) / np.maximum((d * d).sum(axis=1), 1e-9), 0, 1)
        out[q] = self.za[s] + (self.zb[s] - self.za[s]) * t
        return out

    def inside(self, area):
        hit = self.tree.query(area, predicate="intersects")
        return shapely.union_all(self.shapes[hit]) if len(hit) else None


def polygons(g) -> list:
    if g is None or g.is_empty:
        return []
    return [p for p in shapely.get_parts(g) if p.geom_type == "Polygon" and p.area > 0.4] if g.geom_type != "Polygon" else [g]


def lines_of(g) -> list:
    if g is None or g.is_empty:
        return []
    return [l for l in shapely.get_parts(g) if l.geom_type in ("LineString", "LinearRing") and l.length > 0.3]


class World:
    """Everything the tiles need, ready to be cut."""

    def __init__(self, con: sqlite3.Connection, w: dict, things: dict):
        self.w, self.con = w, con
        self.fit = w["fit"]
        self.hidden_roads = {i for (i,) in con.execute("SELECT id FROM roads WHERE hidden=1")}
        edges = w["edges"]
        groups = defaultdict(list)
        self.surface_of = {}
        for k, e in enumerate(edges):
            if e.status != "open" or e.road_id in self.hidden_roads:
                continue
            v = w["road_level"][k]
            key = (TUNNEL, int(w["road_layer"][k])) if w["road_tunnel"][k] and v < 0 else (RAISED, max(1, e.layer)) if v > 0 else (CUT, e.layer) if v < 0 else (GROUND, 0)
            groups[key].append(k)
            self.surface_of[k] = key
        self.surfaces = {key: Surface(*key, ids, w) for key, ids in sorted(groups.items())}
        self._joints(edges)
        self._rail_cuttings()
        self._deep(edges)
        self._water()
        self._markings()
        self._paths()
        self._tracks()
        self._buildings()
        self._stations()
        self._points(things)
        self._edges(edges)
        self.exact = kerbs.load()
        self.field = airfield.Field()
        self._jetties()
        self.cover = np.load(nature.COVER)["c"]
        self.trees = dict(np.load(nature.TREES))
        self.trees_at = _by_tile(self.trees["e"], self.trees["n"])

    def _joints(self, edges) -> None:
        """Places where one kind of surface runs on into another: no parapet may stand there."""
        at = defaultdict(list)
        for k, key in self.surface_of.items():
            e = edges[k]
            for n, p in ((e.a, e.points[0]), (e.b, e.points[-1])):
                at[n].append((key, p, e.width))
        self.open_ends = defaultdict(list)
        junction = []
        for n, items in at.items():
            keys = {i[0] for i in items}
            if len(keys) > 1:
                r = max(i[2] for i in items) / 2 + 0.8
                for key in keys:
                    self.open_ends[key].append(shapely.Point(items[0][1]).buffer(r, quad_segs=3))
            if len(items) >= 3 and (GROUND, 0) in keys:
                junction.append(shapely.Point(items[0][1]).buffer(max(i[2] for i in items) / 2 + 7, quad_segs=3))
        self.open_ends = {k: STRtree(v) for k, v in self.open_ends.items()}
        self.junction = STRtree(junction)

    def _rail_cuttings(self) -> None:
        """Open cuttings for tracks: where a surface track lies low, and the ramp down to a tunnel until there is enough ground above it."""
        kind = {i: st for i, st in self.con.execute("SELECT id, structure FROM rail_tracks WHERE status='open'")}
        found = []
        for i, h in self.w["tracks"].items():
            if kind.get(i) not in ("surface", "tunnel", "viaduct"):
                continue
            deep = self.fit.at(h[:, 0], h[:, 1]) - h[:, 2]
            low = (deep > 0.6) & ((deep < TUNNEL_HIGH) | (kind[i] != "tunnel"))
            for run in np.split(np.arange(len(h)), np.flatnonzero(np.diff(low.astype(int))) + 1):
                a, b = max(0, run[0] - 1), min(len(h), run[-1] + 2)
                if low[run[0]] and b - a > 1 and np.hypot(*np.diff(h[a:b, :2], axis=0).T).sum() > 6:
                    found.append((h[a:b] - [0, 0, 0.55], 5.6))
        self.rail_cuts = found
        if found:
            self.surfaces[(RAIL_CUT, 0)] = Surface(RAIL_CUT, 0, [], self.w, found)
            self.open_ends[(RAIL_CUT, 0)] = STRtree([shapely.Point(p[:2]).buffer(3.1, quad_segs=3) for h, _ in found for p in (h[0], h[-1])])

    def _portals(self) -> list:
        """A wall above every tunnel mouth, from the roof of the tunnel up to the ground."""
        out = []
        for h, wide in self.rail_cuts:
            for p, q in ((h[0], h[1]), (h[-1], h[-2])):
                out.append((p, q, wide + 1, 4.9))
        at = defaultdict(list)
        edges = self.w["edges"]
        for k, key in self.surface_of.items():
            e, h = edges[k], self.w["road_h"][k]
            at[e.a].append((key[0], k, h[0], h[min(1, len(h) - 1)]))
            at[e.b].append((key[0], k, h[-1], h[-2]))
        for items in at.values():
            if any(i[0] == TUNNEL for i in items) and any(i[0] in (GROUND, CUT) for i in items):
                for kind, k, p, q in items:
                    if kind == TUNNEL:
                        out.append((p, q, edges[k].width + 1.2, 5.6))
        walls = []
        for p, q, wide, high in out:
            land = float(self.fit.at([p[0]], [p[1]])[0])
            low = p[2] + high
            if land + 0.9 > low + 0.4 and land - p[2] > 2:
                u = (q - p)[:2]
                u = u / max(np.hypot(*u), 1e-6)
                walls.append((p[0], p[1], low, wide / 2, 0.25, land + 0.9 - low, np.degrees(np.arctan2(u[0], u[1])), BOXES.index("concrete"), False))
        return walls

    def _deep(self, edges) -> None:
        """Parts of the road that lie in a cutting: the ground has a hole there."""
        holes = []
        for k, key in self.surface_of.items():
            if key[0] not in (GROUND, CUT):
                continue
            h = self.w["road_h"][k]
            low = h[:, 2] < self.fit.at(h[:, 0], h[:, 1]) - 0.5
            if key[0] == CUT and not low.any():
                continue
            e = edges[k]
            mid = offset(h[:, :2], e.shift)
            for run in np.split(np.arange(len(h)), np.flatnonzero(np.diff(low.astype(int))) + 1):
                if low[run[0]]:
                    i, j = max(0, run[0] - 1), min(len(h), run[-1] + 2)
                    if j - i > 1:
                        holes.append(shapely.LineString(mid[i:j]).buffer(e.width / 2 + 0.25, cap_style="flat", quad_segs=2))
        holes += [shapely.LineString(h[:, :2]).buffer(wide / 2 + 0.25, cap_style="flat", quad_segs=2) for h, wide in self.rail_cuts]
        self.holes = STRtree(holes)

    def _water(self) -> None:
        z = self.fit.z
        shapes = [shapely.make_valid(shapely.from_wkb(g)) for (g,) in self.con.execute("SELECT geom FROM water")]
        shapes = [p for g in shapes for p in polygons(shapely.simplify(g, 0.4)) if p.area > 60]
        mask = ground.raster(shapes, ground.CELL, touched=True) > 0
        low = nd.minimum_filter(np.where(self.fit.land, z, 0.5), 5)
        soft = nd.gaussian_filter(mask.astype("f4"), 10)
        level = np.where(mask, nd.gaussian_filter(np.where(mask, low, 0).astype("f4"), 10) / np.maximum(soft, 1e-3), 0)
        for g in shapes:
            if g.area > 40_000 and g.area / g.length > 45:  # a lake or reservoir is flat
                c = shapely.get_coordinates(shapely.segmentize(g.exterior, 30))
                flat = float(np.percentile(self.fit.at(c[:, 0], c[:, 1]), 12))
                sub = ground.raster([g], ground.CELL, touched=True) > 0
                level[sub] = flat
        self.water_level = np.maximum(level - 1.3, 0.25).astype("f4")
        # creeks and basins that belong to the sea lie as low as the sea
        tidal = [p for (g,) in self.con.execute("SELECT geom FROM water WHERE kind = ?", (water.INLET,)) for p in polygons(shapely.from_wkb(g))]
        if tidal:
            self.water_level[ground.raster([p.buffer(8) for p in tidal], ground.CELL, touched=True) > 0] = water.SEA
        np.save(WORK / "water_level.npy", self.water_level)
        self.water = np.array(shapes, dtype=object)
        self.water_tree = STRtree(self.water)

    def _jetties(self) -> None:
        """Jetties and landing stages: decks on posts, as high as the footpaths that run over them."""
        from . import travel
        shapes = []
        for q, closed in travel.read()["pier"]:
            p = np.column_stack([q[:, 0] + geo.ORIGIN_E, geo.ORIGIN_N - q[:, 1]])
            g = shapely.make_valid(shapely.Polygon(p)) if closed and len(p) > 3 else shapely.LineString(p).buffer(1.6, cap_style="flat")
            shapes += [k for k in polygons(g) if k.area > 8]
        shapes = [k for k in polygons(shapely.union_all(shapes)) if k.area > 8]
        # what stands on dry land is a quay, not a deck
        land = shapely.union_all([p for p in polygons(ground.land_shape())])
        shapely.prepare(land)
        self.piers = np.array([k for k in shapes if shapely.intersection(k, land).area < 0.85 * k.area], dtype=object)
        self.pier_y = np.full(len(self.piers), 1.55)
        for i, k in enumerate(self.piers):
            hit = [j for j in self.path_tree.query(k, predicate="intersects") if self.path_layer[j] >= 0]
            if hit:
                y = np.concatenate([shapely.get_coordinates(shapely.intersection(self.paths[j], k), include_z=True)[:, 2] for j in hit])
                y = y[np.isfinite(y)]
                if len(y):
                    self.pier_y[i] = float(np.clip(np.median(y), 0.8, 4.5))
        self.pier_tree = STRtree(self.piers)

    def _markings(self) -> None:
        layer = next(lta_layers({"lane_marking"}), None)
        lines, code, lev = [], [], []
        self.mark_names: list[str] = []
        number: dict[str, int] = {}
        if layer is not None:
            for s in layer.reader().iterShapeRecords():
                d = s.record["TYP_CD_DES"]
                n = number.setdefault(d, len(number))
                t = (s.record["LVL_NUM_DE"] or "").lower()
                cuts = [*s.shape.parts, len(s.shape.points)]
                for a, b in zip(cuts, cuts[1:]):
                    if b - a > 1:
                        lines.append(shapely.LineString(np.asarray(s.shape.points[a:b])[:, :2]))
                        code.append(n)
                        lev.append(1 if "elevated" in t else -1 if "depressed" in t else 0)
            self.mark_names = list(number)
        self.marks = shapely.simplify(np.array(lines, dtype=object), 0.08) if lines else np.array([], dtype=object)
        self.mark_code, self.mark_level = np.array(code, int), np.array(lev, int)
        self.mark_tree = STRtree(self.marks)
        styles = marking_styles(self.mark_names)
        self.lane_lines = np.array([s[5] in ("B", "B1", "C", "E", "B2") for s in styles] or [False])

    def _paths(self) -> None:
        lines, kind, layer, cov = [], [], [], []
        for k, l, c, shape_, g in self.con.execute("SELECT kind, layer, covered, shape, geom3d FROM paths WHERE status='open' AND hidden=0"):
            p = geom.unpack(shape_ or g).astype(float)
            if len(p) > 1:
                lines.append(shapely.LineString(np.column_stack([p[:, 0] + geo.ORIGIN_E, geo.ORIGIN_N - p[:, 2], p[:, 1]])))
                kind.append(PATH_STYLE.get(k, FOOT))
                layer.append(np.clip(l, -1, 1))
                cov.append(c)
        self.paths = np.array(lines, dtype=object)
        self.path_kind, self.path_layer, self.path_covered = np.array(kind), np.array(layer), np.array(cov)
        self.path_tree = STRtree(self.paths)

    def _tracks(self) -> None:
        """Tracks by what holds them up: 0 ground or cutting, 1 viaduct, 2 round tunnel, 3 cable, 6 (2 + 4) tunnel that is opened up beside a platform."""
        lines, code, struct, kinds = [], [], [], []
        halls = []
        for y, g in self.con.execute("SELECT level, geom3d FROM platforms WHERE structure='tunnel'"):
            p = geom.unpack(g).astype(float)
            halls.append((shapely.LineString(np.column_stack([p[:, 0] + geo.ORIGIN_E, geo.ORIGIN_N - p[:, 2]])).buffer(2.4, cap_style="flat"), y))
        hall_tree = STRtree([h[0] for h in halls]) if halls else None
        self.track_ids = []
        for i, line, st, kind, status, shape_, g in self.con.execute("SELECT id, line, structure, kind, status, shape, geom3d FROM rail_tracks"):
            if status != "open":
                continue
            p = geom.unpack(shape_ or g).astype(float)
            if len(p) < 2:
                continue
            if st == "cable":
                p[:, 1] = np.maximum(self.fit.at(p[:, 0] + geo.ORIGIN_E, geo.ORIGIN_N - p[:, 2]), 0) + 45
            q = np.column_stack([p[:, 0] + geo.ORIGIN_E, geo.ORIGIN_N - p[:, 2], p[:, 1]])
            what = np.full(len(q), {"surface": 0, "viaduct": 1, "tunnel": 2, "cable": 3}[st])
            deep = self.fit.at(q[:, 0], q[:, 1]) - q[:, 2]
            if st == "tunnel":  # near its mouth the track lies in an open cutting
                what[deep < TUNNEL_HIGH] = 0
            elif st == "viaduct":  # and so does the end of a ramp that goes underground
                what[deep > 0.3] = 0
                if hall_tree is not None:
                    near = [halls[k] for k in hall_tree.query(shapely.LineString(q[:, :2]), predicate="intersects")]
                    if near:
                        q = _denser(q, 3.0)
                        what = np.where(self.fit.at(q[:, 0], q[:, 1]) - q[:, 2] < TUNNEL_HIGH, 0, 2)
                        pts = shapely.points(q[:, :2])
                        for shape_, y in near:
                            what[shapely.intersects(shape_, pts) & (np.abs(q[:, 2] + 1.1 - y) < 2) & (what == 2)] = 6
            for run in np.split(np.arange(len(q)), np.flatnonzero(np.diff(what)) + 1):
                part = q[run[0]:run[-1] + 2]
                if len(part) > 1:
                    lines.append(shapely.LineString(part))
                    code.append(RAIL_STYLE.get(line, OTHER_RAIL))
                    struct.append(int(what[run[0]]))
                    kinds.append(kind != "main")
                    self.track_ids.append(i)
        self.tracks = np.array(lines, dtype=object)
        self.track_code, self.track_struct, self.track_side = np.array(code), np.array(struct), np.array(kinds)
        self.track_tree = STRtree(self.tracks)

    def _buildings(self) -> None:
        rows = self.con.execute("SELECT id, name, block_no, height_m, style, geom, base_m, low_m, roof, height_source, year, storeys, roof_m, roof_turn, wall_rgb, roof_rgb FROM buildings").fetchall()
        # covered walkways are roofs on posts
        from .world import polygons as lta_polygons
        for (g,) in [(g,) for *_, g in lta_polygons("covered_linkway", ())]:
            for p in polygons(shapely.simplify(g, 0.15)):
                c = p.centroid
                b = float(self.fit.at([c.x], [c.y])[0])
                rows.append((0, None, None, 3.0, "roof", shapely.to_wkb(p), b, 2.7, "flat", "covered walkway", None, None, None, None, None, None))
        self.b_rows = rows
        self.b_shape = shapely.simplify(shapely.from_wkb(np.array([r[5] for r in rows], dtype=object)), 0.04)
        c = shapely.get_coordinates(shapely.centroid(self.b_shape))
        self.b_tile = _by_tile(c[:, 0], c[:, 1])

    def _stations(self) -> None:
        """Platforms, canopies, piers and exits as plain boxes: east, north, bottom, half width, half length, height, heading, material, below ground."""
        out = []
        roofs = defaultdict(list)
        self.signs: list[tuple] = []
        names = dict(self.con.execute("SELECT code, name_en FROM stations"))
        for code, y, g, wide, side, kind, st in self.con.execute("SELECT station_code, level, geom3d, width, side, kind, structure FROM platforms"):
            p = geom.unpack(g).astype(float)
            e, n = p[:, 0] + geo.ORIGIN_E, geo.ORIGIN_N - p[:, 2]
            s = np.array(json.loads(side))
            under = st == "tunnel"
            for i in range(len(p) - 1):
                a, b = np.array([e[i], n[i]]), np.array([e[i + 1], n[i + 1]])
                u = (b - a) / max(np.hypot(*(b - a)), 1e-6)
                head = np.degrees(np.arctan2(u[0], u[1]))
                across = np.array([-u[1], u[0]])
                across = across * np.sign(across @ s or 1)
                mid, half = (a + b) / 2, np.hypot(*(b - a)) / 2 + 0.05
                out.append((*(mid + across * wide / 2), y - 1.1, wide / 2, half, 1.1, head, BOXES.index("platform"), under))
                out.append((*(mid + across * 0.12), y, 0.05, half, 1.35 if not under else 2.3, head, BOXES.index("glass"), under))
                if i % 3 == 0:
                    self.signs.append(("station sign", *(mid + across * min(1.4, wide * 0.4)), y + (2.55 if under else 3.1), head, names.get(code, code)))
                if i % 3 == 1 and wide > 2:
                    self.signs.append(("bench", *(mid + across * (wide - 0.7)), y, head + 90, None))
                if under:  # the hall: a wall behind the track, a roof over track and platform, and lights
                    far = 1.6 + 1.9
                    out.append((*(mid - across * far), y - 1.4, 0.1, half, 4.9, head, BOXES.index("wall"), True))
                    out.append((*(mid + across * (wide - far) / 2), y + 3.4, (wide + far) / 2, half, 0.25, head, BOXES.index("wall"), True))
                    out.append((*(mid + across * wide * 0.5), y + 3.3, 0.12, half * 0.8, 0.09, head, BOXES.index("light"), True))
                    if kind == "side":
                        out.append((*(mid + across * wide), y - 1.1, 0.1, half, 4.6, head, BOXES.index("wall"), True))
                if not under:
                    roofs[code].append((*(mid + across * (wide / 2 - 0.4)), y + 4.4, wide / 2 + 1.7, half, 0.35, head, BOXES.index("canopy"), under))
                    if i % 2 == 0:
                        out.append((*(mid + across * wide * 0.6), y, 0.18, 0.18, 4.4, head, BOXES.index("steel"), under))
        for r in roofs.values():
            out += r
        for code, label, x, y, z in self.con.execute("SELECT station_code, label, x, y, z FROM station_exits"):
            e, n = x + geo.ORIGIN_E, geo.ORIGIN_N - z
            out.append((e, n, y + 3.0, 2.6, 3.6, 0.3, 0, BOXES.index("canopy"), False))
            out.append((e - 2.4, n, y, 0.06, 3.4, 3.0, 0, BOXES.index("glass"), False))
            out.append((e + 2.4, n, y, 0.06, 3.4, 3.0, 0, BOXES.index("glass"), False))
            self.signs.append(("station sign", e, n + 3.7, y + 2.55, 90, f"{names.get(code, code)}  Exit {label.split(' ')[0]}" if not label.startswith("X") else names.get(code, code)))
        out += self._piers() + self._portals()
        self.boxes = np.array(out, float)
        self.box_tile = _by_tile(self.boxes[:, 0], self.boxes[:, 1])

    def _piers(self) -> list:
        """Columns under flyovers and viaducts, never on a road, path or track below."""
        w, spots = self.w, []
        busy = [self.surfaces[k].tree for k in self.surfaces if k[0] in (GROUND, CUT)]
        low_tracks = STRtree([shapely.LineString(shapely.get_coordinates(t)).buffer(2.6) for t, s in zip(self.tracks, self.track_struct) if s == 0])
        items = [(self.w["road_h"][k], self.w["edges"][k].shift, self.w["edges"][k].width, 38, 1.2) for k, key in self.surface_of.items() if key[0] == RAISED]
        items += [(shapely.get_coordinates(t, include_z=True), 0, 5, 32, 2.0) for t, s in zip(self.tracks, self.track_struct) if s == 1]
        for h, shift, wide, gap, deck in items:
            size = np.r_[0, np.cumsum(np.hypot(*np.diff(h[:, :2], axis=0).T))]
            if size[-1] < 8:
                continue
            d = np.arange(gap / 2 if size[-1] > gap else size[-1] / 2, size[-1], gap)
            mid = offset(h[:, :2], shift)
            p = np.column_stack([np.interp(d, size, mid[:, 0]), np.interp(d, size, mid[:, 1])])
            q = np.column_stack([np.interp(np.minimum(d + 1, size[-1]), size, mid[:, 0]), np.interp(np.minimum(d + 1, size[-1]), size, mid[:, 1])]) - p
            y = np.interp(d, size, h[:, 2]) - deck
            for a, u, top in zip(p, q, y):
                spots.append((*a, top, np.degrees(np.arctan2(u[0], u[1])), min(wide * 0.32, 5.0)))
        spots = np.array(spots)
        base = np.maximum(self.fit.at(spots[:, 0], spots[:, 1]), -4)
        ok = spots[:, 2] - base > 1.5
        pts = shapely.points(spots[:, :2])
        foot = shapely.buffer(pts, 1.1, quad_segs=2)
        for tree in [*busy, low_tracks]:
            ok[np.unique(tree.query(foot, predicate="intersects")[0])] = False
        self.pier_count = int(ok.sum())
        return [(s[0], s[1], b - 1, s[4], 0.8, s[2] - b + 1, s[3], BOXES.index("pier"), False) for s, b in zip(spots[ok], base[ok])]

    def _points(self, things) -> None:
        kind, e, n, y, head, tag = [], [], [], [], [], []
        same = spellings(self.con)
        for k, x, h, z, a, t in self.con.execute("SELECT kind, x, y, z, heading, tags_json FROM furniture"):
            kind.append(FURNITURE.index(k))
            e.append(x + geo.ORIGIN_E)
            n.append(geo.ORIGIN_N - z)
            y.append(h)
            head.append(a or 0)
            tag.append(same.get(normalise(t), t) if k == "name sign" else t)
        for k, a, b, h, turn, t in self.signs:
            kind.append(FURNITURE.index(k))
            e.append(a)
            n.append(b)
            y.append(h)
            head.append(turn)
            tag.append(t)
        lane_edge = {}
        for i, edge in self.con.execute("SELECT id, edge FROM lanes"):
            lane_edge[i] = edge
        for x, h, z, lanes in self.con.execute("SELECT x, y, z, lanes_json FROM crossings WHERE kind='zebra'"):
            ids = json.loads(lanes)
            if not ids:
                continue
            ed = self.w["edges"][lane_edge[ids[0]] - 1]
            p = np.array([x + geo.ORIGIN_E, geo.ORIGIN_N - z])
            i = int(np.hypot(*(ed.points - p).T).argmin())
            i = min(i, len(ed.points) - 2)
            u = ed.points[i + 1] - ed.points[i]
            u = u / np.hypot(*u)
            left = np.array([-u[1], u[0]])
            kind.append(FURNITURE.index("zebra"))
            e.append(p[0] + left[0] * ed.shift)
            n.append(p[1] + left[1] * ed.shift)
            y.append(h)
            head.append(np.degrees(np.arctan2(u[0], u[1])))
            tag.append(f"{ed.width:.1f}")
        self.f_kind, self.f_e, self.f_n, self.f_y, self.f_head, self.f_tag = np.array(kind), np.array(e), np.array(n), np.array(y), np.array(head), tag
        self.f_tile = _by_tile(self.f_e, self.f_n)
        lines, kinds, tags = [], [], []
        for k, g, t in self.con.execute("SELECT kind, geom3d, tag FROM furniture_lines"):
            p = geom.unpack(g).astype(float)
            lines.append(shapely.LineString(np.column_stack([p[:, 0] + geo.ORIGIN_E, geo.ORIGIN_N - p[:, 2], p[:, 1]])))
            kinds.append(LINES.index(k))
            tags.append(t)
        self.l_line, self.l_kind, self.l_tag = np.array(lines, dtype=object), np.array(kinds), tags
        self.l_tree = STRtree(self.l_line)

    def _edges(self, edges) -> None:
        """Middle lines of roads with their lanes: for tapping a road, and for the lane layer."""
        same = spellings(self.con)
        speed = dict(self.con.execute("SELECT id, speed_kmh FROM roads"))
        source = dict(self.con.execute("SELECT id, source FROM roads"))
        lines, info = [], []
        for k, key in self.surface_of.items():
            e = edges[k]
            h = self.w["road_h"][k]
            lines.append(shapely.LineString(h))
            name = e.name and same.get(normalise(e.name), e.name)
            flags = (key[0] == TUNNEL) * 1 | (key[0] == RAISED) * 2 | bool(e.oneway) * 4 | bus_lane(e, True) * 8 | (source[e.road_id] == "lta") * 16
            info.append((name, ROAD_STYLE.get(e.cls, STREET), flags, e.width, e.shift, e.fwd, e.back, speed.get(e.road_id) or 0))
        self.e_line, self.e_info = np.array(lines, dtype=object), info
        self.e_tree = STRtree(self.e_line)

    # -------------------------------------------------------------- one tile

    def tile(self, t: tuple[int, int]) -> bytes | None:
        x0, y0, x1, y1 = tiles.bounds(t)
        area = box(x0, y0, x1, y1)
        wide = area.buffer(25, cap_style="square", join_style="mitre")
        out = tilefile.Writer()
        corner = np.array([x0, y0])
        names: dict[str, int] = {}

        def name(text) -> int:
            return names.setdefault(text, len(names) + 1) if text else 0

        def q(p) -> np.ndarray:
            return np.rint((np.asarray(p)[:, :2] - corner) / U)

        # ---- the ground
        i0, j0 = int(round((y0 - ground.N0) / ground.CELL)), int(round((x0 - ground.E0) / ground.CELL))
        rows, cols = self.fit.z.shape
        if not (0 <= i0 < rows - 51 and 0 <= j0 < cols - 51):
            return None
        z = self.fit.z[i0:i0 + 51, j0:j0 + 51]
        c = self.cover[int((y0 - ground.N0) / 5):int((y0 - ground.N0) / 5) + 101, int((x0 - ground.E0) / 5):int((x0 - ground.E0) / 5) + 101]
        dry = np.maximum.reduce([z[:-1, :-1], z[1:, :-1], z[:-1, 1:], z[1:, 1:]]) > -0.6
        surf = {k: s.inside(wide) for k, s in self.surfaces.items()}
        surf = {k: g for k, g in surf.items() if g is not None}
        if not dry.any() and not surf and not len(self.path_tree.query(area)) and not len(self.track_tree.query(area)):
            return None
        out.add("ground", z / U, "i2", 1)
        out.add("cover", c, "u1")

        # ---- road surfaces
        rings, ring_n, ring_poly, kinds, other, poly_kind = [], [], [], [], [], []
        g0 = surf.get((GROUND, 0))
        pave = None
        if self.exact is not None:  # the outline of LTA's kerbs
            surf.pop((GROUND, 0), None)
            if t in self.exact:
                surf[(GROUND, 0)], pave = self.exact[t]
                shapely.prepare(surf[(GROUND, 0)])
        elif g0 is not None:
            near = self.junction.query(wide, predicate="intersects")
            if len(near):  # round off the corners of junctions
                spots = shapely.union_all(self.junction.geometries[near])
                g0 = g0.union(shapely.intersection(g0.buffer(3.2, quad_segs=3).buffer(-3.2, quad_segs=3), spots))
            hit = self.mark_tree.query(wide, predicate="intersects")
            hit = hit[self.lane_lines[self.mark_code[hit]] & (self.mark_level[hit] == 0)] if len(hit) else hit
            if len(hit):  # paint always has road under it
                g0 = g0.union(shapely.intersection(shapely.union_all(shapely.buffer(self.marks[hit], 1.6, cap_style="flat", quad_segs=1)), g0.buffer(2.6, quad_segs=1)))
            surf[(GROUND, 0)] = g0 = shapely.make_valid(shapely.simplify(g0, 0.07))
        water = self.water_tree.query(area, predicate="intersects")
        water_here = shapely.union_all(self.water[water]) if len(water) else None
        for key, g in surf.items():
            s = self.surfaces[key]
            g = shapely.make_valid(g).intersection(area)
            free = None
            if key in self.open_ends:
                near = self.open_ends[key].query(wide, predicate="intersects")
                if len(near):
                    free = shapely.union_all(self.open_ends[key].geometries[near])
                    shapely.prepare(free)
            for p in polygons(g):
                p = shapely.segmentize(p, 14)
                poly_kind.append(key[0])
                for r in (p.exterior, *p.interiors):
                    v = shapely.get_coordinates(r)[:-1]
                    y = s.height(v)
                    land = self.fit.at(v[:, 0], v[:, 1])
                    nxt = np.roll(v, -1, axis=0)
                    mid = (v + nxt) / 2
                    edge = ((np.abs(mid[:, 0] - x0) < 0.01) | (np.abs(mid[:, 0] - x1) < 0.01) | (np.abs(mid[:, 1] - y0) < 0.01) | (np.abs(mid[:, 1] - y1) < 0.01))
                    up = (y - land + np.roll(y - land, -1)) / 2
                    if key[0] == GROUND:
                        k = np.where(up > 0.9, WALL_DOWN, np.where(up < -0.5, WALL_UP, KERB))
                    elif key[0] in (CUT, RAIL_CUT):
                        k = np.where(up < -0.4, WALL_UP, KERB if key[0] == CUT else NOTHING)
                    else:
                        k = np.full(len(v), PARAPET if key[0] == RAISED else TUNNEL_WALL)
                    k[edge] = NOTHING
                    if free is not None:
                        joint = shapely.intersects(free, shapely.points(mid))
                        k[joint & (k != KERB)] = NOTHING
                        if key[0] in (GROUND, CUT) and joint.any():  # no kerb across a road where it runs on to a bridge or into a tunnel
                            on = shapely.points(mid[joint])
                            other_side = np.zeros(len(on), bool)
                            for key2, g2 in surf.items():
                                if key2 != key and key2[0] != RAIL_CUT:
                                    other_side |= shapely.dwithin(g2, on, 0.25)
                            k[np.flatnonzero(joint)[other_side]] = NOTHING
                    rings.append(np.column_stack([q(v), np.rint(y / U)]))
                    ring_n.append(len(v))
                    ring_poly.append(len(poly_kind) - 1)
                    kinds.append(k)
                    other.append(np.rint(land / U))
        if rings:
            out.add("road", np.concatenate(rings), "i2", 3)
            out.add("roadRing", ring_n, "u2")
            out.add("roadRingOf", ring_poly, "u2")
            out.add("roadSide", np.concatenate(kinds), "u1")
            out.add("roadLand", np.concatenate(other), "i2", 1)
            out.add("roadKind", poly_kind, "u1")

        # ---- the airport: aprons, taxiways, runways and their paint
        if self.field is not None and airfield.BOX[0] - 500 < x0 - geo.ORIGIN_E < airfield.BOX[1] and airfield.BOX[2] - 500 < geo.ORIGIN_N - y0 - 500 < airfield.BOX[3]:
            self.field.add(out, area, q)

        # ---- jetties
        pr, pn, po = [], [], []
        for k in self.pier_tree.query(area, predicate="intersects"):
            for g in polygons(shapely.simplify(self.piers[k], 0.15).intersection(area)):
                if g.area < 1:
                    continue
                number = po[-1] + 1 if po else 0
                for r in (g.exterior, *g.interiors):
                    v = shapely.get_coordinates(r)[:-1]
                    pr.append(np.column_stack([q(v), np.full(len(v), round(self.pier_y[k] / U))]))
                    pn.append(len(v))
                    po.append(number)
        if pr:
            out.add("deck", np.concatenate(pr), "i2", 3)
            out.add("deckRing", pn, "u2")
            out.add("deckRingOf", po, "u2")

        # ---- pavements beside the roads: a picture on the ground
        if pave is not None:
            pr, pn, po = [], [], []
            for number, p in enumerate(polygons(pave.intersection(area))):
                for r in (p.exterior, *p.interiors):
                    v = shapely.get_coordinates(r)[:-1]
                    pr.append(q(v))
                    pn.append(len(v))
                    po.append(number)
            if pr:
                out.add("pave", np.concatenate(pr), "i2", 2)
                out.add("paveRing", pn, "u2")
                out.add("paveRingOf", po, "u2")

        # ---- holes in the ground: cuttings and water
        holes = []
        near = self.holes.query(area, predicate="intersects")
        if len(near):
            cut = shapely.union_all(self.holes.geometries[near])
            holes.append(cut)
        if water_here is not None:
            holes.append(water_here)
        cell_mask = ~dry
        if holes:
            hole = shapely.union_all(holes)
            ii, jj = np.nonzero(dry)
            cells = shapely.box(x0 + jj * 10, y0 + ii * 10, x0 + jj * 10 + 10, y0 + ii * 10 + 10)
            shapely.prepare(hole)
            hit = shapely.intersects(hole, cells)
            cell_mask[ii[hit], jj[hit]] = True
            rest = shapely.difference(cells[hit], hole)
            pr, pn = [], []
            for p in shapely.get_parts(rest):
                if p.geom_type != "Polygon" or p.area < 0.05:
                    continue
                v = shapely.get_coordinates(p.exterior)[:-1]
                pr.append(np.column_stack([q(v), np.rint(self.fit.at(v[:, 0], v[:, 1]) / U)]))
                pn.append(len(v))
            if pr:
                out.add("patch", np.concatenate(pr), "i2", 3)
                out.add("patchRing", pn, "u1" if max(pn) < 256 else "u2")
        out.add("noCell", np.packbits(cell_mask.ravel()), "u1")
        if water_here is not None:
            wr, wn, wo, count = [], [], [], 0
            bank = []
            for p in polygons(shapely.make_valid(water_here).intersection(area)):
                p = shapely.segmentize(p, 25)
                for r in (p.exterior, *p.interiors):
                    v = shapely.get_coordinates(r)[:-1]
                    wr.append(np.column_stack([q(v), np.rint(ground.sample(self.water_level, v[:, 0], v[:, 1]) / U)]))
                    bank.append(np.rint(self.fit.at(v[:, 0], v[:, 1]) / U))
                    wn.append(len(v))
                    wo.append(count)
                count += 1
            if wr:
                out.add("water", np.concatenate(wr), "i2", 3)
                out.add("waterBank", np.concatenate(bank), "i2", 1)
                out.add("waterRing", wn, "u2")
                out.add("waterRingOf", wo, "u2")

        # ---- paint on the road
        hit = self.mark_tree.query(area, predicate="intersects")
        if len(hit):
            pts, sizes, codes = [], [], []
            for lev in (0, 1, -1):
                ids = hit[self.mark_level[hit] == lev]
                if not len(ids):
                    continue
                part = shapely.intersection(self.marks[ids], area)
                if lev == 0 and self.exact is not None:  # paint lies on a road and nowhere else
                    flat_road = [g for k_, g in surf.items() if k_[0] in (GROUND, CUT)]
                    if not flat_road:
                        continue
                    part = shapely.intersection(part, shapely.union_all(flat_road).buffer(0.12, quad_segs=1))
                part, own = shapely.get_parts(part, return_index=True)
                ok = (shapely.get_type_id(part) == 1) & (shapely.length(part) > 0.15)
                part, own = part[ok], own[ok]
                if not len(part):
                    continue
                part = shapely.segmentize(part, 12)
                v, line = shapely.get_coordinates(part, return_index=True)
                want = [k for k in self.surfaces if (k[0] in (GROUND,) if lev == 0 else k[0] == RAISED if lev > 0 else k[0] in (TUNNEL, CUT))]
                best, y = np.full(len(v), 1e9), np.full(len(v), np.nan)
                for k in want:
                    if k in surf:
                        s = self.surfaces[k]
                        i, d = s.lines.query_nearest(shapely.points(v), max_distance=16, return_distance=True, all_matches=False)
                        better = d < best[i[0]]
                        p_ = i[0][better]
                        best[p_] = d[better]
                        y[p_] = s.height(v[p_])
                bad = np.bincount(line, weights=np.isnan(y), minlength=len(part)) > 0
                keep = ~bad[line]
                n = np.bincount(line[keep], minlength=len(part))
                pts.append(np.column_stack([q(v[keep]), np.rint(y[keep] / U)]))
                sizes.append(n[n > 0])
                codes.append(self.mark_code[ids][own][n > 0])
            if pts and sum(map(len, pts)):
                out.add("mark", np.concatenate(pts), "i2", 3)
                out.add("markSize", np.concatenate(sizes), "u2")
                out.add("markKind", np.concatenate(codes), "u1")

        # ---- paths
        self._lines(out, "path", self.path_tree, self.paths, area, q, lambda i: (self.path_kind[i], (self.path_layer[i] + 1) | self.path_covered[i] * 4), skip=surf.get((GROUND, 0)) if pave is None else shapely.union_all([surf[(GROUND, 0)], pave.buffer(0.7, quad_segs=1)]), flat=self.path_layer == 0)
        # ---- tracks
        self._lines(out, "rail", self.track_tree, self.tracks, area, q, lambda i: (self.track_code[i], self.track_struct[i] | self.track_side[i] * 8))
        # ---- fences, railings, gantries
        self._lines(out, "line", self.l_tree, self.l_line, area, q, lambda i: (self.l_kind[i], np.zeros(len(i), int)))
        # ---- middle lines of roads
        hit = self.e_tree.query(area, predicate="intersects")
        if len(hit):
            part, own = shapely.get_parts(shapely.intersection(self.e_line[hit], area), return_index=True)
            ok = (shapely.get_type_id(part) == 1) & (shapely.length(part) > 0.3)
            part, own = shapely.simplify(part[ok], 0.1), hit[own[ok]]
            if len(part):
                v, line = shapely.get_coordinates(part, return_index=True, include_z=True)
                out.add("edge", np.column_stack([q(v), np.rint(v[:, 2] / U)]), "i2", 3)
                out.add("edgeSize", np.bincount(line), "u2")
                info = [self.e_info[k] for k in own.tolist()]
                out.add("edgeName", [name(i[0]) for i in info], "u2")
                out.add("edgeInfo", [[i[1], i[2], min(255, round(i[3] * 5)), round(i[4] * 10) + 128, i[5] | i[6] << 4, min(255, round(i[7]))] for i in info], "u1")

        # ---- buildings
        ids = self.b_tile.get(t, ())
        if len(ids):
            v_all, n_all, b_of, base, low, high, style, roof, text, info, crown, paint, chance = [], [], [], [], [], [], [], [], [], [], [], [], []
            count = 0
            for i in ids:
                r = self.b_rows[i]
                for p in polygons(self.b_shape[i]):
                    for ring in (p.exterior, *(h for h in p.interiors if shapely.Polygon(h).area > 6)):
                        v = shapely.get_coordinates(ring)[:-1]
                        if len(v) < 3:
                            continue
                        v_all.append(q(v))
                        n_all.append(len(v))
                        b_of.append(count)
                    base.append(r[6] / U)
                    low.append((r[7] or 0) * 10)
                    high.append(r[3] * 10)
                    style.append(BUILDING_STYLES.index(r[4]))
                    roof.append(ROOFS.index(r[8]))
                    crown.append([min(255, round((r[12] or 0) * 4)), 0 if r[13] is None else 1 + round(r[13] % 360 / 1.5)])
                    paint.append([rgb565(r[14]), rgb565(r[15])])
                    text.append([name(r[2]), name(r[1])])
                    info.append([HEIGHT_FROM.index(r[9]), (r[10] or 1900) - 1900, min(255, r[11] or 0)])
                    chance.append(luck(r[0]))
                    count += 1
            out.add("house", np.concatenate(v_all), "i2", 2)
            out.add("houseRing", n_all, "u2")
            out.add("houseRingOf", b_of, "u2")
            out.add("houseBase", base, "i2")
            out.add("houseLow", low, "u2")
            out.add("houseHigh", high, "u2")
            out.add("houseStyle", style, "u1")
            out.add("houseRoof", roof, "u1")
            out.add("houseCrown", crown, "u1")
            out.add("housePaint", paint, "u2")
            out.add("houseText", text, "u2")
            out.add("houseInfo", info, "u1")
            out.add("houseLuck", chance, "u1")
        # ---- plain boxes
        ids = self.box_tile.get(t, ())
        if len(ids):
            b = self.boxes[ids]
            out.add("box", np.column_stack([q(b), np.rint(b[:, 2] / U), np.rint(b[:, 3:6] / U)]), "i2")
            out.add("boxInfo", np.column_stack([np.rint(b[:, 6] % 360 / 360 * 256) % 256, b[:, 7] + b[:, 8] * 16]), "u1")
        # ---- things at points
        ids = self.f_tile.get(t, ())
        if len(ids):
            ids = ids[np.argsort(self.f_kind[ids], kind="stable")]
            if self.exact is not None:  # arrows, words and zebra crossings without a road under them are left out
                painted = np.isin(self.f_kind[ids], [FURNITURE.index(k) for k in ("arrow", "word", "zebra")])
                if painted.any():
                    spots = shapely.points(np.column_stack([self.f_e[ids], self.f_n[ids]]))
                    on = np.zeros(len(ids), bool)
                    for g_ in surf.values():
                        on |= shapely.dwithin(g_, spots, 0.6)
                    ids = ids[~painted | on]
        if len(ids):
            out.add("thing", np.column_stack([(self.f_e[ids] - x0) / U, (self.f_n[ids] - y0) / U, self.f_y[ids] / U]), "i2", 3)
            out.add("thingKind", self.f_kind[ids], "u1")
            out.add("thingTurn", np.rint(self.f_head[ids] % 360 / 360 * 256) % 256, "u1")
            out.add("thingText", [name(self.f_tag[i]) for i in ids.tolist()], "u2")
        ids = self.trees_at.get(t, ())
        if len(ids):
            order = np.argsort(np.floor((self.trees["n"][ids] - y0) / 25) * 100 + np.floor((self.trees["e"][ids] - x0) / 25), kind="stable")
            ids = ids[order]
            out.add("tree", np.column_stack([(self.trees["e"][ids] - x0) / U, (self.trees["n"][ids] - y0) / U]), "i2", 2)
            out.add("treeInfo", np.column_stack([self.trees["kind"][ids], np.rint(self.trees["tall"][ids] * 5)]), "u1")
        out.meta["names"] = list(names)
        return out.to_bytes()

    def _lines(self, out, label, tree, lines, area, q, info, skip=None, flat=None) -> None:
        hit = tree.query(area, predicate="intersects")
        if not len(hit):
            return
        part = shapely.intersection(lines[hit], area)
        if skip is not None:
            low = flat[hit]
            part[low] = shapely.difference(part[low], skip)
        part, own = shapely.get_parts(part, return_index=True)
        ok = (shapely.get_type_id(part) == 1) & (shapely.length(part) > 0.4)
        part, own = part[ok], hit[own[ok]]
        if not len(part):
            return
        v, line = shapely.get_coordinates(part, return_index=True, include_z=True)
        y = np.nan_to_num(v[:, 2])
        out.add(label, np.column_stack([q(v), np.rint(y / U)]), "i2", 3)
        out.add(label + "Size", np.bincount(line), "u2")
        a, b = info(own)
        out.add(label + "Kind", a, "u1")
        out.add(label + "Info", b, "u1")


HEIGHT_FROM = ("HDB storeys", "OpenStreetMap height", "OpenStreetMap storeys", "usual height for this kind", "plain shape, protected place", "covered walkway", NEAR, published.FROM, SITE)


def luck(number: int) -> int:
    """0 to 255, always the same for one building: near and far pictures of it choose the same colours."""
    return (number * 2654435761 >> 13) & 255


def rgb565(c: int | None) -> int:
    """A colour in 16 bits. 0 means: no colour is mapped."""
    return 0 if c is None else max(1, (c >> 19) << 11 | (c >> 10 & 63) << 5 | (c >> 3 & 31))


def _denser(q: np.ndarray, step: float) -> np.ndarray:
    size = np.r_[0, np.cumsum(np.hypot(*np.diff(q[:, :2], axis=0).T))]
    d = np.unique(np.r_[size, np.arange(0, size[-1], step)])
    return np.column_stack([np.interp(d, size, q[:, c]) for c in range(q.shape[1])])


def _by_tile(e, n) -> dict[tuple[int, int], np.ndarray]:
    key = np.floor(np.asarray(e) / T).astype(np.int64) * 10_000 + np.floor(np.asarray(n) / T).astype(np.int64)
    order = np.argsort(key, kind="stable")
    k = key[order]
    cut = np.flatnonzero(np.diff(k)) + 1
    return {(int(k[g[0]] // 10_000), int(k[g[0]] % 10_000)): g_ids for g, g_ids in ((g, order[g]) for g in np.split(np.arange(len(k)), cut) if len(g))}
