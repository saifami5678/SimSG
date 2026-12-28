"""What planes roll on at Changi: aprons, taxiways, runways and the paint on them. Only the public side of the airport: everything inside a protected place stays plain land."""
from __future__ import annotations

from functools import lru_cache

import numpy as np
import osmium
import shapely
from shapely import STRtree

from . import geo, protected, travel
from .osm_clip import CLIP

APRON, TARMAC = 0, 1
YELLOW, WHITE, BAR, EDGE, LETTER = range(5)  # kinds of paint
BOX = travel.AIRPORT
#: Grass narrower than twice this between two aprons is concrete in truth.
GAP = 40
# strokes of letters on a grid of 2 x 3, from the bottom left
FONT = {"0": [[(0, 0), (2, 0), (2, 3), (0, 3), (0, 0)]], "2": [[(0, 3), (2, 3), (2, 1.5), (0, 1.5), (0, 0), (2, 0)]], "L": [[(0, 3), (0, 0), (2, 0)]], "C": [[(2, 3), (0, 3), (0, 0), (2, 0)]], "R": [[(0, 0), (0, 3), (2, 3), (2, 1.5), (0, 1.5)], [(0.8, 1.5), (2, 0)]]}


@lru_cache(maxsize=1)
def shapes(src=CLIP):
    """Aprons and tarmac as two shapes in SVY21, and all painted lines with their kinds."""
    ways = travel.read(src)
    flip = np.array([geo.ORIGIN_E, geo.ORIGIN_N])

    def world(p):  # from the numbers of the game back to SVY21
        return np.column_stack([p[:, 0] + flip[0], flip[1] - p[:, 1]])
    make = osmium.geom.WKBFactory()
    apron = []
    for o in osmium.FileProcessor(str(src)).with_areas().with_filter(osmium.filter.TagFilter(("aeroway", "apron"))):
        if o.is_area():
            try:
                g = shapely.from_wkb(make.create_multipolygon(o))
            except RuntimeError:
                continue
            e, n = geo.to_svy21(*shapely.get_coordinates(g).T)
            g = shapely.make_valid(shapely.set_coordinates(g, np.column_stack([e, n])))
            c = shapely.centroid(g)
            if BOX[0] < c.x - flip[0] < BOX[1] and BOX[2] < flip[1] - c.y < BOX[3]:
                apron.append(g)
    tarmac, lines, kinds = [], [], []

    def line(p, kind):
        if len(p) > 1:
            lines.append(shapely.LineString(p))
            kinds.append(kind)
    for kind in ("taxiway", "taxilane", "parking_position"):
        for _, p, _, _ in ways[kind]:
            if not travel.inside(p):
                continue
            q = world(p)
            if kind != "parking_position":
                tarmac.append(shapely.buffer(shapely.LineString(q), 14 if kind == "taxiway" else 12, quad_segs=3))
            line(q, YELLOW)
    for ref, p, _, _ in ways["runway"]:
        if ref not in travel.RUNWAYS:
            continue
        q = world(p)
        a, b = q[0], q[-1]
        long = float(np.hypot(*(b - a)))
        u = (b - a) / long
        v = np.array([-u[1], u[0]])
        at = lambda s, w: a + u * s + v * w  # noqa: E731
        tarmac.append(shapely.buffer(shapely.LineString([a - u * 60, b + u * 60]), 33, cap_style="flat"))
        for s in np.arange(150, long - 170, 50):
            line([at(s, 0), at(s + 30, 0)], WHITE)
        for w in (-29, 29):
            line([at(10, w), at(long - 10, w)], EDGE)
        # which end has which number: the first two letters belong to the end from which one flies north
        south, north = ref.split("/")
        first = south if u[1] > 0 else north
        second = north if u[1] > 0 else south
        for end, text in ((0, first), (1, second)):
            def spot(s, w, end=end):
                return at(s, w) if end == 0 else at(long - s, -w)
            for k in range(8):  # the bars at the start of the runway
                for side in (-1, 1):
                    line([spot(12, side * (3 + k * 3.2)), spot(42, side * (3 + k * 3.2))], BAR)
            for side in (-1, 1):  # where the wheels should touch
                for w in (10, 12.5, 15, 17.5):
                    line([spot(400, side * w), spot(445, side * w)], BAR)
                for s in (150, 600, 750):
                    for w in (10, 13):
                        line([spot(s, side * w), spot(s + 23, side * w)], BAR)
            tall = 3.2
            for c, mark in enumerate(text[:2]):
                for stroke in FONT[mark]:
                    line([spot(68 + y * tall, (1 - 2 * c) * 4.4 + (1 - x) * 2.4) for x, y in stroke], LETTER)
            if len(text) > 2:
                for stroke in FONT[text[2]]:
                    line([spot(52 + y * tall, (1 - x) * 2.4) for x, y in stroke], LETTER)
    hide, _ = protected.split(src)
    land = shapely.union_all(apron).buffer(0.01)
    hard = shapely.union_all(tarmac)
    # the map has one apron for each stand, but the concrete lies without a gap from the gates to the taxiway
    gates = [shapely.make_valid(shapely.Polygon(world(p))) for r, p, _, _ in ways["terminal"] if len(p) > 3 and not r.endswith("5")]
    around = land.buffer(90)
    whole = shapely.union_all([land, hard.intersection(around), *(g.intersection(around) for g in gates)])
    whole = whole.buffer(GAP, quad_segs=3).buffer(-GAP, quad_segs=3)
    land = shapely.union_all([land, whole.intersection(land.buffer(45, quad_segs=3))])
    # the airport itself is not a protected place, but the air bases beside it are
    keep = shapely.box(BOX[0] + flip[0], flip[1] - BOX[3], BOX[1] + flip[0], flip[1] - BOX[2]).difference(hide)
    land, hard = land.intersection(keep), hard.intersection(keep)
    lines = shapely.intersection(np.array(lines, dtype=object), shapely.union_all([land, hard]).buffer(1))
    part, own = shapely.get_parts(lines, return_index=True)
    ok = (shapely.get_type_id(part) == 1) & (shapely.length(part) > 0.5)
    return land.difference(hard), hard, part[ok], np.array(kinds)[own[ok]]


class Field:
    def __init__(self) -> None:
        land, hard, self.lines, self.kinds = shapes()
        self.parts, self.what = [], []
        for g, k in ((land, APRON), (hard, TARMAC)):
            # cut into squares first, so that a tile does not meet one shape with thousands of holes
            for x in np.arange(BOX[0], BOX[1], 500):
                for z in np.arange(BOX[2], BOX[3], 500):
                    e, n = x + geo.ORIGIN_E, geo.ORIGIN_N - z
                    for p in shapely.get_parts(shapely.intersection(g, shapely.box(e, n - 500, e + 500, n))):
                        if p.geom_type == "Polygon" and p.area > 1:
                            self.parts.append(shapely.simplify(p, 0.1))
                            self.what.append(k)
        self.tree, self.line_tree = STRtree(self.parts), STRtree(self.lines)

    def add(self, out, area, q) -> None:
        """Write what lies in one tile. `q` turns places into the numbers of the tile."""
        rings, size, of, kind = [], [], [], []
        for k in self.tree.query(area, predicate="intersects"):
            for p in shapely.get_parts(shapely.intersection(self.parts[k], area)):
                if p.geom_type != "Polygon" or p.area < 1:
                    continue
                for r in (p.exterior, *p.interiors):
                    v = shapely.get_coordinates(r)[:-1]
                    rings.append(q(v))
                    size.append(len(v))
                    of.append(len(kind))
                kind.append(self.what[k])
        if rings:
            out.add("field", np.concatenate(rings), "i2", 2)
            out.add("fieldRing", size, "u2")
            out.add("fieldRingOf", of, "u2")
            out.add("fieldKind", kind, "u1")
        hit = self.line_tree.query(area, predicate="intersects")
        if len(hit):
            part, own = shapely.get_parts(shapely.intersection(self.lines[hit], area), return_index=True)
            ok = (shapely.get_type_id(part) == 1) & (shapely.length(part) > 0.4)
            part, own = part[ok], hit[own[ok]]
            if len(part):
                v, n = shapely.get_coordinates(part, return_index=True)
                out.add("stripe", q(v), "i2", 2)
                out.add("stripeSize", np.bincount(n), "u2")
                out.add("stripeKind", self.kinds[own], "u1")
