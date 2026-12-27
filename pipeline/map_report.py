"""reports/map_audit.md: what is on the map, and proof that nothing was lost."""
from __future__ import annotations

import sqlite3
from collections import Counter
from datetime import datetime
from pathlib import Path

from .paths import REPORTS

OPEN = "SELECT COUNT(*) FROM stations WHERE status='open'"


def write(con: sqlite3.Connection, counts, rail_problems: list[str], lta=None, unknown=None, skipped=None, out: Path | None = None, hidden: int = 0, added: int = 0) -> Path:
    one = lambda q: con.execute(q).fetchone()[0] or 0  # noqa: E731
    lost = [c for c in counts if c[1] != c[2]]
    L = ["# Map audit", "", f"Built {datetime.now():%d %B %Y, %H:%M}.", "", "## Totals", "", "| | |", "|---|---:|"]
    L += [f"| Roads | {one('SELECT COUNT(*) FROM roads'):,} |", f"| Road length | {one('SELECT SUM(length_m)/1000 FROM roads'):,.0f} km |",
          f"| Different street names | {one('SELECT COUNT(DISTINCT name) FROM roads'):,} |", f"| Paths | {one('SELECT COUNT(*) FROM paths'):,} |",
          f"| Path length | {one('SELECT SUM(length_m)/1000 FROM paths'):,.0f} km |", f"| Railway track | {one('SELECT SUM(length_m)/1000 FROM rail_tracks'):,.0f} km |",
          f"| Stations open today | {one(OPEN):,} |", f"| Bus stops | {one('SELECT COUNT(*) FROM bus_stops'):,} |"]
    L += ["", "## Every road and path (task 1.7)", "",
          "✅ Every road and path in the source file is on the map." if not lost else "❌ **Some were lost.** The numbers in the table do not match.", "",
          "| Class | In the source file | On the map | Length |", "|---|---:|---:|---:|"]
    km = dict(con.execute("SELECT class, SUM(length_m)/1000 FROM roads GROUP BY class")) | dict(con.execute("SELECT kind, SUM(length_m)/1000 FROM paths GROUP BY kind"))
    L += [f"| {k} | {a:,} | {b:,}{'' if a == b else ' ❌'} | {km.get(k, 0):,.1f} km |" for k, a, b in counts]
    if skipped:
        L += ["", "Left out because they are not usable streets today: " + ", ".join(f"{k} ({v})" for k, v in skipped.most_common()) + "."]
    if unknown:
        L += ["", "**Unusual types, kept as paths. Please look at them:** " + ", ".join(f"{k} ({v})" for k, v in unknown.most_common()) + "."]
    if hidden:
        L += ["", f"{hidden:,} minor roads and paths inside protected places are kept in the data but never shown (task 1.23)."]
    L += ["", "## Every track (task 1.14)", "", "| Line | Track | Kind | Open |", "|---|---:|---|---|"]
    for line, size, kinds, status in con.execute(
            "SELECT COALESCE(line,'other'), SUM(length_m)/1000, GROUP_CONCAT(DISTINCT kind), status FROM rail_tracks GROUP BY 1, status ORDER BY 2 DESC"):
        L.append(f"| {line} | {size:,.1f} km | {kinds.replace(',', ', ')} | {'yes' if status == 'open' else 'not yet'} |")
    L += [""] + (["✅ Every line is unbroken, and station numbers are right."] if not rail_problems else ["**To fix:**", ""] + [f"- {p}" for p in rail_problems])
    L += ["", "## Compared with LTA's official roads (task 1.8)", ""]
    if lta is None:
        L.append("⬜ Waiting for LTA's Road Section Line layer.")
    else:
        L += [f"{'✅' if lta.percent >= 99 else '❌'} **{lta.percent:.2f}%** of {lta.total_m / 1000:,.0f} km is accounted for. The target is 99%.", "",
              "| LTA road length that is... | km | Share |", "|---|---:|---:|"]
        L += [f"| {k} | {m / 1000:,.1f} | {100 * m / lta.total_m:.2f}% |" for k, m in lta.metres.items()]
        L += ["", f"Official road names: {lta.names_total:,}. Not found by name in OpenStreetMap: {len(lta.names_missing):,}.", "",
              f"{added:,} stretches of road that only LTA has were added to the map and joined to the streets around them. "
              "Every stretch, with what was done and why, is in `roads_missing.csv`."]
        why = Counter()
        for _, size, result, reason, _ in lta.settled:
            if result == "gone":
                why[reason] += size / 1000
        L += [""] + [f"- {km:,.1f} km left out: {k}." for k, km in why.most_common()]
        if lta.names_missing:
            L += ["", "Names to check: " + ", ".join(lta.names_missing[:60]) + (" and more." if len(lta.names_missing) > 60 else ".")]
    out = out or REPORTS / "map_audit.md"
    out.parent.mkdir(exist_ok=True)
    out.write_text("\n".join(L) + "\n", encoding="utf8")
    return out


def add_totals(con: sqlite3.Connection, trees: int, out: Path | None = None) -> None:
    """Add what the later steps made (lanes, junctions, buildings, trees...) to the totals at the top of the report."""
    out = out or REPORTS / "map_audit.md"
    if not out.exists():
        return
    one = lambda sql: con.execute(sql).fetchone()[0]
    rows = [("Lanes", one("SELECT COUNT(*) FROM lanes")), ("Junctions", one("SELECT COUNT(DISTINCT junction) FROM road_nodes WHERE junction IS NOT NULL")),
            ("Traffic signals", one("SELECT COUNT(*) FROM signals")), ("Crossings for people", one("SELECT COUNT(*) FROM crossings")),
            ("Station exits", one("SELECT COUNT(*) FROM station_exits")), ("Platforms", one("SELECT COUNT(*) FROM platforms")),
            ("Bus services, each direction", one("SELECT COUNT(*) FROM bus_paths")), ("Buildings", one("SELECT COUNT(*) FROM buildings")),
            ("Street furniture", one("SELECT COUNT(*) FROM furniture")), ("Trees", trees)]
    names = tuple(f"| {n} |" for n, _ in rows)
    keep = [x for x in out.read_text(encoding="utf-8").split("\n") if not x.startswith(names)]
    at = next(i for i, x in enumerate(keep) if x.startswith("| Bus stops |")) + 1
    out.write_text("\n".join(keep[:at] + [f"| {n} | {v:,} |" for n, v in rows] + keep[at:]), encoding="utf-8", newline="\n")
