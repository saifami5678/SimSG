"""Pack the whole island as seen from far away into one small file for the map viewer.

Layout of map.bin, compressed with gzip, all little-endian:
  "SGM3", uint32 length of the JSON header, the header, then the body.
Body: lines grouped by 5 km block and detail group. Each line is
  varint name number (0 = no name), byte style, byte flags, varint point count,
  then zigzag varint steps in units of 0.2 m (east, north, up), starting from the block's south-west corner at sea level.
After the lines come the extra parts listed in header.parts as [name, type, first byte, count].
"""
from __future__ import annotations

import gzip
import json
import sqlite3
import struct
from collections import defaultdict
from pathlib import Path
from string import capwords

import numpy as np
import osmium
import shapely
from numba import njit
from shapely.geometry import shape
from shapely.ops import unary_union

from . import geo, geom, ground, tiles
from .names import normalise
from .osm_clip import CLIP
from .paths import GAME_DATA, OUT

UNIT = 0.2
SIMPLIFY_M = 0.4
# Style numbers are shared with game/src/network.ts
ROAD_STYLE = {"motorway": 0, "motorway_link": 1, "trunk": 2, "trunk_link": 3, "primary": 2, "primary_link": 3, "secondary": 4, "secondary_link": 4,
              "tertiary": 5, "tertiary_link": 5, "service": 7}
STREET = 6
PATH_STYLE = {"cycleway": 9, "track": 10, "steps": 11}
FOOT = 8
RAIL_STYLE = {"NSL": 20, "EWL": 21, "NEL": 22, "CCL": 23, "DTL": 24, "TEL": 25, "BPLRT": 26, "SKLRT": 26, "PGLRT": 26, "SENTOSA": 27, "SKYTRAIN": 27, "JRL": 28, "CRL": 28, "RTS": 28}
OTHER_RAIL, CABLE = 29, 30
TUNNEL, BRIDGE, FUTURE, SIDING, CHECK = 1, 2, 4, 8, 16
_STATUS = {"open": 0, "future": FUTURE, "unconfirmed": CHECK}
FAR, MIDDLE, NEAR, SMALL = 0, 1, 2, 3  # group: always drawn, drawn when closer, paths near the eye, small roads around the eye


def varint(n: int, out: bytearray) -> None:
    while n > 127:
        out.append(n & 127 | 128)
        n >>= 7
    out.append(n)


def group_of(style: int) -> int:
    if style <= 4 or style >= 20:
        return FAR
    return MIDDLE if style in (5, STREET) else SMALL if style == 7 else NEAR


def spellings(con: sqlite3.Connection) -> dict[str, str]:
    """One spelling per street: "Pan Island Expressway" and "Pan-Island Expressway" are the same road. The longest stretch wins."""
    best: dict[str, tuple[float, str]] = {}
    for name, size in con.execute("SELECT name, SUM(length_m) FROM roads WHERE name IS NOT NULL GROUP BY name"):
        k = normalise(name)
        if k and size > best.get(k, (0, ""))[0]:
            best[k] = (size, name)
    return {k: v[1] for k, v in best.items()}


def _lines(con: sqlite3.Connection):
    same = spellings(con)
    wide = dict(con.execute("SELECT road_id, SUM(width_m) / COUNT(DISTINCT COALESCE(edge, 0)) FROM lanes GROUP BY road_id"))
    for i, name, kind, tunnel, bridge, status, blob in con.execute("SELECT id, name, class, is_tunnel, is_bridge, status, COALESCE(shape, geom3d) FROM roads WHERE hidden=0"):
        yield name and same.get(normalise(name), name), ROAD_STYLE.get(kind, STREET), tunnel * TUNNEL | bridge * BRIDGE | _STATUS[status], blob, min(255, round(wide.get(i, 0) * 5))
    for name, kind, layer, status, blob in con.execute("SELECT name, kind, layer, status, COALESCE(shape, geom3d) FROM paths WHERE hidden=0"):
        yield name, PATH_STYLE.get(kind, FOOT), (TUNNEL if layer < 0 else BRIDGE if layer > 0 else 0) | _STATUS[status], blob, 0
    for name, line, kind, structure, status, blob in con.execute("SELECT name, line, kind, structure, status, COALESCE(shape, geom3d) FROM rail_tracks"):
        style = CABLE if structure == "cable" else RAIL_STYLE.get(line, OTHER_RAIL)
        flags = (structure == "tunnel") * TUNNEL | (structure == "viaduct") * BRIDGE | (status == "future") * FUTURE | (kind not in ("main", "cable")) * SIDING
        yield name or line, style, flags, blob, 0


def streets(con: sqlite3.Connection) -> list[list]:
    """One entry per street name: name, middle x, middle z, size in metres, length in km."""
    parts = defaultdict(list)
    same = spellings(con)
    for name, blob, size in con.execute("SELECT name, geom3d, length_m FROM roads WHERE name IS NOT NULL AND hidden=0"):
        p = geom.unpack(blob)
        parts[same.get(normalise(name), name)].append((p[:, 0].min(), p[:, 0].max(), p[:, 2].min(), p[:, 2].max(), size, p[len(p) // 2]))
    out = []
    for name, ps in parts.items():
        x0, x1, z0, z1 = min(p[0] for p in ps), max(p[1] for p in ps), min(p[2] for p in ps), max(p[3] for p in ps)
        mx, mz = (x0 + x1) / 2, (z0 + z1) / 2
        on = min((p[5] for p in ps), key=lambda q: (q[0] - mx) ** 2 + (q[2] - mz) ** 2)  # a point that is really on the street
        out.append([name, round(float(on[0])), round(float(on[2])), round(float(np.hypot(x1 - x0, z1 - z0))), round(sum(p[4] for p in ps) / 1000, 2)])
    return sorted(out)


def coast(boundary: Path | None = None) -> list[list[list[int]]]:
    """Land outlines as rings of x, z in metres. Each polygon is [outside ring, hole, hole, ...]."""
    boundary = boundary or tiles.BOUNDARY
    if not boundary.exists():
        return []
    data = json.loads(boundary.read_text(encoding="utf8"))
    land = unary_union([shapely.make_valid(shape(f["geometry"])) for f in data["features"]])
    land = shapely.transform(land, lambda a: np.column_stack(geo._forward().transform(a[:, 0], a[:, 1])))
    land = shapely.simplify(land.buffer(2).buffer(-2), 6)  # closes hairline gaps between planning areas
    return _rings(land)


def lakes(con: sqlite3.Connection) -> list[list[list[int]]]:
    """Water shapes in the same form as the coast."""
    shapes = [shapely.from_wkb(g) for (g,) in con.execute("SELECT geom FROM water")]
    return _rings(shapely.simplify(unary_union([s for s in shapes if s.area > 400]), 2)) if shapes else []


def _rings(area) -> list[list[list[int]]]:
    out = []
    for poly in getattr(area, "geoms", [area]):
        if poly.geom_type == "Polygon" and poly.area > 400:
            rings = [poly.exterior, *(r for r in poly.interiors if shapely.Polygon(r).area > 300)]
            out.append([[v for e, n in list(r.coords)[:-1] for v in (round(e - geo.ORIGIN_E), round(geo.ORIGIN_N - n))] for r in rings])
    return out


@njit(cache=True)
def _thin(p, first, tol):
    """Douglas-Peucker in three dimensions on many lines at once. Returns which points to keep."""
    keep = np.zeros(len(p), np.bool_)
    for k in range(len(first) - 1):
        lo, hi = first[k], first[k + 1] - 1
        keep[lo] = keep[hi] = True
        stack = [(lo, hi)]
        while stack:
            a, b = stack.pop()
            if b - a < 2:
                continue
            d = p[b] - p[a]
            size = (d * d).sum()
            worst, at = -1.0, -1
            for i in range(a + 1, b):
                v = p[i] - p[a]
                t = min(1.0, max(0.0, (v * d).sum() / size)) if size > 0 else 0.0
                r = v - d * t
                far = (r * r).sum()
                if far > worst:
                    worst, at = far, i
            if worst > tol * tol:
                keep[at] = True
                stack.append((a, at))
                stack.append((at, b))
    return keep


def thin(lines: list[np.ndarray], tol: float) -> list[np.ndarray]:
    if not lines:
        return []
    first = np.r_[0, np.cumsum([len(p) for p in lines])]
    flat = np.concatenate(lines).astype(float)
    keep = _thin(flat, first, tol)
    return [flat[a:b][keep[a:b]] for a, b in zip(first, first[1:])]


def rides(con: sqlite3.Connection, src: Path = CLIP) -> list[dict]:
    """Every train service from end to end as one line, for the camera to ride along."""
    if not src.exists():
        return []
    shapes = defaultdict(list)
    lines = {}
    for w, line, g in con.execute("SELECT osm_id, line, COALESCE(shape, geom3d) FROM rail_tracks WHERE status='open'"):
        shapes[w].append(geom.unpack(g).astype(float))
        lines[w] = line
    out = []
    for r in osmium.FileProcessor(str(src), osmium.osm.RELATION).with_filter(osmium.filter.KeyFilter("route")):
        if r.tags.get("route") not in ("subway", "light_rail", "monorail", "train"):
            continue
        parts = [p for m in r.members if m.type == "w" and m.role in ("", "forward", "backward") for p in shapes.get(m.ref, [])]
        names = [lines.get(m.ref) for m in r.members if m.type == "w" and lines.get(m.ref)]
        if len(parts) < 1 or not names:
            continue
        left = parts[1:]
        p = parts[0]
        if left:  # which end of the first piece leads on?
            near = lambda q, a: min(np.hypot(*(a[[0, 2]] - e[[0, 2]])) for e in (q[0], q[-1]))  # noqa: E731
            if min(near(q, p[0]) for q in left[:3]) < min(near(q, p[-1]) for q in left[:3]):
                p = p[::-1]
        chain = [p]
        for q in left:
            end = chain[-1][-1]
            a, b = np.hypot(*(q[0] - end)[[0, 2]]), np.hypot(*(q[-1] - end)[[0, 2]])
            if min(a, b) > 80:
                continue
            chain.append(q if a <= b else q[::-1])
        p = np.concatenate(chain)
        size = float(np.hypot(*np.diff(p[:, [0, 2]], axis=0).T).sum())
        if size > 700:
            out.append({"line": max(set(names), key=names.count), "name": r.tags.get("name:en") or r.tags.get("name") or "", "from": r.tags.get("from"), "to": r.tags.get("to"), "km": round(size / 1000, 1), "p": p})
    return sorted(out, key=lambda d: (d["line"], d["name"]))


TOWER_M = 45.0
TOWER = f"height_m - COALESCE(low_m, 0) >= {TOWER_M:.0f} OR height_m >= {TOWER_M * 1.5:.0f}"


def towers(con: sqlite3.Connection) -> list[tuple]:
    """High buildings keep their real outline in the far view, so the skyline has the right shapes. Tallest first: (x, z, base dm, low dm, high dm, style, wall colour, corners in 0.1 m from x and z)."""
    from .buildings import STYLES
    from .tiles3d import luck, polygons, rgb565
    out = []
    for g, base, low, high, crown, style, wall, number in con.execute(f"SELECT geom, base_m, low_m, height_m, roof_m, style, wall_rgb, id FROM buildings WHERE {TOWER} ORDER BY height_m DESC"):
        for p in polygons(shapely.simplify(shapely.from_wkb(g), 1.2)):
            c = shapely.get_coordinates(shapely.orient_polygons(p).exterior)[:-1]
            if len(c) < 3 or p.area < 12:
                continue
            m = np.rint((c.min(axis=0) + c.max(axis=0)) / 2)
            out.append((m[0] - geo.ORIGIN_E, geo.ORIGIN_N - m[1], base * 10, (low or 0) * 10, (high + (crown or 0) * 0.5) * 10, STYLES.index(style), rgb565(wall), np.rint((c - m) * [10, -10]).astype(int), luck(number)))
    return out


def far_houses(con: sqlite3.Connection) -> np.ndarray:
    """All lower buildings as turned boxes: x, z, base (dm), width, length (0.5 m), turn, height (dm), style, roof colour, height of a sloping roof (dm), luck, wall colour."""
    from .buildings import STYLES
    from .tiles3d import luck, rgb565
    rows = con.execute(f"SELECT geom, base_m, low_m, height_m, style, roof, roof_m, roof_rgb, id, wall_rgb FROM buildings WHERE NOT ({TOWER}) AND height_m >= 2.8").fetchall()
    if not rows:
        return np.empty((0, 12))
    g = shapely.from_wkb(np.array([r[0] for r in rows], dtype=object))
    area = shapely.area(g)
    big = np.flatnonzero(area > 30)
    c, own = shapely.get_coordinates(shapely.minimum_rotated_rectangle(g[big]), return_index=True)
    first = np.searchsorted(own, np.arange(len(big)))
    out = []
    for k, at in zip(big.tolist(), first.tolist()):
        q = c[at:at + 4]
        s, t = q[1] - q[0], q[2] - q[1]
        w, l = np.hypot(*s), np.hypot(*t)
        if w < 0.5 or l < 0.5:
            continue
        shrink = np.sqrt(max(0.35, area[k] / max(w * l, 1)))  # an L or U shape gets a smaller box
        m = q.mean(axis=0)
        turn = np.degrees(np.arctan2(t[0], t[1])) % 180
        _, base, low, high, style, roof, rise, colour, number, wall = rows[k]
        up = 0.0 if roof in (None, "flat") else rise or min(3.2, min(w, l) * 0.28)
        out.append((m[0] - geo.ORIGIN_E, geo.ORIGIN_N - m[1], (base + low) * 10, min(255, w * shrink * 2), min(255, l * shrink * 2), turn / 180 * 256, (high - low) * 10, STYLES.index(style), rgb565(colour), min(255, up * 10), luck(number), rgb565(wall)))
    return np.array(out)


def _tree_count() -> int:
    from . import nature
    return len(np.load(nature.TREES)["e"]) if nature.TREES.exists() else 0


FAR_GROUND_M, FAR_COVER_M, FAR_WOOD_M = 60.0, 40.0, 20.0


def pack(con: sqlite3.Connection, out: Path | None = None, boundary: Path | None = None, world: bool = True) -> Path:
    names: dict[str, int] = {}
    cells: dict[tuple, bytearray] = defaultdict(bytearray)
    tally: dict[tuple, int] = defaultdict(int)
    size = tiles.BLOCK_M
    rows = list(_lines(con))
    if rows:
        shapes = []
        for r in rows:
            p = geom.unpack(r[3])
            shapes.append(np.column_stack([p[:, 0] + geo.ORIGIN_E, geo.ORIGIN_N - p[:, 2], p[:, 1]]).astype(float))
        for (name, style, flags, _, half), line in zip(rows, thin(shapes, SIMPLIFY_M)):
            number = names.setdefault(name, len(names) + 1) if name else 0
            for piece in tiles.cut_line("", line, size):
                k = (*piece.tile, group_of(style))
                buf = cells[k]
                corner = (piece.tile[0] * size, piece.tile[1] * size, 0)
                pts = np.rint((np.array(piece.coords) - corner) / UNIT).astype(int)
                pts = pts[np.r_[True, (np.diff(pts, axis=0) != 0).any(axis=1)]]
                if len(pts) < 2:
                    continue
                varint(number, buf)
                buf += bytes((style, flags, half))  # half the real width in 0.1 m, 0: the usual one
                varint(len(pts), buf)
                steps = np.diff(pts, axis=0, prepend=[[0, 0, 0]]).ravel()
                for v in ((steps << 1) ^ (steps >> 63)).tolist():
                    varint(v, buf)
                tally[k] += 1
    body, blocks = bytearray(), []
    for k in sorted(cells):
        blocks.append([*k, len(body), len(cells[k]), tally[k]])
        body += cells[k]
    parts: list[list] = []

    def part(label: str, values, kind: str) -> None:
        a = np.asarray(values)
        if a.size == 0:
            return
        while len(body) % 4:
            body.append(0)
        info = np.iinfo(kind)
        a = np.clip(np.rint(a) if a.dtype.kind == "f" else a, info.min, info.max).astype("<" + kind if kind[-1] != "1" else kind)
        parts.append([label, kind, len(body), int(a.size)])
        body.extend(a.tobytes())

    extra: dict = {}
    if world:
        extra = _world_parts(con, part)
    header = {
        "parts": parts, **extra,
        "unit": UNIT, "block": size, "names": list(names), "blocks": blocks, "streets": streets(con), "coast": coast(boundary), "water": lakes(con),
        "stations": con.execute("SELECT code, kind, name_en, ROUND(x,1), ROUND(z,1), status='open' FROM stations ORDER BY code").fetchall(),
        "counts": {
            "roads": con.execute("SELECT COUNT(*) FROM roads WHERE hidden=0 AND status='open'").fetchone()[0], "paths": con.execute("SELECT COUNT(*) FROM paths WHERE hidden=0 AND status='open'").fetchone()[0],
            "buildings": con.execute("SELECT COUNT(*) FROM buildings").fetchone()[0], "furniture": con.execute("SELECT COUNT(*) FROM furniture").fetchone()[0], "trees": _tree_count(),
            "tracks": con.execute("SELECT COUNT(*) FROM rail_tracks WHERE status='open'").fetchone()[0],
            "roadKm": round(con.execute("SELECT COALESCE(SUM(length_m),0)/1000 FROM roads WHERE hidden=0 AND status='open'").fetchone()[0]),
            "trackKm": round(con.execute("SELECT COALESCE(SUM(length_m),0)/1000 FROM rail_tracks WHERE status='open'").fetchone()[0]),
        },
    }
    text = json.dumps(header, ensure_ascii=False, separators=(",", ":")).encode("utf8")
    out = out or GAME_DATA / "map.bin"
    out.parent.mkdir(parents=True, exist_ok=True)
    text += b" " * (-len(text) % 4)
    out.write_bytes(gzip.compress(b"SGM3" + struct.pack("<I", len(text)) + text + bytes(body), 9, mtime=0))
    return out


def _delta(lines: list[np.ndarray], unit: float) -> np.ndarray:
    """Many lines after each other, each as differences from the point before it."""
    return np.concatenate([np.diff(np.rint(p / unit), axis=0, prepend=np.zeros((1, 3))) for p in lines]).astype(np.int64) if lines else np.zeros((0, 3))


def places(con: sqlite3.Connection) -> list[tuple[str, float, float]]:
    """Everything with a name or block number that can be searched: (text, x, z)."""
    out, seen = [], set()
    for block, street, name, g in con.execute("SELECT block_no, street, name, geom FROM buildings WHERE name IS NOT NULL OR (block_no IS NOT NULL AND street IS NOT NULL AND source='hdb')"):
        c = shapely.from_wkb(g).centroid
        x, z = c.x - geo.ORIGIN_E, geo.ORIGIN_N - c.y
        texts = [f"Blk {block} {capwords(street)}"] if block and street and not (name and block in name) else []
        if name and not name.isdigit():
            texts.append(name)
        for text in texts:
            key = (normalise(text), round(x / 150), round(z / 150))
            if key not in seen:
                seen.add(key)
                out.append((text.replace("\n", " "), x, z))
    return out


def _world_parts(con: sqlite3.Connection, part) -> dict:
    """Ground, land cover, far buildings, train rides and bus routes."""
    from . import nature
    head: dict = {}
    index = OUT / "tiles_index.json"
    if index.exists():
        d = json.loads(index.read_text(encoding="utf8"))
        head["tiles"], head["marks"] = d["tiles"], d["marks"]
    found = places(con)
    if found:
        head["places"] = "\n".join(f[0] for f in found)
        part("placeAt", [[f[1], f[2]] for f in found], "i2")
    fit = ground.WORK / "fit.npz"
    if fit.exists():
        g = ground.Ground.load(fit)
        step = round(FAR_GROUND_M / ground.CELL)
        z = g.z[::step, ::step]
        part("ground", np.diff((z * 5).round(), axis=1, prepend=0), "i2")
        head["ground"] = {"e": ground.E0, "n": ground.N0, "cell": FAR_GROUND_M, "rows": z.shape[0], "cols": z.shape[1]}
    if nature.COVER.exists():
        c = np.load(nature.COVER)["c"]
        step = round(FAR_COVER_M / nature.CELL)
        rows, cols = c.shape[0] // step, c.shape[1] // step
        # the most common kind in each square
        blocks = c[:rows * step, :cols * step].reshape(rows, step, cols, step).transpose(0, 2, 1, 3).reshape(rows, cols, -1)
        best, most = np.zeros((rows, cols), "u1"), np.zeros((rows, cols), int)
        for k in range(int(c.max()) + 1):
            n = (blocks == k).sum(axis=2)
            best[n > most] = k
            most = np.maximum(most, n)
        part("cover", best, "u1")
        head["cover"] = {"e": ground.E0, "n": ground.N0, "cell": FAR_COVER_M, "rows": rows, "cols": cols}
        # where trees stand close together: seen from far away, the forest is a roof of leaves above the ground
        step = round(FAR_WOOD_M / nature.CELL)
        rows, cols = c.shape[0] // step, c.shape[1] // step // 8 * 8
        wood = (c[:rows * step, :cols * step] == nature.KIND["forest"]).reshape(rows, step, cols, step).mean(axis=(1, 3)) > 0.5
        part("wood", np.packbits(wood), "u1")
        head["wood"] = {"e": ground.E0, "n": ground.N0, "cell": FAR_WOOD_M, "rows": rows, "cols": cols}
    h = far_houses(con)
    if len(h):
        h = h[np.argsort(-h[:, 6], kind="stable")]  # tallest first: from far away the viewer draws only the first ones
        part("houseAt", h[:, :3], "i2")
        part("houseSize", h[:, 3:6], "u1")
        part("houseHigh", h[:, 6], "u2")
        part("houseStyle", h[:, 7], "u1")
        part("houseCoat", h[:, [11, 8]], "u2")
        part("houseTop", h[:, 9:11], "u1")
    t = towers(con)
    if t:
        part("towerAt", [v[:2] for v in t], "i2")
        part("towerHigh", [v[2:5] for v in t], "i2")
        part("towerLook", [(*v[5:7], v[8]) for v in t], "u2")
        part("towerSize", [len(v[7]) for v in t], "u2")
        part("tower", np.concatenate([v[7] for v in t]), "i2")
    if fit.exists():
        from . import areas, boundary, protected, structures
        things, head["structures"] = structures.load(areas.to_metres(boundary.national()), protected.areas(), g.at, water=lambda e, n: not g.land[int((n - ground.N0) / ground.CELL), int((e - ground.E0) / ground.CELL)])
        from .buildings import SITE
        cranes = structures.site_cranes([(k, shapely.from_wkb(g), b, h) for k, g, b, h in con.execute("SELECT id, geom, base_m, height_m FROM buildings WHERE height_source=?", (SITE,))])
        head["structures"]["tower crane"] = [len(cranes), 0]
        part("thing", np.concatenate([things, cranes]) * [1, 1, 10, 10, 10, 1], "i2")
    r = rides(con)
    if r:
        lines = thin([d.pop("p") for d in r], 0.35)
        part("ride", _delta(lines, 0.1), "i4")
        part("rideSize", [len(p) for p in lines], "u4")
        head["rides"] = r
    routes = con.execute("SELECT service, direction, shape, length_m, breaks FROM bus_paths WHERE shape IS NOT NULL ORDER BY service, direction").fetchall()
    if routes:
        lines = thin([geom.unpack(g).astype(float) for _, _, g, _, _ in routes], 1.2)
        part("bus", _delta(lines, 0.2), "i4")
        part("busSize", [len(p) for p in lines], "u4")
        head["buses"] = [[a, b, round(l / 1000, 2), k] for a, b, _, l, k in routes]
    return head
