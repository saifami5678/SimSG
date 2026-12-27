# Map audit

Built 27 December 2026, 02:52.

## Totals

| | |
|---|---:|
| Roads | 171,942 |
| Road length | 10,551 km |
| Different street names | 4,834 |
| Paths | 86,564 |
| Path length | 7,401 km |
| Railway track | 1,046 km |
| Stations open today | 199 |
| Bus stops | 5,210 |
| Lanes | 382,710 |
| Junctions | 69,517 |
| Traffic signals | 16,410 |
| Crossings for people | 33,710 |
| Station exits | 646 |
| Platforms | 469 |
| Bus services, each direction | 802 |
| Buildings | 127,958 |
| Street furniture | 441,038 |
| Trees | 2,321,126 |

## Every road and path (task 1.7)

✅ Every road and path in the source file is on the map.

| Class | In the source file | On the map | Length |
|---|---:|---:|---:|
| service | 90,623 | 90,623 | 5,332.9 km |
| footway | 66,959 | 66,959 | 5,497.5 km |
| residential | 32,297 | 32,297 | 1,634.1 km |
| primary | 12,922 | 12,922 | 885.9 km |
| tertiary | 9,326 | 9,326 | 568.9 km |
| secondary | 9,259 | 9,259 | 556.6 km |
| steps | 7,577 | 7,577 | 92.1 km |
| cycleway | 6,337 | 6,337 | 957.1 km |
| unclassified | 5,152 | 5,152 | 440.9 km |
| being built | 3,871 | 3,871 | 0.0 km |
| trunk | 2,306 | 2,306 | 184.0 km |
| motorway_link | 1,977 | 1,977 | 279.4 km |
| primary_link | 1,802 | 1,802 | 107.9 km |
| path | 1,751 | 1,751 | 320.4 km |
| motorway | 1,663 | 1,663 | 372.4 km |
| track | 1,289 | 1,289 | 427.8 km |
| secondary_link | 770 | 770 | 38.7 km |
| trunk_link | 767 | 767 | 56.8 km |
| pedestrian | 710 | 710 | 104.9 km |
| tertiary_link | 535 | 535 | 24.1 km |
| living_street | 69 | 69 | 4.3 km |
| busway | 40 | 40 | 2.6 km |
| bridleway | 5 | 5 | 1.4 km |
| road | 1 | 1 | 61.2 km |
| crossing | 1 | 1 | 0.0 km |

Left out because they are not usable streets today: corridor (715), elevator (34), raceway (12), bus_stop (7), rest_area (2), services (1).

**Unusual types, kept as paths. Please look at them:** crossing (1).

6,423 minor roads and paths inside protected places are kept in the data but never shown (task 1.23).

## Every track (task 1.14)

| Line | Track | Kind | Open |
|---|---:|---|---|
| CRL | 177.6 km | main, depot | not yet |
| other | 143.3 km | depot, crossover, main, siding, cable | yes |
| TEL | 121.0 km | main, depot, crossover, siding | yes |
| EWL | 116.0 km | main, crossover, depot, siding | yes |
| NSL | 98.0 km | main, depot, siding, crossover | yes |
| DTL | 93.9 km | main, depot, crossover | yes |
| CCL | 82.1 km | main, crossover, siding | yes |
| NEL | 48.2 km | main, crossover, depot, siding | yes |
| JRL | 47.2 km | main | not yet |
| SKLRT | 20.2 km | main | yes |
| PGLRT | 18.5 km | main | yes |
| TEL | 18.3 km | main, siding, crossover | not yet |
| other | 17.8 km | depot, main, crossover | not yet |
| BPLRT | 16.7 km | depot, main, crossover | yes |
| DTL | 9.2 km | main | not yet |
| RTS | 8.5 km | main | not yet |
| SKYTRAIN | 5.3 km | main | yes |
| SENTOSA | 4.1 km | depot, main | yes |

✅ Every line is unbroken, and station numbers are right.

## Compared with LTA's official roads (task 1.8)

✅ **99.04%** of 2,890 km is accounted for. The target is 99%.

| LTA road length that is... | km | Share |
|---|---:|---:|
| road | 2,741.0 | 94.85% |
| being built | 54.3 | 1.88% |
| walking street or track | 12.3 | 0.42% |
| missing | 27.6 | 0.96% |
| only in LTA's file, added to the map | 54.6 | 1.89% |

Official road names: 3,818. Not found by name in OpenStreetMap: 65.

349 stretches of road that only LTA has were added to the map and joined to the streets around them. Every stretch, with what was done and why, is in `roads_missing.csv`.

- 11.8 km left out: a building stands there today.
- 10.8 km left out: a construction site today.
- 1.9 km left out: inside a protected place, so it is not shown.

Names to check: ANGSANA CRESCENT, ANGUS STREET, BAYFRONT LANE 1, BAYFRONT LANE 2, BRICKLAND RISE, BROOKVALE DRIVE, BUKIT PURMEI, CARLTON AVENUE, CENTRAL LANE 1, CENTRAL LANE 2, CHENG SOON LANE, CHOA CHU KANG WALK, CUMMING STREET, DINDING PLACE, ERNANI STREET, FERNVALE CRESCENT, FISHER STREET, FOURTH LOK YANG ROAD, GEYLANG BAHRU ROAD, HOSPITAL LINK, JALAN GEMALA, JALAN GURINDAM, JALAN MAHIR, JALAN PANTUN, JURONG GATEWAY LOOP, KAKI BUKIT VIEW, KRANJI LANE, LIM CHU KANG LANE 9, LORONG 44 GEYLANG, LORONG HANDALAN, MARGARET CLOSE, MEDIA CLOSE, MERANTI AVENUE, MERANTI LANE, MERANTI VIEW, MERLIMAU LANE, MERLIMAU PLACE, MORRISON LANE, NEPAL LINK, ONE-NORTH LANE, PASIR RIS STREET 22, PATERSON RISE, PATERSON STREET, PAYA LEBAR PLACE, RESEARCH CRESCENT, ROSYTH TERRACE, SEA BREEZE GROVE, SELETAR AEROSPACE ROAD 3, SELETAR WEST ROAD 5, SHEPHERDS DRIVE, SIME PARK DRIVE, SPRINGLEAF HEIGHT, TANJONG RHU BRIDGE, TANJONG RHU LANE, TECK GUAN STREET, TERRASSE LANE, TRIPARTITE WAY, TUA KONG GREEN, TUA KONG PLACE, TUA KONG TERRACE and more.
