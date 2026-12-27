"""network.sqlite: the cleaned map. Column names are the contract in REFERENCE.md section 5."""
from __future__ import annotations

import sqlite3
from pathlib import Path

from . import licences
from .paths import DB

_SRC = "source TEXT NOT NULL REFERENCES sources(id)"

SCHEMA = f"""
CREATE TABLE sources (id TEXT PRIMARY KEY, name TEXT NOT NULL, credit TEXT NOT NULL);
CREATE TABLE roads (id INTEGER PRIMARY KEY, osm_id INTEGER, name TEXT, names_json TEXT, class TEXT NOT NULL,
  lanes_fwd INTEGER, lanes_back INTEGER, width_m REAL, speed_kmh REAL, oneway INTEGER NOT NULL DEFAULT 0,
  layer INTEGER NOT NULL DEFAULT 0, is_bridge INTEGER NOT NULL DEFAULT 0, is_tunnel INTEGER NOT NULL DEFAULT 0,
  length_m REAL, status TEXT NOT NULL DEFAULT 'open', hidden INTEGER NOT NULL DEFAULT 0,
  tags_json TEXT, geom3d BLOB NOT NULL, refs BLOB, shape BLOB, {_SRC});
CREATE TABLE road_nodes (id INTEGER PRIMARY KEY, osm_id INTEGER, x REAL, y REAL, z REAL, kind TEXT, junction INTEGER, {_SRC});
CREATE TABLE lanes (id INTEGER PRIMARY KEY, road_id INTEGER NOT NULL REFERENCES roads(id), idx INTEGER NOT NULL,
  forward INTEGER NOT NULL, kind TEXT, width_m REAL, geom3d BLOB NOT NULL, edge INTEGER, turns TEXT, {_SRC});
CREATE TABLE lane_links (from_lane INTEGER NOT NULL REFERENCES lanes(id), to_lane INTEGER NOT NULL REFERENCES lanes(id),
  turn TEXT, {_SRC}, PRIMARY KEY (from_lane, to_lane)) WITHOUT ROWID;
CREATE TABLE turn_bans (from_way INTEGER NOT NULL, via_way INTEGER NOT NULL, to_way INTEGER NOT NULL, {_SRC});
CREATE TABLE paths (id INTEGER PRIMARY KEY, osm_id INTEGER, name TEXT, kind TEXT NOT NULL, covered INTEGER NOT NULL DEFAULT 0,
  layer INTEGER NOT NULL DEFAULT 0, length_m REAL, status TEXT NOT NULL DEFAULT 'open', hidden INTEGER NOT NULL DEFAULT 0,
  tags_json TEXT, geom3d BLOB NOT NULL, refs BLOB, shape BLOB, {_SRC});
CREATE TABLE signals (id INTEGER PRIMARY KEY, x REAL, y REAL, z REAL, lanes_json TEXT, phase TEXT, junction INTEGER, heading REAL, {_SRC});
CREATE TABLE crossings (id INTEGER PRIMARY KEY, x REAL, y REAL, z REAL, kind TEXT, lanes_json TEXT, {_SRC});
CREATE TABLE rail_tracks (id INTEGER PRIMARY KEY, osm_id INTEGER, line TEXT, direction INTEGER, kind TEXT NOT NULL,
  structure TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'open', name TEXT, layer INTEGER NOT NULL DEFAULT 0, length_m REAL,
  geom3d BLOB NOT NULL, refs BLOB, shape BLOB, {_SRC});
CREATE TABLE rail_routes (osm_id INTEGER PRIMARY KEY, line TEXT, name TEXT, start TEXT, finish TEXT, ways INTEGER NOT NULL,
  pieces INTEGER NOT NULL, length_m REAL, {_SRC});
CREATE TABLE stations (code TEXT PRIMARY KEY, kind TEXT NOT NULL, name_en TEXT NOT NULL, name_zh TEXT, name_ms TEXT, name_ta TEXT,
  x REAL, y REAL, z REAL, layout TEXT, status TEXT NOT NULL DEFAULT 'open', {_SRC});
CREATE TABLE station_exits (station_code TEXT NOT NULL REFERENCES stations(code), label TEXT NOT NULL, x REAL, y REAL, z REAL,
  placed TEXT, {_SRC}, PRIMARY KEY (station_code, label));
CREATE TABLE station_parts (id INTEGER PRIMARY KEY, station_code TEXT NOT NULL REFERENCES stations(code), kind TEXT NOT NULL, label TEXT,
  x REAL, y REAL, z REAL, tags_json TEXT, {_SRC});
CREATE TABLE platforms (id INTEGER PRIMARY KEY, station_code TEXT NOT NULL REFERENCES stations(code), line TEXT,
  direction INTEGER, level REAL, geom3d BLOB, width REAL, side TEXT, kind TEXT, structure TEXT, {_SRC});
CREATE TABLE bus_stops (code TEXT PRIMARY KEY, name TEXT NOT NULL, road TEXT, x REAL NOT NULL, z REAL NOT NULL,
  tile TEXT NOT NULL, lane_id INTEGER REFERENCES lanes(id), {_SRC});
CREATE TABLE bus_services (service TEXT PRIMARY KEY, name TEXT, {_SRC});
CREATE TABLE bus_patterns (service TEXT NOT NULL REFERENCES bus_services(service), direction INTEGER NOT NULL,
  seq INTEGER NOT NULL, stop_code TEXT NOT NULL REFERENCES bus_stops(code), {_SRC}, PRIMARY KEY (service, direction, seq));
CREATE TABLE bus_paths (service TEXT NOT NULL REFERENCES bus_services(service), direction INTEGER NOT NULL, ways BLOB NOT NULL,
  length_m REAL, breaks INTEGER, note TEXT, shape BLOB, {_SRC}, PRIMARY KEY (service, direction));
CREATE TABLE buildings (id INTEGER PRIMARY KEY, name TEXT, block_no TEXT, street TEXT, use TEXT, height_m REAL,
  storeys INTEGER, height_source TEXT NOT NULL, style TEXT NOT NULL, geom BLOB NOT NULL, base_m REAL, low_m REAL, roof TEXT, year INTEGER,
  door_x REAL, door_z REAL, roof_m REAL, roof_turn REAL, wall_rgb INTEGER, roof_rgb INTEGER, {_SRC});
CREATE TABLE pois (id INTEGER PRIMARY KEY, name TEXT, kind TEXT NOT NULL, x REAL, y REAL, z REAL, tags_json TEXT, {_SRC});
CREATE TABLE landuse (id INTEGER PRIMARY KEY, kind TEXT NOT NULL, geom BLOB NOT NULL, {_SRC});
CREATE TABLE water (id INTEGER PRIMARY KEY, name TEXT, kind TEXT NOT NULL, geom BLOB NOT NULL, {_SRC});
CREATE TABLE trees (id INTEGER PRIMARY KEY, x REAL, y REAL, z REAL, species TEXT, height_m REAL, {_SRC});
CREATE TABLE furniture (id INTEGER PRIMARY KEY, kind TEXT NOT NULL, x REAL, y REAL, z REAL, heading REAL, tags_json TEXT, {_SRC});
CREATE TABLE furniture_lines (id INTEGER PRIMARY KEY, kind TEXT NOT NULL, geom3d BLOB NOT NULL, tag TEXT, {_SRC});
CREATE INDEX bus_patterns_stop ON bus_patterns(stop_code);
CREATE INDEX bus_stops_tile ON bus_stops(tile);
CREATE INDEX roads_name ON roads(name);
"""


def connect(path: Path = DB) -> sqlite3.Connection:
    con = sqlite3.connect(path)
    con.execute("PRAGMA foreign_keys = ON")
    return con


def create(path: Path = DB) -> sqlite3.Connection:
    """Start an empty map. Only sources that may ship can ever be stored in it."""
    path.parent.mkdir(parents=True, exist_ok=True)
    path.unlink(missing_ok=True)
    con = connect(path)
    con.executescript(SCHEMA)
    con.executemany(
        "INSERT INTO sources VALUES (?, ?, ?)",
        [(e["id"], e["name"], e["credit"]) for e in licences.load().values() if e["use"] == "ship"],
    )
    con.commit()
    return con
