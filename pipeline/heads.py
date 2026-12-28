"""Which lamp shows what. LTA gives the place and kind of every signal head, but not which approach it belongs to, and the angle in the table is that of the symbol on a drawing.
Here every head finds its approach or its crossing, and with it the way it faces."""
from __future__ import annotations

import numpy as np
from scipy.spatial import cKDTree

CARS, OVER, WALK, ARROW, FILTER = 0, 1, 2, 3, 4
MADE = "Ground Signal, place worked out"  # an approach that got no head of its own


def shape(text: str) -> int | None:
    if text.startswith("Pedestrian") or "Bicycle" in text:
        return WALK
    if "Overhead" in text or "Ovelhead" in text:
        return OVER
    if any(k in text for k in ("Ground", "RAG", "Filter", "B-Signal")):
        return CARS
    return None


def match(signals: np.ndarray, crossings: np.ndarray, heads: np.ndarray, kinds: list[int | None]) -> tuple[np.ndarray, np.ndarray]:
    """`signals`: x, z, heading of the traffic. `crossings`: x, z. `heads`: x, z, angle in the table. Returns for every head the number of its signal (or crossing, for people on
    foot), -1 where there is none, and the compass direction it faces."""
    owner, faces = np.full(len(heads), -1), heads[:, 2].copy()
    kinds = np.array([-1 if k is None else k for k in kinds])
    near, over = cKDTree(signals[:, :2]) if len(signals) else None, kinds == OVER
    faces[over] = (heads[over, 2] + 90) % 360
    if near is not None:
        r = np.radians(signals[:, 2])
        flow, right = np.column_stack([np.sin(r), -np.cos(r)]), np.column_stack([np.cos(r), np.sin(r)])
        for i in np.flatnonzero((kinds == CARS) | over):
            js = np.array(near.query_ball_point(heads[i, :2], 48), int)
            if not len(js):
                continue
            d = heads[i, :2] - signals[js, :2]
            f, s = (d * flow[js]).sum(1), (d * right[js]).sum(1)
            cost = np.where(f < 7, np.abs(f - 1), 6 + f * 0.45) + np.abs(s) * 0.9
            cost[(f < -5) | (np.abs(s) > 17)] = 1e9
            if over[i]:  # the angle of these can be trusted
                cost[np.cos(np.radians(faces[i] - signals[js, 2])) > -0.7] = 1e9
            k = int(cost.argmin())
            if cost[k] < 40:
                owner[i] = js[k]
                faces[i] = (signals[js[k], 2] + 180) % 360
    if len(crossings):
        tree = cKDTree(crossings[:, :2])
        for i in np.flatnonzero(kinds == WALK):
            d, k = tree.query(heads[i, :2])
            if d < 24:
                owner[i] = k
                x, z = crossings[k, :2] - heads[i, :2]
                if d > 1:
                    faces[i] = np.degrees(np.arctan2(x, -z)) % 360
    return owner, faces


def run(con, say=print) -> dict:
    s = con.execute("SELECT id, x, z, heading, y, phase FROM signals ORDER BY id").fetchall()
    c = con.execute("SELECT id, x, z FROM crossings WHERE kind = 'signals' ORDER BY id").fetchall()
    h = con.execute("SELECT id, x, z, heading, tags_json, y FROM furniture WHERE kind = 'signal' AND tags_json IS NOT ? ORDER BY id", (MADE,)).fetchall()
    kinds = [shape(r[4] or "") for r in h]
    # the lanes that turn right have a light of their own at the same place
    places: dict[tuple, dict] = {}
    for i, r in enumerate(s):
        places.setdefault((r[1], r[2], r[3]), {})["turn" if r[5] in "BDFHJLN" else "main"] = i
    spots = list(places)
    S = np.array([(x, z, a or 0) for x, z, a in spots], float).reshape(-1, 3)
    C = np.array([(r[1], r[2]) for r in c], float).reshape(-1, 2)
    H = np.array([(r[1], r[2], r[3] or 0) for r in h], float).reshape(-1, 3)
    con.execute("CREATE TABLE IF NOT EXISTS signal_heads (furniture INTEGER PRIMARY KEY, kind INTEGER, signal INTEGER, crossing INTEGER, symbol REAL)")
    known = dict(con.execute("SELECT furniture, symbol FROM signal_heads"))  # the angle of the table, if the heads were turned before
    H[:, 2] = [known.get(r[0], a) for r, a in zip(h, H[:, 2], strict=True)]
    owner, faces = match(S, C, H, kinds)
    con.execute("DELETE FROM signal_heads")
    rows, shown = [], set()
    for i, r in enumerate(h):
        if kinds[i] is None:
            continue
        signal = crossing = None
        kind, o = kinds[i], owner[i]
        if o >= 0 and kind == WALK:
            crossing = c[o][0]
        elif o >= 0:
            shown.add(o)
            arrow = "Filter" in r[4] or r[4] == "RAG"
            both = places[spots[o]]
            signal = s[both.get("turn" if arrow else "main", next(iter(both.values())))][0]
            if arrow:
                kind = FILTER if "Filter" in r[4] else ARROW
        rows.append((r[0], kind, signal, crossing, H[i, 2]))
    con.executemany("INSERT INTO signal_heads VALUES (?,?,?,?,?)", rows)
    con.executemany("UPDATE furniture SET heading = ? WHERE id = ?", [(round(float(f), 1), r[0]) for f, r in zip(faces, h, strict=True)])
    # an approach without a head gets one, so that every light can be seen, unless another one going the same way stands close by
    con.execute("DELETE FROM furniture WHERE kind = 'signal' AND tags_json = ?", (MADE,))
    good = sorted(shown)
    tree = cKDTree(S[good, :2]) if good else None
    bare = 0
    for o, spot in enumerate(spots):
        if o in shown or (tree and any(np.cos(np.radians(S[good[k], 2] - S[o, 2])) > 0.8 for k in tree.query_ball_point(S[o, :2], 14))):
            continue
        x, z, a = S[o]
        i = places[spot].get("main", next(iter(places[spot].values())))
        r = np.radians(a)
        at = con.execute("INSERT INTO furniture (kind, x, y, z, heading, tags_json, source) VALUES ('signal', ?, ?, ?, ?, ?, 'lta')",
                         (round(x - np.cos(r) * 2.7, 2), s[i][4], round(z - np.sin(r) * 2.7, 2), round((a + 180) % 360, 1), MADE)).lastrowid
        con.execute("INSERT INTO signal_heads VALUES (?, 0, ?, NULL, NULL)", (at, s[i][0]))
        bare += 1
    con.commit()
    cars = np.isin([-1 if k is None else k for k in kinds], (CARS, OVER))
    walk = np.array([k == WALK for k in kinds], bool)
    out = {"heads": len(h), "for cars": int(cars.sum()), "with approach": int((owner[cars] >= 0).sum()), "for people": int(walk.sum()), "with crossing": int((owner[walk] >= 0).sum()), "approaches": len(spots),
           "heads placed for approaches without one": bare}
    say(f"signal heads: {out}")
    return out
