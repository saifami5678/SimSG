import json

import numpy as np
from scipy import ndimage as nd
import osmium
import pytest
import shapely

from pipeline import buildings, ground, heights, junctions, lanes, tilefile, tiles3d
from pipeline.graph import Edge, offset
from pipeline.heights import PATH, RAIL, ROAD, Line


def edge(k, a, b, pts, oneway=False, fwd=1, back=1, cls="residential", tags=None, osm_id=None, width=None, **kw):
    p = np.array(pts, float)
    refs = np.array([a, *range(1000 * k, 1000 * k + len(p) - 2), b])
    n = fwd + (0 if oneway else back)
    return Edge(k, k, osm_id or k, cls, kw.get("name"), a, b, p, refs, oneway, kw.get("layer", 0), kw.get("bridge", False), kw.get("tunnel", False), kw.get("status", "open"), fwd, 0 if oneway else back, tags or {},
                width or 3.0 * n, kw.get("shift", 0.0))


@pytest.fixture
def osm(tmp_path):
    def make(relations=(), nodes=()):
        f = tmp_path / "small.osm.pbf"
        w = osmium.SimpleWriter(str(f))
        for i, tags in nodes:
            w.add_node(osmium.osm.mutable.Node(id=i, location=(103.8, 1.3), tags=tags, version=1))
        for i, (members, tags) in enumerate(relations, start=1):
            w.add_relation(osmium.osm.mutable.Relation(id=i, members=members, tags={"type": "restriction", **tags}, version=1))
        w.close()
        return f
    return make


# ---- heights

def cross(gap_layer, **up):
    low = Line(np.array([[-300.0, 0], [300, 0]]), np.array([1, 2]), 0, False, False, ROAD, False, 0.10)
    ramp = [Line(np.array([[0.0, -500], [0, -200]]), np.array([3, 4]), 0, False, False, ROAD, False, 0.06),
            Line(np.array([[0.0, -200], [0, 200]]), np.array([4, 5]), gap_layer, gap_layer > 0, gap_layer < 0, up.get("kind", ROAD), False, 0.06, soon=up.get("soon", False)),
            Line(np.array([[0.0, 200], [0, 500]]), np.array([5, 6]), 0, False, False, ROAD, False, 0.06)]
    return heights.solve([low, *ramp])


def at(p, x, y):
    return p[np.hypot(p[:, 0] - x, p[:, 1] - y).argmin(), 2]


def test_a_flyover_clears_the_road_and_keeps_its_slope():
    s = cross(1)
    assert s.crossings == 1 and not s.tight and not s.steep
    assert at(s.points[2], 0, 0) - at(s.points[0], 0, 0) >= heights.MUST_GAP
    assert abs(s.points[0][:, 2]).max() < 1.5, "the road below stays near the ground"


def test_a_tunnel_goes_under():
    s = cross(-1)
    assert at(s.points[0], 0, 0) - at(s.points[2], 0, 0) >= heights.MUST_GAP and not s.steep


def test_lines_not_open_yet_give_way():
    a = Line(np.array([[-300.0, 0], [300, 0]]), np.array([1, 2]), 0, False, False, ROAD, False, 0.10)
    b = Line(np.array([[0.0, -300], [0, 300]]), np.array([3, 4]), -2, False, True, ROAD, False, 0.06, soon=True)
    s = heights.solve([a, b])
    assert abs(s.points[0][:, 2]).max() < 0.05 and at(s.points[1], 0, 0) < -heights.MUST_GAP


def test_a_path_never_moves_a_road():
    a = Line(np.array([[-300.0, 0], [300, 0]]), np.array([1, 2]), 0, False, False, ROAD, False, 0.10)
    b = Line(np.array([[0.0, -40], [0, 40]]), np.array([3, 4]), 1, True, False, PATH, True, 0.25)
    s = heights.solve([a, b])
    assert abs(s.points[0][:, 2]).max() < 0.05 and at(s.points[1], 0, 0) > 4.5


def test_a_tunnel_track_does_not_stick_to_a_street_that_shares_a_point_by_mistake():
    street = Line(np.array([[0.0, 0], [100, 0]]), np.array([1, 2]), 0, False, False, ROAD, False, 0.10)
    track = Line(np.array([[0.0, -900], [0, 0], [0, 900]]), np.array([8, 1, 9]), -2, False, True, RAIL, False, 0.04)
    s = heights.solve([street, track])
    assert at(s.points[1], 0, 0) < -8 and abs(s.points[0][:, 2]).max() < 0.05


def test_both_tracks_are_level_along_a_platform():
    a = Line(np.array([[0.0, -900], [0, 0], [0, 900]]), np.array([1, 2, 3]), 1, True, False, RAIL, False, 0.04)
    b = Line(np.array([[4.5, -900], [4.5, 0], [4.5, 900]]), np.array([4, 5, 6]), 1, True, False, RAIL, False, 0.04)
    road = Line(np.array([[-300.0, 40], [300, 40]]), np.array([7, 8]), 0, False, False, ROAD, False, 0.10)
    hill = lambda e, n: 10 + np.asarray(n) / 60  # noqa: E731
    s = heights.solve([a, b, road], hill, platforms=[[(0, 0.0, 0.0, 70.0), (1, 4.5, 0.0, 70.0)]])
    y = np.concatenate([p[np.abs(p[:, 1]) <= 70, 2] for p in s.points[:2]])
    assert np.ptp(y) < 0.15 and not s.tight and not s.steep


# ---- lanes

def test_lane_zero_is_next_to_the_left_kerb():
    e = edge(1, 1, 2, [(0, 0), (100, 0)], fwd=2, back=1, width=9.0)  # drawn towards the east
    got = lanes.across(e)
    assert got == [(True, 0, 3.0), (True, 1, 0.0), (False, 0, -3.0)]
    assert offset(e.points, 3.0)[0, 1] == 3.0, "left of a road to the east is north"


def test_turn_marks():
    e = edge(1, 1, 2, [(0, 0), (100, 0)], oneway=True, fwd=3, tags={"turn:lanes": "left|through|through;right"})
    assert lanes.turns(e, True) == ["L", "S", "SR"]
    e.tags["turn:lanes"] = "left|through"
    assert lanes.turns(e, True) == ["", "", ""], "a list of the wrong length is not trusted"


# ---- junctions: 1 comes from the west into node 10; 2 leaves east, 3 leaves north, 4 is a one-way road that comes in from the south

def star():
    return [edge(1, 5, 10, [(-100, 0), (0, 0)], fwd=2), edge(2, 10, 6, [(0, 0), (100, 0)]), edge(3, 10, 7, [(0, 0), (0, 100)]), edge(4, 8, 10, [(0, -100), (0, 0)], oneway=True)]


def test_turns_follow_one_way_roads_and_rules(osm):
    e = star()
    net = junctions.build(e, osm([([("w", 1, "from"), ("n", 10, "via"), ("w", 3, "to")], {"restriction": "no_left_turn"})]))
    assert net.turns[0] == {2: "S"}, "straight on only: left is forbidden, and the road to the south is one way"
    assert net.turns[6] == {2: "R", 4: "S", 1: "L"}
    assert net.turns[2] == {3: "U"}, "at a dead end you may turn round"
    assert 7 not in net.turns and not net.use[7]


def test_lane_links_and_checks(osm):
    e = star()
    net = junctions.build(e, osm())
    h = [np.column_stack([x.points, np.zeros(len(x.points))]) for x in e]
    junctions.add_lanes(net, h)
    junctions.add_links(net)
    first = net.first_lane
    left = {(a, b) for a, b, k, _ in net.links if k == "L" and a in (first[0], first[0] + 1)}
    assert left == {(first[0], first[4])}, "the left turn starts from the left lane"
    c = junctions.check(net)
    assert c["wrong"] == 0 and [w >> 1 for w in c["cut"]] == [3], "the one-way road can be left but never reached"


def test_signals_control_lanes_and_share_phases(osm):
    e = star()
    f = osm(nodes=[(10, {"highway": "traffic_signals"})])
    net = junctions.build(e, f)
    h = [np.column_stack([x.points, np.zeros(len(x.points))]) for x in e]
    junctions.add_lanes(net, h)
    junctions.add_links(net)
    junctions.add_signals(net, h, (), f)
    phase = {json.loads(s[4])[0]: s[5] for s in net.signals}
    n = net.first_lane
    assert phase[n[0]] == phase[n[3]] != phase[n[5]] == phase[n[6]], "opposite directions go together"


# ---- ground, buildings, tiles

def test_trees_and_roofs_are_taken_off_the_hills():
    rows, cols = np.mgrid[0:300, 0:300]
    real = 8 + 60 * np.exp(-((rows - 100) ** 2 + (cols - 100) ** 2) / (2 * 14**2)) + 45 * np.exp(-((rows - 200) ** 2 + (cols - 200) ** 2) / (2 * 12**2))
    wood = np.hypot(rows - 100, cols - 100) < 45
    town = np.zeros_like(real)
    town[190:280:6, 40:120:6] = 1
    top = real + 12 * wood + 15 * town
    s = ground.Sight(top.astype("f4"), np.ones(real.shape, bool), wood, np.zeros(real.shape, bool), nd.uniform_filter(town, 2).astype("f4"))
    at = lambda i, j: (ground.E0 + j * ground.CELL, ground.N0 + i * ground.CELL)
    known = np.array([(*at(100, 100), real[100, 100])])
    z = ground.bare(s, known)
    assert abs(ground.summit(z, *at(100, 100))[0] - real[100, 100]) < 0.5, "a listed summit has its listed height"
    assert abs(ground.summit(z, *at(200, 200))[0] - real[200, 200]) < 4, "another hill is found"
    assert np.abs(z[230:270, 60:100] - 8).mean() < 3, "roofs are not hills"
    assert z.max() <= ground.HIGHEST_M


def test_ground_is_pressed_onto_the_road():
    g = ground.Ground(np.full(ground.grid(), 10.0, "f4"), np.ones(ground.grid(), bool))
    road = np.array([[30000.0, 30000, 10.6], [30200, 30000, 10.6]])
    fit = ground.fit(g, [(road, 4.0)])
    assert float(fit.at([30100.0], [30000.0])[0]) == pytest.approx(10.45, abs=0.02)
    assert float(fit.at([30100.0], [30060.0])[0]) == 10
    high = ground.fit(g, [(road + [0, 0, 6], 4.0)])
    assert float(high.at([30100.0], [30000.0])[0]) == 10, "a ramp gets walls, not a hill"


def test_street_codes_are_found_by_their_block_numbers():
    rows = [{"street": "AAA RD", "blk_no": b} for b in ("1", "2", "3")] + [{"street": "BBB ST", "blk_no": b} for b in ("1", "2", "3", "4", "5", "6")]
    assert buildings.hdb_streets([("1", "X"), ("2", "X"), ("3", "X"), ("4", "Y"), ("5", "Y"), ("1", "Y"), ("6", "Y")], rows) == {"X": "AAA RD", "Y": "BBB ST"}


def test_building_styles():
    assert buildings.style_of({"building": "house"}, 120, 2, None, None) == "landed"
    assert buildings.style_of({"building": "yes"}, 900, 20, None, "homes") == "condo"
    assert buildings.style_of({"building": "yes"}, 900, None, None, "industry") == "factory"
    assert buildings.style_of({"building": "commercial"}, 2000, 30, None, None) == "office"


def test_tile_file_round_trip(tmp_path):
    w = tilefile.Writer()
    w.meta["names"] = ["Bishan Street 11"]
    p = np.array([[25000, -30000, 5], [-100, 32000, 6], [0, 0, 7]])
    w.add("road", p, "i2", 3)
    w.add("kind", [1, 2, 255], "u1", 1)
    w.add("nothing", [], "u1")
    data = w.to_bytes()
    assert tilefile.write_pack(tmp_path / "5_7.js", {"59_73": data}) == (tmp_path / "5_7.js").stat().st_size
    head, a = tilefile.read(tilefile.read_pack(tmp_path / "5_7.js")["59_73"])
    assert head["names"] == ["Bishan Street 11"] and set(a) == {"road", "kind"}
    assert (a["road"].reshape(-1, 3) == p).all() and a["kind"].tolist() == [1, 2, 255]


def test_marking_styles_come_from_ltas_own_words():
    s = tiles3d.marking_styles(["B - 2m, int 4m, 0.1m - White - Dash - Lane marking", "I - 0.1m width - Double Yellow - Continuous - Side Line", "J - 0.3m width - White - Continuous - Stop Line"])
    assert s == [[0, 0.1, 2.0, 4.0, 1, "B"], [1, 0.1, 0, 0, 2, "I"], [0, 0.3, 0, 0, 1, "J"]]


def test_surface_height_follows_the_middle_line():
    e = edge(1, 1, 2, [(0, 0), (100, 0)], width=8.0)
    s = tiles3d.Surface(tiles3d.GROUND, 0, [0], {"edges": [e], "road_h": [np.array([[0.0, 0, 2], [100, 0, 12]])]})
    assert s.height(np.array([[50.0, 3.9], [0, -4], [120, 0]])).tolist() == [7, 2, 12]
    assert s.inside(shapely.box(-9, -20, 109, 20)).area == pytest.approx(848, abs=3), "100 m x 8 m and two round ends, cut at the edge"


def test_the_ground_follows_the_streets():
    z = np.full(ground.grid(), 10.0, "f4")
    z[1000:1010, 1000:1100] = 22.0  # a step that no street could climb
    g = ground.Ground(z, np.ones(ground.grid(), bool))
    e = np.linspace(10000, 11000, 200)
    n = np.full(200, ground.N0 + 1005 * ground.CELL)
    road = np.column_stack([e, n, np.full(200, 12.0)])
    out = ground.follow(g, road, np.zeros((0, 2)), np.zeros((0, 3)))
    assert np.abs(out.at(e[40:160], n[40:160]) - 12).max() < 1.5
    assert abs(out.z[1200, 1050] - 10) < 0.01, "far from the street nothing changes"
    ramp = ground.follow(g, road, road[:, :2], np.zeros((0, 3)))
    assert np.array_equal(ramp.z, g.z), "a ramp says nothing about the ground"
