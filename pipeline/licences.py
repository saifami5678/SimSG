"""The licence ledger. Nothing gets into the map unless it is listed here."""
from __future__ import annotations

import html
import json
from pathlib import Path
from typing import Iterable

from .paths import GAME_PUBLIC, LEDGER

REQUIRED = ("id", "name", "url", "licence", "credit", "use", "downloaded")
USES = ("ship", "check-only")


class LicenceError(RuntimeError):
    pass


def load(path: Path = LEDGER) -> dict[str, dict]:
    entries = json.loads(path.read_text(encoding="utf8"))["sources"]
    seen: dict[str, dict] = {}
    for e in entries:
        missing = [k for k in REQUIRED if k not in e]
        if missing:
            raise LicenceError(f"Ledger entry {e.get('id', '?')} is missing: {', '.join(missing)}")
        if e["use"] not in USES:
            raise LicenceError(f"Ledger entry {e['id']} has an unknown use: {e['use']}")
        if e["id"] in seen:
            raise LicenceError(f"Ledger entry {e['id']} is listed twice")
        seen[e["id"]] = e
    return seen


def require(sources: Iterable[str], ledger: dict[str, dict] | None = None) -> None:
    """Stop the build if a source is unlisted, or may only be used for checking."""
    ledger = load() if ledger is None else ledger
    for s in sorted(set(sources)):
        if s not in ledger:
            raise LicenceError(f"BUILD STOPPED: source '{s}' is not in data/LICENCES.json. Add its licence first.")
        if ledger[s]["use"] != "ship":
            raise LicenceError(f"BUILD STOPPED: source '{s}' may only be used to check our work, not put in the map.")


def credits_html(ledger: dict[str, dict]) -> str:
    rows = []
    for e in ledger.values():
        if e["use"] != "ship":
            continue
        name, url = html.escape(e["name"]), html.escape(e["url"], quote=True)
        rows.append(f'<li><a href="{url}">{name}</a><p>{html.escape(e["credit"])}</p><small>{html.escape(e["licence"])}</small></li>')
    return (
        '<!doctype html><html lang="en"><meta charset="utf-8">'
        '<meta name="viewport" content="width=device-width,initial-scale=1"><title>Map data credits</title>'
        "<style>body{font:16px/1.55 system-ui,sans-serif;max-width:44rem;margin:3rem auto;padding:0 1.25rem;color:#17313a;background:#f4f7f5}"
        "li{margin:0 0 1.25rem}p{margin:.2rem 0}small{color:#4a626a}a{color:#0b5c74}</style>"
        "<h1>Map data credits</h1><p>SG Sim Mako is an independent project. It is not endorsed by any agency or organisation below.</p><ul>"
        + "".join(rows)
        + "</ul></html>"
    )


def write_credits() -> Path:
    GAME_PUBLIC.mkdir(parents=True, exist_ok=True)
    out = GAME_PUBLIC / "credits.html"
    out.write_text(credits_html(load()), encoding="utf8")
    return out
