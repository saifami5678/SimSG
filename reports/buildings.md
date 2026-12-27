# Buildings: what is exact and what is not

The map has 128,017 building shapes. **All of them stand at their mapped place with their mapped outline. 43,425 (34%) have a recorded height or number of storeys. The other 84,592 do not, because nobody has published it.**

## Heights

| Where the height comes from | Buildings | Share | |
|---|---:|---:|---|
| HDB storeys | 13,381 | 10% | Exact number of storeys, from HDB's own list |
| OpenStreetMap height | 3,447 | 3% | A height in metres that a mapper wrote down |
| OpenStreetMap storeys | 26,597 | 21% | A number of storeys that a mapper counted |
| Storeys of the most similar neighbours | 68,219 | 53% | Filled in, see the test below |
| Usual height for this kind | 15,940 | 12% | A guess: no similar building nearby has a known height |
| Plain shape, protected place | 433 | | On purpose: prisons, power stations and the like are not shown |

Storeys become metres with a usual storey height for each kind of building (2.8 m for HDB flats, 3.2 m for private flats, 4.6 m for offices). A real building can differ by a few metres.

## How good are the filled-in heights?

Each known building was hidden once, filled in from its neighbours, and compared with the truth.

| Kind | Tested | Exactly right | At most one storey off | Middle error |
|---|---:|---:|---:|---:|
| Houses | 8,727 | 88% | 98% | 0% |
| Private flats | 6,750 | 57% | 69% | 0% |
| Shophouses | 3,031 | 87% | 96% | 0% |
| Factories | 2,158 | 50% | 72% | 0% |
| Public buildings | 800 | 50% | 72% | 13% |
| Offices | 776 | 26% | 47% | 25% |
| Schools | 556 | 35% | 69% | 25% |
| Malls | 301 | 26% | 52% | 33% |
| Hotels | 241 | 38% | 53% | 25% |
| Car parks | 166 | 28% | 58% | 22% |
| Places of worship | 156 | 39% | 72% | 33% |

Houses and shophouses are nearly always right. Offices, hotels, malls and schools are often wrong, because each one is different. The buildings that nobody has mapped may be harder than the ones in this test.

## Shapes

- 13,501 outlines come from HDB, 256 from the Urban Redevelopment Authority and 114,260 from OpenStreetMap. They are drawn to within 4 cm of the source.
- 2,332 shapes start above the ground: bridges between towers, crowns, overhangs.
- 72,541 have a sloping roof. 4,709 roof shapes are mapped, or copied from the next house in the row. 3,300 wall colours and 5,737 roof colours are mapped. Other roofs and colours follow the kind of building.
- Windows, doors, balconies and signs are drawn by rule. No open source records them.
- The ArtScience Museum, the big wheel and the steel trees at Gardens by the Bay are modelled by hand from public facts, because their mapped shapes are only stacks of blocks or are missing.

## Cranes, masts and other tall things

| Kind | On the map | With a mapped height |
|---|---:|---:|
| Crane | 163 | 0 |
| Chimney | 25 | 0 |
| Mast | 60 | 1 |
| Cable car tower | 20 | 0 |
| Big wheel | 1 | 1 |
| Light mast | 25 | 0 |
| Supertree | 18 | 17 |
| Lotus | 1 | 1 |

The rest have the usual height of their kind. "Lotus" is the ArtScience Museum.

## Why not all exact?

The Singapore Land Authority has measured the whole island from the air, but that model is not open to the public. The NUS Urban Analytics Lab wrote the same in 2019: no public laser survey covers Singapore (https://ual.sg). The free worldwide height sets are computer estimates that are several metres off, and free satellite radar cannot see single towers: it gives 11 m for Republic Plaza, which is 280 m high.

To make the rest exact, put the storeys or the height of a building on OpenStreetMap, or ask the Singapore Land Authority for its 3D data. The build steps pick up both height and storeys by themselves.
