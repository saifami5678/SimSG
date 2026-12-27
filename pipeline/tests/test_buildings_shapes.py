"""Roofs, colours, towers that stand on something, and heights where the map has none."""
import numpy as np
import shapely

from pipeline import buildings, published, storeys, structures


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


def test_unknown_house_gets_the_roof_next_door():
    known = [{**row(20 * i, 0, 10, 12, 0, 10.9, "landed"), "roof": ("hip", 2.0, 90, True), "roof_rgb": 5} for i in range(40)]
    ask = {**row(405, 20, 10, 12, 0, 7.6, "landed"), "roof": ("flat", None, None, False)}
    assert buildings.copy_roofs([*known, ask]) == 1 and ask["roof"][0] == "hip" and ask["roof_rgb"] == 5


def test_unknown_house_gets_the_storeys_of_houses_like_it():
    rng = np.random.default_rng(1)
    rows = []
    for k in range(400):  # small houses have 2 storeys, large ones 3
        big = bool(rng.integers(2))
        rows.append(row(float(rng.uniform(0, 3000)), float(rng.uniform(0, 3000)), 9, 18 if big else 9, 0, 8, "landed", came="OpenStreetMap storeys", floors=3 if big else 2))
    ask = [row(500, 500, 9, 18, 0, 8, "landed", came="usual height for this kind", floors=1), row(900, 500, 9, 9, 0, 8, "landed", came="usual height for this kind", floors=1), row(900, 900, 9, 9, 0, 8, "landed", came="usual height for this kind", floors=1)]
    rows += ask
    for r in rows:
        r["source"] = "osm"
    units = np.array([(904.0, 904.0, 5)])  # a shop on the fifth floor is known in the last one
    table = storeys.Table([{**r, "lot": 0} for r in rows], ["landed"], [1.4], np.array([shapely.box(-10, -10, 3100, 3100)]), units)
    storeys.fill(rows, table, {"landed": 3.3}, "word")
    assert [r["floors"] for r in ask] == [3, 2, 5]
    assert ask[0]["from"] == "word" and abs(ask[0]["h"] - (3 * 3.3 + 1)) < 1e-6


def test_building_sites_grow_with_time():
    assert buildings.progress({"opening_date": "2030"}) < 0.2
    assert buildings.progress({"opening_date": "2027-06"}) == 1.0
    assert buildings.progress({}) == 0.5
    late, soon = buildings.progress({"opening_date": "2029-Q4"}), buildings.progress({"opening_date": "2028-Q1"})
    assert late < soon


def test_published_tower_gets_its_height():
    g = lambda x: row(x, 0, 30, 30, 0, 150, "office", came="OpenStreetMap storeys", floors=45)
    tower, wrong = {**g(0), "t": {"name": "Big Tower"}}, {**g(200), "t": {"name": "Small Tower"}}
    listed = [{"name": "Big Tower", "key": "big tower", "h": 200.0, "floors": 46, "year": 2000}, {"name": "Small Tower", "key": "small tower", "h": 200.0, "floors": 20, "year": 2000}]
    zones = {"big tower": [tower["g"]], "small tower": [wrong["g"]]}
    hits = {rec["name"]: ks for rec, ks, how in published.match([tower, wrong], zones, listed) if how == "ok"}
    assert list(hits.get("Big Tower", [])) == [0] and "Small Tower" not in hits  # 45 floors against 20: another building


def test_cranes_stand_on_building_sites():
    from shapely.geometry import box
    c = structures.site_cranes([(1, box(30000, 30000, 30040, 30040), 5.0, 60.0), (2, box(30010, 30010, 30050, 30050), 5.0, 50.0), (3, box(30500, 30000, 30540, 30040), 5.0, 4.0)])
    assert len(c) == 1 and c[0][2] + c[0][3] * 0.88 > 65 + 10


def test_a_deck_on_several_towers_comes_down_as_a_whole():
    deck = row(0, 0, 100, 25, 160, 164, came="OpenStreetMap storeys")
    rows = [deck, *[row(x, 0, 8, 25, 0, 134) for x in (0, 30, 60, 90)], row(0, 0, 100, 100, 0, 22)]
    buildings.stand(rows)
    assert (deck["low"], deck["h"]) == (134, 138)


def test_a_tower_on_a_mall_is_not_a_mall():
    t = {"building": "retail", "building:levels": "30", "building:min_level": "4"}
    assert buildings.tower_style("mall", {**t, "name": "Lucky Residence"}, 30, "shops") == "condo"
    assert buildings.tower_style("mall", {**t, "name": "Grand Hotel"}, 30, "shops") == "hotel"
    assert buildings.tower_style("mall", t, 30, "shops") == "office"
    assert buildings.tower_style("mall", {"building": "retail"}, 6, "shops") == "mall"
