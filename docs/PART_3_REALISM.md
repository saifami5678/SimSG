# Part 3: The Realism

> **Status on 27 December 2026.** `[x]` works and was tested, `[~]` is partly there, `[ ]` is not made. What is missing in each: [game_audit.md](../reports/game_audit.md).

**Result:** a city that looks, sounds and behaves like Singapore, filled with people who have their own lives.

**Needs:** Part 2 finished and its day test passing.

**For Claude:** realism is judged by eye and by behaviour, so **every task ends with before and after screenshots** from the same fixed cameras in `reports/shots/`. After each task, run the day test (2.30) again and check the frame rate. If a feature does not fit the budget for this computer, add it to the High setting only.

---

## A. How the city looks

### [ ] 3.1 Measure first
1. Choose 12 fixed cameras: street, platform, train interior, bus, hawker centre, park, expressway, skyline. Each at noon, dusk, night and in rain.
2. Record frame time, triangles, draw calls and memory for each.
3. Create Low, Medium, High and Ultra settings. Pick one automatically on first start.

**Done when:** `reports/baseline.md` has all 48 shots and numbers.

### [~] 3.2 Realistic materials
1. Build a library of about 60 surfaces: asphalt (new, patched, wet), concrete, HDB paint, granite tiles, terrazzo, glass, steel, grass, bark, water, fabric, skin.
2. Use physically based materials with roughness and surface detail. Record the source of each in the licence ledger.
3. Add wear: tyre marks, water stains, faded paint, moss, chewing gum, manhole covers. Break up visible repetition.

**Done when:** no texture repeats noticeably in any of the 12 cameras.

### [x] 3.3 Sun, sky and shadow
1. Place the sun by Singapore's position, date and time. Days are nearly equal in length, and the noon sun is very high.
2. Realistic sky, tropical haze, tall clouds, moon.
3. Soft shadows near, simple shadows far, darkening in corners, and natural exposure when leaving a tunnel.

**Done when:** sunrise and sunset times are within 5 minutes of published times 🔎 for 4 dates.

### [x] 3.4 Weather
1. Sun, cloud, sudden heavy rain, thunderstorms and hazy days, in a pattern that fits the monsoon season.
2. Rain wets roads, forms puddles, runs down windows and drips from shelters. It dries slowly afterwards.
3. Weather affects traffic speed, bus delays, umbrellas, taxi demand and what people do.

**Done when:** a storm visibly moves people under shelter, slows traffic and shows on the weather app beforehand.

### [x] 3.5 The city at night
1. Every lamp post, window, shop, vehicle and signal gives light, using cheap light for distant ones.
2. Windows switch on and off with the lives of the people inside.
3. Reflections on wet roads and water. A recognisable Marina Bay skyline.

**Done when:** the night cameras stay in budget, and 4am is clearly darker and quieter than 9pm.

### [~] 3.6 Buildings that look built
1. Create a façade kit for each style from 1.20: HDB corridors, void decks, laundry poles, air-conditioner ledges, shophouse shutters and five-foot ways, glass towers, condo balconies.
2. Add shopfronts with invented brands and signs in several languages.
3. Show simple rooms behind windows, so glass is not flat.

**Done when:** three people who know Singapore can tell HDB, condo, shophouse and office apart from screenshots with no labels.

### [~] 3.7 Trees, plants and animals
1. Model at least 12 local plants, including rain tree, angsana, bougainvillea on overhead bridges, palms and ferns.
2. Leaves move in the wind. Fallen leaves gather and get swept.
3. Add mynahs, pigeons, cats, monitor lizards, otters and house geckos, with simple natural behaviour.

**Done when:** a walk through Bishan–Ang Mo Kio Park shows at least 4 kinds of animal behaving normally.

### [~] 3.8 Signs, screens and small details
1. Real street names, bus stop panels, station signs and maps. All text is readable.
2. Everyday objects: tissue packets on tables, tray return racks, recycling bins, notice boards, construction hoardings.
3. Seasonal decorations for Chinese New Year, Hari Raya, Deepavali, Christmas and National Day.

**Done when:** no sign in the 12 cameras is blurred, mirrored or misspelled.

---

## B. The hero districts

### [~] 3.9 Bishan: the heartland
Station and interchange, a mall, HDB blocks, a hawker centre, a school exterior, the park and river. This is where you live at the start.

**Done when:** you can spend a full game day here without seeing a repeated or unfinished building.

### [~] 3.10 Orchard Road: the shopping street
The tree-lined boulevard, underground links, malls you can enter, crossings, evening crowds and seasonal lights.

**Done when:** you can walk the street from end to end, with underground links working, inside the budget.

### [~] 3.11 Raffles Place to Marina Bay: the skyline
Office towers, the riverside, the waterfront promenade, bridges and gardens. Model landmark buildings as original simplified versions of their overall shape. 🔎 Check the rules for landmark images before publishing.

**Done when:** the skyline is recognisable from the promenade by day and night.

### [~] 3.12 Interiors 🚩 Gate 3A
Build complete, working interiors: HDB flat, room rental, hawker centre, kopitiam, supermarket, convenience store, mall, cinema, clinic, office, gym, library, 5 station layouts, bus interchange. Reuse them across the island with different layouts and contents.

*(Since 28 December: nearly every building on the map can be entered, on every storey. The rooms are made by rule. See `reports/interiors.md`.)*

**Done when:** all 14 kinds load in under 2 seconds with no loading screen, and **you have walked all three districts and approved them.**

---

## C. Realistic people

### [~] 3.13 Character quality
1. Start with the Microsoft Rocketbox people (115 characters, MIT licence). Upgrade skin, eyes, hair and cloth.
2. On Track B, use MetaHuman for the closest characters.
3. Four detail levels: close (full face and fingers), near, middle, far.

**Done when:** a close-up in conversation holds up at 1 m, and the far version costs under 300 triangles.

### [~] 3.14 A believable mix of people
1. Vary age, height, build, skin tone, hair, clothing, glasses, headscarves, turbans, uniforms, bags, prams, walking sticks and wheelchairs.
2. Use **overall population statistics** 🔎 so the mix fits Singapore.
3. Show everyone with respect. No stereotypes linking a group with a job, wealth or behaviour, and **no real people**.
4. Clothing fits the place, time and weather.

**Done when:** 100 people in one view contain no two identical ones.

### [~] 3.15 Natural movement
1. Blend walking, turning, stopping, sitting, carrying, eating, queueing, talking and phone use, from motion capture with a clear licence.
2. Feet plant properly on stairs and slopes. Heads and eyes turn to things that matter.
3. Give each person their own pace, posture and habits.

**Done when:** no foot slides more than 3 cm, and 20 people walking together are visibly out of step.

### [x] 3.16 Crowds without slowdown
1. Close people get full animation and thinking. Middle people get simple movement. Far people are drawn as instances.
2. Beyond that, people exist only as numbers in the schedule. Changing level never pops while you watch.
3. Follow the limits in `REFERENCE.md` section 6.

**Done when:** peak hour at a busy interchange stays in budget.

### [~] 3.17 A population with homes and jobs
1. Create an invented population. Each person has a home, household, job or school, income, budget, interests and friends.
2. Place homes and jobs using building use and size from Part 1.
3. Keep 5,000 detailed people (Low) to 50,000 (High). The rest of the island is modelled as groups.

**Done when:** you can pick any person, follow them for a week, and their life makes sense.

### [~] 3.18 Daily lives
1. Each person plans a day: school, work, meals, exercise, shopping, worship, family, rest.
2. They use the **same trains, buses, fares and prices as you**.
3. Plans change with weather, delays, tiredness, money and holidays.

**Done when:** station crowds rise in the morning and evening on weekdays and not on Sundays, without being scripted.

### [~] 3.19 Local behaviour
1. Queue properly. Let passengers alight first. Stand on the left of escalators.
2. Reserve hawker tables with tissue packets, return trays, share tables, order kopi in local terms.
3. Give up priority seats, open umbrellas, walk under shelter, wait for the green man (most of them).
4. Mix languages naturally, including Singlish, in friendly and accurate ways.

**Done when:** a local tester watches 10 minutes at a hawker centre and a station and reports nothing that feels wrong.

### [~] 3.20 Noticing and reacting
1. People see, hear and remember. They step aside, look up at noise, help someone who falls, film an incident, avoid a wet floor.
2. They react to how you act: staring, pushing, queue-jumping, kindness.
3. Staff and police respond in proportion when rules are broken.

**Done when:** 20 scripted situations each produce a sensible reaction from at least 3 nearby people.

### [~] 3.21 Conversation
1. Everyone can be greeted and asked for directions, the time or a suggestion. **Directions must be correct**, using the planner.
2. Named characters have written stories, moods and memories of you.
3. Optional: connect an AI model for free conversation. It must be off by default, with a clear cost notice, no key stored in the game, content filters, and written lines as backup.
4. Lip movement, gestures and eye contact match the speech.

**Done when:** you can talk to 50 strangers in a row without hearing the same line twice in the same way, and all directions given are walkable.

### [x] 3.22 Friends, family and neighbours
1. About 20 main characters with homes, routines, phones and changing relationships.
2. They call, invite, cancel, lend money, celebrate and remember.
3. Community events: block party, badminton game, festive visits.

**Done when:** a friendship can grow or fade over a game month because of your choices, and it shows in their messages.

---

## D. Sound and vehicles

### [x] 3.23 The sound of the city
1. Layered sound by place and time: birds at dawn, koel calls, cicadas, traffic, school bells, hawker clatter, rain on shelters, air-conditioners, distant trains.
2. Sound changes with walls, tunnels, distance and headphones.
3. Record it yourself or use clearly licensed sources, and add them to the ledger.

**Done when:** with eyes closed, a listener can tell a station, park, hawker centre and expressway apart.

### [x] 3.24 Trains and buses that feel real
1. Motor sound that follows speed, rail joints, tunnel wind, brakes, door chimes (original), cabin vibration.
2. Bus engine or electric hum, air brakes, ceiling vents, bell, rain on the windows.
3. Passengers sway, hold poles, doze, and stand up before their stop.

**Done when:** a blindfolded passenger could tell when the train is accelerating, braking and in a tunnel.

### [~] 3.25 Cars and streets that feel real
1. Upgrade vehicle models, paint, glass, interiors and lights, with invented makes.
2. A mix of private cars, taxis, vans, lorries, motorcycles, buses and electric vehicles 🔎.
3. Road works, breakdowns, minor accidents, ambulances, street cleaning, rubbish collection, delivery riders.

**Done when:** 10 minutes at a junction shows at least 6 of these without being repetitive.

---

## E. Finish and release

### [~] 3.26 A good first hour
1. A gentle start: move into a room, get a phone and transport card, meet a neighbour, take the first train.
2. Free play from then on, with optional goals: savings targets, visiting every station, friendships, career steps.
3. No long text. Teach by doing.

**Done when:** three people who have never seen the game reach their first MRT ride without help.

### [~] 3.27 Settings for everyone
Text size, colour-blind modes, subtitles, reduced motion, one-hand controls, simple controls, volume by type, and language (English and Japanese first, then Chinese, Malay and Tamil).

**Done when:** the day test can be completed with subtitles only, and with one hand only.

### [ ] 3.28 Speed and size
1. Find and fix the 10 slowest places. Remove memory leaks.
2. Play for 3 hours without a crash or growing memory use.
3. Offer the detailed districts as optional downloads.

**Done when:** all 12 cameras meet the budget for this computer on Low, and the basic game is under 1.5 GB.

### [ ] 3.29 Track B: moving to Unreal Engine 5 (optional)
Only with a PC of about 32 GB RAM, 8 GB or more graphics memory and 500 GB free.
1. Install the current stable UE5 and create an open world project with large world coordinates.
2. Import the Part 1 tiles by the same tile names, and use Nanite for buildings and roads.
3. Load `network.sqlite` to rebuild lanes, tracks and stops as splines.
4. Move the rules (timetable, fares, ledger, schedules) over **with their tests**, so results match Track A.
5. Use Lumen for light, MetaHuman for main characters, and the Mass system for crowds.
6. Do Bishan first. Compare it with Track A before moving anything else.

**Done when:** the Bishan day test passes in Unreal with the same fares, times and balances.

### [~] 3.30 Release check 🚩 Gate 3B
1. **Function:** run the day test from 5 different starting homes. Scan every object and app button for dead ends.
2. **Legal:** every asset is in the ledger, the OpenStreetMap credit is on the opening screen, the map database is available on request, and no real logos, banknotes, people or protected sites appear.
3. **Privacy:** no personal data is collected. Saves stay on the player's device.
4. **Package:** a web version and a Windows app, each tested on a clean computer.
5. Write `reports/release.md` with known problems, honestly listed.

**Done when:** all five are complete, and **you have played a full game week and enjoyed it.**
