"""Write shared/geo_points.json, so Python and TypeScript are tested against the same answers."""
import json
import random

from pyproj import Transformer

from .paths import SHARED

if __name__ == "__main__":
    t = Transformer.from_crs(4326, 3414, always_xy=True)
    rng = random.Random(3414)
    pts = [("Bishan Int", 103.84988, 1.35046), ("Orchard Stn/Lucky Plaza", 103.83417, 1.30384), ("SVY21 origin", 103 + 50 / 60, 1 + 22 / 60)]
    pts += [(f"random {i}", round(rng.uniform(103.59, 104.10), 6), round(rng.uniform(1.15, 1.48), 6)) for i in range(60)]
    rows = []
    for name, lon, lat in pts:
        e, n = t.transform(lon, lat)
        rows.append({"name": name, "lon": lon, "lat": lat, "x": round(e - 30000, 4), "z": round(-(n - 30000), 4)})
    SHARED.mkdir(exist_ok=True)
    (SHARED / "geo_points.json").write_text(json.dumps(rows, indent=1) + "\n")
