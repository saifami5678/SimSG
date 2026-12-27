import gzip
"""Tasks 1.7, 1.8 and 1.14 on a small hand-made map where every answer is known."""
import json

import numpy as np
import osmium
import pytest

from pipeline import boundary, db, geo, geom, lta_match, map_report, osm_clip, protected, rail, roads, viewer_pack
from pipeline.lta_match import BUILDING, MISSING, ROAD, WALK, Ours
from pipeline.names import normalise

W = {  # id: (tags, points as longitude/latitude)
    1: ({"highway": "motorway", "name": "Central Expressway", "name:zh": "中央快速公路", "ref": "CTE", "lanes": "3", "maxspeed": "90"}, [(103.858, 1.345), (103.858, 1.350), (103.859, 1.355)]),
    2: ({"highway": "residential", "name": "Bishan Street 13", "lanes": "2", "maxspeed": "50"}, [(103.848, 1.350), (103.850, 1.350)]),
    3: ({"highway": "tertiary", "name": "Reverse Road", "oneway": "-1"}, [(103.840, 1.340), (103.841, 1.340)]),
    4: ({"highway": "tertiary", "junction": "roundabout"}, [(103.842, 1.340), (103.8422, 1.3402), (103.842, 1.3404), (103.842, 1.340)]),
    5: ({"highway": "trunk", "name": "Deep Tunnel", "tunnel": "yes", "layer": "-2", "lanes": "3", "lanes:forward": "2"}, [(103.850, 1.340), (103.855, 1.340)]),
    6: ({"highway": "service"}, [(103.8481, 1.3501), (103.8481, 1.35011)]),  # about one metre long, no name
    7: ({"highway": "footway", "covered": "yes"}, [(103.8482, 1.350), (103.8482, 1.351)]),
    8: ({"highway": "steps", "bridge": "yes"}, [(103.8484, 1.350), (103.8484, 1.3502)]),
    9: ({"highway": "track"}, [(103.78, 1.36), (103.781, 1.361)]),
    10: ({"highway": "construction", "construction": "motorway", "name": "North-South Corridor"}, [(103.84, 1.38), (103.84, 1.39)]),
    11: ({"highway": "mystery"}, [(103.84, 1.37), (103.84, 1.371)]),
    12: ({"highway": "primary", "name": "Johor Road"}, [(103.76, 1.478), (103.77, 1.479)]),
    13: ({"highway": "trunk", "name": "The Causeway", "bridge": "yes"}, [(103.769, 1.447), (103.769, 1.475)]),
    14: ({"highway": "motorway", "name": "Kuala Lumpur Highway"}, [(101.7, 3.1), (101.8, 3.2)]),
    20: ({"railway": "subway", "name": "North South Line"}, [(103.8485, 1.345), (103.8485, 1.351)]),
    21: ({"railway": "subway", "bridge": "yes", "layer": "1"}, [(103.8485, 1.351), (103.8495, 1.370)]),
    22: ({"railway": "subway", "tunnel": "yes", "layer": "-3"}, [(103.840, 1.349), (103.8485, 1.3505)]),
    23: ({"railway": "subway", "tunnel": "yes", "layer": "-3"}, [(103.8600, 1.3505), (103.870, 1.351)]),
    24: ({"railway": "rail", "service": "yard"}, [(103.856, 1.357), (103.857, 1.358)]),
    25: ({"railway": "light_rail", "name": "Sengkang LRT"}, [(103.895, 1.392), (103.897, 1.394)]),
    26: ({"aerialway": "cable_car", "name": "Mount Faber Line"}, [(103.819, 1.271), (103.811, 1.255)]),
    27: ({"railway": "construction", "construction": "light_rail", "name": "Jurong Region Line"}, [(103.74, 1.35), (103.75, 1.35)]),
    28: ({"railway": "abandoned"}, [(103.77, 1.33), (103.77, 1.34)]),
    50: ({}, [(103.700, 1.400), (103.720, 1.400), (103.720, 1.420), (103.700, 1.420), (103.700, 1.400)]),
    51: ({"highway": "service", "name": "Camp Road"}, [(103.705, 1.405), (103.715, 1.415)]),  # inside a camp
    52: ({"highway": "secondary", "name": "Public Road"}, [(103.690, 1.410), (103.730, 1.410)]),  # a main road through it
    40: ({}, [(103.60, 1.20), (104.10, 1.20), (104.10, 1.46), (103.60, 1.46), (103.60, 1.20)]),  # the border: no tags of its own
}
NODES = {
    9001: ({"railway": "station", "station": "subway", "name": "Bishan", "name:zh": "碧山", "name:ta": "பீஷான்", "ref": "NS17;CC15"}, (103.8485, 1.3508)),
    9002: ({"railway": "station", "station": "light_rail", "name": "Cheng Lim", "ref": "SW1"}, (103.8938, 1.3963)),
    9003: ({"railway": "station", "name": "JB Sentral"}, (103.7644, 1.4625)),
}
RELS = {
    5: ({"type": "multipolygon", "landuse": "military"}, [(50, "outer")]),
    1: ({"type": "boundary", "boundary": "administrative", "admin_level": "2", "ISO3166-1": "SG"}, [(40, "outer")]),
    2: ({"type": "route", "route": "subway", "ref": "NSL", "name": "North South Line: Jurong East to Marina South Pier"}, [(20, ""), (21, "")]),
    3: ({"type": "route", "route": "subway", "name": "Circle Line"}, [(22, ""), (23, "")]),
    4: ({"type": "boundary", "boundary": "administrative", "admin_level": "2", "ISO3166-1": "MY"}, [(12, "outer")]),
}


@pytest.fixture(scope="module")
def built(tmp_path_factory):
    d = tmp_path_factory.mktemp("osm")
    src, small = d / "region.osm.pbf", d / "sg.osm.pbf"
    ids: dict = {}
    for _, pts in W.values():
        for p in pts:
            ids.setdefault(p, 100 + len(ids))
    nodes = [(i, p, {}) for p, i in ids.items()] + [(i, p, t) for i, (t, p) in NODES.items()]
    writer = osmium.SimpleWriter(str(src))
    m = osmium.osm.mutable
    for i, p, t in sorted(nodes, key=lambda n: n[0]):
        writer.add_node(m.Node(id=i, version=1, location=p, tags=t))
    for i, (t, pts) in sorted(W.items()):
        writer.add_way(m.Way(id=i, version=1, nodes=[ids[p] for p in pts], tags=t))
    for i, (t, mem) in sorted(RELS.items()):
        writer.add_relation(m.Relation(id=i, version=1, tags=t, members=[("w", w, r) for w, r in mem]))
    writer.close()
    info = osm_clip.clip(src, small)
    area = boundary.national(small)
    con = db.create(d / "map.sqlite")
    counts = roads.load(con, area, small)
    tracks = rail.load(con, area, small)
    return dict(src=src, small=small, info=info, area=area, con=con, counts=counts, tracks=tracks, dir=d)


def row(con, wid, cols):
    return con.execute(f"SELECT {cols} FROM roads WHERE osm_id=?", (wid,)).fetchone()


def test_clip_keeps_singapore_and_drops_kuala_lumpur(built):
    ways = {o.id for o in osmium.FileProcessor(str(built["small"]), osmium.osm.WAY)}
    assert 14 not in ways and {1, 12, 13, 40} <= ways
    rels = {o.id for o in osmium.FileProcessor(str(built["small"]), osmium.osm.RELATION)}
    assert rels == {1, 2, 3, 5}, "Malaysia's own outline is not needed"


def test_every_road_and_path_is_kept(built):
    c = roads.check(built["con"], built["area"], built["small"])
    assert all(a == b for _, a, b in c), c
    assert sum(b for *_, b in c) == 14
    assert dict((k, b) for k, _, b in c)["being built"] == 1
    assert row(built["con"], 10, "name, class, status") == ("North-South Corridor", "motorway", "future")
    assert built["con"].execute("SELECT kind FROM paths WHERE osm_id=11").fetchone() == ("mystery",), "unusual types are kept, not dropped"
    assert row(built["con"], 12, "1") is None, "Johor Road is in Malaysia"
    assert row(built["con"], 13, "name, is_bridge") == ("The Causeway", 1), "the Causeway is partly in Singapore"
    assert built["counts"]["skipped"] == {} and built["counts"]["unknown"] == {"mystery": 1}


def test_a_lost_road_would_be_noticed(built):
    built["con"].execute("SAVEPOINT s")
    built["con"].execute("DELETE FROM roads WHERE osm_id=6")
    lost = [k for k, a, b in roads.check(built["con"], built["area"], built["small"]) if a != b]
    built["con"].execute("ROLLBACK TO s")
    assert lost == ["service"]


def test_road_details(built):
    con = built["con"]
    assert row(con, 1, "name, class, lanes_fwd, lanes_back, oneway, speed_kmh") == ("Central Expressway", "motorway", 3, 0, 1, 90)
    assert json.loads(row(con, 1, "names_json")[0])["name:zh"] == "中央快速公路"
    assert json.loads(row(con, 1, "tags_json")[0])["ref"] == "CTE"
    assert row(con, 2, "lanes_fwd, lanes_back, oneway") == (1, 1, 0)
    assert row(con, 4, "oneway, name") == (1, None)
    assert row(con, 5, "is_tunnel, layer, lanes_fwd, lanes_back") == (1, -2, 2, 1)
    assert row(con, 6, "name")[0] is None and 0.5 < row(con, 6, "length_m")[0] < 2


def test_reversed_one_way_road_points_the_right_way(built):
    pts = geom.unpack(row(built["con"], 3, "geom3d")[0])
    x, z = geo.to_world(103.841, 1.340)
    assert pts[0] == pytest.approx([x, 0, z], abs=0.01) and pts[0][0] > pts[-1][0]


def test_tracks_and_lines(built):
    con = built["con"]
    got = {w: r for w, *r in con.execute("SELECT osm_id, line, kind, structure, status FROM rail_tracks")}
    assert got[20] == ["NSL", "main", "surface", "open"]
    assert got[21] == ["NSL", "main", "viaduct", "open"], "an unnamed track takes its line from the route"
    assert got[22] == ["CCL", "main", "tunnel", "open"]
    assert got[24] == [None, "depot", "surface", "open"]
    assert got[25][0] == "SKLRT" and got[26][1:3] == ["cable", "cable"]
    assert got[27] == ["JRL", "main", "surface", "future"]
    assert 28 not in got and built["tracks"]["skipped"] == {"abandoned": 1}


def test_a_broken_line_is_reported(built):
    pieces = dict(built["con"].execute("SELECT line, pieces FROM rail_routes"))
    assert pieces == {"NSL": 1, "CCL": 2}
    problems = rail.check(built["con"])
    assert "Circle Line is broken into 2 pieces." in problems and any("DTL has no tracks" in p for p in problems)


def test_stations(built):
    got = {c: r for c, *r in built["con"].execute("SELECT code, kind, name_en, name_zh, name_ta FROM stations")}
    assert got["CC15;NS17"] == ["subway", "Bishan", "碧山", "பீஷான்"]
    assert set(got) == {"CC15;NS17", "SW1"}, "JB Sentral is not in Singapore"


@pytest.mark.parametrize("codes,line", [("NSL", "NSL"), ("ns", "NSL"), ("XX", None)])
def test_line_codes_from_ref(codes, line):
    assert rail.line_code({"ref": codes}) == line


# --- 1.8 comparison with LTA -----------------------------------------------
def line(*p):
    return np.array(p, float)


OURS = [Ours("Bishan Street 13", line((0, 0), (1000, 0))), Ours("Jalan Bukit Merah", line((0, 500), (1000, 500))), Ours(None, line((500, 0), (500, 500)))]


def test_identical_roads_match_fully():
    r = lta_match.compare([("BISHAN ST 13", line((0, 6), (1000, 6))), ("JLN BT MERAH", line((1000, 500), (0, 500)))], OURS)
    assert r.percent == 100 and r.missing == [] and r.names_missing == [] and r.other_name == []


def test_missing_and_partly_missing_roads_are_listed():
    r = lta_match.compare([("NEW ROAD", line((0, 900), (300, 900))), ("BISHAN STREET 13", line((500, 0), (1500, 0)))], OURS)
    got = {m["road"]: m for m in r.missing}
    assert got["NEW ROAD"]["missing_m"] == 300 and got["NEW ROAD"]["reason"] == "not in OpenStreetMap"
    assert sorted(n for n, _ in r.gaps) == ["BISHAN STREET 13", "NEW ROAD"]
    assert dict(r.gaps)["NEW ROAD"].tolist() == [[0, 900], [300, 900]]
    assert got["BISHAN STREET 13"]["missing_m"] == pytest.approx(450, abs=11) and got["BISHAN STREET 13"]["same_name_elsewhere"] == "yes"
    assert r.percent == pytest.approx(100 * 550 / 1300, abs=1) and r.names_missing == ["NEW ROAD"]


def test_a_crossing_road_does_not_count_as_a_match():
    r = lta_match.compare([("SIDE LANE", line((495, 250), (505, 250)))], OURS)
    assert r.percent == 0


def test_a_different_name_is_reported():
    r = lta_match.compare([("OLD STREET", line((0, 2), (1000, 2)))], OURS)
    assert r.percent == 100 and r.other_name == [("OLD STREET", "bishan street 13", 1000.0)]


def test_short_forms_agree():
    assert normalise("Jln Bt Merah") == normalise("JALAN BUKIT MERAH") and normalise("St. Andrew's Rd") == "saint andrew's road"


def test_report(built):
    c = roads.check(built["con"], built["area"], built["small"])
    text = map_report.write(built["con"], c, rail.check(built["con"]), None, built["counts"]["unknown"], built["counts"]["skipped"], built["dir"] / "a.md").read_text(encoding="utf8")
    assert "✅ Every road and path in the source file is on the map." in text and "mystery (1)" in text and "Waiting for LTA" in text


def test_wide_roads_walking_streets_and_building_sites():
    ours = OURS + [Ours("Wide Avenue", line((0, 2000), (1000, 2000))), Ours("Pagoda Street", line((0, 3000), (200, 3000)), WALK, True),
                   Ours(None, line((0, 4000), (500, 4000)), WALK), Ours("Tengah Way", line((0, 5000), (400, 5000)), BUILDING)]
    r = lta_match.compare([("WIDE AVE", line((0, 2030), (1000, 2030))), ("PAGODA STREET", line((0, 3000), (200, 3000))),
                           ("LOST ROAD", line((0, 4005), (500, 4005))), ("TENGAH WAY", line((0, 5000), (400, 5000)))], ours)
    assert r.metres == {ROAD: 1000, WALK: 200, BUILDING: 400, MISSING: 500}
    assert [m["road"] for m in r.missing] == ["LOST ROAD"], "a footpath beside it does not prove that the road exists"


def test_lta_only_roads_join_the_map_unless_a_building_stands_there(tmp_path, monkeypatch):
    con = db.create(tmp_path / "x.sqlite")
    con.execute("INSERT INTO roads (osm_id,name,class,length_m,geom3d,refs,source) VALUES (1,'Old Road','residential',100,?,?,'osm')",
                (geom.pack([(0, 0, -5), (0, 0, 5)]), geom.pack_ids([71, 72])))
    monkeypatch.setattr(lta_match, "why_missing", lambda shapes, src: [("real", "added"), ("gone", "a building stands there today")])
    done = lta_match.add_from_lta(con, [("JALAN BARU", line((30003, 30004), (30300, 30000))), (".", line((30000, 31000), (30050, 31000)))])
    assert [d[2] for d in done] == ["real", "gone"]
    rows = con.execute("SELECT name, status, refs FROM roads WHERE source='lta' ORDER BY id").fetchall()
    assert [r[:2] for r in rows] == [("Jalan Baru", "open"), (None, "unconfirmed")]
    assert geom.unpack_ids(rows[0][2])[0] == 71, "the new road starts at the nearest point of the road that was there"


def test_protected_places_are_hidden_but_main_roads_stay(built, tmp_path):
    con = built["con"]
    assert protected.mark(con, protected.areas(built["small"])) == 1
    assert row(con, 51, "hidden") == (1,) and row(con, 52, "hidden") == (0,)
    raw = gzip.decompress(viewer_pack.pack(con, tmp_path / "m.bin", tmp_path / "none", world=False).read_bytes())
    assert b"Camp Road" not in raw and b"Public Road" in raw


def test_split_groups_joined_tracks():
    assert sorted(map(sorted, rail.split([[1, 2], [2, 3], [9, 10]]))) == [[0, 1], [2]]
