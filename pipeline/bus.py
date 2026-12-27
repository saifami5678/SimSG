"""Task 1.18, first half: bus stops, services and stop order."""
from __future__ import annotations

import json
import sqlite3
from pathlib import Path

from . import geo, tiles
from .paths import RAW

SOURCE = "lta-bus"


def load(con: sqlite3.Connection, raw: Path = RAW) -> dict[str, int]:
    stops = json.loads((raw / "bus/stops.json").read_text(encoding="utf8"))
    services = json.loads((raw / "bus/services.json").read_text(encoding="utf8"))
    rows = []
    for code, (lon, lat, name, road) in stops.items():
        e, n = geo.to_svy21(lon, lat)
        x, z = geo.svy21_to_world(e, n)
        rows.append((code, name, road, round(x, 2), round(z, 2), tiles.key(tiles.tile_of(e, n)), None, SOURCE))
    con.executemany("INSERT INTO bus_stops VALUES (?,?,?,?,?,?,?,?)", rows)
    patterns = 0
    for number, s in services.items():
        con.execute("INSERT INTO bus_services VALUES (?,?,?)", (number, s.get("name"), SOURCE))
        for d, codes in enumerate(s["routes"]):
            patterns += 1
            con.executemany("INSERT INTO bus_patterns VALUES (?,?,?,?,?)", [(number, d, i, c, SOURCE) for i, c in enumerate(codes)])
    con.commit()
    return {"stops": len(rows), "services": len(services), "patterns": patterns}
