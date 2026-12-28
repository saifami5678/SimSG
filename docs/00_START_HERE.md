# SG Sim Mako: Master Plan

**Goal:** a map of Singapore containing **every street, road and railway track**, which then becomes a life sim you play as a person: ride trains and buses, use a phone, manage money, and meet realistic people.

Plan written 26 December 2026. Facts marked ✔ were checked against a source that day (links in `REFERENCE.md`).

---

## 1. How to run it

The work is split into 3 parts. **Finish each part before starting the next**, because each one uses the files made by the one before.

| Part | File | Tasks | What you can do at the end |
|---|---|---|---|
| **1. The Map** | `PART_1_MAP.md` | 27 | Fly over all of Singapore in 3D and search for any street |
| **2. The Playable City** | `PART_2_PLAYABLE_CITY.md` | 30 | Walk, drive, ride trains and buses, use the phone, earn and spend |
| **3. The Realism** | `PART_3_REALISM.md` | 30 | Realistic people, weather, light, sound and detailed districts |

**After the three parts:** Changi Airport and the ferry piers are in the game, and the door to two sister worlds, MalaySim and JapanSim, is described in `TRAVEL.md`. Those worlds are projects of their own and are not started.

**Where things stand (27 December 2026): Part 1 is built for the whole island.** Double-click `OPEN_MAP.html` to fly over it. Keep the `map_tiles` folder beside it, because the close-up detail is in there. `reports/part1_checks.md` lists every check and the few that do not pass. Two decisions are yours: whether Bishan looks right to you (gate 1A), and Track A or Track B (gate 1B).

**What to type to Claude, with this folder connected:**

1. `Read 00_START_HERE.md and REFERENCE.md, then do Part 1, tasks 1.1 to 1.6.`
2. When that is done: `Continue Part 1 from the next unticked task.`
3. At each 🚩 gate, **open the result and try it yourself** before you say continue.

Run 3 to 6 tasks at a time. A whole part in one go is too much to check properly.

---

## 2. Three things to know first

### Your computer cannot run Unreal Engine right now
- The drive holding this folder has **6.4 GB free out of 118 GB** ✔.
- Epic recommends **32 GB of RAM and 8 GB or more of graphics memory** for Unreal Engine 5 ✔, and a full install can pass 100 GB ✔.
- The graphics chip is an **Intel UHD Graphics 615** ✔, a low-power chip (see `reports/computer.md`).

**So this plan uses Track A by default, and keeps Track B open.**

| | Track A: browser engine (default) | Track B: Unreal Engine 5 (later) |
|---|---|---|
| Tools | Three.js, TypeScript, WebGPU | UE5, Nanite, Lumen, MetaHuman |
| Runs on this computer | Yes, on Low settings | No |
| Can Claude build it in this folder | Yes, nearly all of it | Partly. You would click through the editor |
| Best look you can expect | A good modern indie 3D game | Much closer to GTA VI |

**Part 1 is the same for both tracks.** You only have to choose at the end of Part 1.

### "GTA VI quality everywhere" is not a realistic target
Games like that are built by very large studios over many years. One person with Claude can still get far by spending detail where you will see it:

| Level | Where | Detail |
|---|---|---|
| **Island** | All of Singapore | Every road, lane, track, station, bus stop and building, at the correct place and size |
| **Town** | MRT stations and town centres | Street furniture, signs, shopfronts, crowds |
| **Hero** | Bishan, Orchard, Raffles Place to Marina Bay | Hand-tuned buildings, interiors you can enter, the best people and lighting |

### Claude cannot download all the map data by itself
The map websites (Geofabrik, LTA DataMall, data.gov.sg) are blocked from Claude's workspace. **Double-click `GET_MAP_DATA.bat` in this folder** and it fetches them on your own computer, from the official sites only.

---

## 3. Rules for every task

1. **Everything shown must work.** If a door, button, app or vehicle looks usable, it works. If it is not built yet, it does not appear.
2. **One truth.** The phone, station screens and bus stop signs all read from the same simulated trains and buses. No invented arrival times.
3. **Approved data only.** Use only the sources in `REFERENCE.md` section 1. No copying from Google Maps, Street View or OneMap 3D.
4. **Real places, invented brands.** Street, station and bus stop names are real. Shops, banks, phone brands and transport operators get invented names and logos.
5. **No real banknotes.** Distributing a product that shows Singapore notes or coins needs permission from MAS ✔. The game uses its own note design.
6. **No sensitive detail.** Military land and other protected places become a plain fence and trees. No layouts, no interiors.
7. **Money is whole cents.** Never decimals. `$1.40` is stored as `140`.
8. **Stay inside the budgets** for speed and disk space in `REFERENCE.md` section 6.
9. **Look up anything marked 🔎 before coding it.** Those numbers were not checked when this plan was written.
10. **Tick the box when a task is done**, and write one line in `reports/progress.md` saying what was made and how it was tested.

---

## 4. What you asked for, and where it is built

| You asked for | Tasks |
|---|---|
| Full map: every street and road | 1.7 to 1.13 |
| Every track | 1.14 to 1.17 (rail), 1.7 (footpaths and dirt tracks) |
| Play as a person | 2.4 to 2.8 |
| Ridable trains | 2.12 to 2.16 |
| Bus rides | 1.18, 2.17, 2.18 |
| Realistic smartphone | 2.20 to 2.24 |
| Money management | 2.19, 2.25 to 2.29 |
| Ultra-realistic NPCs | 3.13 to 3.22 |
| Realism | 3.1 to 3.12 (look), 3.23 to 3.25 (sound and vehicles) |
| Everything must function | Rule 1, and the audits in 1.27, 2.30 and 3.30 |

**Left out on purpose:** weapons, fighting and crime. You did not ask for them, and they would add a great deal of work. They can be a Part 4.

---

## 5. Pilot first, then the whole island

Every map step is built on a **2 km × 2 km square around Bishan** first, then run on all of Singapore.

Bishan is a good test because it packs the hard cases together: two MRT lines (North–South and Circle), tracks above and below ground, a bus interchange, the CTE expressway, HDB blocks, a mall and a park. The square holds **48 bus stops served by 37 bus services** ✔.

If a step looks wrong in Bishan, fix it there. It takes minutes instead of hours.

---

## 6. Five problems most likely to hurt

| Problem | What should happen | Tested in |
|---|---|---|
| You ride at 80 km/h and the ground ahead has not loaded | The vehicle slows down. You never fall through the world | 2.2 |
| You are still travelling when the last train finishes | You are asked to leave at the last stop, and night options appear | 2.12, 2.16 |
| You tap out without enough money on the card | The gate stays shut and offers a top-up. The balance never goes below zero | 2.19 |
| You save the game on a moving bus or train | You load back into the same seat on the same service | 2.6 |
| You search "Jln Bt Merah" but the map says "Jalan Bukit Merah" | Search still finds it | 1.25 |

---

## 7. Folder layout

```
SG sim Mako/
  00_START_HERE.md  PART_1_MAP.md  PART_2_PLAYABLE_CITY.md  PART_3_REALISM.md  REFERENCE.md
  OPEN_MAP.html      double-click to see the map
  map_tiles/         the close-up detail. Keep it next to OPEN_MAP.html
  GET_MAP_DATA.bat   double-click to download the map data
  data/raw/      downloads, never edited
  data/work/     cleaned data (network.sqlite)
  data/out/      lists made while building
  pipeline/      Python: turns raw data into the map
  game/          TypeScript: the sim itself
  reports/       progress log, coverage reports, screenshots
```

---

## 8. Progress

- [x] Part 1 started (26 December 2026). Details in `reports/progress.md`
- [x] Part 1 built for the whole island (27 December 2026). Every check is in `reports/part1_checks.md`
- [ ] 🚩 Gate 1A: **you** have looked at Bishan and are happy with it (1.24)
- [ ] 🚩 Gate 1B: whole island audited, **Track A or B chosen** (1.27)
- [ ] 🚩 Gate 2A: first full MRT trip (2.16)
- [ ] 🚩 Gate 2B: "A day in Singapore" passes (2.30)
- [ ] 🚩 Gate 3A: hero districts approved (3.12)
- [ ] 🚩 Gate 3B: release check (3.30)
