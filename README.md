# SimSG: a life in Singapore

Walk every street of Singapore, ride the MRT and the buses, use a working phone, earn and spend money, and get to know the neighbours. It runs in a web browser. There is nothing to install.

## Play it on this computer

1. On the GitHub page, press the green **Code** button, then **Download ZIP** (about 145 MB).
2. **Unzip it completely.** In Windows: right-click the file, then *Extract All*.
3. Double-click **`index.html`**.

Keep the folders `map_tiles`, `city_data` and `people` and the file `worlds.js` beside `index.html`: the city and its people are in there.

**You need** a current version of Chrome, Edge or Firefox, with 8 GB of memory. Any laptop from about 2018 can run it on Low. A graphics card gives you longer views and more people. The game picks a level by itself, and you can change it in Settings.

### Or play it from a link

In this repository: **Settings → Pages → Branch: `main`, folder `/ (root)` → Save**. After a few minutes the game is at `https://saifami5678.github.io/SimSG/`.

## Keys

| Key | What it does | Key | What it does |
|---|---|---|---|
| **W A S D** | Walk, drive | **P** | Phone |
| **Mouse** (click the picture first) | Look around | **M** | Map |
| **E** | Use, enter, board, talk | **V** | First or third person |
| **Q** | Next choice, when there are several | **K** | Skip to your stop |
| **Shift** | Run | **C** | Sit or stand up |
| **T** (hold) | Let time run | **H** | Bus bell, horn |
| **F** | Get in or out of a car | **Space** | Jump, climb over a fence |
| **Esc** | Menu, save | | |

Gamepads and touch screens work too. All keys can be changed.

## Going into buildings

Walk up to almost any building and it opens: a door stands open on the side of the nearest street or path, and there are rooms, stairs, lifts and people inside. HDB blocks have their lifts on the open ground floor: press **E** in front of one and choose a level. Shops, stations and your own home still open with **E** at their door.

## Your first day

1. You wake up in a room in Bishan. Walk to the door and press **E**.
2. Have breakfast at a shop near the block.
3. Open the phone (**P**), then **Maps**. Look for *Raffles Place* and press **Start**. Blue arrows on the ground show the way.
4. At the station: **tap in**, take the **escalator** for your line, wait, board. Press **K** to skip to your stop, then get off and **tap out**.
5. Go into an office tower and work your shift. You are paid on the last day of the month.

The game saves by itself every five minutes and when you sleep. To move a life to another computer: **Esc → Save game → Export save file**.

## Flying abroad, and boats

1. Open the phone, then **Travel**. Choose a city in **Malaysia** or **Japan** and a flight, and buy the ticket.
2. Go to **Changi Airport** by train, bus or taxi, two hours before. Press **E** at the terminal.
3. **Check in**, go through passport control, walk to your gate and board. Look out of the window during take-off. **K** skips ahead.
4. Over there: passport, food, and **Go into the city** for a day or some nights. Then **Fly home**.

A **bumboat** goes from Changi Point to Pulau Ubin all day (cash only). **Ferries** go from Marina South Pier to St John's Island and Kusu, and from Tanah Merah to Desaru in Malaysia.

The streets of Malaysia and Japan belong to two games that do not exist yet, **MalaySim** and **JapanSim**. The door is ready: [docs/TRAVEL.md](docs/TRAVEL.md).

## What is in this folder

| | |
|---|---|
| `index.html` | The game |
| `map.html` | The map alone: fly over the island and look for any street |
| `worlds.js` | The addresses of MalaySim and JapanSim, empty until they exist |
| `map_tiles/`, `city_data/`, `people/` | The city, its traffic network, and 27 people |
| `docs/` | The plan in three parts |
| `reports/` | What was checked, and what did not pass |
| `game/`, `pipeline/`, `tools/` | The source code. `cd game && npm install && npm run play` builds the game |

## What is real and what is not

- **Real:** streets, buildings, tracks, stations, exits, bus stops, bus routes, station names, fares from 26 December 2026, public holidays, sunrise and sunset. At Changi: runways, taxiways, stands and gates. At sea: piers and ferry routes.
- **Roads and pavements** have the exact outline of LTA's kerbs, and the grass ends there. Where LTA has no kerb, the width comes from the map.
- **Traffic lights** stand where LTA has them. Which light belongs to which lane is worked out from its place: 85% could be matched.
- **Made up:** shops, brands, food prices, people, friends and phone apps. Also airlines, flight numbers, the timetable, ticket prices, and the ships and containers in the ports.
- **Estimated:** how often each train and bus comes. The real timetable needs a free key from LTA DataMall.
- **Building outlines** are the mapped ones, to within a few centimetres of the source.
- **Building heights** are recorded for one building in three: every HDB block, and most towers in the centre. The tallest towers have their published height. Nobody has published the rest, so the map works them out from similar buildings nearby, their shape and what may be built on the land. In the map, click a building to see which kind it is. The numbers are in [reports/buildings.md](reports/buildings.md).
- **Hills:** 71 hills have their listed height. The slopes and smaller hills come from satellite heights with the trees taken off, and can be a few metres wrong: [reports/hills.md](reports/hills.md).
- **Fronts** (windows, doors, signs) are drawn by rule and do not copy the real ones.
- **Inside the buildings:** the outline, the height and the number of storeys are the map's. Where the rooms, stairs and furniture are is a rule for each kind of building, because nobody publishes floor plans. Protected places stay closed. Details: [reports/interiors.md](reports/interiors.md).
- **Fences and gates:** fences, walls and gates that OpenStreetMap has are where they really are. The walls around houses follow the real plots of URA's Master Plan, and the fences around condominiums, schools and factories follow their mapped outlines. What they look like, and where a house has its gate, is a rule.
- **Cars and buses:** how common each make is comes from the Land Transport Authority's count for 2025. The shapes are this project's own and copy no real model. Which company runs a bus service comes from OpenStreetMap.
- What works and what is missing in the game: [reports/game_audit.md](reports/game_audit.md).

Map © OpenStreetMap contributors. Contains information from LTA DataMall and data.gov.sg. All sources: [LICENCES.md](LICENCES.md). This is an independent project, and no agency or company endorses it.
