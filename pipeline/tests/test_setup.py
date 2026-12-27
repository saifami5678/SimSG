import json
import math
import random
import sqlite3
import zipfile

import pytest
import shapefile
from shapely.geometry import LineString

from pipeline import bus, db, geo, licences, manifest, tiles, verify_raw
from pipeline.paths import RAW, SHARED


# --- 1.5 coordinates -------------------------------------------------------
@pytest.mark.parametrize("lon,lat,x,z,tile", [
    (103.84988, 1.35046, -156.9, -6952.5, "59_73"),   # stop 53009, Bishan Int
    (103.83417, 1.30384, -1905.2, -1797.5, "56_63"),  # stop 09048, Orchard
])
def test_reference_points(lon, lat, x, z, tile):
    gx, gz = geo.to_world(lon, lat)
    assert gx == pytest.approx(x, abs=0.1) and gz == pytest.approx(z, abs=0.1)
    assert tiles.key(tiles.tile_of(*geo.to_svy21(lon, lat))) == tile


def test_round_trip_is_within_a_centimetre():
    rng = random.Random(1)
    for _ in range(500):
        x, z = rng.uniform(-28000, 28000), rng.uniform(-24000, 16000)
        bx, bz = geo.to_world(*geo.to_lonlat(x, z))
        assert math.hypot(bx - x, bz - z) < 0.01


def test_shared_points_are_current():
    for p in json.loads((SHARED / "geo_points.json").read_text()):
        assert geo.to_world(p["lon"], p["lat"]) == pytest.approx((p["x"], p["z"]), abs=1e-3)


# --- 1.6 tiles -------------------------------------------------------------
def test_pilot_is_16_tiles_with_bishan_inside():
    p = tiles.tiles_for("pilot")
    assert len(p) == len(set(p)) == 16
    assert tiles.tile_of(*geo.to_svy21(103.84988, 1.35046)) in p


def assert_perfect_cut(line_id, coords):
    pieces = tiles.cut_line(line_id, coords)
    assert {p.id for p in pieces} == {line_id}
    assert [p.seq for p in pieces] == list(range(len(pieces)))
    for a, b in zip(pieces, pieces[1:]):
        assert a.coords[-1] == b.coords[0], "gap at a tile edge"
    for p in pieces:
        e0, n0, e1, n1 = tiles.bounds(p.tile)
        assert all(e0 - 1e-6 <= c[0] <= e1 + 1e-6 and n0 - 1e-6 <= c[1] <= n1 + 1e-6 for c in p.coords)
    whole = LineString([c[:2] for c in coords]).length
    assert sum(LineString([c[:2] for c in p.coords]).length for p in pieces) == pytest.approx(whole, abs=1e-6)
    assert pieces[0].coords[0] == tuple(map(float, coords[0])) and pieces[-1].coords[-1] == tuple(map(float, coords[-1]))
    return pieces


def test_cutting_2000_random_lines_never_gaps():
    rng = random.Random(7)
    for i in range(2000):
        e, n = rng.uniform(5000, 50000), rng.uniform(25000, 50000)
        pts = [(e, n, 0.0)]
        for _ in range(rng.randint(1, 12)):
            e, n = e + rng.uniform(-900, 900), n + rng.uniform(-900, 900)
            pts.append((e, n, rng.uniform(-30, 30)))
        assert_perfect_cut(f"r{i}", pts)


@pytest.mark.parametrize("coords", [
    [(500, 100), (500, 400)],                 # runs along a tile edge
    [(250, 250), (750, 750)],                 # passes exactly through a corner
    [(100, 100), (500, 300), (100, 400)],     # touches an edge and turns back
    [(100, 100), (100, 100), (900, 100)],     # repeated point
    [(100, 100), (3900, 100)],                # crosses many tiles in one step
])
def test_awkward_lines(coords):
    assert_perfect_cut("x", coords)


def test_height_is_interpolated_at_the_edge():
    a, b = tiles.cut_line("ramp", [(400, 100, 0), (600, 100, 10)])
    assert a.coords[-1] == b.coords[0] == (500.0, 100.0, 5.0)


def test_island_tiles_from_a_boundary(tmp_path):
    ring = [[103.84, 1.34], [103.86, 1.34], [103.86, 1.36], [103.84, 1.36], [103.84, 1.34]]
    f = tmp_path / "b.geojson"
    f.write_text(json.dumps({"features": [{"geometry": {"type": "Polygon", "coordinates": [ring]}}]}))
    got = tiles.island_tiles(f)
    for lon, lat in ring:
        e, n = geo.to_svy21(lon, lat)
        assert tiles.tile_of(e, n) in got
    e, n = geo.to_svy21(103.84, 1.35)
    assert tiles.tile_of(e - 990, n) in got and tiles.tile_of(e - 1600, n) not in got


def test_missing_boundary_explains_what_to_do(tmp_path):
    with pytest.raises(FileNotFoundError, match="GET_MAP_DATA.bat"):
        tiles.island_tiles(tmp_path / "none.geojson")


@pytest.mark.skipif(not tiles.BOUNDARY.exists(), reason="needs ura_boundary.geojson (GET_MAP_DATA.bat)")
def test_every_bus_stop_is_inside_an_island_tile():
    island = set(tiles.tiles_for("island"))
    stops = json.loads((RAW / "bus/stops.json").read_text(encoding="utf8"))
    outside = [c for c, s in stops.items() if tiles.tile_of(*geo.to_svy21(s[0], s[1])) not in island]
    # Some services run to Johor Bahru, so those stops really are outside Singapore.
    assert all(stops[c][1] > 1.44 for c in outside), outside


# --- 1.4 licences ----------------------------------------------------------
def test_unlisted_source_stops_the_build(tmp_path):
    with pytest.raises(licences.LicenceError, match="BUILD STOPPED: source 'mystery'"):
        licences.require(["osm", "mystery"])
    with pytest.raises(licences.LicenceError, match="only be used to check"):
        licences.require(["railrouter"])
    con = db.create(tmp_path / "t.sqlite")
    with pytest.raises(sqlite3.IntegrityError):
        con.execute("INSERT INTO bus_services VALUES ('1', '1', 'mystery')")
    with pytest.raises(sqlite3.IntegrityError):
        con.execute("INSERT INTO bus_services VALUES ('1', '1', 'railrouter')")


def test_every_raw_file_has_a_shippable_licence():
    licences.require(f.source for f in manifest.FILES)


def test_credits_name_openstreetmap_and_not_check_only_sources():
    page = licences.credits_html(licences.load())
    assert "© OpenStreetMap contributors" in page and "RailRouter" not in page


# --- 1.3 raw data ----------------------------------------------------------
def test_geojson_counter_across_chunks(tmp_path):
    f = tmp_path / "big.geojson"
    one = '{"type" : "Feature", "properties":{"t":"' + "x" * 997 + '"}},'
    f.write_text('{"type":"FeatureCollection","features":[' + one * 9001 + "]}")
    assert f.stat().st_size > 2 * (1 << 22)
    assert verify_raw.count_geojson(f) == 9001


def test_damaged_and_missing_files_are_reported(tmp_path):
    f = next(x for x in manifest.FILES if x.kind == "tif")
    assert verify_raw.check_file(f, tmp_path).state == "missing"
    (tmp_path / "dem").mkdir()
    (tmp_path / f.path).write_text("<html>error page</html>")
    c = verify_raw.check_file(f, tmp_path)
    assert c.state == "broken" and "not a TIFF" in c.note


def test_lta_layers_are_found_inside_nested_zips(tmp_path):
    (tmp_path / "lta").mkdir()
    stem = tmp_path / "RoadSectionLine"
    with shapefile.Writer(str(stem), shapeType=shapefile.POLYLINE) as w:
        w.field("RD_NAME", "C")
        w.line([[[30000, 30000], [30100, 30000]]])
        w.record("BISHAN ROAD")
    inner = tmp_path / "RoadSectionLine_Sep2026.zip"
    with zipfile.ZipFile(inner, "w") as z:
        for ext in ("shp", "shx", "dbf"):
            z.write(f"{stem}.{ext}", f"RoadSectionLine_Sep2026/RoadSectionLine.{ext}")
    with zipfile.ZipFile(tmp_path / "lta/Static_2026.zip", "w") as z:
        z.write(inner, "Geospatial/RoadSectionLine_Sep2026.zip")
    state = {c.name: c for c in verify_raw.check_lta(tmp_path)}
    assert state["lta: road_section"].state == "ok" and state["lta: road_section"].count == 1
    assert state["lta: kerb_line"].state == "missing"
    layer = next(verify_raw.lta_layers({"road_section"}, tmp_path))
    assert layer.reader().record(0)["RD_NAME"] == "BISHAN ROAD"


@pytest.mark.parametrize("file,layer", [
    ("KerbLine_Sep2026.zip/KerbLine.shp", "kerb_line"),
    ("PedestrainOverheadbridge_UnderPass_Sep2026.zip/PedestrianOverheadbridge.shp", "overhead_bridge"),
    ("VehicleBridge_FlyOver_Underpass_Sep2026.zip/VehicularBridge.shp", "vehicle_bridge"),
    ("TrainStation_Sep2026.zip/RapidTransitSystemStation.shp", "train_station"),
    ("TrainStationExit.zip/Train_Station_Exit_Layer.shp", "station_exit"),
    ("BusStopLocation_Sep2026.zip/BusStop.shp", "bus_stop"),
    ("ERPGantry_Sep2026.zip/Gantry.shp", "erp_gantry"),
    ("LampPost_Sep2026.zip/LampPost.shp", "lamp_post"),
    ("RoadCrossing_Sep2026.zip/RoadCrossing.shp", "road_crossing"),
])
def test_lta_file_names_match_one_layer(file, layer):
    import re
    text = file.replace("_", " ")
    assert [k for k, (p, _) in manifest.LTA_LAYERS.items() if re.search(p, text, re.I)][0] == layer


# --- first map content -----------------------------------------------------
@pytest.fixture(scope="module")
def bus_db(tmp_path_factory):
    if not (RAW / "bus/stops.json").exists():
        pytest.skip("run: python -m pipeline fetch")
    con = db.create(tmp_path_factory.mktemp("db") / "bus.sqlite")
    return con, bus.load(con)


def test_bus_network_loads_completely(bus_db):
    con, n = bus_db
    assert n["stops"] > 5000 and n["services"] > 500 and n["patterns"] >= n["services"]
    assert con.execute("PRAGMA foreign_key_check").fetchall() == []
    assert con.execute("SELECT tile FROM bus_stops WHERE code='53009'").fetchone() == ("59_73",)


def test_real_bus_sequences_cut_without_gaps(bus_db):
    con, _ = bus_db
    pts: dict = {}
    for s, d, x, z in con.execute("SELECT p.service, p.direction, b.x, b.z FROM bus_patterns p JOIN bus_stops b ON b.code=p.stop_code ORDER BY p.service, p.direction, p.seq"):
        pts.setdefault((s, d), []).append(geo.world_to_svy21(x, z))
    for (s, d), line in pts.items():
        if len({*line}) > 1:
            assert_perfect_cut(f"{s}/{d}", line)
