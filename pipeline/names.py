"""Compare street names written in different ways. Uses the same short forms as the game's search box."""
from __future__ import annotations

import json
import re
from functools import lru_cache

from .paths import SHARED

_LONG: dict[str, str] = json.loads((SHARED / "short_forms.json").read_text(encoding="utf8"))


@lru_cache(maxsize=65536)
def normalise(text: str) -> str:
    text = re.sub(r"[’`]", "'", text.lower())
    text = re.sub(r"^st\.?\s", "saint ", text)
    return " ".join(_LONG.get(w, w) for w in re.split(r"[^a-z0-9']+", text) if w)
