# Progress log

| Date | Task | What was made | How it was tested |
|---|---|---|---|
| 26 Dec 2026 | 1.1 | `reports/computer.md` | Read from the computer's own browser and disk |
| 26 Dec 2026 | 1.2 | `pipeline/` (Python), `game/` (TypeScript), git repository | Both test suites pass, and the 3D page opens |
| 26 Dec 2026 | 1.3, part | `GET_MAP_DATA.bat`, `pipeline/verify_raw.py`, `reports/raw_data.md` | Every address was checked against the official page. The .bat file ran correctly on this PC on 26 December |
| 26 Dec 2026 | 1.4 | `data/LICENCES.json`, credits page | A fake unlisted source stops the build, and so does a check-only source |
| 26 Dec 2026 | 1.5 | `pipeline/geo.py`, `game/src/geo.ts` | 63 points agree within 1 mm in both languages. The round trip is within 1 cm |
| 26 Dec 2026 | 1.6, part | `pipeline/tiles.py` | 16 pilot tiles. 2,000 random lines and all 802 bus route directions cut with no gaps. **The island tile list waits for the boundary file** |
| 26 Dec 2026 | 1.18, part | Bus stops, services and stop order loaded | 5,210 stops, 605 services, 802 directions, no broken links |
| 26 Dec 2026 | 1.25, part | `OPEN_MAP.html`: fly, search, stops and services | Every road name in the bus data finds itself. "Jln Bt Merah" and "Jalan Bukit Merah" both work |
| 26 Dec 2026 | 1.25, part | Viewer draws roads, paths, tracks and tunnels, with layers and tap-for-details | Opened with the stress test data. The full build ran from raw files to finished map without errors |
| 27 Dec 2026 | 1.3 | All 8 downloads and LTA's ZIP | Every file opens. Two LTA layers are not in the big ZIP: Train Station Exit Point (needed in 1.16) and Traffic Sign (1.22) |
| 27 Dec 2026 | 1.6 | Island tiles from URA's outline | Every bus stop in Singapore falls inside an island tile |
| 27 Dec 2026 | 1.7 | 169,509 open roads, 84,629 open paths, 3,871 being built | Two separate counts agree for every class. None lost |
| 27 Dec 2026 | 1.8, part | Comparison with 2,890 km of LTA roads | 97.12% accounted for. 83 km listed in `roads_missing.csv` and drawn as unconfirmed |
| 27 Dec 2026 | 1.14 | 1,891 tracks, 238 stations (149 MRT and 38 LRT open) | Station numbers match for all 6 MRT lines, and every open station lies on unbroken track |
| 27 Dec 2026 | 1.19, part | 1,267 bays, reservoirs, rivers and ponds | Marina Bay, the reservoirs and the Singapore River look right |
| 27 Dec 2026 | 1.23, part | 6,368 minor roads and paths inside protected places hidden | They are not drawn and cannot be searched. Main roads through them stay |
| 27 Dec 2026 | 1.8 | 349 roads that only LTA has were added | 99.04% of LTA's road length is on the map. The rest is listed with reasons |
| 27 Dec 2026 | 1.9 | 382,710 lanes, measured from LTA kerbs | Every lane is 2.5 to 4.5 m wide. In the pilot, all but 1.5% of the points checked lie inside the kerbs |
| 27 Dec 2026 | 1.10, 1.15 | Heights of all roads, tracks and paths, solved together | 25,951 crossings. The pilot has none too tight and none too steep. The island's exceptions are listed |
| 27 Dec 2026 | 1.11 | Turns, traffic lights and crossings | In the pilot you can drive between any two public roads. No turn breaks a one-way rule |
| 27 Dec 2026 | 1.12, 1.16 | Walking network, 187 stations, exits and platforms | You can walk from every exit to a bus stop, and from every exit to every platform |
| 27 Dec 2026 | 1.18, part | Every bus service driven along real lanes | 801 of 802 routes are whole. LTA's own distances need a free key |
| 27 Dec 2026 | 1.19 | Ground, rivers, lakes and coast | Bukit Timah Hill is the highest point at 162 m. The Singapore River lies below its banks |
| 27 Dec 2026 | 1.20 | 128,024 buildings | 13,423 of 13,509 HDB blocks have their official number of storeys. Heights compared with the NUS set |
| 27 Dec 2026 | 1.21 to 1.23 | Trees, street furniture, protected places | Lamp posts equal LTA's count. Every named road has a sign. Nothing can be found inside protected land |
| 27 Dec 2026 | 1.13, 1.17, 1.24 to 1.26 | 3D tiles for the whole island, and a viewer that loads them as you fly | `tools/check_viewer.mjs`: 50 of 50 street searches right, a tile takes about 20 ms, and a flight from Tuas to Changi has no holes |
| 27 Dec 2026 | 1.27 | Final audit of the whole island | 28 of 32 checks pass. Not passed: 13 of 25,951 crossings too close, 114 of 187,550 stretches too steep, bus 254. Not possible yet: LTA's route distances (free key). 75 pipeline tests and 21 viewer tests pass |
| 27 Dec 2026 | 1.26 | Faster drawing: the far island and small paths are cut into squares, and only those in view are drawn | On this PC's Intel UHD 615 a frame over Bishan went from 33 ms to 20 ms, and one near Marina South had taken 41 ms before. Street level stayed at about 22 ms. Old and new pictures differ in at most 0.12% of their pixels |
| 27 Dec 2026 | Parts 2 and 3, first playable version | The game in the browser: trains, buses, driving, phone, money, five jobs, 20 friends, weather, day and night | What works and what is missing: [game_audit.md](game_audit.md) |
| 27 Dec 2026 | 1.20 again | Buildings checked for exact shapes and heights | Unknown heights now come from similar neighbours, tested on known ones. Mapped roof shapes, colours and building parts are drawn. 8 HDB street codes had the wrong street, which gave about 80 blocks another block's storeys: found by distance and corrected. Numbers: [buildings.md](buildings.md) |
| 27 Dec 2026 | 1.20 again | Overlapping outlines from two sources | A wall is no longer drawn twice in the same place. Towers whose lower floors are not mapped now reach the ground |
| 27 Dec 2026 | 2.7, 2.17 | Two faults found by playing ten days in a row | Buses waited for ever at junctions with a separate light for turning right. Walking directions could lead through the inside of a station. Both are fixed, and the ten days pass |
| 28 Dec 2026 | 1.19 again | New ground: sharper hills, and 71 hills at their listed height | Each listed hill was hidden once and found again: 4.4 m off on average, 13.9 m before. Roads more than 3 m off the ground fell from 955 to 613, crossings that are too tight from 13 to 4. Numbers: [hills.md](hills.md) |
| 28 Dec 2026 | 1.20 again | Published heights for the tallest towers, a better method for unknown storeys, and building sites | A harder and fairer test than before: about 59% of the unknown buildings should be exactly right and 87% within one storey (49% and 83% before). The 88% given for houses on 27 December came from a test that was too easy. Numbers: [buildings.md](buildings.md) |
| 28 Dec 2026 | 1.20 again | Faults found by looking at the tallest shapes | Towers that took the kind of the canopy next to them, decks that reached the ground, radio masts drawn as solid blocks, and unfinished buildings drawn as finished. All fixed |
| 28 Dec 2026 | 3.7, part | Forests keep their height and shape in the distance | Compared in pictures from Bukit Timah, MacRitchie and Mount Faber |
| 28 Dec 2026 | 3.12, part | Buildings open: rooms, stairs, lifts and furniture inside the real outlines | 14,811 of 14,835 buildings in 24 random places open. In 224 of 231 a person gets from the street through the door and up the stairs. Numbers: [interiors.md](interiors.md) |
| 28 Dec 2026 | 1.13, 1.26 again | Roads and houses stay in the distance | Far roads have their real width, asphalt, lines, haze and the sides of bridges. All buildings above 30 m² are drawn far away, with their roof colour: before, those below 9 m were left out. Compared in pictures before and after, on Low and Medium |
| 28 Dec 2026 | 1.22 again | 222,921 pieces of fences, garden walls, gates, hedges and barriers | Mapped ones from OpenStreetMap, the walls of houses along URA's plots, fences along mapped estates. Open wherever a road or a path goes through. Four new tests |
| 28 Dec 2026 | 3.25, part | Cars and buses by LTA's numbers for 2025 | A test draws 20,000 cars and finds LTA's shares again |
| 28 Dec 2026 | 1.9, 1.13 again | Roads and pavements with the exact outline of LTA's kerbs. The land fits itself to roads, paths and floors, and grass grows only beside them | 96.5% of 59,997 points of LTA's road paint lie on the new roads. With the widths of OpenStreetMap it was 80.3%. Four tests of the land |
| 28 Dec 2026 | 1.19 again | 372 creeks and harbour basins with water, 5.1 km² that had been land. Jetties and piers stand on posts above the sea | Looked at Changi Point, Pulau Ubin and Marina South Pier |
| 28 Dec 2026 | 1.21 again | Trees only where they belong: 22,364 taken out of ports, shipyards and creeks. 1,903,907 are left | 150,000 trees tested: none on a road, track or path |
| 28 Dec 2026 | 1.22 again | Traffic lights hang where LTA has them, and show the phase of their own lane or crossing | 37,029 of 43,427 lamps matched. Four tests |
| 28 Dec 2026 | 3.2, 3.5, 3.6 | Window glass that mirrors the sky, rooms behind it, softer daylight, warmer nights, paving in town centres | Compared in pictures by day, in the evening and at night |
| 28 Dec 2026 | 3.7, part | Trees with trunks, branches and leaves | Pictures from the street and from above |
| 28 Dec 2026 | 3.15, part | People keep left on the pavement and no longer walk in the middle of the road. Their steps follow their speed | 2,882 positions of people in ten places: 96.6% are off the road. The others are crossing it, or walk along a lane that has no pavement. Pictures from close by, and the day test |
| 28 Dec 2026 | New | Changi Airport: runways, planes, check-in, gates, flights to Malaysia and Japan and back | `tests/play/travel.mjs`: the whole journey, 24 steps. Ten tests of the timetable, the taxi routes and the fees |
| 28 Dec 2026 | New | Ports and boats: three ferry piers, bumboats, cranes, ships and containers | The same journey test, and tests of the sailing times |
| 28 Dec 2026 | 3.12 again | A wall in a slanting corner no longer shuts off the stairs | 6,754 storeys: the stairs are out of reach in 18, before in 81 |
| 28 Dec 2026 | New | How MalaySim and JapanSim will join: `docs/TRAVEL.md` | A test sends a traveller back with less money and more days |

## Decisions

- **Geofabrik replaces BBBike for the OpenStreetMap file.** BBBike's Singapore file stops at longitude 104.03 and latitude 1.24, so it leaves out some outer islands and the far east.
- **Bus route shapes from the sgbusdata project are not used.** Some of them come from OneMap and Citymapper, whose terms do not suit this project. Only LTA's stops and stop order are used. Real route shapes come from matching to roads in task 1.18.
- **The viewer uses WebGL 2 for now.** It runs everywhere. WebGPU can replace it in `game/src/scene.ts` when the roads and buildings need it.
- **The map is built in Claude's cloud workspace, then copied here.** Long jobs stop on this PC when each command ends. The scripts also work here, step by step.
- **OpenStreetMap was one day behind** on Bedok South, Xilin and Sungei Bedok, which opened on 26 December 2026. `data/overrides.json` corrects this.
- **Tiles store outlines, not models.** The first plan was compressed GLB models. Outlines with heights are about ten times smaller, and the game builds the triangles in about 20 ms per tile. If you choose Track B (Unreal), a GLB export can be added.
- **What passes over what is decided by rules, then solved.** Room at crossings and the steepest slope always win. The ground height is only a wish.
- **A road that only LTA lists is trusted unless something stands there.** If OpenStreetMap shows a building or a construction site on that spot today, the road is left out and listed.
- **Speed limit and no-entry signs are placed by rule** from the limits and one-way roads on the map, because LTA's sign layer is not in its big ZIP.
- **The working files are not copied to this PC.** `data/work/` is about 1 GB and OneDrive would upload all of it. `python -m pipeline build` makes it again from `data/raw/` in about 20 minutes.
- **Makes of cars and buses are told in words only.** The bodies are this project's own shapes, without badges, because the designs and marks belong to their makers.
- **The rooms inside buildings are made while you play.** They follow from the outline and a number, so they are the same at every visit and need no space in the download.
- **The map viewer has rides.** Trains and buses belong to Part 2, but riding along the lines is the quickest way to see whether the tracks and roads are right.
- **No real airline, ship or terminal brand is shown.** Names on the planes are invented, and their colours copy nobody.
- **Aprons at Changi are closed up.** The map has one apron for each stand. The grass between them is concrete in truth, so gaps below 80 m are filled.
- **MalaySim and JapanSim are not started here.** SimSG only has the door to them, because each needs its own map, sources and licences.
