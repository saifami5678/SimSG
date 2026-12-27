# Buildings: what is exact and what is not

The map has 127,958 building shapes. **All of them stand at their mapped place with their mapped outline. 42,713 (33%) have a recorded height or number of storeys. The other 85,245 do not, because nobody has published it.**

## Heights

| Where the height comes from | Buildings | Share | |
|---|---:|---:|---|
| HDB storeys | 13,375 | 10% | Exact number of storeys, from HDB's own list |
| A published list of tall buildings | 216 | 0.2% | Height in metres and floors, from Wikipedia's list of the tallest buildings |
| OpenStreetMap height | 3,281 | 3% | A height in metres that a mapper wrote down |
| OpenStreetMap storeys | 25,841 | 20% | A number of storeys that a mapper counted |
| Storeys worked out from similar buildings | 80,240 | 63% | Filled in, see the test below |
| Usual height for this kind | 3,780 | 3% | A guess for sheds, roofs and the like |
| Under construction | 792 | 0.6% | A guess of how far the work is, from the opening year on the map. Drawn as bare concrete with a crane |
| Plain shape, protected place | 433 | | On purpose: prisons, power stations and the like are not shown |

Storeys become metres with a usual storey height for each kind of building (2.8 m for HDB flats, 3.4 m for private flats, 4.6 m for offices). A real building can differ by a few metres.

## How good are the filled-in heights?

The filled-in storeys come from a small program that learned from the counted buildings. It looks at the shape, the kind, the counted buildings around it, how much the Urban Redevelopment Authority allows on that land, and known unit numbers such as #05-12.

The test is a hard one on purpose. Each known building was judged without its own square kilometre, and with its counted neighbours pushed as far away as they are for the unknown buildings.

**Over all buildings with unknown storeys, about 59% should be exactly right and 87% at most one storey off.** The method used before reaches 49% and 83% in the same test.

| Kind | Unknown | Tested | Exactly right | At most one storey off | Far off (by more than half) |
|---|---:|---:|---:|---:|---:|
| Houses | 54,815 | 8,568 | 69% | 96% | 8% |
| Factories | 9,994 | 2,243 | 34% | 64% | 38% |
| Public buildings | 7,683 | 942 | 40% | 67% | 42% |
| Shophouses | 3,783 | 3,027 | 69% | 94% | 11% |
| Private flats | 3,604 | 6,283 | 26% | 52% | 23% |
| Schools | 1,553 | 622 | 32% | 64% | 34% |
| Small sheds | 1,000 | 102 | 91% | 99% | 9% |
| Places of worship | 640 | 235 | 30% | 62% | 48% |
| Offices | 174 | 899 | 15% | 40% | 39% |
| Malls | 141 | 364 | 24% | 64% | 41% |
| Hotels | 115 | 269 | 18% | 32% | 61% |
| Car parks | 108 | 179 | 24% | 62% | 26% |

Houses and shophouses are mostly right. Offices, hotels, malls and factories are often wrong, because each one is different.

An earlier version of this report said that 88% of the houses were exactly right. That test was too easy: it let each hidden building ask the counted house next door, which the unknown buildings usually do not have.

## Shapes

- 13,502 outlines come from HDB, 257 from the Urban Redevelopment Authority and 114,199 from OpenStreetMap. They are drawn to within 4 cm of the source.
- 2,305 shapes start above the ground: bridges between towers, crowns, overhangs.
- 72,361 have a sloping roof. 4,711 roof shapes are mapped, or copied from the next house in the row. 4,022 wall colours and 5,712 roof colours are mapped. Other roofs and colours follow the kind of building.
- Windows, doors, balconies and signs are drawn by rule. No open source records them.
- The ArtScience Museum, the big wheel and the steel trees at Gardens by the Bay are modelled by hand from public facts, because their mapped shapes are only stacks of blocks or are missing.

## Cranes, masts and other tall things

| Kind | On the map | With a mapped height |
|---|---:|---:|
| Crane | 163 | 0 |
| Chimney | 25 | 0 |
| Mast | 64 | 3 |
| Cable car tower | 20 | 0 |
| Big wheel | 1 | 1 |
| Light mast | 25 | 0 |
| Supertree | 18 | 17 |
| Lotus | 1 | 1 |
| Tower crane | 342 | 0 |

The rest have the usual height of their kind. Harbour cranes and radio masts stand at their mapped place. Tower cranes are put on building sites by rule. "Lotus" is the ArtScience Museum.

## Why not all exact?

The Singapore Land Authority has measured the whole island from the air, but that model is not open to the public. The NUS Urban Analytics Lab wrote the same in 2019: no public laser survey covers Singapore (https://ual.sg). The free worldwide height sets are computer estimates that are several metres off, and free satellite radar cannot see single towers: it gives 11 m for Republic Plaza, which is 280 m high.

To make the rest exact, put the storeys or the height of a building on OpenStreetMap, or ask the Singapore Land Authority for its 3D data. The build steps pick up both height and storeys by themselves.
