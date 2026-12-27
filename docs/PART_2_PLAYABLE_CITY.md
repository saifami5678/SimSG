# Part 2: The Playable City

> **Status on 27 December 2026.** `[x]` works and was tested, `[~]` is partly there, `[ ]` is not made. What is missing in each: [game_audit.md](../reports/game_audit.md).

**Result:** you live in the city as a person. You walk, drive, ride real MRT and bus routes, use a working phone, and earn and spend money.

**Needs:** Part 1 finished (`data/out/` and `network.sqlite`).

**For Claude:** use the names in `REFERENCE.md` section 5 exactly. Test the rules (timetables, fares, money) as plain code without graphics. **Everything shown must work.** Art stays simple here. Part 3 makes it beautiful.

---

## A. Foundation

### [x] 2.1 Time and the game loop
1. Build `SimClock`: Singapore time, starting 26 December 2026. It can be paused.
2. **The clock runs at real speed**, so trains, buses and people move naturally and still match the timetable. When you sleep, work, wait or skip a ride, it fast-forwards at up to ×60.
3. Physics runs 60 times a second. City systems run 10 times a second. Drawing runs as fast as it can.
4. Mark weekdays, weekends and Singapore public holidays 🔎.

**Done when:** a full simulated day without graphics gives the same result twice from the same starting seed.

### [x] 2.2 Load the city around you
1. Build `TileStreamer`. It loads nearest first, and **further ahead when you move fast**.
2. Shift the world so you stay near zero. This stops shaking far from the origin.
3. If the ground ahead is not ready, vehicles slow down gently. A person is never dropped.

**Done when:** a scripted trip from Tuas to Changi at 90 km/h, and an MRT ride at 80 km/h, never touch an unloaded tile. A test with an artificially slow disk makes the vehicle slow down instead of falling.

### [~] 2.3 Physics
1. Use Rapier. Give roads, floors, stairs, walls and vehicles simple collision shapes.
2. Only tiles within 300 m have physics.
3. Moving vehicles carry the people inside them.

**Done when:** you can stand still in a braking bus without sliding through the wall, and walk the full length of a moving train.

### [~] 2.4 You, the person
1. Create a character: face, body, hair, clothes, name, age group, background.
2. Movement: walk, jog, sprint, climb stairs, sit, lean, crouch, swim. Speeds should feel human (walking about 1.4 m/s).
3. Camera: third person and first person. It never passes through walls.
4. Stamina, and light effects from heat and rain.

**Done when:** you can walk from Bishan station to Bishan–Ang Mo Kio Park, up and down stairs, without getting stuck.

### [~] 2.5 Controls
1. Support keyboard and mouse, gamepad and **touch**.
2. All keys can be changed. Prompts match the device in use.
3. One "use" button. The nearest usable thing is highlighted.

**Done when:** every action in Part 2 can be done with each of the three control types.

### [x] 2.6 Saving
1. Autosave every 5 minutes and on sleep. 5 manual slots. Export to a file.
2. Save the clock, position, money, phone, possessions, relationships, and **the vehicle you are in**.
3. Give save files a version number, and upgrade old ones automatically.

**Done when:** saving in a moving train and loading puts you in the same car of the same train, and a damaged save falls back to the previous one with a message.

---

## B. Moving around

### [x] 2.7 Finding the way on foot
1. Build walking areas for each tile from the path network, including stairs, lifts and station levels.
2. Pedestrians use crossings and obey the green man.
3. Offer routes by fastest, sheltered or step-free.

**Done when:** 1,000 random walking routes across the island all succeed or explain why not, for example "closed at night".

### [x] 2.8 Using things
1. One system for doors, lifts, escalators, buttons, seats, counters, ticket gates, top-up machines, vending machines and ATMs.
2. Everything has a state (open, closed, busy, broken) that other people can also change.
3. Opening hours are respected.

**Done when:** a scan of the pilot finds no usable-looking object without a working action.

### [~] 2.9 Driving and cycling
1. Drivable car, taxi, van, motorcycle and bicycle, with believable steering, braking and wet-road grip.
2. Mirrors, indicators, headlights, wipers, horn, dashboard, fuel or battery.
3. Rules: speed limits, red lights, ERP charges, parking fees, fines and demerit points 🔎.
4. A driving licence is needed for cars and motorcycles.

**Done when:** you can drive from Bishan to Marina Bay legally with no fines, and running a red light produces a fine in the bank app.

### [~] 2.10 Traffic
1. Vehicles follow lanes, keep safe distances, change lanes, give way to buses and stop for pedestrians.
2. Traffic volume changes by hour and road class. Roads near schools fill up at school times.
3. Distant traffic is only calculated as flow. It becomes real vehicles near you.

**Done when:** a 24-hour run in the pilot has no permanent jam, and peak hour is clearly slower than 3am.

### [x] 2.11 Traffic lights
1. Run every signal with phases, a green wave on main roads, and pedestrian buttons.
2. Countdown timers for the green man.

**Done when:** conflicting lanes are never green together at any junction on the island.

---

## C. Ridable trains

### [~] 2.12 The timetable
1. Load the train timetable from LTA's GTFS file. If a line is missing, use the headways in `REFERENCE.md` section 2.
2. Model first and last trains, weekend service, and trains returning to the depot.
3. Give each train an id, so that it is one physical train all day.

**Done when:** at 8:30am and at 2pm, trains per hour on each line match the timetable, and no train is on the tracks at 3am except in depots.

### [x] 2.13 How trains move
1. Trains follow the track with smooth acceleration, cruising and braking. Start with 1.0 m/s² and a top speed of 80 km/h (design values).
2. Keep safe gaps. A late train delays the ones behind it.
3. Stop within 0.3 m of the platform doors. Doors stay open 25 to 45 seconds, longer when crowded.

**Done when:** a full day on all 6 lines has no collisions, and end-to-end times are within 10% of the timetable.

### [x] 2.14 Train interiors
1. Build 6-, 4- and 3-car trains and LRT cars with seats, poles, priority seats, route maps and open walkways between cars. Use invented liveries.
2. Doors open on the correct side. Displays show the next station.
3. The view outside the window is the **real city going past**, or the tunnel wall.

**Done when:** on the elevated part of the North–South Line you can recognise your position from the window.

### [~] 2.15 Inside the station
1. Build the full path: street, exit, gate, escalator, platform, train.
2. Working gates, lifts, escalators, platform doors, arrival displays, help desk, toilets and top-up machine.
3. Announcements in 4 languages, with original wording and voices.
4. Stations open and close with the first and last train.

**Done when:** all 5 station layouts pass a scripted walk from the street to the train and back.

### [x] 2.16 Riding the MRT 🚩 Gate 2A
1. Tap in, wait, let others out first, board, sit or stand, change lines, tap out.
2. During the ride you can walk, sit, look outside, use your phone, or **skip to your stop**.
3. If you miss your stop, you simply carry on. At the last stop everyone must get off.
4. After the last train, the phone suggests a night bus, taxi or walk.

**Done when:** you complete **Bishan to Orchard to Marina Bay to Bayfront** with transfers and the correct fare, and a test that boards the last train ends safely outside the station.

---

## D. Bus rides

### [~] 2.17 Running the buses
1. Run all services from first to last bus, with the frequencies in the LTA data.
2. Buses drive in real traffic, so they can be late or bunch together.
3. Single-deck, double-deck and bendy buses, with invented liveries.
4. Distant buses move as simple points along the route. They become full buses near you.

**Done when:** a full day with all services finishes in under 10 minutes without graphics, and the arrival time on the phone matches the actual bus within 60 seconds when it is 5 minutes away.

### [x] 2.18 Taking a bus
1. Check the stop, flag down the right bus, board at the front, tap in and find a seat. The upper deck is open.
2. **Press the bell** or the bus may pass your stop. Tap out at the rear door.
3. Standing passengers sway. The driver waits for people who are running, sometimes.
4. A full bus does not let you on.

**Done when:** you can ride any 10 randomly chosen services from first to last stop, and forgetting to tap out charges the full fare 🔎.

### [x] 2.19 Paying fares
1. Build `FareEngine` with the table in `REFERENCE.md` section 3.
2. Combine bus and train legs into one journey under the transfer rules 🔎.
3. Handle: not enough balance, tapping in and out at the same station, a monthly pass, and the discount before 7:45am on weekdays.

**Done when:** all six example trips in `REFERENCE.md` section 3 give the exact fare, a 7:44am weekday train trip of 3 km costs 90 cents, and the balance can never go below zero.

---

## E. The smartphone

### [x] 2.20 The phone itself
1. Design an **original phone and system**: lock screen, home screen, notifications, quick settings, app switching, dark mode. Do not copy the look of a real brand.
2. You see it in the character's hand and can bring it up full screen. Time keeps passing.
3. Battery drains and charges. Signal varies. A cracked screen needs a repair.
4. Apps share one system for data, permissions and notifications, so new apps are easy to add.

**Done when:** you can walk while glancing at the phone, a call arrives on the lock screen, and a flat battery really turns it off.

### [x] 2.21 Maps and journey planner
1. Live map from your own map data, showing your position and direction.
2. Build `Planner` across walking, MRT, LRT, bus, taxi, cycling and driving. Sort by fastest, cheapest, least walking or sheltered.
3. Turn-by-turn directions, "leave now" alerts and saved places.

**Done when:** 200 random trips give a route you can actually complete, with predicted time within 20% of the time taken.

### [x] 2.22 Transport app
1. Live arrivals for any stop or station from `TransitFeed`, crowding, service status, and card balance.
2. Favourite stops, and an alarm before your stop.

**Done when:** every arrival shown belongs to a vehicle that exists in the city at that moment.

### [x] 2.23 Bank and payment app
1. Balances, transfers, scan-to-pay, bills, cards, statements, spending by category, savings goals and budget alerts.
2. All numbers come from the `Ledger`.

**Done when:** the statement total always equals the account balance, and paying at a stall updates the phone within 1 second.

### [x] 2.24 The other apps
Build each one fully before starting the next:
1. **Messages and calls:** with people you have met. Includes the occasional scam message you can block and report.
2. **Camera and gallery:** takes real pictures of the game, with zoom, selfie and night mode.
3. **Ride-hailing** and **food delivery:** a real driver or rider travels to you.
4. **Jobs, homes, shopping:** linked to section F.
5. **Weather, news, calendar, notes, clock, music, health, settings.** Weather and news describe what is really happening in the sim. Music uses licensed free tracks only.

**Done when:** an automatic tap-through of every button in every app finds no dead ends.

---

## F. Money

### [x] 2.25 The ledger
1. Build `Ledger` so that every payment moves money **from one account to another**. Money never appears or disappears.
2. Accounts: cash, bank, savings, credit card, transport card, CPF.
3. Store whole cents. Allow undo only through a refund entry.

**Done when:** after 100,000 random payments, the total of all accounts is unchanged.

### [x] 2.26 Earning
1. Choose a starting life: student with a part-time job, office worker, hawker helper, delivery rider or bus captain. Each has its own home, savings and schedule.
2. Jobs are **played**: cook and serve orders, deliver food, drive a real bus route, or complete office tasks. You can fast-forward the quiet hours.
3. Monthly pay with payslip, CPF 🔎 and tax 🔎. Lateness and quality matter.

**Done when:** each job can be done for a full game week and produces a correct payslip.

### [~] 2.27 Spending
1. Working shops: hawker stalls, kopitiam, supermarket, convenience store, clothes, electronics, pharmacy, cinema.
2. Prices start from `REFERENCE.md` section 4 and rise slowly over time.
3. Stock, queues, opening hours, receipts, refunds, cash with change, and card or phone payment.

**Done when:** a week of groceries, meals and transport can be bought in the pilot, and every receipt matches the ledger.

### [x] 2.28 Bills, home and big decisions
1. Rent a room or flat, with utilities, phone plan, insurance and subscriptions. Set up automatic payments.
2. Savings interest, credit card interest and late fees, a simple loan, and an emergency fund goal.
3. Owning a car includes COE, road tax, insurance, season parking and fuel 🔎, so the bus is often the smarter choice.
4. Running out of money has fair results: reminders, smaller choices, help from family or community support, and a way to recover.

**Done when:** a scripted careful player ends a 3-month run with savings, and a careless one ends in debt but can still recover.

### [x] 2.29 Daily needs
1. Hunger, thirst, energy, hygiene, mood and health. They change slowly and never nag.
2. Food, sleep, exercise, friends and nature improve them. Heat, overwork and illness lower them.
3. A clinic visit costs money and time.
4. A setting turns needs down or off.

**Done when:** a normal day of three meals and a night's sleep keeps everything healthy without extra effort.

---

## G. Prove it

### [~] 2.30 "A day in Singapore" 🚩 Gate 2B
Run this as an automatic test, **then play it yourself**:

1. Wake at home, shower, check the phone.
2. Buy kopi and breakfast. Pay by phone.
3. Tap in, take the MRT with one transfer, tap out.
4. Work a shift.
5. Use the planner to take a bus to dinner. Press the bell and alight.
6. Meet a friend, take a photo, send it.
7. Pay a bill, move $50 to savings.
8. Take the last train, then a taxi for the final stretch.
9. Save, reload, and check that everything is the same.

**Done when:** the test passes 10 times in a row, every cent is accounted for, the frame rate stays in budget, and `reports/part2_audit.md` lists no unfinished features.
