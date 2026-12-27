"""Task 1.14: every railway track, including depots, sidings, LRT, the Sentosa monorail and the cable car."""
from __future__ import annotations

import json
import sqlite3
from collections import Counter, defaultdict
from pathlib import Path

import osmium
import shapely

from . import geo, geom
from .osm_clip import CLIP
from .paths import OVERRIDES
from .roads import _NO, SOURCE, layer_of, read_ways, world

TRACKS = frozenset({"subway", "light_rail", "rail", "monorail", "tram", "funicular", "narrow_gauge", "miniature"})
CABLES = frozenset({"cable_car", "gondola", "chair_lift"})
FUTURE = frozenset({"construction", "proposed", "planned"})
ROUTES = ("subway", "light_rail", "train", "railway", "monorail", "tram")

# Words that identify a line in OpenStreetMap names -> the short code used in the game.
LINES: tuple[tuple[str, str], ...] = (
    ("north south line", "NSL"), ("north-south line", "NSL"), ("east west line", "EWL"), ("east-west line", "EWL"), ("changi airport branch", "EWL"),
    ("north east line", "NEL"), ("north-east line", "NEL"), ("circle line", "CCL"), ("downtown line", "DTL"),
    ("thomson", "TEL"), ("jurong region", "JRL"), ("cross island", "CRL"), ("rts link", "RTS"), ("rapid transit system", "RTS"),
    ("bukit panjang lrt", "BPLRT"), ("sengkang lrt", "SKLRT"), ("punggol lrt", "PGLRT"), ("sentosa express", "SENTOSA"), ("skytrain", "SKYTRAIN"),
)
CODES = {code for _, code in LINES} | {"BPL", "SKL", "PGL"}
_ALIAS = {"BPL": "BPLRT", "SKL": "SKLRT", "PGL": "PGLRT", "BP": "BPLRT", "NS": "NSL", "EW": "EWL", "NE": "NEL", "CC": "CCL", "DT": "DTL", "TE": "TEL"}


def line_code(tags) -> str | None:
    text = " ".join(tags.get(k, "") for k in ("name", "name:en", "network:en", "description")).lower()
    for words, code in LINES:
        if words in text:
            return code
    ref = tags.get("ref", "").upper().replace(" ", "")
    ref = _ALIAS.get(ref, ref)
    return ref if ref in CODES else None


def kind_of(t: dict) -> str:
    s = t.get("service")
    if s == "crossover":
        return "crossover"
    if s == "yard" or t.get("usage") == "depot":
        return "depot"
    return "siding" if s in ("siding", "spur") else "main"


def split(ways: list[list[int]]) -> list[list[int]]:
    """Group ways (by position in the list) into pieces that are joined at shared points."""
    parent: dict[int, int] = {}

    def root(a: int) -> int:
        while parent.setdefault(a, a) != a:
            parent[a] = parent[parent[a]]
            a = parent[a]
        return a

    for refs in ways:
        for a, b in zip(refs, refs[1:]):
            parent[root(int(a))] = root(int(b))
    groups: dict[int, list[int]] = defaultdict(list)
    for i, refs in enumerate(ways):
        groups[root(int(refs[0]))].append(i)
    return list(groups.values())


def pieces(ways: list[list[int]]) -> int:
    """1 means unbroken."""
    return len(split(ways))


def load(con: sqlite3.Connection, area, src: Path = CLIP, overrides: Path = OVERRIDES) -> dict[str, Counter]:
    fixes = json.loads(overrides.read_text(encoding="utf8"))
    routes = []
    for rel in osmium.FileProcessor(str(src), osmium.osm.RELATION).with_filter(osmium.filter.TagFilter(*(("route", r) for r in ROUTES))):
        t = dict(rel.tags)
        ways = [m.ref for m in rel.members if m.type == "w" and "platform" not in m.role and "stop" not in m.role]
        routes.append((rel.id, t, ways, line_code(t)))
    by_route: dict[int, str] = {}
    for _, _, ways, code in routes:
        if code:
            for w in ways:
                by_route.setdefault(w, code)

    kept: Counter = Counter()
    skipped: Counter = Counter()
    rows, shape = [], {}
    for key in ("railway", "aerialway"):
        for wid, t, refs, ll in read_ways(src, key):
            v = t[key]
            status, structure = "open", None
            if v in FUTURE:
                v, status = t.get(t[key], "subway"), "future"
            if v not in (TRACKS if key == "railway" else CABLES):
                if v in ("abandoned", "disused", "razed", "dismantled"):
                    skipped[v] += 1
                continue
            if not area.intersects(shapely.linestrings(ll)):
                continue
            if v in CABLES:
                structure = "cable"
            elif t.get("tunnel") not in _NO:
                structure = "tunnel"
            elif t.get("bridge") not in _NO:
                structure = "viaduct"
            else:
                structure = "surface"
            pts = world(ll)
            size = geom.length(pts)
            line = by_route.get(wid) or line_code(t)
            for fix in fixes["tracks"]:
                w, s, e, n = fix["box"]
                if line in fix["lines"] and (ll >= (w, s)).all() and (ll <= (e, n)).all():
                    status = fix["status"]
            shape[wid] = (refs, size)
            kept[f"{line or v} {'(future)' if status == 'future' else ''}".strip()] += 1
            rows.append((wid, line, None, "cable" if v in CABLES else kind_of(t), structure, status, t.get("name"), layer_of(t), round(size, 2),
                         geom.pack(pts), geom.pack_ids(refs), SOURCE))
    con.executemany("INSERT INTO rail_tracks (osm_id,line,direction,kind,structure,status,name,layer,length_m,geom3d,refs,source)"
                    " VALUES (?,?,?,?,?,?,?,?,?,?,?,?)", rows)

    for rid, t, ways, code in routes:
        mine = [shape[w] for w in ways if w in shape]
        if mine:
            con.execute("INSERT INTO rail_routes VALUES (?,?,?,?,?,?,?,?,?)", (
                rid, code, t.get("name"), t.get("from"), t.get("to"), len(mine), pieces([m[0] for m in mine]), round(sum(m[1] for m in mine), 1), SOURCE))
    stations = load_stations(con, area, src, fixes["stations"])
    con.commit()
    return {"tracks": kept, "skipped": skipped, "stations": stations}


def _station(t, name: str, at, area) -> list[dict]:
    if not area.intersects(at):
        return []
    kind = t.get("station") or ("subway" if t.get("subway") == "yes" else "light_rail" if t.get("light_rail") == "yes" else
                                "monorail" if t.get("monorail") == "yes" else "rail")
    code = ";".join(sorted(p.strip() for p in t.get("ref", "").replace("/", ";").split(";") if p.strip()))
    future = t.get("construction", "no") != "no" or "proposed" in t or t.get("disused") == "yes"
    x, z = geo.to_world(at.x, at.y)
    return [dict(code=code, kind=kind, name=name, zh=t.get("name:zh"), ms=t.get("name:ms"), ta=t.get("name:ta"), x=x, z=z,
                 status="future" if future else "open")]


def load_stations(con: sqlite3.Connection, area, src: Path, fixes: dict) -> Counter:
    """One row per station, whether it is drawn as a point, an outline or a group of shapes."""
    found: list[dict] = []
    drawn: set[int] = set()
    make = osmium.geom.WKBFactory()
    for o in osmium.FileProcessor(str(src)).with_areas().with_filter(osmium.filter.KeyFilter("railway")):
        t = o.tags
        if t.get("railway") not in ("station", "halt") or not (o.is_node() or o.is_area()):
            continue
        name = t.get("name:en") or t.get("name")
        if not name:
            continue
        if o.is_node():
            at = shapely.Point(o.location.lon, o.location.lat)
        else:
            at = shapely.from_wkb(make.create_multipolygon(o)).centroid
            if not o.from_way():
                drawn.add(o.orig_id())
        found += _station(t, name, at, area)
    # A few grouped outlines overlap themselves and cannot be filled. Use the middle of their lines instead.
    broken = {r.id: (dict(r.tags), [m.ref for m in r.members if m.type == "w"])
              for r in osmium.FileProcessor(str(src), osmium.osm.RELATION).with_filter(osmium.filter.TagFilter(("railway", "station"))) if r.id not in drawn}
    if broken:
        need = {w for _, ways in broken.values() for w in ways}
        middle = {}
        for w in osmium.FileProcessor(str(src)).with_locations().with_filter(osmium.filter.EntityFilter(osmium.osm.WAY)).with_filter(osmium.filter.IdFilter(need)):
            middle[w.id] = shapely.MultiPoint([(n.lon, n.lat) for n in w.nodes if n.location.valid()]).centroid
        for t, ways in broken.values():
            at = shapely.MultiPoint([middle[w] for w in ways if w in middle]).centroid
            if not at.is_empty and (t.get("name:en") or t.get("name")):
                found += _station(t, t.get("name:en") or t.get("name"), at, area)
    keep: list[dict] = []
    for s in sorted(found, key=lambda s: not s["code"]):  # stations with a code first
        twin = next((k for k in keep if (s["code"] and s["code"] == k["code"]) or
                     (k["name"].lower() == s["name"].lower() and (k["x"] - s["x"]) ** 2 + (k["z"] - s["z"]) ** 2 < 600 ** 2)), None)
        if twin:
            for key in ("zh", "ms", "ta"):
                twin[key] = twin[key] or s[key]
            # Bukit Panjang is drawn twice, once as BP6 and once as DT1. It is one station with both codes.
            twin["code"] = ";".join(sorted({c for c in (twin["code"] + ";" + s["code"]).split(";") if c}))
            if s["kind"] == "subway":
                twin["kind"] = "subway"
        else:
            keep.append(s)
    # A station with no open track beside it cannot be open, whatever its label says.
    open_track = shapely.MultiLineString([geom.unpack(g)[:, [0, 2]].astype(float) for (g,) in con.execute("SELECT geom3d FROM rail_tracks WHERE status='open'")])
    shapely.prepare(open_track)
    for s in keep:
        if not shapely.dwithin(open_track, shapely.Point(s["x"], s["z"]), 200):
            s["status"] = "future"
        if s["code"] and all(c[:2] in ("BP", "SW", "SE", "ST", "PW", "PE", "PT") for c in s["code"].split(";")):
            s["kind"] = "light_rail"  # OpenStreetMap calls some of the LRT a monorail
        s["status"] = fixes.get(s["code"] or s["name"], {}).get("status", s["status"])
        # Lines that have not opened at all: Jurong Region and Cross Island. A shared code such as "CP4;NE17" is still open.
        codes = [c[:2] for c in s["code"].split(";")]
        if s["code"] and all(c in ("JS", "JE", "JW", "CR", "CP") for c in codes):
            s["status"] = "future"
        if not s["code"]:
            s["code"] = s["name"]
    con.executemany("INSERT INTO stations (code,kind,name_en,name_zh,name_ms,name_ta,x,y,z,status,source) VALUES (?,?,?,?,?,?,?,0,?,?,?)",
                    [(s["code"], s["kind"], s["name"], s["zh"], s["ms"], s["ta"], round(s["x"], 2), round(s["z"], 2), s["status"], SOURCE) for s in keep])
    return Counter(f"{s['kind']}{'' if s['status'] == 'open' else ' (future)'}" for s in keep)


def unreachable(con: sqlite3.Connection, line: str) -> list[str]:
    """Every open station must lie on one unbroken piece of open track, so a train can really get there."""
    tracks = con.execute("SELECT refs, geom3d, length_m FROM rail_tracks WHERE line=? AND status='open'", (line,)).fetchall()
    if not tracks:
        return []
    groups = split([geom.unpack_ids(t[0]).tolist() for t in tracks])
    main = max(groups, key=lambda g: sum(tracks[i][2] for i in g))
    piece = shapely.MultiLineString([geom.unpack(tracks[i][1])[:, [0, 2]].astype(float) for i in main])
    lost = []
    for code, name, x, z in con.execute("SELECT code, name_en, x, z FROM stations WHERE status='open'"):
        if any(_PREFIX.get(c[:2]) == line for c in code.split(";")) and piece.distance(shapely.Point(x, z)) > 200:
            lost.append(f"{line}: {name} is not on the unbroken track.")
    return lost


EXPECTED = {"NSL": 27, "EWL": 35, "NEL": 17, "CCL": 33, "DTL": 37, "TEL": 29}  # REFERENCE.md section 2
_PREFIX = {"NS": "NSL", "EW": "EWL", "CG": "EWL", "NE": "NEL", "CC": "CCL", "CE": "CCL", "DT": "DTL", "TE": "TEL"}


def check(con: sqlite3.Connection) -> list[str]:
    """Plain sentences about anything that is not right. Empty means every track check passed."""
    problems = []
    seen = defaultdict(set)
    for (code,) in con.execute("SELECT code FROM stations WHERE status='open'"):
        for part in code.split(";"):
            prefix = part.strip()[:2]
            if prefix in _PREFIX:
                seen[_PREFIX[prefix]].add(code)
    for line, want in EXPECTED.items():
        if len(seen[line]) != want:
            problems.append(f"{line} has {len(seen[line])} stations, but should have {want}.")
        km = con.execute("SELECT SUM(length_m)/1000 FROM rail_tracks WHERE line=? AND status='open'", (line,)).fetchone()[0]
        if not km:
            problems.append(f"{line} has no tracks.")
        if not con.execute("SELECT 1 FROM rail_routes WHERE line=?", (line,)).fetchone():
            problems.append(f"{line} has no route to follow.")
    for line in EXPECTED:
        problems += unreachable(con, line)
    for line, name, n in con.execute("SELECT line, name, pieces FROM rail_routes WHERE pieces > 1 AND line IS NOT NULL ORDER BY line"):
        problems.append(f"{name or line} is broken into {n} pieces.")
    return problems
