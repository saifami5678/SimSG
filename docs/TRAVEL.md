# Travelling between the worlds

SimSG has an airport and three ferry piers. You can fly to Malaysia and Japan today and spend days there. The cities over there are still a hall and a menu. **MalaySim and JapanSim will be games of their own**, and this page says how they join.

## What happens now

| | |
|---|---|
| Tickets | Phone, **Travel**. Cities in Malaysia and Japan can be booked. The other planes on the board only fly by |
| At Changi | Check in, passport control, gate, boarding, take-off over the real city |
| Over there | Passport control, food, and **Go into the city**: a day, two nights or four nights |
| Back | **Fly home**. Landing, passport control, out to the taxis |
| By boat | Bumboat to Pulau Ubin, ferry to St John's and Kusu, ferry to Desaru in Malaysia |

## Opening a sister world

1. Put the address into `worlds.js`, beside `index.html`:

   ```js
   globalThis.simWorlds = {
     malaysia: 'https://saifami5678.github.io/MalaySim/',
     japan: '',
   };
   ```

2. **Go into the city** in Kuala Lumpur or Penang then shows a new first choice: **Enter MalaySim**.

The two worlds must have the same beginning of the address (`https://saifami5678.github.io`), because a browser shows a page only what was stored by pages of the same site. Three repositories of one GitHub account with Pages turned on are enough.

## What SimSG hands over

Before the player leaves, SimSG saves the game and writes one record to `localStorage`, under **`simsg-traveller`**:

| Field | Example | Meaning |
|---|---|---|
| `version` | `1` | Raise it when the meaning of a field changes |
| `from`, `to` | `"SimSG"`, `"malaysia"` | Where the traveller comes from and goes to |
| `city`, `code` | `"Kuala Lumpur"`, `"KUL"` | The place of arrival. By ferry the code is `DSU`, for Desaru |
| `name` | `"Alex Tan"` | |
| `look` | `{ who, tint, size }` | Which of the 27 people, colour of the clothes, height |
| `at` | `691200` | Seconds since 26 December 2026, 0:00, Singapore time. Japan is one hour ahead |
| `cents` | `{ bank, cash }` | In Singapore cents |
| `currency` | `"SGD"` | The other world changes the money itself |
| `need` | `{ food, drink, energy, clean, mood, health }` | 0 to 100 |
| `nationality` | `"SG"` | |
| `arrivalCard` | `true` | Malaysia's digital arrival card was filled in |
| `returnOpen` | `true` | A way home is waiting |

## What SimSG wants back

The other world writes **`simsg-return`** and then opens SimSG again. When the player continues the saved life, SimSG reads the record once and deletes it:

```js
localStorage.setItem('simsg-return', JSON.stringify({
  version: 1,
  land: 'malaysia',          // or 'japan'
  at: 864000,                // the time now, counted as above
  spent: 25350,              // everything paid over there, in Singapore cents
  need: { food: 60, mood: 90 }, // only what changed
  note: 'Three days in Penang', // optional, shown once
}));
location.href = '../SimSG/';
```

The player stands at the airport over there again and flies home. A record that cannot be true is ignored: a time before the departure, a stay of more than 90 days, or a negative sum.

Code: `game/src/sim/passport.ts` and `game/src/play/travel.ts`. Tests: `game/tests/travel.test.ts` and `game/tests/play/travel.mjs`.

## Real and made up

- **Real:** runways, taxiways, most stands and gates, piers and ferry routes come from the map. The passenger fee at Changi, the visa rules and the ferry days are those published in December 2026.
- **Made up:** airlines, flight numbers, the timetable, ticket prices, and what a day abroad costs. No real airline or its colours are shown.
- **Simplified:** all halls are drawn by rule. Planes always use the same two runways in the same direction, and wind does not matter.
