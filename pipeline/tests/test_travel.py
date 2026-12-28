"""Traffic light heads, ferry piers, roads by their kerbs, and the airport."""
import numpy as np
import pytest
import shapely

from pipeline import airfield, heads, kerbs, travel


def test_heads_find_their_approach():
    # traffic goes north (heading 0) and stops at (0, 0); other traffic goes east and stops at (-12, 12) further on. z runs to the south
    signals = np.array([[0.0, 0.0, 0.0], [-12.0, -12.0, 90.0]])
    crossings = np.array([[0.0, -4.0]])
    spots = np.array([[-3.0, 0.5, 10.0], [1.0, -28.0, 90.0], [-11.0, -15.5, 0.0], [5.0, -4.5, 0.0], [400.0, 400.0, 45.0]])
    kinds = [heads.CARS, heads.OVER, heads.CARS, heads.WALK, heads.CARS]
    owner, faces = heads.match(signals, crossings, spots, kinds)
    assert owner.tolist() == [0, 0, 1, 0, -1]
    assert faces[0] == pytest.approx(180)  # it looks at the cars that come
    assert faces[1] == pytest.approx(180)
    assert faces[2] == pytest.approx(270)
    assert faces[3] == pytest.approx(270, abs=10)  # across the road


def test_kinds_of_heads():
    assert heads.shape("Pedestrian Signal") == heads.WALK
    assert heads.shape("Ovelhead Signal Centre Median") == heads.OVER
    assert heads.shape("Green Filter Arrow Signal") == heads.CARS
    assert heads.shape("Beacon") is None


def test_people_walk_on_the_pavement():
    road = shapely.box(1000, 1000, 1400, 1008)
    pave = shapely.box(1000, 1009, 1400, 1011)
    s = kerbs.Streets({(2, 2): (road, pave)})
    # a street with only a middle line, from west to east: the pavement is on its left
    off, safe = s.sides([np.array([[1010.0, 1004.0], [1390.0, 1004.0]])])
    assert safe[0].all()
    assert 5 <= off[0, 0] <= 7  # to the left
    assert -7 <= off[0, 1] <= -5  # on the way back the same pavement is on the right
    p = s.onto_pavement(np.array([[1200.0, 1012.5], [1200.0, 1004.0]]))
    assert pave.contains(shapely.Point(p[0]))
    assert p[1].tolist() == [1200, 1004]  # the middle of a crossing stays


def test_posts_stand_behind_the_kerb():
    road = shapely.box(1000, 1000, 1400, 1008)
    s = kerbs.Streets({(2, 2): (road, None)})
    p = s.beside(np.array([[1100.0, 1007.0], [1100.0, 1030.0]]), 1.0)
    assert road.distance(shapely.Point(p[0])) >= 0.95
    assert p[1].tolist() == [1100, 1030]


def test_boats_stop_at_the_end_of_the_pier():
    pier = np.array([[-2, -30], [2, -30], [2, 0], [-2, 0], [-2, -30]], float)
    line = np.array([[0, -20], [0, 400]], float)
    q = travel.moor(line, [(pier, True)], lambda p: np.ones(len(p), bool))
    assert 5 <= q[0, 1] <= 9
    assert q[-1, 1] == pytest.approx(400)


@pytest.fixture(scope="module")
def ways():
    if not travel.CLIP.exists():
        pytest.skip("needs the map of Singapore")
    return travel.read()


def test_airport(ways):
    r = travel.build(ways)
    assert {a for a, *_ in r["runways"]} == travel.RUNWAYS
    assert sum(s["bridge"] for s in r["stands"]) > 90
    assert len(r["ferries"]) == len(travel.FERRIES)
    letters = {s["ref"][0] for s in r["stands"] if s["bridge"] and s["ref"]}
    assert {"A", "B", "C", "D", "E", "F", "G"} <= letters


def test_nothing_of_the_air_bases_is_drawn(ways):
    from pipeline import protected
    hide, _ = protected.split()
    land, hard, lines, kinds = airfield.shapes()
    assert land.intersection(hide).area < 1 and hard.intersection(hide).area < 1
    assert len(lines) == len(kinds) > 1000
