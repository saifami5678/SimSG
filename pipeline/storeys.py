"""Storeys for buildings that nobody has counted, learned from the ones that somebody has.

What it looks at: the shape of the building, what kind it is, the counted buildings of the same kind around it, all buildings around it, the plot ratio that the
Urban Redevelopment Authority allows on its land and how much of that land is built on, and the highest unit number or floor of any shop or office known inside it.

A fair test matters more than a good number. Counted buildings stand close together, because mappers work street by street, and uncounted ones stand further from a counted one.
So every known building is judged as if its nearest counted neighbours were as far away as they are for the unknown ones, and by a model that never saw its square kilometre.
"""
from __future__ import annotations

import re
from collections import Counter, defaultdict
from pathlib import Path

import numpy as np
import osmium
import shapely
from scipy.spatial import cKDTree

from . import geo
from .osm_clip import CLIP

SKIP = ("roof", "tank", "shell", "station")
KINDS = ("condo", "landed", "shophouse", "office", "mall", "factory", "school", "worship", "public", "hotel", "carpark", "small")
USES = ("homes", "landed", "shops", "industry", "school", "worship")
TAGS = ("yes", "residential", "apartments", "house", "terrace", "detached", "semidetached_house", "commercial", "industrial", "warehouse", "retail", "office", "school", "dormitory", "parking", "hotel", "hospital", "public")
NAME = tuple(re.compile(p, re.I) for p in (r"tower|centre|center|plaza|building|complex|hub|point", r"industrial|factory|techno|logistic|warehouse", r"school|college|institute|campus", r"block|blk|hall"))


def unit_floors(src: Path = CLIP) -> np.ndarray:
    """(Easting, Northing, floor) of every place whose floor is known from its unit number, such as #05-12."""
    out = []
    for o in osmium.FileProcessor(str(src)).with_locations().with_filter(osmium.filter.KeyFilter("addr:unit", "addr:floor", "level")):
        t = o.tags
        if o.is_node():
            at = (o.location.lon, o.location.lat)
        elif o.is_way() and o.nodes and o.nodes[0].location.valid():
            at = (o.nodes[0].lon, o.nodes[0].lat)
        else:
            continue
        found = [int(x) for x in re.findall(r"#?\b(\d{2})-\d", t.get("addr:unit", ""))]
        if re.fullmatch(r"\d{1,2}", t.get("addr:floor", "").strip()):
            found.append(int(t["addr:floor"]))
        if re.fullmatch(r"\d{1,2}(?:[;-]\d{1,2})*", t.get("level", "").strip()):
            found += [int(x) + 1 for x in re.findall(r"\d+", t["level"])]  # level 0 is the ground floor, which Singapore calls the first storey
        found = [x for x in found if 1 <= x <= 73]
        if found:
            out.append((*geo.to_svy21(*at), max(found)))
    return np.array(out, float).reshape(-1, 3)


class Table:
    """Everything the model may know about each building, except its own number of storeys."""

    def __init__(self, rows: list[dict], lot_kind: list, lot_ratio: list, lot_shape: np.ndarray, units: np.ndarray):
        self.rows = rows
        self.xy = np.array([(r["e"], r["n"]) for r in rows], float)
        self.g = np.array([r["g"] for r in rows], dtype=object)
        self.area = np.maximum(shapely.area(self.g), 4)
        self.style = np.array([r["style"] for r in rows])
        self.floors = np.array([r["floors"] or np.nan for r in rows], float)
        self.known = np.array([r["from"] in ("OpenStreetMap storeys", "HDB storeys") and bool(r["floors"]) and not r["low"] for r in rows])
        self.mapped = np.array([r["from"] == "OpenStreetMap storeys" and bool(r["floors"]) and not r["low"] for r in rows])
        self.ask = np.array([r["from"] == "usual height for this kind" and r["source"] in ("osm", "ura") and r["style"] not in SKIP for r in rows])
        lot = np.array([-1 if r.get("lot") is None else r["lot"] for r in rows])
        size = shapely.area(lot_shape)
        built = np.bincount(lot[lot >= 0], weights=self.area[lot >= 0], minlength=len(size))
        many = np.bincount(lot[lot >= 0], minlength=len(size))
        ratio = np.array(lot_ratio, float)
        has = lot >= 0
        pick = lambda a, miss=np.nan: np.where(has, a[lot], miss)
        with np.errstate(divide="ignore", invalid="ignore"):
            cover = np.clip(pick(built) / pick(size), 0.01, 1)
            allowed = np.where(pick(ratio) > 0, pick(ratio), np.nan)
            self.land = np.column_stack([np.log(pick(size)), cover, allowed, np.log(np.clip(allowed / cover, 0.3, 80)), np.log1p(pick(many))])
        kind = [lot_kind[k] if k >= 0 else "" for k in lot]
        self.use = np.array([USES.index(k) if k in USES else -1 for k in kind], float)
        box = shapely.minimum_rotated_rectangle(self.g)
        sides = np.ones((len(rows), 2))
        for k, b in enumerate(box):
            c = shapely.get_coordinates(b)
            if len(c) >= 4:
                sides[k] = sorted((np.hypot(*(c[1] - c[0])), np.hypot(*(c[2] - c[1]))))
        length = shapely.length(self.g)
        self.form = np.column_stack([np.log(self.area), np.log(sides + 1), self.area / np.maximum(sides.prod(axis=1), 1), length / np.sqrt(self.area), np.log(shapely.get_num_coordinates(self.g))])
        tag = [r["t"].get("building") or r["t"].get("building:part") or "" for r in rows]
        self.tag = np.array([TAGS.index(t) if t in TAGS else -1 for t in tag], float)
        names = [r["t"].get("name:en") or r["t"].get("name") or "" for r in rows]
        self.name = np.array([[bool(p.search(n)) for p in NAME] + [bool(n), bool(r["block"]), bool(r["t"].get("shop") or r["t"].get("office"))] for n, r in zip(names, rows)], float)
        # the highest floor known inside
        self.least = np.zeros(len(rows))
        if len(units):
            a, b = shapely.STRtree(self.g).query(shapely.points(units[:, :2]), predicate="intersects")
            np.maximum.at(self.least, b, units[a, 2])
        near = cKDTree(self.xy)
        self.crowd = np.log1p(np.array([len(x) for x in near.query_ball_point(self.xy, 120)], float))

    def around(self, ks: np.ndarray, gap: np.ndarray) -> np.ndarray:
        """What the counted buildings around say, leaving out all that are nearer than `gap` metres (so a building never hears its own number)."""
        out = np.full((len(ks), 11), np.nan)
        big = np.log(self.area)
        for style in np.unique(self.style[ks]):
            src = np.flatnonzero(self.mapped & (self.style == style))
            mine = np.flatnonzero(self.style[ks] == style)
            if len(src) >= 10:
                d, i = cKDTree(self.xy[src]).query(self.xy[ks[mine]], k=min(96, len(src)))
                for m, far, near in zip(mine, d, i):
                    ok = (far > gap[m]) & (src[near] != ks[m])
                    far, near = far[ok][:12], src[near[ok][:12]]
                    if not len(far):
                        continue
                    f = np.log(self.floors[near])
                    w = np.exp(-np.abs(big[near] - big[ks[m]]) / 0.6) / (far + 20)
                    o = np.argsort(f)
                    c = np.cumsum(w[o])
                    out[m, :7] = np.log(far[0] + 5), f[0], f[o][np.searchsorted(c, c[-1] / 2)], (w * f).sum() / w.sum(), f.min(), f.max(), f[np.abs(big[near] - big[ks[m]]).argmin()]
        # all kinds, HDB too
        src = np.flatnonzero(self.known)
        d, i = cKDTree(self.xy[src]).query(self.xy[ks], k=48)
        for m in range(len(ks)):
            ok = (d[m] > gap[m]) & (src[i[m]] != ks[m])
            f = np.log(self.floors[src[i[m][ok]][:16]])
            if len(f):
                out[m, 7:] = np.median(f), f.max(), f.mean(), np.log(d[m][ok][0] + 5)
        return out

    def columns(self, ks: np.ndarray, gap: np.ndarray) -> np.ndarray:
        return np.column_stack([np.array([KINDS.index(s) if s in KINDS else -1 for s in self.style[ks]], float), self.use[ks], self.tag[ks], self.form[ks], self.land[ks], self.name[ks], self.least[ks], self.crowd[ks], self.around(ks, gap)])


def gaps(t: Table, rng: np.random.Generator) -> tuple[np.ndarray, dict[str, np.ndarray]]:
    """For every known building a distance to its nearest counted neighbour, drawn from what the unknown ones of its kind have."""
    far = {}
    for style in KINDS:
        src, ask = np.flatnonzero(t.mapped & (t.style == style)), np.flatnonzero(t.ask & (t.style == style))
        if len(src) and len(ask):
            far[style] = cKDTree(t.xy[src]).query(t.xy[ask])[0]
    ks = np.flatnonzero(t.mapped)
    return np.array([rng.choice(far[s]) * 0.999 if s in far else 0.0 for s in t.style[ks]]), far


LOW = ("landed", "shophouse", "small", "worship", "public", "school", "factory")  # kinds with few storeys: here the most likely number beats the middle one
MOST = 7
OLD = ("hotel",)  # hotels: too few and too different to learn from, the middle of the neighbours does better


class Model:
    def __init__(self):
        from sklearn.ensemble import HistGradientBoostingClassifier, HistGradientBoostingRegressor
        set_ = dict(learning_rate=0.05, max_leaf_nodes=24, min_samples_leaf=12, l2_regularization=1.0, categorical_features=[0, 1, 2], random_state=1)
        self.middle = HistGradientBoostingRegressor(loss="absolute_error", max_iter=500, **set_)
        self.likely = HistGradientBoostingClassifier(max_iter=120, **set_)

    def fit(self, x: np.ndarray, floors: np.ndarray) -> "Model":
        self.middle.fit(x, np.log(floors))
        k = np.isin(x[:, 0], [KINDS.index(s) for s in LOW])
        self.likely.fit(x[k], np.minimum(floors[k], MOST).astype(int))
        return self

    def predict(self, x: np.ndarray) -> np.ndarray:
        out = np.maximum(1, np.rint(np.exp(self.middle.predict(x))))
        k = np.flatnonzero(np.isin(x[:, 0], [KINDS.index(s) for s in LOW]))
        if len(k):
            c = self.likely.classes_[self.likely.predict_proba(x[k]).argmax(axis=1)]
            out[k] = np.where(c < MOST, c, np.maximum(out[k], MOST))
        return out


def finish(floors: np.ndarray, least: np.ndarray) -> np.ndarray:
    """Never fewer storeys than the highest unit known inside, unless that unit cannot be right."""
    return np.maximum(floors, np.where(least <= 2 * floors + 2, least, 0)).astype(int)


def test(t: Table, folds: int = 6) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """(which buildings, filled in, filled in by the old rule: the middle of the neighbours)"""
    rng = np.random.default_rng(5)
    ks = np.flatnonzero(t.mapped & np.isin(t.style, KINDS))
    gap = gaps(t, rng)[0][np.isin(t.style[np.flatnonzero(t.mapped)], KINDS)]
    x, y = t.columns(ks, gap), t.floors[ks]
    square = (t.xy[ks] // 1000).astype(int)
    fold = (square[:, 0] * 7919 + square[:, 1] * 104729) % 1000003 % folds
    out = np.zeros(len(ks))
    for f in range(folds):
        out[fold == f] = Model().fit(x[fold != f], y[fold != f]).predict(x[fold == f])
    old = neighbours(x, t)
    return ks, np.where(np.isin(t.style[ks], OLD), old, finish(out, t.least[ks])), old


def judge(t: Table) -> dict[str, dict]:
    """The fair test in numbers, for each kind: how many are unknown and were tested, and how good the method and the old one are (exact, at most one storey off, more than half or double)."""
    ks, new, old = test(t)
    real, unknown, out = t.floors[ks], Counter(t.style[t.ask].tolist()), {}
    for s in KINDS:
        q = t.style[ks] == s
        if q.sum() < 20:
            continue
        mark = lambda p: [round(float(x), 3) for x in ((p[q] == real[q]).mean(), (np.abs(p[q] - real[q]) <= 1).mean(), (np.maximum(p[q] / real[q], real[q] / p[q]) > 1.5).mean())]
        out[s] = {"unknown": unknown[s], "tested": int(q.sum()), "now": mark(new), "before": mark(old)}
    return out


def neighbours(x: np.ndarray, t: Table) -> np.ndarray:
    """The old rule: the middle of the counted neighbours."""
    first = 3 + t.form.shape[1] + t.land.shape[1] + t.name.shape[1] + 2
    return np.maximum(1, np.rint(np.exp(np.nan_to_num(x[:, first + 2], nan=np.log(3))))).astype(int)


def fill(rows: list[dict], t: Table, floor_m: dict[str, float], word: str) -> Counter:
    """Give every unknown building its most likely number of storeys."""
    rng = np.random.default_rng(5)
    ks = np.flatnonzero(t.mapped)
    gap = gaps(t, rng)[0]
    # each known building is shown twice, with neighbours at two different distances
    again = gaps(t, rng)[0]
    m = Model().fit(np.concatenate([t.columns(ks, gap), t.columns(ks, again)]), np.concatenate([t.floors[ks]] * 2))
    ask = np.flatnonzero(t.ask)
    x = t.columns(ask, np.zeros(len(ask)))
    got = finish(np.where(np.isin(t.style[ask], OLD), neighbours(x, t), m.predict(x)), t.least[ask])
    done = Counter()
    for k, n in zip(ask.tolist(), got.tolist()):
        r = rows[k]
        r["floors"], r["h"], r["from"] = n, float(n * floor_m.get(r["style"], 3.4) + 1), word
        done[r["style"]] += 1
    return done
