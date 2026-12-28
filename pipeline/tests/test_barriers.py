import numpy as np
import pytest
import shapely
from shapely import STRtree

from pipeline import barriers


def around(roads=(), paths=(), houses=()):
    """What a fence must keep clear of: roads and paths as (line, half width), houses as boxes."""
    a = object.__new__(barriers.Around)
    a.road = np.array([shapely.LineString(p) for p, _ in roads], dtype=object)
    a.half = np.array([h for _, h in roads], float)
    a.big = np.ones(len(roads), bool)
    a.path = np.array([shapely.LineString(p) for p, _ in paths], dtype=object)
    a.path_half = np.array([h for _, h in paths], float)
    a.house = np.array([shapely.box(*h) for h in houses], dtype=object)
    a.landed = np.ones(len(houses), bool)
    a.road_tree, a.path_tree, a.big_tree, a.house_tree = STRtree(a.road), STRtree(a.path), STRtree(a.road), STRtree(a.house)
    return a


def long(p):
    return float(np.hypot(*np.diff(p, axis=0).T).sum())


def test_two_gardens_share_one_wall_and_each_has_a_gate_to_the_street():
    lots = np.array([shapely.box(0, 0, 10, 20), shapely.box(10, 0, 20, 20)], dtype=object)
    street = np.array([shapely.box(-50, -10, 50, 0)], dtype=object)
    a = around(roads=[([(-50, -5), (50, -5)], 3)], houses=[(2, 5, 8, 15), (12, 5, 18, 15)])
    out = barriers.garden_walls(a, lots, street)
    gates = [p for k, p in out if k == "gate"]
    assert len(gates) == 2 and all(abs(p[:, 1]).max() < 0.01 and 2.5 < long(p) < 3.6 for p in gates)
    assert sorted(int(p[:, 0].mean() > 10) for p in gates) == [0, 1]
    # along the street: fronts and gates together are as long as the two lots
    fronts = sum(long(p) for k, p in out if k in ("yard rail", "gate"))
    assert fronts == pytest.approx(20, abs=1.5)
    # the wall between the gardens stands once
    assert sum(long(p) for k, p in out if k == "yard wall") == pytest.approx(80, abs=4)  # left, right, back, and one in between


def test_a_garden_without_a_house_gets_no_wall():
    assert barriers.garden_walls(around(houses=[(100, 100, 110, 110)]), np.array([shapely.box(0, 0, 10, 20)], dtype=object), np.array([], dtype=object)) == []


def test_an_estate_fence_is_open_where_a_road_goes_through():
    a = around(roads=[([(50, -20), (50, 40)], 3)])
    out = barriers.estate_fences(a, [("estate rail", shapely.box(0, 0, 100, 60))], [])
    assert {k for k, _ in out} == {"estate rail"}
    south = [p for _, p in out if abs(p[:, 1]).max() < 0.05 or p[0, 1] < 0.05 or p[-1, 1] < 0.05]
    for p in south:
        flat = p[np.abs(p[:, 1]) < 0.05]
        assert not ((flat[:, 0] > 47) & (flat[:, 0] < 53)).any()
    assert sum(long(p) for _, p in out) == pytest.approx(320 - 7.6, abs=4)


def test_a_mapped_gate_stands_across_its_road():
    a = around(roads=[([(0, 0), (40, 0)], 3)], paths=[([(0, 30), (40, 30)], 1)])
    [(kind, p), (other, q)] = barriers.gates(a, [("boom", 20, 0.4), ("gate", 10, 30)])
    assert kind == "boom" and long(p) == pytest.approx(6.3) and abs(p[:, 0] - 20).max() < 0.01
    assert other == "gate" and long(q) == pytest.approx(2.3)
    assert barriers.gates(a, [("gate", 10, 200)]) == []
