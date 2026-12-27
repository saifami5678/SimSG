"""Write shared/sample_map.bin: a tiny made-up map that tests the viewer's reader."""
import tempfile
from pathlib import Path

from . import db, geom, viewer_pack
from .paths import SHARED

LINES = [
    ("Sample Expressway", "motorway", 0, [(-6000, 0, 100), (7000, 0, 140)]),
    ("Sample Street", "residential", 0, [(0, 0, 0), (100, 0, 0), (100, 0, -50)]),
    (None, "service", 1, [(20, 0, 10), (30, 0, 10)]),
]

if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as d:
        con = db.create(Path(d) / "s.sqlite")
        for name, kind, tunnel, pts in LINES:
            con.execute("INSERT INTO roads (name,class,is_tunnel,length_m,geom3d,source) VALUES (?,?,?,?,?,'osm')",
                        (name, kind, tunnel, geom.length(pts), geom.pack(pts)))
        viewer_pack.pack(con, SHARED / "sample_map.bin", Path(d) / "none", world=False)
        con.close()
