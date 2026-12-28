# Part 1: The Map

**Result:** all of Singapore in 3D, with every street, road and railway track in the right place, and a viewer where you can fly around and search for any street.

**For Claude:** read `00_START_HERE.md` section 3 and `REFERENCE.md` sections 1, 5 and 6 first. Do the tasks in order. For each one, write the check first, then the code, then run the check. Tick the box only when every "Done when" line is true. Build on the **Bishan pilot tiles** until task 1.24.

---

## A. Set up

### [x] 1.1 Check the computer and make room
1. Find the graphics chip and memory. *(Done: see `reports/computer.md`.)*
2. Free up **at least 20 GB**. Old downloads and unused games are the usual places.
3. Move the project out of OneDrive, for example to `C:\Dev\SG sim Mako`, and connect that folder instead. OneDrive tries to sync thousands of small files, which slows the build and can lock files.
4. When Claude asks for permission to delete files in this folder, please allow it. Git and npm cannot work without it.
5. If you prefer to stay in OneDrive, keep the disk budget in `REFERENCE.md` section 6.

**Done when:** `reports/computer.md` lists the graphics chip, memory, free space and chosen folder.

### [x] 1.2 Create the project
1. Make the folders shown in `00_START_HERE.md` section 7.
2. Set up `pipeline/` (Python, `requirements.txt`) and `game/` (Vite, TypeScript in strict mode) with the versions in `REFERENCE.md` section 7.
3. Start a git repository. Ignore `data/`, `node_modules/` and `.env`.
4. Add one command for each job: `python -m pipeline <step> --area pilot|island`, `npm run dev`, `npm test`.

**Done when:** an empty test passes in both Python and TypeScript, and `npm run dev` opens a blank 3D scene.

### [x] 1.3 Download the raw data
1. **Double-click `GET_MAP_DATA.bat`** in this folder. It fetches 8 files from the official sites (about 600 MB), then opens the LTA page for one last click (100 MB).
2. Run `tools/build_map.sh`. It checks every file (`reports/raw_data.md`), builds the map, tests it, and saves a new `OPEN_MAP.html`.
3. Later, before task 2.12, sign up for a free LTA DataMall key for the train timetable. **Put the key in `.env` yourself. Do not paste it into the chat.**

**Done when:** `reports/raw_data.md` shows every file present, readable and dated, with no zero counts.

### [x] 1.4 Keep a licence ledger
1. Create `data/LICENCES.json` with one entry per source: name, link, licence, credit text, download date.
2. Make the build **stop** if any row or asset names a source that is not in the ledger.
3. Generate `game/public/credits.html` from the ledger.

**Done when:** adding a fake unlisted source makes the build fail with a clear message.

---

## B. Coordinates and tiles

### [x] 1.5 Turn map positions into game positions
1. Write `to_world(lon, lat) -> (x, z)` and `to_lonlat(x, z)` in `pipeline/geo.py`, and the same pair in `game/src/geo.ts`.
2. Use SVY21 and the origin in `REFERENCE.md` section 5.

**Done when:** both test points in `REFERENCE.md` section 5 match within 0.1 m in both languages, and a round trip returns within 0.01 m.

### [x] 1.6 Cut Singapore into tiles
1. Write `tiles_for(area)` for `pilot` and `island`.
2. The island area is Singapore's land boundary plus a 1 km edge. Include Sentosa, Jurong Island, Pulau Ubin and the other main islands.
3. Assign each feature to every tile it touches. Cut long lines at tile edges but keep the same id, so roads join perfectly.

**Done when:** the pilot has exactly 16 tiles, every bus stop in Singapore falls inside an island tile (a few services end in Johor Bahru), and no road has a gap at a tile edge.

---

## C. Every street and road

### [x] 1.7 Extract every road and path
*(Done: see `reports/map_audit.md`.)*

1. Read `region.osm.pbf` as a stream, so memory stays low. Keep only what is inside Singapore's boundary.
2. **Roads:** `motorway, trunk, primary, secondary, tertiary` and their `_link` ramps, `unclassified, residential, living_street, service`.
3. **Paths:** `pedestrian, footway, cycleway, path, steps, track`.
4. Keep the name (all languages), lanes, width, one-way, speed limit, surface, bridge, tunnel, layer and access rules.
5. Never drop a road for being short or unnamed. Give it `name = null`.

**Done when:** the number of roads and paths in `network.sqlite` equals the number inside the boundary in the source file, class by class.

### [x] 1.8 Prove that no street is missing
*(Done: 99.04% of 2,890 km. 349 roads that only LTA has were added and joined to the streets around them. The other 27.6 km is listed in `reports/roads_missing.csv`, each with its reason: a building or a construction site stands there today, or it lies inside a protected place.)*


1. Compare against LTA's official **Road Section Line** layer.
2. For each LTA segment, look for a road within 15 m running in the same direction.
3. Match names after expanding short forms: Jln = Jalan, Lor = Lorong, Bt = Bukit, Ave = Avenue, and so on.
4. Add real roads that OSM lacks, with `source = "lta"`.

**Done when:** at least **99% of LTA road length** is matched, and `reports/roads_missing.csv` lists every remaining segment with a reason. As a sanity check, main and local road length should not be far below 3,500 km.

### [x] 1.9 Build the lanes
*(Done: 382,710 lanes. Lane numbers come from OpenStreetMap, then from LTA's painted lines, then from the width between the kerbs. Every painted line and arrow is at LTA's own position.)*

1. Work out the lane count from OSM tags. If they are missing, count the LTA lane lines between the kerbs.
2. Take the true road width from the LTA kerblines.
3. Create one centre line per lane, driving on the **left**.
4. Mark bus lanes, turn-only lanes (from arrow markings), yellow boxes, and zigzag and double-yellow lines.

**Done when:** in the pilot, every lane is between 2.5 m and 4.5 m wide, stays inside its kerbs, and has a legal way out unless it is a dead end.

### [x] 1.10 Solve the heights: flyovers, bridges, tunnels
*(Done for the pilot. On the whole island, the few crossings and slopes that the map data makes impossible are listed in `reports/heights_to_check.csv`. All roads, tracks and paths are solved together in `pipeline/heights.py`.)*

1. Start each road at ground level (task 1.19 improves the ground later).
2. Use the OSM `layer` tag and LTA's Vehicular Bridge/Flyover/Underpass layer to decide what passes over what.
3. Raise or lower roads so crossings have at least **5.4 m** of clearance (design value), with slopes of 6% or less on expressways, 10% or less on streets, and 16% or less on service roads and car park ramps.
4. Build the road tunnels properly: KPE, MCE, the CTE tunnels and the Fort Canning Tunnel.

**Done when:** no two crossing roads are closer than 4.5 m vertically, no slope breaks the limit, and a test drive through MCE and KPE never leaves the tunnel.

### [x] 1.11 Junctions, traffic lights and crossings
*(Done: `pipeline/junctions.py`. Signals are grouped into phases. Real signal timings come in Part 2.)*

1. Merge the many small nodes at each junction into one junction.
2. Create `lane_links` for every legal movement, following turn restrictions.
3. Attach LTA traffic lights to the lanes they control and group them into phases.
4. Add zebra crossings, signal crossings, roundabouts and U-turn points.

**Done when:** in the pilot, a route exists between any two public roads, no link breaks a one-way rule, and every signal controls at least one lane.

### [x] 1.12 Footpaths and everything for walking
*(Done: `pipeline/walk.py`. LTA footpaths that OpenStreetMap lacks were added, and each building has a front door.)*

1. Combine the OSM paths with the LTA layers for footpaths, cycling paths, covered linkways, overhead bridges and underpasses.
2. Join them into one walking network with road crossings, station exits, bus stops and building entrances.
3. Mark stairs, ramps, lifts and shelter from rain, so wheelchair and rainy-day routes work later.

**Done when:** you can route on foot from any pilot bus stop to Bishan station, and from any station exit to its nearest bus stop.

### [x] 1.13 Build the 3D roads
*(Done, with one change: a tile stores outlines and heights, and the game makes the triangles when it loads a tile. That is about ten times smaller than ready-made models. The four levels are full detail, simple shapes, the island model with box buildings, and flat ribbons.)*

1. Generate road surface, kerbs, gutters, medians, footpaths, lane paint, arrows, "SLOW" and "BUS LANE" text, and road humps.
2. Generate flyover decks, piers, parapets and tunnel walls.
3. Blend junction surfaces so there are no overlapping, flickering faces.
4. Make 4 detail levels: full (under 150 m), medium (under 500 m), simple (under 2 km), flat ribbon (beyond).

**Done when:** pilot screenshots from 6 fixed cameras show no holes, floating roads or flicker, and the pilot roads use under 400,000 triangles at full detail.

---

## D. Every railway track

### [x] 1.14 Extract every track
*(Done: 149 MRT and 38 LRT stations, and all 6 MRT lines unbroken.)*

1. Take all OSM railway types: `subway, light_rail, rail, monorail`, plus the Changi Airport people mover and the Sentosa cable car.
2. Include **sidings, depots and crossovers**, not only the passenger lines.
3. Label each track with line, direction, and whether it is tunnel, surface or viaduct.
4. Store lines that are not open with `status = "future"`. Facts newer than the map file go in `data/overrides.json`, each with its source.

**Done when:** for each of the 6 MRT lines you can trace an unbroken track from end to end in both directions (including the Changi Airport branch), the Circle Line closes into a loop, and the station counts match `REFERENCE.md` section 2 exactly.

### [x] 1.15 Solve the track heights
*(Done together with 1.10. No MRT track is steeper than 4%, and the two tracks of a line are level with each other along every platform.)*

1. Set viaduct height from the roads crossed, and tunnel depth from station levels and the lines crossed.
2. Keep slopes at 4% or less (design value), and level within platforms.
3. Smooth the curves so trains do not jerk.

**Done when:** no track cuts through a road, building basement or another track, and Bishan shows the North–South Line and Circle Line at clearly different levels.

### [x] 1.16 Stations
*(Done: `pipeline/stations.py`. LTA's Train Station Exit Point layer is not in the big ZIP, so exits come from OpenStreetMap, with their real letters. Where none is mapped, exits are placed by rule and marked `estimated`. Halls, gates, stairs and lifts are also placed by rule, because no open map shows the inside of a station.)*

1. Build all 187 stations (149 MRT and 38 LRT-only) as data: levels, platforms, gates, lifts, escalators, exits.
2. Place exits from LTA's Train Station Exit Point layer, with their real letters or numbers.
3. Store names in English, Chinese, Malay and Tamil.
4. Create 5 station layouts (elevated side platform, elevated island platform, underground island, underground stacked, interchange), and assign one to each station.

**Done when:** every station has at least one platform per line and direction, and at least one walkable route from each exit to each platform.

### [x] 1.17 Build the 3D tracks and stations
*(Done: tracks, viaducts, tunnels, platforms with screen doors, signs, benches and lights. Search a station and press **Ride** to travel the whole line.)*

1. Generate rails, sleepers or slab track, third rail or overhead line, walkways, noise barriers, viaduct beams and piers, and tunnel rings.
2. Generate the station shells from the 5 layouts, with platform screen doors, signs, benches and lights.
3. Underground stations are loaded separately from the street above.

**Done when:** a camera can travel the full pilot stretch of both lines without passing through a wall.

---

## E. Buses

### [ ] 1.18 Bus stops and routes
*(Nearly done: 801 of 802 routes are whole legal drives, and stops stand on the kerb side with a shelter and a pole. **Still open:** (1) comparing route lengths with LTA's own distances, which needs your free DataMall key, (2) service 254, whose road in Tuas is closed on the map, (3) berths inside the interchanges, which move to Part 2.)*

1. Load all stops, services and stop orders from the LTA files. For reference, a recent snapshot had 5,210 stops, 605 services and 802 route directions.
2. Put each stop on the **correct side of the road** and link it to the kerb lane.
3. Match each route to the actual lanes between stops. Buses must obey one-way roads and turns.
4. Build bus stop shelters, poles with service numbers, and the bus interchanges with their berths.

**Done when:** every route is a continuous legal drive, its length is within 5% of LTA's distance, and any exceptions are listed in `reports/bus_routes.csv`.

---

## F. Land, buildings and nature

### [x] 1.19 Ground and water
*(Done: `pipeline/ground.py`. Treetops, roofs and building pits are taken out of the satellite heights, 71 hills get their listed height, and the ground follows the roads. Tested in `reports/hills.md`.)*

1. Load the elevation data. It includes rooftops and treetops, so filter those out to find the real ground.
2. Fit the ground smoothly to the roads, with retaining walls where LTA lists them.
3. Add the sea, reservoirs, rivers, canals and drains, with correct coastlines and bridges.

**Done when:** Bukit Timah Hill is the highest point at about 164 m 🔎, no road floats or is buried by more than 0.3 m, and the Singapore River is below its banks.

### [x] 1.20 Every building
*(Done: `pipeline/buildings.py`. The tallest towers have their published height (`pipeline/published.py`). Unknown storeys are worked out from similar buildings, the shape and URA's plot ratio (`pipeline/storeys.py`), and every guess is marked in `height_source`. The URA height limit file was not downloaded.)*

1. Take outlines from OSM and HDB.
2. Choose heights in this order: HDB storeys, then the OSM height or level tag, then a sensible value for the land use, **never above the URA height limit**.
3. Record where each height came from in `height_source`.
4. Give each building a style: HDB slab, HDB point block, condo, landed house, shophouse, office tower, mall, factory, school, place of worship.
5. Generate simple walls, roofs, void decks and window patterns for each style.

**Done when:** every building outline has a height and a style, HDB blocks show the right block number, and HDB heights agree with the NUS set within 10% for blocks found in both.

### [x] 1.21 Parks, trees and land use
*(Done: `pipeline/nature.py`.)*

1. Paint the ground by land use: grass, forest, sand, concrete, sports field.
2. Place trees from OSM points, then along roads and in parks using natural spacing. Use local types: rain tree, angsana, palms, tembusu.
3. Draw trees as instances with 3 detail levels.

**Done when:** the pilot shows Bishan–Ang Mo Kio Park clearly, and trees never stand on a road, track or path.

### [x] 1.22 Street furniture
*(Since 28 December also 4,800 fences, 35,000 garden gates, 2,200 car park barriers, garden walls and hedges, from OpenStreetMap and URA's plots.)*

*(Done: 126,916 lamp posts, exactly LTA's count, signals, railings, bollards, gantries, control boxes, benches, bins, post boxes, vending machines, and 29,869 name signs. LTA's traffic sign layer is not in the big ZIP, so speed limit and no-entry signs are placed by rule, from the limits and one-way roads on the map.)*

1. Place lamp posts, signs, railings, bollards, guard rails, ERP gantries and traffic lights from the LTA layers.
2. Add bins, benches, post boxes and vending machines by simple rules near stops and shops.
3. Make sign faces from real street names, in a neutral lettering style.

**Done when:** the lamp post count in the pilot equals LTA's count, and every named road has at least one readable name sign.

### [x] 1.23 Protected places
*(Done: `pipeline/protected.py`. Military land is grass, trees and a fence. Checkpoints, prisons, power stations and water works are plain shapes without names.)*


1. Find military land and similar sites from OSM tags.
2. Replace the inside with grass, trees and a plain fence. Remove building shapes and labels.
3. Checkpoints, prisons, power stations and water works get a plain outer shell only.

**Done when:** a search inside those areas finds no buildings, names or points of interest.

---

## G. Pack it and show it

### [ ] 1.24 Pack the tiles 🚩 Gate 1A
*(Built and measured. **Gate 1A is yours: open `OPEN_MAP.html`, press Bishan, and see if you are happy with it.** Packs are `map_tiles/*.js` instead of `.sgpack`, because a page opened with a double click may load scripts but not data files.)*

1. Export each tile as compressed GLB models with 4 detail levels, plus small binary files for lanes, paths and tracks.
2. Store 100 tiles in one `.sgpack` file with an index, so the game can read one tile without loading the rest.
3. Measure size, triangles and load time for each tile.

**Done when:** the pilot is under 12 MB, each tile loads in under 200 ms, and **you have looked at Bishan and are happy with it.**

### [x] 1.25 The map viewer
*(Done.)*

1. Free-fly camera with keyboard, mouse and touch, plus a flat map view.
2. **Search box** for street, station, bus stop, HDB block and place name. It accepts short forms ("Jln Bt Merah") and small typing mistakes.
3. Layer switches: roads, lanes, paths, tracks, buses, buildings, trees, tunnels only.
4. Click anything to see its name, type and data source.
5. Show "© OpenStreetMap contributors" and link to the credits page.

**Done when:** 50 randomly chosen street names, 20 of them in short form, each fly the camera to the right place.

### [x] 1.26 Build the whole island
*(Done. Measured on this PC's own Intel UHD 615 at 1025 × 723, detail Low: one frame takes 20 to 24 ms, so 41 to 50 frames a second at Bishan, Raffles Place, Orchard and over the whole island. Short dips happen while new tiles load.)*

1. Run every step on `--area island`, one block at a time. It must be able to stop and resume.
2. Load and unload tiles around the camera, with simple versions in the distance.
3. If the packs exceed 1.2 GB, reduce far detail first, then trees. **Never remove roads or tracks.**

**Done when:** you can fly from Tuas to Changi without a hole or freeze, inside the budgets for this computer.

### [ ] 1.27 Final audit 🚩 Gate 1B
*(The audit is written: `reports/part1_checks.md`, `reports/map_audit.md` and 20 pictures in `reports/places/`. **Gate 1B is yours:** choose Track A or B.)*

1. Write `reports/map_audit.md` with the totals: road km by class, streets, lanes, junctions, paths, track km by line, stations, stops, buildings, trees.
2. Repeat every "Done when" check from 1.7 to 1.22 on the whole island.
3. List 20 known tricky places and take a screenshot of each, such as the BKE and PIE junction, Jurong East, Dhoby Ghaut, Marina Bay, Changi Airport, and the Sengkang and Punggol LRT loops.
4. Fix or list every failure.

**Done when:** no street in the LTA layer is missing without a written reason, and every track check passes.

**➡ Decide now: Track A (continue on this computer) or Track B (Unreal Engine on a stronger PC).** Part 2 is written for Track A. For Track B, read task 3.29 first.
