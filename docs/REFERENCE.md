# Reference: data, numbers and contracts

✔ = checked against the linked source on 26 December 2026. 🔎 = look it up before you code it.

---

## 1. Approved data sources

### Download these (task 1.3)

| Save as (in `data/raw/`) | What it gives | Size | From | Licence |
|---|---|---|---|---|
| `region.osm.pbf` | Every road, path, track, building, park and shop point | 244 MB ✔ | [Geofabrik: Malaysia, Singapore and Brunei](https://download.geofabrik.de/asia/malaysia-singapore-brunei.html). The pipeline keeps only Singapore | ODbL. Credit "© OpenStreetMap contributors" |
| `lta/*.zip` | The official LTA layers listed below | 100 MB as one ZIP ✔ | [LTA DataMall](https://datamall.lta.gov.sg/content/datamall/en/static-data.html), "Download All Static Datasets". Newer single layers can be added and win over older ones | Singapore Open Data Licence ✔ |
| `bus/stops.json`, `bus/services.json` | Bus stops, services and stop order | 0.6 MB ✔ | LTA data through [sgbusdata](https://github.com/cheeaun/sgbusdata). Its route shapes are **not** used | Same |
| `lta/gtfs_train.zip` | **The published train timetable** (needed in Part 2) | small | LTA DataMall API (free key) | Same |
| `hdb_property.csv` | Storeys and year built for each HDB block | 1 MB ✔ | [data.gov.sg](https://data.gov.sg/datasets/d_17f5382f26140b1fdae0ba2ef6239d2f/view), "HDB Property Information" | Open Data Licence |
| `hdb_buildings.geojson` | HDB building outlines | 58 MB ✔ | [data.gov.sg](https://data.gov.sg/datasets/d_16b157c52ed637edd6ba1232e026258d/view), "HDB Existing Building" | Open Data Licence |
| `ura_landuse.geojson`, `ura_buildings.geojson`, `ura_boundary.geojson` | Land use, other building outlines, and Singapore's land outline | 190 MB, 60 MB, 2 MB ✔ | data.gov.sg, URA Master Plan 2025: [land use](https://data.gov.sg/datasets/d_a8c3546b26712e35021f3a681d0353ae/view), [buildings](https://data.gov.sg/datasets/d_255551acbbce32df735e14d62e067e4f/view), [boundary](https://data.gov.sg/datasets/d_2cc750190544007400b2cfd5d7f53209/view) | Open Data Licence |
| `ura_height.geojson` | Building height limits | 🔎 | data.gov.sg, URA Master Plan 2025 (needed in task 1.20) | Open Data Licence |
| `dem/*.tif` | Ground height, 30 m grid | 32 MB and 12 MB ✔ | [Copernicus DEM GLO-30](https://registry.opendata.aws/copernicus-dem/) | Free to use, change and share with its credit notice ✔ |

Two small lists are part of the project itself: `data/tall_buildings.csv` (heights and floors of the tallest buildings, from Wikipedia) and `data/hills.csv` (summits that OpenStreetMap does not have). Add a line to either and build again to correct a height.

### LTA layers to download ✔
All are SHP files covering the whole island. Most were updated in September 2026.

| Layer | Size | Layer | Size |
|---|---|---|---|
| **Road Section Line** | 3 MB | **Train Station** | 255 kB |
| **Lane Marking** | 39 MB | **Train Station Exit Point** | 26 kB |
| **Kerbline** | 36 MB | **Bus Stop Location** | 241 kB |
| Arrow Marking | 3.7 MB | Taxi Stand | 29 kB |
| Word Marking | 1.1 MB | Lamp Post | 4.1 MB |
| Footpath | 7.8 MB | Traffic Light | 1.5 MB |
| Cycling Path | 1.2 MB | Traffic Sign | 6.7 MB |
| Road Crossing | 431 kB | Railing | 2.5 MB |
| Covered Linkway | 1 MB | Guard Rail | 1 MB |
| Pedestrian Overhead Bridge/Underpass | 500 kB | Bollard | 1 MB |
| **Vehicular Bridge/Flyover/Underpass** | 3.6 MB | Road Hump | 177 kB |
| ERP Gantry | 73 kB | Retaining Wall | 182 kB |
| School Zone | 51 kB | Silver Zone | 82 kB |

LTA has **no speed limit layer** ✔. Use the OSM `maxspeed` tag, then default values 🔎.

### Optional helpers

| Source | Use | Note |
|---|---|---|
| [NUS hdb3d-data](https://github.com/ualsg/hdb3d-data) | Compare your HDB heights with its 12,119 buildings ✔ | From 2019. Credit NUS Urban Analytics Lab, HDB, OSM and OneMap |
| [Microsoft Rocketbox](https://github.com/microsoft/Microsoft-Rocketbox) | 115 rigged people ✔ | MIT licence ✔ |
| [MetaHuman](https://www.metahuman.com/license) | Very realistic people | Usable in any engine, and free under US$1 million revenue ✔. Heavy, so best for Track B |
| Poly Haven, ambientCG | Materials, skies, props | CC0. Record each file in the licence ledger |

### Do not use

| Source | Why |
|---|---|
| Google Maps, Street View, Google 3D Tiles | Terms forbid bulk download, storage and extraction ✔ ([policy](https://developers.google.com/maps/documentation/tile/policies)) |
| OneMap 3D | Viewable, but the model cannot be downloaded ✔. The general terms also restrict copying and combining data ✔. Looking at it to check your work is fine |
| Real logos, bus and train liveries, phone brands, bank names | Trademarks belong to their owners |
| Photos of protected places | Unauthorised photography of them is an offence ✔ ([MHA](https://mha.gov.sg/what-we-do/managing-security-threats/protecting-infrastructure)) |

**If you publish the game:** show the OpenStreetMap credit on the opening screen, and offer the OSM-based map database under the ODbL to anyone who asks ([OSM licence FAQ](https://osmfoundation.org/wiki/Licence_and_Legal_FAQ)). This is a summary, not legal advice.

---

## 2. Checked numbers

### Roads and buses
| Fact | Value |
|---|---|
| LTA road network | more than 9,500 lane-km ✔ |
| Public road length, 2017 | expressway 164 km, arterial 576 km, collector 704 km, local 2,056 km ✔ (about 3,500 km) |
| Bus data snapshot | **5,210 stops, 605 services, 802 route directions** ✔ |

### MRT, including the 3 stations opening on 26 December 2026
| Line | Stations | Cars per train |
|---|---|---|
| North–South | 27 | 6 |
| East–West | 35 | 6 |
| North East | 17 | 6 |
| Circle (a full loop since 12 July 2026) | 33 | 3 |
| Downtown (now ends at Sungei Bedok) | 37 | 3 |
| Thomson–East Coast (now ends at Sungei Bedok) | 29 | 4 |
| **Different MRT stations in total** | **149** ✔ | |
| LRT-only stations (Bukit Panjang, Sengkang, Punggol) | 38 ✔ | 1 or 2 |
| **All stations** | **187** ✔ | |

The 149 is 146 stations in July 2026, plus Bedok South, Xilin and Sungei Bedok. The RailRouter SG station list gives the same line counts and totals.

- Gauge 1,435 mm. Service speed 80 to 90 km/h ✔
- Runs from about 5:30am to midnight. Trains come every 1 to 3 minutes at peak and 5 to 7 minutes off-peak ✔
- **Not open, so leave out for now:** Jurong Region Line (first stage mid-2028) and Cross Island Line (2030) ✔. The RTS Link is now expected in February 2027 ✔

Sources: [Wikipedia MRT](https://en.wikipedia.org/wiki/Mass_Rapid_Transit_(Singapore)), [LTA on Circle Line 6](https://www.lta.gov.sg/content/ltagov/en/newsroom/2026/5/news-releases/circle-line-stage-6-to-open-for-public-preview-on-4-july-2026.html), [the December openings](https://littlebigreddot.com/tel5-dtl3e-open-26-december-2026-bedok-south-sungei-bedok-xilin/), [LTA roads](https://www.lta.gov.sg/content/ltagov/en/who_we_are/our_work/road.html), [bus data](https://github.com/cheeaun/sgbusdata)

---

## 3. Bus and train fares from 26 December 2026 ✔

Source: [Public Transport Council, Annex B](https://isomer-user-content.by.gov.sg/284/d0552669-6654-49c8-b06a-5fbd8b3c0c8a/Download%20PTC%20FRE%20Annex%20A%20&%20B%20[PDF,%20395%20KB].pdf)

**Adult card, trunk bus and train, in cents.** There are 39 bands. The first is "up to 3.2 km", then each band adds 1 km, and the last is "over 40.2 km".

```
140,151,162,172,181,188,195,199,203,207,211,215,220,224,228,233,237,240,243,246,
249,251,253,255,256,257,258,259,260,261,262,263,264,265,266,267,268,269,270
```

Band number = `clamp(ceil((round(km × 10) − 32) / 10), 0, 38)`

| Trip | Fare | Trip | Fare |
|---|---|---|---|
| 3.2 km | 140 | 10.0 km | 199 |
| 3.3 km | 151 | 20.0 km | 240 |
| 4.2 km | 151 | 40.3 km | 270 |

| Other fares | Cents |
|---|---|
| Train, tapping in before 7:45am on a weekday | 50 less (90 to 220) |
| Feeder bus, adult card / cash | 140 / 230, flat |
| Express bus, adult card | 240 to 370 |
| Trunk bus, adult cash | 230 to 340 |
| Student card, bus and normal-hours train | 57 to 83 |
| Senior card, bus and normal-hours train | 74 to 112 |
| Adult monthly pass | 12200 |

🔎 Copy the middle bands for student, senior, cash and express from Annex B. Look up the transfer rules (time allowed, number of transfers).

---

## 4. Everyday prices and pay

| Item | Amount | Source |
|---|---|---|
| Chicken rice at a hawker centre | $4.25 | SingStat, October 2026, [as reported here](https://tripcabinet.com/blog/singapore-food-prices-in-rupees) ✔ |
| Kopi | $1.45 | same ✔ |
| Plain prata | $1.30 | same ✔ |
| 10 eggs / 1 litre of milk / 5 kg of rice | $3.25 / $3.70 / $14.29 | SingStat, August 2026, [as reported here](https://themoneybees.co/calculators/grocery-prices) ✔ |
| Median full-time monthly pay, 2026 | $6,021 with employer CPF, $5,250 without | Ministry of Manpower, [as reported here](https://dollarsandsense.sg/whats-median-salary-singapore-every-age-gender-education-race/) ✔ |

🔎 Still to look up: CPF rates and wage ceiling, GST, income tax, HDB and room rents, utility bills, phone plans, taxi and ride-hail fares, petrol, car and COE prices, ERP rates.

---

## 5. Contracts between the parts

**These names do not change once Part 1 starts.** Every task relies on them.

### Space
- Map system: **SVY21 (EPSG:3414)**, in metres.
- World origin: Easting 30000, Northing 30000, which is near Raffles Place.
- `x = E − 30000` (east), `y = height above sea level`, `z = −(N − 30000)` (south).
- **Tile** = 500 m square, named `floor(E/500)_floor(N/500)`.
- **Block** = 5 km square = 10 × 10 tiles, saved as one pack `map_tiles/{bx}_{by}.js`. A pack is a small script that hands over its tiles, so the map also opens with a double click, without a web server.
- **Tile file:** described at the top of `pipeline/tilefile.py`. Python writes it, `game/src/tilefile.ts` reads it. It stores outlines with heights, not finished triangles.

| Test point | Longitude, latitude | World x, z | Tile |
|---|---|---|---|
| Stop 53009, Bishan Int | 103.84988, 1.35046 | −156.9, −6952.5 | `59_73` |
| Stop 09048, Orchard Stn/Lucky Plaza | 103.83417, 1.30384 | −1905.2, −1797.5 | `56_63` |

**Pilot square:** tiles x 58 to 61, y 73 to 76 (16 tiles). It contains Bishan station and interchange, the CTE and Bishan–Ang Mo Kio Park.

### Database: `data/work/network.sqlite`
| Table | Main columns |
|---|---|
| `roads` | id, osm_id, name, class, status (open, future, unconfirmed), hidden, lanes_fwd, lanes_back, speed_kmh, oneway, layer, is_bridge, is_tunnel, geom3d (as downloaded), **shape (with the real heights)** |
| `road_nodes` | position, kind (signals, junction, join), junction number |
| `lanes` | road_id, edge, idx (0 = next to the left kerb), forward, kind (drive, bus), width_m, turns (L S R U), geom3d |
| `lane_links`, `turn_bans` | legal movements between lanes, and rules that run through a connecting road |
| `signals`, `crossings` | position, controlled lanes, phase letter, junction number; crossing kind |
| `paths` | id, name, status, hidden, kind (footway, cycleway, steps, track, pedestrian), covered, layer, shape |
| `rail_tracks` | id, line, direction, kind (main, siding, depot, crossover), structure (tunnel, surface, viaduct), shape |
| `stations`, `station_exits`, `platforms`, `station_parts` | code, name in 4 languages, layout; exits with `placed` (mapped or estimated); platform edges; halls, gates, stairs, lifts |
| `bus_stops`, `bus_services`, `bus_patterns`, `bus_paths` | code, name, kerb lane; ordered stops; the driven road for each direction |
| `buildings` | name, block_no, street, style, height_m, storeys, height_source, geom, base_m, low_m, roof, year, door |
| `furniture`, `furniture_lines` | kind, position, heading, text; railings, gantries, fences, humps |
| `water`, `sources` | shapes; credit lines |

Bigger things are files beside it in `data/work/`: `ground.npz` and `fit.npz` (land heights every 10 m, before and after fitting to the roads), `cover.npz` (what the ground is made of, every 5 m), `trees.npz`, and `walk.npz` (the walking network: places, links, lengths, stairs and shelter).

Every row has a `source` column that matches an entry in `data/LICENCES.json`. Estimated things say so in `height_source`, `placed` or `tags_json`.

### Game code
```ts
type Cents = number                                  // whole numbers only
type WorldPos = { x: number; y: number; z: number }  // metres
type TileKey = string                                // "59_73"

interface SimClock     { now(): number; rate: number }   // seconds since 2026-12-26 00:00, Singapore time
interface TileStreamer { ready(p: WorldPos, radiusM: number): boolean; focus(p: WorldPos, velocity: WorldPos): void }
interface Rideable     { id: string; kind: 'train'|'bus'|'car'|'bike'; board(playerId: string, seat?: string): boolean; alight(playerId: string): WorldPos | null }
interface TransitFeed  { arrivals(stopId: string, limit: number): { serviceId: string; vehicleId: string; etaS: number; load: 'seats'|'standing'|'full' }[] }
interface Planner      { plan(from: WorldPos, to: WorldPos, departAt: number): Itinerary[] }
interface FareEngine   { fare(km: number, card: 'adult'|'student'|'senior', mode: 'train'|'trunk'|'feeder'|'express', tapInAt: number): Cents }
interface Ledger       { post(e: { at: number; from: string; to: string; amount: Cents; memo: string; category: string }): void; balance(account: string): Cents }
```

---

## 6. Budgets (design choices)

| Budget | This computer | A gaming PC |
|---|---|---|
| Frame rate | 30 fps at 1280 × 720 | 60 fps at 1440p |
| Triangles on screen | 1.2 million | 6 million |
| Draw calls | 500 | 2,500 |
| Memory for loaded map | 900 MB | 3 GB |
| People: close / middle / far | 12 / 60 / 200 | 40 / 200 / 1,000 |
| Moving vehicles near you | 60 | 250 |

**Map packs:** the pilot must stay under 12 MB, so that the whole island fits in 1.2 GB.

**Disk, while only about 6 GB is free:** raw data 750 MB, work data 600 MB, map packs 1.2 GB, art and sound 800 MB, code and packages 500 MB. **Total under 3.9 GB.** After task 1.7, the 244 MB OpenStreetMap file can be replaced by a small Singapore-only copy.

**Claude's workspace on this computer:** 2 processor cores, about 3 GB of memory, Python 3.10 and Node 22 ✔. The map must therefore be processed **one block at a time**, using under 1.5 GB of memory.

---

## 7. Tool versions

These install correctly on this computer ✔: `osmium 4.4.0`, `shapely 2.1.2`, `pyproj 3.7.1`, `numpy 2.2.6`, `pyogrio 0.13.0`, `pyshp 3.2.0`, `mapbox-earcut 2.1.0`, `trimesh 5.2.6`, `networkx 3.4.2`, `pytest 9.2.0`.

Current npm versions ✔: `three 0.188.0`, `vite 8.4.6`, `typescript 7.1.2`, `vitest 5.1.2`, `@playwright/test 1.66.1`, `@dimforge/rapier3d-compat 0.21.0`, `recast-navigation 0.44.0`, `@gltf-transform/cli 4.5.1`, `meshoptimizer 1.3.0`, `flatbush 4.10.0`.

Pin these exact versions. Upgrade only between parts.

---

## 8. Other sources used in the plan

- Unreal Engine: [Epic's hardware page](https://dev.epicgames.com/documentation/unreal-engine/hardware-and-software-specifications-for-unreal-engine?lang=en-US), [install size](https://www.techspot.com/downloads/3052-someobject-desktop.html)
- Banknotes: [MAS rules on using images of Singapore currency](https://www.mas.gov.sg/currency/Using-Images-of-Singapore-Currency)
- LTA data licence: [DataMall API terms](https://datamall.lta.gov.sg/content/datamall/en/api-terms-of-service.html)
- OneMap: [terms of use](https://www.onemap.gov.sg/legal/termsofuse.html), and the [NUS guide to open urban data](https://ual.sg/project/open-urban-data-singapore/)
- Station and track cross-check: [RailRouter SG](https://github.com/cheeaun/railrouter-sg)
