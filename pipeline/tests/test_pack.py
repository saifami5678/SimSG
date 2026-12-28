import gzip
import json
import struct

import numpy as np
import pytest

from pipeline import db, geom, viewer_pack


def add_road(con, name, kind, pts, tunnel=0):
    con.execute("INSERT INTO roads (name,class,is_tunnel,length_m,geom3d,source) VALUES (?,?,?,?,?,'osm')", (name, kind, tunnel, geom.length(pts), geom.pack(pts)))


def read(path):
    raw = gzip.decompress(path.read_bytes())
    assert raw[:4] == b"SGM3"
    n = struct.unpack("<I", raw[4:8])[0]
    head, body = json.loads(raw[8:8 + n]), raw[8 + n:]
    lines = []
    for bx, by, group, start, size, count in head["blocks"]:
        i, end = start, start + size

        def vi():
            nonlocal i
            v = s = 0
            while True:
                b = body[i]
                i += 1
                v |= (b & 127) << s
                s += 7
                if b < 128:
                    return v
        for _ in range(count):
            name, style, flags, k = vi(), body[i], body[i + 1], None
            i += 3
            k = vi()
            d = np.array([vi() for _ in range(3 * k)])
            d = (d >> 1) ^ -(d & 1)
            p = np.cumsum(d.reshape(-1, 3), axis=0) * head["unit"] + (bx * head["block"], by * head["block"], 0)
            lines.append((head["names"][name - 1] if name else None, style, flags, group, np.column_stack([p[:, 0] - 30000, 30000 - p[:, 1]])))
        assert i == end
    return head, lines


def test_what_goes_in_comes_out(tmp_path):
    con = db.create(tmp_path / "m.sqlite")
    add_road(con, "Long Road", "motorway", [(-6000, 0, 100), (7000, 0, 140.3)], tunnel=1)
    add_road(con, None, "service", [(10, 0, 10), (12, 0, 10)])
    add_road(con, "Long Road", "residential", [(7000, 0, 140.3), (7010, 0, 200)])
    head, lines = read(viewer_pack.pack(con, tmp_path / "map.bin", tmp_path / "none", world=False))
    long = [r for r in lines if r[1] == 0]
    assert len(long) >= 3 and all(r[0] == "Long Road" and r[2] == viewer_pack.TUNNEL and r[3] == viewer_pack.FAR for r in long)
    assert sum(np.hypot(*np.diff(r[4], axis=0).T).sum() for r in long) == pytest.approx(np.hypot(13000, 40.3), abs=0.5)
    small = next(r for r in lines if r[1] == 7)
    assert small[0] is None and small[3] == viewer_pack.SMALL and small[4] == pytest.approx(np.array([(10, 10), (12, 10)]), abs=0.11)
    [(name, _, _, across, km)] = head["streets"]
    assert name == "Long Road" and across == 13010 and km == pytest.approx(13.06, abs=0.01)
    assert head["counts"]["roads"] == 3 and head["coast"] == []


def test_street_marker_lies_on_the_street(tmp_path):
    con = db.create(tmp_path / "m.sqlite")
    curve = [(1000 * np.cos(a), 0, 1000 * np.sin(a)) for a in np.linspace(0, np.pi, 41)]
    add_road(con, "Crescent", "residential", curve)
    _, x, z, *_ = viewer_pack.streets(con)[0]
    assert np.hypot(x, z) == pytest.approx(1000, abs=5), "the middle of the box would be in the wrong place"


def test_two_spellings_become_one_street(tmp_path):
    con = db.create(tmp_path / "m.sqlite")
    add_road(con, "Pan-Island Expressway", "motorway", [(0, 0, 0), (900, 0, 0)])
    add_road(con, "Pan Island Expressway", "motorway", [(900, 0, 0), (1000, 0, 0)])
    assert [(s[0], s[4]) for s in viewer_pack.streets(con)] == [("Pan-Island Expressway", 1.0)]
    head, lines = read(viewer_pack.pack(con, tmp_path / "map.bin", tmp_path / "none", world=False))
    assert {r[0] for r in lines} == {"Pan-Island Expressway"}


def test_coast_from_boundary(tmp_path):
    sq = lambda a, b, c, d: [[a, b], [c, b], [c, d], [a, d], [a, b]]  # noqa: E731
    f = tmp_path / "b.geojson"
    f.write_text(json.dumps({"features": [{"geometry": {"type": "Polygon", "coordinates": [sq(103.8, 1.3, 103.82, 1.32)]}},
                                          {"geometry": {"type": "Polygon", "coordinates": [sq(103.82, 1.3, 103.84, 1.32)]}}]}))
    rings = viewer_pack.coast(f)
    assert len(rings) == 1 and len(rings[0]) == 1, "neighbouring areas join into one piece of land"


def test_thinning_keeps_the_hump_of_a_bridge():
    flat = np.column_stack([np.arange(0, 200, 10.0), np.zeros(20), np.zeros(20)])
    hump = flat.copy()
    hump[8:12, 2] = 6
    a, b = viewer_pack.thin([flat, hump], 0.4)
    assert len(a) == 2 and b[:, 2].max() == 6 and len(b) >= 6
