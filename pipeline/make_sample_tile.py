"""Write shared/sample_tile.bin and sample_marks.json: one real tile of Bishan that tests the game's tile reader."""
import gzip
import json

from . import packs, tilefile
from .paths import SHARED

KEY = "59_73"

if __name__ == "__main__":
    pack = tilefile.pack_of(tuple(map(int, KEY.split("_"))))
    data = tilefile.read_pack(packs.FOLDER / f"{pack[0]}_{pack[1]}.js")[KEY]
    (SHARED / "sample_tile.bin").write_bytes(gzip.compress(data, 9, mtime=0))
    (SHARED / "sample_marks.json").write_text(json.dumps(json.loads(packs.INDEX.read_text())["marks"]))
