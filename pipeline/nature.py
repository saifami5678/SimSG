"""Tasks 1.21 and 1.23: what the ground is made of (a 5 m picture of the island), and every tree."""
from __future__ import annotations

from pathlib import Path

import numpy as np
import osmium
import shapely
from scipy import ndimage as nd

from . import areas, geo, geom, ground, heights
from .buildings import read_landuse
from .osm_clip import CLIP
from .paths import RAW, WORK

CELL = 5.0
COVER, TREES = WORK / "cover.npz", WORK / "trees.npz"
# Numbers are shared with game/src/tiles.ts
KIND = {"none": 0, "grass": 1, "forest": 2, "scrub": 3, "sand": 4, "paved": 5, "yard": 6, "pitch": 7, "court": 8, "track": 9, "golf": 10, "wetland": 11, "cemetery": 12, "farm": 13, "soil": 14,
        "carpark": 15, "runway": 16, "playground": 17, "rock": 18, "homes": 19, "pool": 20, "airfield": 21}
SPECIES = ("rain tree", "angsana", "yellow flame", "palm", "tembusu", "forest tree", "shrub", "mangrove")
_URA = {"COMMERCIAL": "paved", "HOTEL": "paved", "WHITE": "paved", "BUSINESS PARK": "homes", "BUSINESS 1": "paved", "BUSINESS 2": "paved", "BUSINESS 1 - WHITE": "paved", "BUSINESS 2 - WHITE": "paved",
        "TRANSPORT FACILITIES": "paved", "MASS RAPID TRANSIT": "paved", "LIGHT RAPID TRANSIT": "paved", "UTILITY": "paved", "PORT / AIRPORT": "grass", "CEMETERY": "cemetery", "AGRICULTURE": "farm",
        "BEACH AREA": "sand", "EDUCATIONAL INSTITUTION": "homes", "CIVIC & COMMUNITY INSTITUTION": "homes", "HEALTH & MEDICAL CARE": "homes", "PLACE OF WORSHIP": "homes",
        "RESIDENTIAL WITH COMMERCIAL AT 1ST STOREY": "paved", "COMMERCIAL & RESIDENTIAL": "paved", "COMMERCIAL / RESIDENTIAL": "paved"}


def _osm_kind(t: dict) -> str | None:
    lu, na, le, am = t.get("landuse"), t.get("natural"), t.get("leisure"), t.get("amenity")
    if le == "pitch":
        s = t.get("sport", "")
        return "pitch" if any(x in s for x in ("soccer", "football", "rugby", "cricket", "hockey", "softball", "baseball")) or t.get("surface") == "grass" else "court"
    if le == "track":
        return "track"
    if le == "swimming_pool":
        return "pool"
    if le == "playground":
        return "playground"
    if am == "parking" and t.get("parking") not in ("multi-storey", "underground", "rooftop"):
        return "carpark"
    if t.get("aeroway") in ("apron", "runway", "taxiway"):
        return "runway"
    if t.get("aeroway") == "aerodrome" and t.get("military") is None and lu != "military":
        return "airfield"
    if na == "wood" or lu == "forest":
        return "forest"
    if na in ("scrub", "heath", "shrubbery"):
        return "scrub"
    if na == "wetland":
        return "wetland"
    if na in ("sand", "beach", "shoal"):
        return "sand"
    if na in ("bare_rock", "rock", "shingle", "cliff"):
        return "rock"
    if le == "golf_course":
        return "golf"
    if lu == "cemetery" or am == "grave_yard":
        return "cemetery"
    if lu in ("construction", "brownfield", "landfill", "quarry"):
        return "soil"
    if lu in ("farmland", "farmyard", "orchard", "plant_nursery", "allotments"):
        return "farm"
    if na == "grassland" or lu in ("grass", "meadow", "recreation_ground", "village_green", "greenfield") or le in ("park", "garden", "nature_reserve"):
        return "grass"
    return None


# drawn in this order: later ones cover earlier ones
_ORDER = ["grass", "airfield", "farm", "golf", "cemetery", "soil", "scrub", "wetland", "forest", "sand", "rock", "carpark", "runway", "track", "pitch", "court", "playground", "pool"]


def cover(land, hide=None, src: Path = CLIP, raw: Path = RAW) -> np.ndarray:
    """One number per 5 m square. Row 0 is the south edge, as in ground.py."""
    base, val = [], []
    for lu, gpr, g in read_landuse(raw):
        k = "yard" if gpr == "LND" else "homes" if lu == "RESIDENTIAL" else _URA.get(lu, "grass")
        if k != "grass":
            base.append(g)
            val.append(KIND[k])
    out = ground.raster([land], CELL)
    plan = ground.raster(areas.to_metres(np.array(base, dtype=object)), CELL, val)
    out[plan > 0] = plan[plan > 0]
    del plan, base
    got = areas.read(("landuse", "natural", "leisure", "amenity", "aeroway"), lambda t: _osm_kind(t) is not None, src)
    for kind in _ORDER:
        s = [(g, t) for t, g, _ in got if _osm_kind(t) == kind]
        if kind == "grass":  # a park keeps its grass; do not wipe the paved squares inside a town
            s = [(g, t) for g, t in s if t.get("leisure") != "nature_reserve"]
        if kind == "runway":
            s += [(l, {}) for l in _runways(src)]
        if s:
            m = ground.raster([g for g, _ in s], CELL)
            out[m > 0] = KIND[kind]
    dry = ground.raster([land], CELL) > 0
    out[~dry & ~np.isin(out, (KIND["sand"], KIND["wetland"], KIND["runway"]))] = 0
    if hide is not None and not hide.is_empty:
        inside = ground.raster([hide], CELL) > 0
        out[inside & ~np.isin(out, [0] + [KIND[k] for k in ("forest", "scrub", "wetland", "sand")])] = KIND["grass"]
    return out


def _runways(src: Path) -> list:
    out = []
    for w in osmium.FileProcessor(str(src)).with_locations().with_filter(osmium.filter.EntityFilter(osmium.osm.WAY)).with_filter(osmium.filter.KeyFilter("aeroway")):
        k = w.tags.get("aeroway")
        if k in ("runway", "taxiway") and not w.is_closed():
            p = [(n.lon, n.lat) for n in w.nodes if n.location.valid()]
            if len(p) > 1:
                out.append(areas.to_metres(shapely.LineString(p)).buffer(30 if k == "runway" else 11, cap_style="flat"))
    return out


def at(c: np.ndarray, e, n) -> np.ndarray:
    i = np.clip(np.rint((np.asarray(n) - ground.N0) / CELL).astype(int), 0, c.shape[0] - 1)
    j = np.clip(np.rint((np.asarray(e) - ground.E0) / CELL).astype(int), 0, c.shape[1] - 1)
    return c[i, j]


def _scatter(rng, mask: np.ndarray, gap: float) -> np.ndarray:
    """One point per gap x gap square, moved a little at random, kept where the mask is true."""
    rows, cols = int((ground.N1 - ground.N0) / gap), int((ground.E1 - ground.E0) / gap)
    out = []
    for r in range(0, rows, 150):  # in strips, to save memory
        i, j = np.mgrid[r:min(rows, r + 150), 0:cols]
        e = ground.E0 + (j.ravel() + rng.uniform(0.12, 0.88, i.size)) * gap
        n = ground.N0 + (i.ravel() + rng.uniform(0.12, 0.88, i.size)) * gap
        ok = at(mask, e, n)
        out.append(np.column_stack([e[ok], n[ok]]))
    return np.concatenate(out)


def trees(c: np.ndarray, net_edges, road_h, no_go: list, src: Path = CLIP) -> dict[str, np.ndarray]:
    """`no_go`: shapes no tree may stand on (roads, paths, tracks, buildings, water)."""
    rng = np.random.default_rng(65)
    xy, kind, tall, where = [], [], [], []

    def add(p, k, lo, hi, tag):
        n = len(p)
        xy.append(p)
        kind.append(np.asarray(k).astype("u1") if np.ndim(k) else np.full(n, k, "u1"))
        tall.append(rng.uniform(lo, hi, n))
        where.append(np.full(n, tag, "u1"))

    # 1. trees that somebody mapped
    pts = []
    for o in osmium.FileProcessor(str(src), osmium.osm.NODE).with_filter(osmium.filter.TagFilter(("natural", "tree"))):
        pts.append(geo.to_svy21(o.location.lon, o.location.lat))
    for w in osmium.FileProcessor(str(src)).with_locations().with_filter(osmium.filter.EntityFilter(osmium.osm.WAY)).with_filter(osmium.filter.TagFilter(("natural", "tree_row"))):
        p = np.array([geo.to_svy21(n.lon, n.lat) for n in w.nodes if n.location.valid()])
        if len(p) > 1:
            l = shapely.LineString(p)
            pts += [tuple(shapely.get_coordinates(l.interpolate(d))[0]) for d in np.arange(0, l.length, 9)]
    add(np.array(pts), rng.choice([0, 1, 2, 3, 4], len(pts), p=[.35, .25, .15, .15, .1]), 8, 15, 0)
    # 2. roadside trees
    side = []
    for e, h in zip(net_edges, road_h):
        if e.status != "open" or e.bridge or e.tunnel or e.layer or e.cls in ("service", "living_street", "track") or e.tags.get("access") in ("private", "no"):
            continue
        gap = 11 if e.cls.split("_")[0] in ("motorway", "trunk", "primary", "secondary") else 13 if e.cls.startswith("tertiary") else 17
        size = np.r_[0, np.cumsum(np.hypot(*np.diff(h[:, :2], axis=0).T))]
        if size[-1] < 26:
            continue
        d = np.arange(12, size[-1] - 12, gap)
        if not len(d):
            continue
        d = d + rng.uniform(-1.5, 1.5, len(d))
        p = np.column_stack([np.interp(d, size, h[:, k]) for k in (0, 1)])
        q = np.column_stack([np.interp(d + 1, size, h[:, k]) for k in (0, 1)]) - p
        q /= np.maximum(np.hypot(*q.T), 1e-9)[:, None]
        left = np.column_stack([-q[:, 1], q[:, 0]])
        out = e.width / 2 + rng.uniform(2.6, 3.6)
        side.append(p + left * (e.shift + out))
        side.append(p + left * (e.shift - out))
    side = np.concatenate(side)
    street = at(c, side[:, 0], side[:, 1])
    k = np.where(np.isin(street, (KIND["paved"], KIND["sand"])), rng.choice([3, 2, 1], len(side), p=[.4, .3, .3]), rng.choice([0, 1, 2, 4], len(side), p=[.5, .25, .15, .1]))
    add(side, k, 9, 16, 1)
    # 3. woods, parks and gardens
    for kinds, gap, species, lo, hi in ((("forest",), 10.5, [5], 13, 26), (("wetland",), 9, [7], 5, 10), (("scrub",), 14, [6, 5], 3, 8), (("grass", "golf"), 27, [0, 4, 1, 3], 8, 17), (("cemetery",), 26, [0, 3], 7, 13),
                                        (("homes",), 21, [0, 1, 2, 3], 7, 14), (("yard",), 24, [2, 3, 6], 4, 9)):
        p = _scatter(rng, np.isin(c, [KIND[x] for x in kinds]), gap)
        add(p, rng.choice(species, len(p)), lo, hi, 2)
    p, k, t, w = np.concatenate(xy), np.concatenate(kind), np.concatenate(tall), np.concatenate(where)
    ok = at(c, p[:, 0], p[:, 1]) != 0
    p, k, t, w = p[ok], k[ok], t[ok], w[ok]
    bad = np.zeros(len(p), bool)
    tree = shapely.STRtree(no_go)
    for s in range(0, len(p), 200_000):
        bad[s + np.unique(tree.query(shapely.points(p[s:s + 200_000]), predicate="intersects")[0])] = True
    p, k, t, w = p[~bad], k[~bad], t[~bad], w[~bad]
    # roadside trees of two parallel roads must not stand on top of each other
    order = np.argsort(w, kind="stable")
    cell = np.floor(p[order] / 4.5).astype(np.int64)
    _, first = np.unique(cell[:, 0] * 1_000_003 + cell[:, 1], return_index=True)
    keep = np.sort(order[first])
    return {"e": p[keep, 0], "n": p[keep, 1], "kind": k[keep], "tall": t[keep].astype("f4"), "from": w[keep]}


def no_tree_shapes(con, w: dict) -> list:
    """Everything a tree must not stand on."""
    out = []
    for k, e in enumerate(w["edges"]):
        if not w["road_tunnel"][k] and e.status != "future":
            out.append(shapely.LineString(_shifted(e)).buffer(e.width / 2 + 1.0, cap_style="round", quad_segs=4))
    for t, p in w["tracks"].items():
        out.append(shapely.LineString(p[:, :2]).buffer(3.2, quad_segs=1))
    under = {i for (i,) in con.execute("SELECT id FROM rail_tracks WHERE structure='tunnel'")}
    if under:
        out = out[:len(out) - len(w["tracks"])] + [shapely.LineString(p[:, :2]).buffer(3.2, quad_segs=1) for t, p in w["tracks"].items() if t not in under]
    for kind, layer, g in con.execute("SELECT kind, layer, COALESCE(shape, geom3d) FROM paths WHERE layer >= 0"):
        p = geom.unpack(g).astype(float)
        out.append(shapely.LineString(np.column_stack([p[:, 0] + geo.ORIGIN_E, geo.ORIGIN_N - p[:, 2]])).buffer(1.4 if kind != "track" else 1.8, quad_segs=1))
    out += [shapely.from_wkb(g).buffer(1.2, quad_segs=1) for (g,) in con.execute("SELECT geom FROM buildings WHERE low_m < 6")]
    out += [shapely.from_wkb(g) for (g,) in con.execute("SELECT geom FROM water")]
    return out


def _shifted(e):
    from .graph import offset
    return offset(e.points, e.shift)
