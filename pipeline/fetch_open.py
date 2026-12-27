"""Fetch the raw files that Claude's workspace is allowed to reach. GET_MAP_DATA.bat gets the rest."""
from __future__ import annotations

import json
import urllib.request
from datetime import date

from .manifest import FILES
from .paths import LEDGER, RAW


def mark_downloaded(source: str, day: date | None = None) -> None:
    ledger = json.loads(LEDGER.read_text(encoding="utf8"))
    for e in ledger["sources"]:
        if e["id"] == source:
            e["downloaded"] = (day or date.today()).isoformat()
    LEDGER.write_text(json.dumps(ledger, ensure_ascii=False, indent=2) + "\n", encoding="utf8")


def run() -> list[str]:
    got = []
    for f in FILES:
        path = RAW / f.path
        if f.url and not path.exists():
            path.parent.mkdir(parents=True, exist_ok=True)
            with urllib.request.urlopen(f.url, timeout=60) as r:
                body = r.read()
            part = path.with_suffix(path.suffix + ".part")
            part.write_bytes(body)
            part.replace(path)
            mark_downloaded(f.source)
            got.append(f.path)
    return got
