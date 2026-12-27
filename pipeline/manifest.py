"""Every raw file the map needs, where it comes from and which task needs it."""
from __future__ import annotations

from dataclasses import dataclass

GH = "https://raw.githubusercontent.com"
DGS = "https://data.gov.sg/datasets/{}/view"


@dataclass(frozen=True)
class RawFile:
    path: str  # inside data/raw/
    source: str  # id in the licence ledger
    what: str
    kind: str  # osm | geojson | csv | tif | json
    task: str
    page: str
    url: str | None = None  # set only when Claude's workspace can fetch it


FILES: tuple[RawFile, ...] = (
    RawFile("region.osm.pbf", "osm", "Every road, path, track, building and place", "osm", "1.7",
            "https://download.geofabrik.de/asia/malaysia-singapore-brunei.html"),
    RawFile("ura_boundary.geojson", "ura", "Singapore's land outline", "geojson", "1.6",
            DGS.format("d_2cc750190544007400b2cfd5d7f53209")),
    RawFile("dem/N01_E103.tif", "copernicus-dem", "Ground height, west and centre", "tif", "1.19",
            "https://registry.opendata.aws/copernicus-dem/"),
    RawFile("dem/N01_E104.tif", "copernicus-dem", "Ground height, far east", "tif", "1.19",
            "https://registry.opendata.aws/copernicus-dem/"),
    RawFile("hdb_buildings.geojson", "hdb", "HDB block outlines", "geojson", "1.20",
            DGS.format("d_16b157c52ed637edd6ba1232e026258d")),
    RawFile("hdb_property.csv", "hdb", "HDB storeys and year built", "csv", "1.20",
            DGS.format("d_17f5382f26140b1fdae0ba2ef6239d2f")),
    RawFile("ura_buildings.geojson", "ura", "Other building outlines", "geojson", "1.20",
            DGS.format("d_255551acbbce32df735e14d62e067e4f")),
    RawFile("ura_landuse.geojson", "ura", "Land use", "geojson", "1.21",
            DGS.format("d_a8c3546b26712e35021f3a681d0353ae")),
    RawFile("bus/stops.json", "lta-bus", "Bus stops", "json", "1.18",
            "https://github.com/cheeaun/sgbusdata", f"{GH}/cheeaun/sgbusdata/main/data/v1/stops.min.json"),
    RawFile("bus/services.json", "lta-bus", "Bus services and stop order", "json", "1.18",
            "https://github.com/cheeaun/sgbusdata", f"{GH}/cheeaun/sgbusdata/main/data/v1/services.min.json"),
)

# LTA layers are found by name inside whatever ZIP files are in data/raw/lta/.
# layer id -> (pattern on the shapefile path, task)
LTA_LAYERS: dict[str, tuple[str, str]] = {
    "road_section": (r"road\s*section", "1.8"),
    "kerb_line": (r"kerb\s*line", "1.9"),
    "lane_marking": (r"lane\s*marking", "1.9"),
    "arrow_marking": (r"arrow\s*marking", "1.9"),
    "vehicle_bridge": (r"vehicle.*bridge|veh.*fly\s*over", "1.10"),
    "traffic_light": (r"traffic\s*light", "1.11"),
    "road_crossing": (r"road\s*crossing", "1.11"),
    "footpath": (r"foot\s*path", "1.12"),
    "covered_linkway": (r"covered\s*link", "1.12"),
    "overhead_bridge": (r"pedestr\w*.*(bridge|under)", "1.12"),
    "cycling_path": (r"cycling\s*path", "1.12"),
    "train_station": (r"(train|rapid).*station(?!.*exit)", "1.16"),
    "station_exit": (r"station.*exit", "1.16"),
    "bus_stop": (r"bus\s*stop", "1.18"),
    "lamp_post": (r"lamp\s*post", "1.22"),
    "traffic_sign": (r"traffic\s*sign", "1.22"),
    "railing": (r"railing", "1.22"),
    "erp_gantry": (r"gantry", "1.22"),
    "guard_rail": (r"guard\s*rail", "1.22"),
    "bollard": (r"bollard", "1.22"),
    "control_box": (r"control\s*box", "1.22"),
    "convex_mirror": (r"convex", "1.22"),
    "retaining_wall": (r"retaining", "1.19"),
    "road_hump": (r"road\s*hump", "1.13"),
    "word_marking": (r"word\s*marking", "1.13"),
    "street_paint": (r"street\s*paint", "1.13"),
    "speed_strip": (r"speed\s*regulating", "1.13"),
    "taxi_stand": (r"taxi\s*stand", "1.22"),
    "pickup_bay": (r"pickup\s*bay", "1.22"),
}
