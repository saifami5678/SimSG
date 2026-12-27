"""Export what is in the map so far for the viewer."""
from __future__ import annotations

import json
import sqlite3
from pathlib import Path

from . import licences, tiles
from .paths import GAME_DATA


def export(con: sqlite3.Connection, out: Path | None = None) -> Path:
    out = out or GAME_DATA / "preview.json"
    out.parent.mkdir(parents=True, exist_ok=True)
    per_stop = dict(con.execute("SELECT stop_code, COUNT(DISTINCT service) FROM bus_patterns GROUP BY stop_code"))
    stops = con.execute("SELECT code, name, road, x, z FROM bus_stops ORDER BY code").fetchall()
    index = {row[0]: i for i, row in enumerate(stops)}
    services: dict[str, list[list[int]]] = {}
    for service, direction, _, code in con.execute("SELECT service, direction, seq, stop_code FROM bus_patterns ORDER BY service, direction, seq"):
        dirs = services.setdefault(service, [])
        while len(dirs) <= direction:
            dirs.append([])
        dirs[direction].append(index[code])
    data = {
        "stops": [[c, n, r, round(x, 1), round(z, 1), per_stop.get(c, 0)] for c, n, r, x, z in stops],
        "services": services,
        "pilot": [tiles.key(t) for t in tiles.pilot_tiles()],
        "credits": [[e["name"], e["url"], e["credit"], e["licence"]] for e in licences.load().values() if e["use"] == "ship"],
        "tiles": [t for (t,) in con.execute("SELECT DISTINCT tile FROM bus_stops ORDER BY tile")],
    }
    out.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf8")
    return out
