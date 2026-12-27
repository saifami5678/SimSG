"""Tasks 1.24 and 1.26: build every tile and put them in packs. A block of 100 tiles that is already done is skipped, so a stopped build carries on."""
from __future__ import annotations

import json
import os
import time
from collections import defaultdict
from pathlib import Path

import numpy as np

from . import db, tilefile, tiles, tiles3d
from .paths import OUT, ROOT

FOLDER = ROOT / "map_tiles"
INDEX = OUT / "tiles_index.json"
_world: tiles3d.World | None = None


def _block(job):
    name, keys = job
    done, sizes, slow = {}, {}, 0.0
    for t in keys:
        start = time.time()
        data = _world.tile(t)
        slow = max(slow, time.time() - start)
        if data:
            done[tiles.key(t)] = data
            sizes[tiles.key(t)] = len(data)
    if done:
        part = FOLDER / f"part_{name}.js"
        size = tilefile.write_pack(FOLDER / f"{name}.js", done)
        part.unlink(missing_ok=True)
    else:
        size = 0
    return name, size, sizes, round(slow, 2)


def build(world: dict, area: str = "island", say=print, workers: int = 1, fresh: bool = True) -> dict:
    global _world
    OUT.mkdir(parents=True, exist_ok=True)
    FOLDER.mkdir(exist_ok=True)
    con = db.connect()
    _world = tiles3d.World(con, world, {})
    say(f"cutting shapes ready, {_world.pier_count:,} columns under bridges")
    blocks = defaultdict(list)
    for t in tiles.tiles_for(area):
        blocks["{}_{}".format(*tilefile.pack_of(t))].append(t)
    log = OUT / "tiles_done.json"
    state = {} if fresh or not log.exists() else json.loads(log.read_text())
    todo = [(n, k) for n, k in sorted(blocks.items()) if n not in state]
    start = time.time()

    def note(result):
        name, size, sizes, slow = result
        state[name] = {"size": size, "tiles": sizes, "slow": slow}
        log.write_text(json.dumps(state))
        say(f"block {name}: {len(sizes)} tiles, {size / 1e6:.1f} MB ({len(state)} of {len(blocks)})")

    if workers > 1:
        import multiprocessing as mp
        with mp.get_context("fork").Pool(workers) as pool:  # the world is shared, not copied
            for r in pool.imap_unordered(_block, todo):
                note(r)
    else:
        for job in todo:
            note(_block(job))
    wanted = {f"{n}.js" for n, s in state.items() if s["size"]}
    keys = sorted(k for s in state.values() for k in s["tiles"])
    INDEX.write_text(json.dumps({"tiles": keys, "marks": tiles3d.marking_styles(_world.mark_names)}))
    total = sum(s["size"] for s in state.values())
    say(f"{len(keys):,} tiles in {len(wanted)} packs, {total / 1e6:.0f} MB, {time.time() - start:.0f} s")
    return {"tiles": len(keys), "packs": len(wanted), "bytes": total, "piers": _world.pier_count, "raw": int(np.sum([b for s in state.values() for b in s["tiles"].values()]))}
