"""Run one step:  python -m pipeline <step> [--area pilot|island]

  fetch     get the raw files Claude's workspace can reach
  verify    check every raw file            -> reports/raw_data.md
  licences  write the credits page
  clip      cut the region file down to Singapore
  map       every road, path, track, stop and lake -> reports/map_audit.md
  world     ground, lanes, heights, junctions, walking, stations
  kerbs     exact edges of roads and pavements, from LTA's lines
  things    buses, buildings, street furniture, trees
  tiles     cut everything into 500 m tiles -> map_tiles/
  viewer    the file with the whole island as seen from far away
  audit     every check of Part 1           -> reports/part1_checks.md
  build     map, world, kerbs, things, tiles, viewer and audit, one after the other
  all       everything above, in order

The big steps each run in their own process, so the computer gets its memory back in between.
"""
from __future__ import annotations

import argparse
import json
import subprocess
import sys
import time

from . import boundary, bus, db, fetch_open, licences, lta_match, map_report, osm_clip, preview, protected, rail, roads, verify_raw, viewer_pack, water

_start = time.time()


def say(text: str) -> None:
    print(f"[{time.time() - _start:6.1f}s] {text}", flush=True)


def clip() -> bool:
    if not osm_clip.REGION.exists():
        if not osm_clip.CLIP.exists():
            say("roads and tracks: waiting for region.osm.pbf (run GET_MAP_DATA.bat)")
        return osm_clip.CLIP.exists()
    if osm_clip.CLIP.exists() and osm_clip.CLIP.stat().st_mtime > osm_clip.REGION.stat().st_mtime:
        say("Singapore cut-out: already up to date")
    else:
        say("cutting out Singapore. This is the slowest step")
        say(f"Singapore cut-out: {osm_clip.clip()}")
    return True


def make_map() -> int:
    have_osm = clip()
    con = db.create()
    say(f"bus: {bus.load(con)}")
    bad = 0
    if have_osm:
        area = boundary.national()
        r = roads.load(con, area)
        say(f"roads and paths: {sum(r['kept'].values()):,}")
        t = rail.load(con, area)
        say(f"tracks: {sum(t['tracks'].values()):,}, stations: {sum(t['stations'].values()):,}")
        say(f"water: {water.load(con, area)}")
        say(f"creeks and harbour basins: {water.inlets(con)}")
        counts = roads.check(con, area)
        problems = rail.check(con)
        added = 0
        try:
            lta = lta_match.run(con)
            added = sum(1 for s in lta.settled if s[2] == "real")
            say(f"compared with LTA: {lta.percent:.2f}% of {lta.total_m / 1000:,.0f} km accounted for, {added:,} roads added from LTA")
        except FileNotFoundError as err:
            lta = None
            say(str(err))
        hidden = protected.mark(con, protected.areas())
        say(f"protected places: {hidden:,} minor roads and paths hidden")
        out = map_report.write(con, counts, problems, lta, r["unknown"], r["skipped"], hidden=hidden, added=added)
        bad = sum(a != b for _, a, b in counts)
        say(f"report: {out.name}. {'Nothing was lost.' if not bad else 'SOME ROADS WERE LOST.'} Track problems: {len(problems)}")
    con.close()
    return 1 if bad else 0


# Tables that each stage fills. They are emptied first, so a stage can be run again.
WORLD = ("lane_links", "turn_bans", "bus_paths", "crossings", "signals", "platforms", "station_exits", "station_parts", "road_nodes")
THINGS = ("bus_paths", "buildings", "furniture", "furniture_lines")


def make_world() -> int:
    from . import world
    con = db.connect()
    for t in WORLD:
        con.execute(f"DELETE FROM {t}")
    con.execute("UPDATE bus_stops SET lane_id=NULL")
    con.execute("DELETE FROM lanes")
    con.commit()
    world.build(con, say)
    return 0


def make_kerbs(area: str, workers: int) -> int:
    from . import kerbs, world
    say(f"exact roads and pavements: {kerbs.build(db.connect(), world.load(), area, say, workers)}")
    return 0


def make_things() -> int:
    from . import heads, world
    con = db.connect()
    for t in THINGS:
        con.execute(f"DELETE FROM {t}")
    con.commit()
    world.things(con, world.load(), say)
    heads.run(con, say)
    return 0


def make_tiles(area: str, workers: int, fresh: bool) -> int:
    from . import packs, world
    w = world.load()
    for k in ("walk", "stations", "checks", "tight", "steep"):
        w.pop(k, None)
    r = packs.build(w, area, say, workers, fresh)
    (packs.OUT / "tiles_report.json").write_text(json.dumps(r))
    return 0


def make_viewer() -> int:
    con = db.connect()
    preview.export(con)
    size = viewer_pack.pack(con).stat().st_size
    say(f"viewer data: {size / 1e6:.1f} MB")
    return 0


def make_audit() -> int:
    from . import audit, world
    con, things = db.connect(), audit.load_things()
    rows = audit.run(con, world.load(), things)
    audit.write(rows)
    map_report.add_totals(con, things["trees"])
    for r in rows:
        say(f"{'ok  ' if r.ok else 'FAIL' if r.ok is False else 'skip'} {r.task:5} {r.check}: {r.found}")
    return 0


def build(area: str, workers: int) -> int:
    for step in ("map", "world", "kerbs", "things", "tiles", "viewer", "audit"):
        say(f"---- {step}")
        code = subprocess.run([sys.executable, "-m", "pipeline", step, "--area", area, "--workers", str(workers)]).returncode
        if code:
            say(f"stopped at {step}")
            return code
    return 0


def main() -> int:
    ap = argparse.ArgumentParser(prog="pipeline", description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("step", choices=["fetch", "verify", "licences", "clip", "map", "world", "kerbs", "things", "tiles", "viewer", "audit", "build", "all"])
    ap.add_argument("--area", choices=["pilot", "island"], default="island")
    ap.add_argument("--workers", type=int, default=1, help="tile builders that run side by side (Linux only)")
    ap.add_argument("--resume", action="store_true", help="tiles: keep the blocks that are already done")
    a = ap.parse_args()
    if a.step in ("fetch", "all"):
        say("fetched: " + (", ".join(fetch_open.run()) or "nothing new"))
    if a.step in ("verify", "all"):
        checks = verify_raw.run()
        say(f"raw data: {sum(c.state == 'ok' for c in checks)} of {len(checks)} ready -> reports/raw_data.md")
    if a.step in ("licences", "all"):
        say(f"credits: {licences.write_credits().name}")
    if a.step == "clip":
        clip()
    steps = {"map": make_map, "world": make_world, "kerbs": lambda: make_kerbs(a.area, a.workers), "things": make_things, "tiles": lambda: make_tiles(a.area, a.workers, not a.resume), "viewer": make_viewer, "audit": make_audit}
    if a.step in steps:
        return steps[a.step]()
    return build(a.area, a.workers) if a.step in ("build", "all") else 0


if __name__ == "__main__":
    raise SystemExit(main())
