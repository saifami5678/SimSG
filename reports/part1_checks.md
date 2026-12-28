# Part 1: every check

30 of 34 checks pass. 3 do not, and 1 cannot be made here.

| Task | Check | | What was found |
|---|---|---|---|
| 1.9 | Every lane is 2.5 to 4.5 m wide (pilot) | ✅ | 1,735 stretches, 0 outside. Narrowest 2.50 m, widest 4.50 m |
| 1.9 | Every lane is 2.5 to 4.5 m wide (island) | ✅ | 187,550 stretches, 0 outside. Narrowest 2.50 m, widest 4.50 m |
| 1.9 | Every lane stays inside its kerbs (pilot, checked every 12 m) | ✅ | 98.55% of 9,407 points. The rest are traffic islands and places where the two maps disagree |
| 1.9 | Every lane has a legal way out unless it is a dead end (pilot) | ✅ | 0 without one. Whole island: 33 of 382,710, mostly roads that end at a gate or the border |
| 1.10 | No two crossing roads or tracks are closer than 4.5 m (pilot) | ✅ | 0 too close |
| 1.10 | The same on the whole island, for what is open today | ❌ | 4 of 25,951 crossings are too close. 38 more involve roads or lines still being built |
| 1.10 | No road is steeper than 6% (expressways), 10% (streets) or 16% (service roads and ramps) (pilot) | ✅ | 0 too steep |
| 1.10 | The same on the whole island | ❌ | 58 of 187,550 stretches are over the limit, worst 148% on an unnamed service road |
| 1.10 | A drive through the Marina Coastal Expressway never leaves the tunnel | ✅ | 7.9 km of tunnel in 2 unbroken pieces, 7 m below ground in the middle, 99.3% of it under ground |
| 1.10 | A drive through the Kallang-Paya Lebar Expressway never leaves the tunnel | ✅ | 16.9 km of tunnel in 2 unbroken pieces, 11 m below ground in the middle, 100.0% of it under ground |
| 1.11 | A route exists between any two public roads (pilot) | ✅ | 0 cut off |
| 1.11 | The same on the whole island | ✅ | 874 of 286,114 directions of road are cut off: border checkpoints, Pulau Ubin and other islands without a bridge |
| 1.11 | No link breaks a one-way rule | ✅ | 531,843 links, 0 wrong |
| 1.11 | Every signal controls at least one lane | ✅ | 16,410 signals at 2,759 places, 0 without a lane |
| 1.12 | You can walk from any pilot bus stop to Bishan station | ✅ | 48 stops, 0 cut off. The longest walk is 2,862 m |
| 1.12 | You can walk from any station exit to a bus stop near it | ✅ | 646 exits, 0 cut off  |
| 1.15 | No MRT track is steeper than 4% | ✅ | 0 over the limit |
| 1.15 | Bishan has the North South Line and the Circle Line at clearly different levels | ✅ | North South Line 3.4 m, Circle Line -7.2 m above sea level |
| 1.16 | Every MRT and LRT station has a platform for each line and direction | ✅ | 187 stations, 469 platforms. One platform only: none. None at all: none |
| 1.16 | There is a way to walk from each exit to each platform | ✅ | 646 exits (127 placed by rule), 0 stations with a problem  |
| 1.18 | Every bus route is a continuous legal drive | ❌ | 801 of 802 routes, 13,352 km in total. 8 are listed in reports/bus_routes.csv |
| 1.18 | Its length is within 5% of LTA's own distance | ⬜ | LTA's distances come only with a free API key, which only you can ask for (see REFERENCE.md) |
| 1.19 | Bukit Timah Hill is the highest point, about 164 m | ✅ | 163.6 m at 1.3550, 103.7758 |
| 1.19 | No road floats or is buried by more than 0.3 m | ✅ | 99.25% of 1,054,863 points. 0.31% more lie on ramps and in cuttings, which have walls |
| 1.19 | The Singapore River is below its banks | ✅ | water at 2.1 m, banks at 4.4 m, below the bank at 100.0% of the shore |
| 1.20 | Every building has a height and a style | ✅ | 127,958 buildings, 0 without |
| 1.20 | HDB blocks have their block number | ✅ | 13,502 of 13,509 official outlines (7 are the same block drawn twice, or lie in protected places) |
| 1.20 | HDB heights agree with the NUS set within 10% | ✅ | 10,808 of 10,909 blocks found in both (99.1%). The number of storeys is the same for 100.0% |
| 1.21 | Trees never stand on a road, track or path | ✅ | 150,000 of 1,903,908 trees tested: 0 on a road, 0 on a track, 0 on a path |
| 1.22 | The number of lamp posts equals LTA's (pilot) | ✅ | LTA 1,155, map 1,155. Whole island: LTA 126,916, map 126,916 |
| 1.22 | Every named road has a name sign | ✅ | 4,773 names, 0 without, 29,865 signs |
| 1.27 | Road paint lies on the road (LTA's paint against the exact road outlines) | ✅ | 96.5% of 59,997 points of paint on the ground lie on the road or within 0.3 m of it. With the widths of OpenStreetMap it was 80.3% |
| 1.22 | Every traffic light shows a real phase | ✅ | 37,029 of 43,427 signal heads belong to an approach or a crossing. 4,720 approaches had none near them and got one |
| 1.23 | Nothing inside a protected place can be found | ✅ | 0 buildings and 0 names inside 143 km2 of protected land. 3,132 buildings left out, 5,670 roads hidden, 433 plain shapes at prisons, power stations and water works |
