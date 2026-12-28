# Parts 2 and 3: what works and what does not

✅ works and was tested · 🟡 partly there · ⬜ not made

The tests ran in a browser without a graphics card. Nobody has measured the speed on a real laptop yet.

## Part 2: the playable city

| Task | | What is there, and what is missing |
|---|---|---|
| 2.1 Time | ✅ | Real speed, faster when you sleep, work or wait. Public holidays are marked |
| 2.2 Loading the city | ✅ | Nearest first. You are never dropped through an unloaded floor |
| 2.3 Physics | 🟡 | Own collision code for floors, walls and vehicles. No Rapier: nothing tumbles or breaks |
| 2.4 You | 🟡 | Walk, run, sit, stairs, jump, climb over fences. No crouching, no swimming |
| 2.5 Controls | 🟡 | Keyboard and mouse, gamepad, touch. Keys can be changed. The gamepad was never tried with a real one |
| 2.6 Saving | ✅ | Autosave, slots, export. A damaged save falls back to the one before |
| 2.7 Finding the way on foot | 🟡 | Real footpaths, crossings and the green man. Of 60 shop doors picked at random the test walked to 57. At the others the last metres lead into a wall, and you have to walk around the building |
| 2.8 Using things | ✅ | Doors, gates, counters, machines, seats. Opening hours count |
| 2.9 Driving and cycling | 🟡 | Car, taxi, van and bicycle, licence, speed limits, red lights, ERP, parking, fines. No mirrors, wipers or indicators that you work yourself, no motorcycle to ride |
| 2.10 Traffic | 🟡 | Cars follow lanes, lights and each other, near you only. Overtaking is simple. Makes are as common as LTA counts them: Toyota first, then Honda |
| 2.11 Traffic lights | ✅ | Every mapped signal works. Crossing directions are never green together. The lamps hang where LTA has them. For 85% of LTA's 43,427 lamps the lane or crossing they belong to was found, the others stay dark. 4,720 approaches without a lamp nearby got one |
| 2.12 Train timetable | 🟡 | First and last trains and peak hours. **The minutes between trains are estimates**, until you add LTA's timetable with your own free key |
| 2.13 Moving trains | ✅ | Smooth starts and stops on the real tracks. Trains do not delay each other |
| 2.14 Train interiors | ✅ | Seats, poles, line map, next station, the real city outside |
| 2.15 Stations | 🟡 | Gates, escalators, platform doors, displays, announcements. The halls are drawn by rule, not from real floor plans |
| 2.16 Riding the MRT | ✅ | Tap in, ride, change, tap out, with the right fare |
| 2.17 Buses | 🟡 | 801 of 802 route directions follow their real roads without a break, and buses can be late. About 700 buses in five places drove 20 minutes of rush hour without a jam. **The minutes between buses are estimates.** No bendy buses. The company of 601 of 605 services comes from OpenStreetMap. Which make of bus runs where is a guess from LTA's totals |
| 2.18 Taking a bus | ✅ | Tap, sit, upper deck, bell, tap out. Forgetting to tap out costs the full fare |
| 2.19 Fares | ✅ | The official fare table of the date in REFERENCE.md, with transfers and the early discount |
| 2.20 to 2.24 The phone | ✅ | 21 apps, battery, calls, dark mode. Every button was pressed by a test |
| 2.25 Ledger | ✅ | Every cent goes from one account to another |
| 2.26 Jobs | ✅ | Student, office, hawker, rider and bus captain, with payslip and CPF |
| 2.27 Shops | 🟡 | Food, groceries, clothes, electronics, clinic, cinema, gym and more. Stock never runs out |
| 2.28 Bills and home | ✅ | Rent, utilities, phone, insurance, savings, card, loan, car costs |
| 2.29 Needs | ✅ | Food, water, sleep, washing, mood, health. Can be made easier |
| 2.30 A day in Singapore | ✅ | The nine steps passed 10 times in a row, and every cent was accounted for |

## The airport and the ports

| | | What is there, and what is missing |
|---|---|---|
| Changi Airport | ✅ | Two runways, taxiways, stands and jet bridges from the map. About 490 planes a day land, roll to a gate and leave again, by a made-up timetable with made-up airlines |
| Your flight | ✅ | Ticket, check-in, passport control, gate, boarding, a seat at the window, take-off and landing over the real city. The hours above the clouds are skipped |
| Malaysia and Japan | 🟡 | Kuala Lumpur, Penang, Tokyo, Osaka and other cities can be booked. Over there is an airport hall with passport control and food, and days in the city are told in a few words. **The streets come with MalaySim and JapanSim**: [TRAVEL.md](../docs/TRAVEL.md) |
| Other countries | ⬜ | Their planes come and go. You cannot buy a ticket |
| Boats | ✅ | Bumboat to Pulau Ubin, ferries to St John's Island, Kusu and Desaru, from the real piers |
| Ports | 🟡 | Container cranes, stacks of boxes, ships at the quays and at anchor. The quays and piers are real. **Where cranes, boxes and ships stand is made up.** The cranes do not load, and you cannot enter the terminals |
| Seletar Airport, cruise ships | ⬜ | Seletar has no flights. No cruises |

## Part 3: realism

| Task | | What is there, and what is missing |
|---|---|---|
| 3.1 Measure first | ⬜ | Needs a real graphics card |
| 3.2 Materials | 🟡 | Drawn by rule in the graphics code: grain, paving slabs, wet floors, window glass that reflects the sky. No photographed surfaces |
| 3.3 Sun, sky, shadow | ✅ | The sun and moon stand where they do in Singapore |
| 3.4 Weather | ✅ | Cloud, rain, storms, wet roads, umbrellas |
| 3.5 Night | ✅ | Windows, lamps, signs, vehicles. Quieter late at night |
| 3.6 Buildings | 🟡 | Mapped outlines and roofs, tiled roofs, void decks, shopfronts, building sites with cranes. Glass towers have panes with frames, rooms behind them and reflections of the sky. Fronts are drawn by rule. See buildings.md for heights and hills.md for the ground |
| 3.7 Plants and animals | 🟡 | 8 kinds of trees with real trunks, branches and leaves, moving in the wind. They stand in parks, forests, along streets and between blocks, not on ports, aprons, creeks, roads or paths. Distant forests are drawn as one roof of leaves. Mynahs, pigeons, cats, monitor lizards, otters and egrets |
| 3.8 Signs and small things | 🟡 | Real street names and bus stop codes. Festive lights on Orchard Road, in Chinatown, Geylang Serai and Little India at the right time of year. Garden walls, fences, gates that open, car park barriers, hedges. Few loose objects |
| 3.9 to 3.11 Districts | 🟡 | Bishan, Orchard Road and Marina Bay work like the rest of the island. No hand-made extra detail except a few landmarks |
| 3.12 Interiors | 🟡 | Nearly every building can be entered, with rooms, stairs and lifts on every storey: [interiors.md](interiors.md). About 25 kinds of special rooms for shops, stations and homes. No real floor plans |
| 3.13 People | 🟡 | Microsoft's Rocketbox characters. **They are good game characters, not GTA VI quality.** Faces do not move |
| 3.14 A mix of people | 🟡 | Ages, clothes, sizes. No wheelchairs or prams |
| 3.15 Movement | 🟡 | Recorded movement for walking, running, sitting and talking. The speed of the steps follows the speed of the person, people keep left on the pavement and step around each other. Feet can still slide a little |
| 3.16 Crowds | ✅ | Near people in full, far people simple |
| 3.17 and 3.18 Homes, jobs, days | 🟡 | Everyone has a name, home, job and plan for the day. You cannot follow one stranger for a week |
| 3.19 and 3.20 Local behaviour | 🟡 | Green man, umbrellas, stepping aside, reacting to pushing and noise. Few situations |
| 3.21 Talking | 🟡 | Greetings, directions that are right, small talk from written lines. No free conversation, no moving lips |
| 3.22 Friends | ✅ | 20 friends with homes, stories, moods and messages. A friendship grows or fades |
| 3.23 and 3.24 Sound | ✅ | All made by the computer. No recordings |
| 3.25 Vehicles | 🟡 | Cars of five shapes, taxis, vans, minibuses, lorries, buses with one or two decks, some of them electric, ambulance, police. The shapes copy no real model. No breakdowns or road works |
| 3.26 First hour | 🟡 | Made, but no new player has tried it |
| 3.27 Settings | 🟡 | Text size, colours, captions, less motion, English and Japanese on the phone and menus. Buttons for the left or right hand. No Chinese, Malay or Tamil |
| 3.28 Speed and size | ⬜ | Not measured on a real computer |
| 3.29 Unreal Engine | ⬜ | Needs a strong PC |
| 3.30 Release | 🟡 | Web version. No Windows app |
