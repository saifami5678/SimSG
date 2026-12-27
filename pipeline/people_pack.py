"""Task 3.13: packs the baked Microsoft Rocketbox people (MIT licence) into small files for the game.

First run tools/people/get.py and tools/people/bake.mjs in a work folder. This reads their results from there.
"""
from __future__ import annotations

import base64
import gzip
import io
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image

from . import tilefile
from .paths import ROOT

OUT = ROOT / "people"
W, H = 768, 512
BODY, HEAD, HAIR = (0, 0, 512, 512), (512, 0, 256, 256), (512, 256, 256, 256)
# who may wear or be what: sex, age group, how they dress, ancestry of the original scan is not used
ROLE = {"Female_Adult_02": "f adult casual", "Female_Adult_03": "f young casual", "Female_Adult_05": "f adult smart", "Female_Adult_06": "f adult scarf", "Female_Adult_08": "f young casual", "Female_Adult_11": "f adult smart", "Female_Adult_12": "f teen casual",
        "Female_Adult_17": "f young casual", "Female_Party_02": "f young smart", "Business_Female_01": "f adult office", "Business_Female_03": "f senior office", "Business_Female_04": "f adult office", "Male_Adult_01": "m young casual", "Male_Adult_03": "m senior smart",
        "Male_Adult_08": "m adult smart", "Male_Adult_09": "m young casual", "Male_Adult_10": "m adult sport", "Male_Adult_12": "m young casual", "Male_Adult_14": "m senior smart", "Male_Adult_15": "m adult kurta", "Male_Adult_17": "m young casual",
        "Business_Male_02": "m adult office", "Business_Male_06": "m adult office", "Female_Child_02": "f child casual", "Male_Child_01": "m child casual", "Chef_Female_01": "f adult cook", "Security_Female_01": "f adult staff"}


def run(work: Path) -> None:
    OUT.mkdir(exist_ok=True)
    for f in OUT.glob("*.js"):
        f.unlink()
    clips = json.loads((work / "out" / "clips.json").read_text())
    w = tilefile.Writer()
    w.meta = {"bones": clips["bones"], "clips": [[c["sex"], c["name"], round(c["seconds"], 3), c["frames"]] for c in clips["clips"]], "people": [[n, *ROLE[n].split()] for n in ROLE]}
    w.add("quat", np.concatenate([c["q"] for c in clips["clips"]]), "i2")
    w.add("root", np.rint(np.concatenate([c["y"] for c in clips["clips"]]) * 100), "i4")
    total = write("clips", w, None)
    for name in ROLE:
        d = json.loads((work / "out" / f"{name}.json").read_text())
        atlas = Image.new("RGBA", (W, H), (128, 128, 128, 255))
        uv = np.array(d["u"], float).reshape(-1, 2)
        m = np.array(d["m"])
        drop = np.zeros(len(m), bool)
        for k, mat in enumerate(d["mats"]):
            if "pistol" in mat:
                drop |= m == k
                continue
            box = BODY if "body" in mat else HEAD if "head" in mat else HAIR
            im = Image.open(work / "src" / f"{mat}_color.tga").convert("RGBA").resize(box[2:], Image.LANCZOS)
            atlas.paste(im, box[:2])
            u = np.clip(uv[m == k], 0.002, 0.998)
            uv[m == k] = np.column_stack([(box[0] + u[:, 0] * box[2]) / W, (box[1] + (1 - u[:, 1]) * box[3]) / H])
        near, far = (np.array(d[k]).reshape(-1, 3) for k in ("near", "far"))
        near, far = near[~drop[near].any(1)], far[~drop[far].any(1)]
        w = tilefile.Writer()
        w.meta = {"name": name, "parent": d["parent"], "pos": np.round(d["pos"], 3).tolist(), "quat": np.round(d["quat"], 6).tolist(), "top": np.round(d["top"], 6).tolist()}
        w.add("p", np.array(d["p"]) * 100, "i2")
        w.add("n", np.array(d["n"]) * 127, "i1")
        w.add("uv", uv.ravel() * 65535, "u2")
        w.add("b", d["b"], "u1")
        w.add("w", np.array(d["w"]) * 255, "u1")
        w.add("near", near.ravel(), "u2")
        w.add("far", far.ravel(), "u2")
        buf = io.BytesIO()
        atlas.save(buf, "WEBP", quality=80, method=6)
        total += write(name, w, buf.getvalue())
    print(f"  {len(ROLE)} people, {total / 1e6:.1f} MB")


def write(name: str, w: tilefile.Writer, picture: bytes | None) -> int:
    text = f'sgPeople("{name}","{base64.b64encode(gzip.compress(w.to_bytes(), 9, mtime=0)).decode()}","{base64.b64encode(picture).decode() if picture else ""}");\n'
    (OUT / f"{name}.js").write_text(text, encoding="ascii")
    return len(text)


if __name__ == "__main__":
    run(Path(sys.argv[1]))
