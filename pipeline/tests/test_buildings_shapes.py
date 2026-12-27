"""Roofs, colours, towers that stand on something, and heights asked from neighbours."""
import numpy as np
import shapely

from pipeline import buildings, structures


def row(x, y, w, d, low, high, style="office", source="osm", came="OpenStreetMap height", floors=None):
    g = shapely.box(x, y, x + w, y + d)
    return {"t": {}, "g": g, "low": low, "h": high, "block": None, "road": None, "style": style, "source": source, "from": came, "floors": floors, "e": g.centroid.x, "n": g.centroid.y, "roof": buildings.roof_of({}, style, g.area), "wall_rgb": None, "roof_rgb": None}


def test_a_deck_on_three_towers_stays_up():
    rows = [row(0, 0, 300, 40, 193, 207), row(10, 0, 60, 40, 0, 193), row(120, 0, 60, 40, 0, 193), row(230, 0, 60, 40, 0, 193)]
    assert buildings.stand(rows) == 0
    assert rows[0]["low"] == 193


def test_a_tower_without_its_podium_reaches_the_ground():
    rows = [row(0, 0, 30, 30, 30, 180)]
    assert buildings.stand(rows) == 1
    assert rows[0]["low"] == 0


def test_a_tower_reaches_down_to_a_lower_podium():
    rows = [row(10, 10, 30, 30, 30, 180), row(0, 0, 60, 60, 0, 20)]
    buildings.stand(rows)
    assert rows[0]["low"] == 20


def test_a_bridge_between_two_towers_stays_a_bridge():
    rows = [row(30, 10, 10, 6, 70, 90), row(0, 0, 30, 30, 0, 180), row(40, 0, 30, 30, 0, 160)]
    assert buildings.stand(rows) == 0


def test_roofs_and_colours():
    assert buildings.roof_of({"roof:shape": "hipped", "roof:height": "3.5", "roof:direction": "90"}, "landed", 100) == ("hip", 3.5, 90, True)
    assert buildings.roof_of({}, "condo", 900)[0] == "flat"
    assert buildings.colour("#fff") == 0xF6F6F6
    assert buildings.colour("not a colour") is None


def test_unknown_house_gets_the_storeys_of_its_neighbours():
    known = [row(20 * i, 0, 10, 12, 0, 10.9, "landed", came="OpenStreetMap storeys", floors=3) for i in range(40)]
    ask = row(405, 20, 10, 12, 0, 7.6, "landed", came="usual height for this kind", floors=2)
    buildings.ask_neighbours([*known, ask])
    assert ask["floors"] == 3 and ask["from"] == buildings.NEAR


def test_supertrees_are_found_by_tag():
    assert structures.is_supertree({"building:material": "grass", "building:colour": "#76c82e"}, 1)
    assert not structures.is_supertree({"building": "yes"}, 1)


def test_overlapping_buildings_do_not_share_walls():
    tower, podium = row(10, 10, 20, 20, 0, 100), row(0, 0, 60, 60, 0, 15)
    hut = row(40, 40, 5, 5, 0, 3)
    left, right = row(100, 0, 30, 30, 0, 40), row(120, 0, 30, 30, 0, 20)
    rows = [tower, podium, hut, left, right]
    gone, base = buildings.untangle(rows, np.array([5.0, 4.0, 5.0, 0.0, 0.0]))
    assert gone.tolist() == [False, False, True, False, False]
    assert base[0] == 4 and tower["low"] == 15 and tower["h"] == 101  # its top stays 105 m above the sea
    assert right["g"].area == 600 and left["g"].area == 900


def test_a_street_far_from_its_blocks_is_not_its_street():
    rows = [{"street": s, "blk_no": b} for s in ("NEAR RD", "FAR RD") for b in ("51", "52")]
    away = lambda code, street: 90.0 if street == "NEAR RD" else 20000.0
    assert buildings.hdb_streets([("51", "A"), ("52", "A")], rows, away) == {"A": "NEAR RD"}
    assert buildings.hdb_streets([("51", "A"), ("52", "A")], rows, lambda c, s: 20000.0) == {}
