"""Where things live. Everything is relative to the project folder."""
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "data" / "raw"
WORK = ROOT / "data" / "work"
OUT = ROOT / "data" / "out"
LEDGER = ROOT / "data" / "LICENCES.json"
OVERRIDES = ROOT / "data" / "overrides.json"
REPORTS = ROOT / "reports"
SHARED = ROOT / "shared"
GAME_PUBLIC = ROOT / "game" / "public"
GAME_DATA = ROOT / "game" / "data"  # generated: built into the viewer
DB = WORK / "network.sqlite"
