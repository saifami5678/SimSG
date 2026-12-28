// A journey: buy a ticket, check in, board, fly over the city, stay abroad, come home. Then a bumboat to Pulau Ubin.
// Run: node tests/play/travel.mjs path/to/index.html [folder for pictures]
import { chromium } from '@playwright/test';
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const shots = process.argv[3];
const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: shots ? { width: 960, height: 540 } : { width: 640, height: 400 } });
const errors = [];
let bad = 0;
page.on('pageerror', (e) => errors.push(String(e.stack ?? e).slice(0, 700)));
page.on('console', (m) => m.type() === 'error' && !/ERR_FILE_NOT_FOUND|Failed to load/.test(m.text()) && errors.push(m.text().slice(0, 500)));
await page.goto(`${pathToFileURL(process.argv[2] ?? '../index.html').href}?level=${shots ? 'Medium' : 'Low'}`);
await page.waitForFunction(() => globalThis.simsg && document.querySelector('#menu').children.length > 0, null, { timeout: 90000 });
await page.evaluate(() => {
  const g = simsg.game;
  g.manual = true;
  const r = g.world.renderer;
  const real = r.render.bind(r);
  globalThis.drawing = false;
  r.render = (s, c) => { if (drawing) real(s, c); };
  document.querySelector('#menu').hidden = true;
  document.querySelector('#hud').hidden = false;
  document.body.classList.remove('title');
});
await page.evaluate(readFileSync(new URL('./bot.js', import.meta.url), 'utf8'));
const only = process.argv[4];
const step = async (name, work, arg) => {
  const t = Date.now();
  try {
    const r = await page.evaluate(work, arg);
    console.log(`  ok   ${name}${r ? `: ${r}` : ''}  (${((Date.now() - t) / 1000).toFixed(0)} s)`);
  } catch (e) {
    bad++;
    console.log(`  FAIL ${name}: ${String(e.message ?? e).split('\n')[0]}`);
  }
};
let n = 0;
const shot = async (name, ms = 5000) => {
  if (!shots) return;
  const url = await page.evaluate(async (ms) => {
    const g = simsg.game;
    const end = performance.now() + ms;
    while (performance.now() < end) { g.step(0.001); await new Promise((r) => setTimeout(r, 4)); }
    drawing = true;
    g.world.renderer.shadowMap.needsUpdate = true;
    g.step(0.001);
    g.step(0.001);
    const u = g.world.canvas.toDataURL('image/jpeg', 0.88);
    drawing = false;
    return u;
  }, ms);
  writeFileSync(`${shots}/t${String(n++).padStart(2, '0')}-${name}.jpg`, Buffer.from(url.split(',')[1], 'base64'));
};

await step('0. Start', async () => {
  const g = simsg.game;
  await g.begin({ name: 'Test', look: { who: 1, tint: 0.4, size: 1 }, job: simsg.jobs[1] });
  g.life.ledger.post({ at: g.clock.t, from: 'world', to: 'bank', amount: 500000, memo: 'Test', category: 'Start' });
  g.life.ledger.post({ at: g.clock.t, from: 'world', to: 'cash', amount: 5000, memo: 'Test', category: 'Start' });
  globalThis.day = (d, h) => { g.clock.t = d * 86400 + h * 3600; g.newDay(); };
  // press a choice that may not be the first one
  globalThis.choose = (re) => { g.look(); const c = g.choices.find((q) => re.test(q.text)); if (!c) throw new Error(`No ${re}: ${g.choices.map((q) => q.text).join(' | ')}`); c.go(); };
  globalThis.walkTo = (act) => { const u = g.spot.room.uses.find((q) => q.act === act); if (!u) throw new Error(`No ${act} here`); Object.assign(g.me, { x: g.spot.o.x + u.x, z: g.spot.o.z + u.z + 0.2 }); g.cam.yaw = g.me.h = 0; };
  globalThis.quiet = async () => { for (let i = 0; i < 60; i++) await bot.idle(100); };
  // look out of the window beside the seat
  globalThis.window_ = (yaw, pitch) => { const s = g.spot; g.cam.yaw = g.travels.pose.h + Math.sign(s.cabin.seats[s.seat].x) * yaw; g.cam.pitch = pitch; };
  day(8, 9);
});
await step('the phone sells tickets to Malaysia and Japan', async () => {
  const g = simsg.game;
  const T = g.travels;
  if (!T.air) throw new Error('No airport');
  g.togglePhone(true); simsg.phone.openApp('travel');
  const text = document.querySelector('#phone').textContent;
  for (const w of ['Kuala Lumpur', 'Penang', 'Tokyo', 'Osaka', 'Pulau Ubin']) if (!text.includes(w)) throw new Error(`${w} is missing`);
  globalThis.flight = T.next('KUL').find((q) => q.off > g.clock.t + 3 * 3600);
  const cost = T.price(flight, g.clock.t);
  if (!T.book(flight)) throw new Error('Not booked');
  if (!T.trip || T.trip.code !== 'KUL') throw new Error('No trip');
  T.fillCard();
  g.togglePhone(false);
  return `${flight.number}, terminal ${T.trip.terminal}, gate ${T.trip.gate}, $${(cost / 100).toFixed(2)}`;
});
await step('into the terminal', async () => {
  const g = simsg.game;
  g.leaveRoom();
  const to = g.travels.goal();
  await g.arrive(to);
  g.clock.t = flight.off - 2.2 * 3600;
  await bot.run(1);
});
await shot('kerb', 9000);
await step('check in', async () => {
  const g = simsg.game;
  Object.assign(g.me, { x: g.travels.goal().x, z: g.travels.goal().z });
  await bot.idle(300);
  choose(/^Enter Changi Airport/);
  await bot.idle(900);
  if (g.spot.at !== 'room' || g.spot.info.kind !== 'terminal') throw new Error(`Not inside: ${g.spot.at}`);
});
await shot('hall', 1500);
await step('immigration', async () => {
  const g = simsg.game;
  walkTo('depart'); choose(/^Go through/); await bot.idle(200);
  if (g.travels.trip.stage !== 'booked') throw new Error('Came through without a boarding pass');
  walkTo('checkin'); choose(/^Check in/); await bot.idle(200);
  if (g.travels.trip.stage !== 'checked') throw new Error('Not checked in');
  bot.click('Thank you');
  walkTo('depart'); choose(/^Go through/); await bot.idle(1500);
  if (g.spot.info.kind !== 'airside') throw new Error(`Now in ${g.spot.info.kind}`);
  if (g.life.stamps.length !== 1) throw new Error('No stamp');
});
await shot('airside', 1500);
await step('the gate', async () => {
  const g = simsg.game;
  walkTo('gate'); choose(/^Walk to your gate/); await bot.idle(1500);
  if (g.spot.info.kind !== 'lounge') throw new Error(`Now in ${g.spot.info.kind}`);
  walkTo('board'); choose(/^Show your boarding pass/); await bot.idle(200);
  if (g.spot.at !== 'room') throw new Error('Boarded too early');
  walkTo('waitgate'); choose(/^Wait here/); await bot.idle(1500);
});
await step('look out', async () => {
  const g = simsg.game;
  const s = g.play.airport.air.stands[flight.stand];
  g.cam.yaw = g.me.h = Math.atan2(s.x - g.me.x, -(s.z - g.me.z)); g.cam.first = true;
});
await shot('lounge', 12000);
await step('board', async () => {
  const g = simsg.game;
  g.cam.first = false;
  walkTo('board'); choose(/^Show your boarding pass/); await bot.idle(1500);
  if (g.spot.at !== 'flight') throw new Error(`Now ${g.spot.at}`);
  const save = JSON.parse(JSON.stringify(g.data()));
  await g.restore(save);
  if (g.spot.at !== 'flight') throw new Error('A save in the plane does not work');
  return `${g.spot.cabin.seats.length} seats, ${g.where()}`;
});
await shot('cabin', 9000);
await step('push back and take-off', async () => {
  const g = simsg.game;
  g.travels.skip(); await bot.idle(900);
  for (let i = 0; i < 400; i++) g.step(0.05);
  if (g.clock.t < flight.off) throw new Error('Too early');
});
await shot('taxi', 7000);
await step('outside view', async () => { const g = simsg.game; g.cam.first = false; g.cam.pitch = -0.1; g.cam.yaw += 2.4; });
await shot('outside', 5000);
await step('up', async () => {
  const g = simsg.game;
  g.cam.first = true;
  g.travels.skip(); await bot.idle(900);
  let top = 0;
  for (let i = 0; i < 1300; i++) { g.step(0.05); if (i % 50 === 0) await new Promise((r) => setTimeout(r, 0)); }
  top = g.me.y;
  if (top < 100) throw new Error(`Only ${top.toFixed(0)} m high`);
  window_(1.3, -0.25);
  return `${top.toFixed(0)} m, ${(g.travels.speed() * 3.6).toFixed(0)} km/h`;
});
await shot('up', 14000);
await step('higher', async () => {
  const g = simsg.game;
  for (let i = 0; i < 1500; i++) { g.step(0.05); if (i % 50 === 0) await new Promise((r) => setTimeout(r, 0)); }
  window_(1.45, -0.3);
  return g.where();
});
await shot('higher', 14000);
await step('arrive in Kuala Lumpur', async () => {
  const g = simsg.game;
  g.travels.skip(); await bot.idle(2200);
  if (g.spot.at !== 'room' || g.spot.info.kind !== 'abroad') throw new Error(`Now ${g.spot.at}`);
  const took = (g.clock.t - flight.off) / 60;
  if (took < 60 || took > 95) throw new Error(`The flight took ${took.toFixed(0)} minutes`);
  return `${took.toFixed(0)} minutes`;
});
await shot('kul', 1500);
await step('passport, food, the city', async () => {
  const g = simsg.game;
  walkTo('passport'); choose(/^Show your passport/); await bot.idle(1500);
  if (!g.spot.paid || g.life.stamps.length !== 2) throw new Error('Not let in');
  const z = g.me.z - g.spot.o.z; if (z > 4) throw new Error('Still in front of the desks');
  walkTo('bag'); choose(/^Take your bag/); await bot.idle(1200);
  walkTo('shop'); choose(/^Order something/); await bot.idle(100);
  if (!document.querySelector('.dialog').textContent.includes('Nasi kandar')) throw new Error('No food');
  document.querySelector('.dialog button').click(); bot.click('Leave the counter');
  const before = g.clock.t;
  walkTo('city'); choose(/^Go into the city/); await bot.idle(100);
  if (!/MalaySim/.test(document.querySelector('.dialog').textContent)) throw new Error('Nothing about MalaySim');
  if (!localStorage.getItem('simsg-traveller')) throw new Error('No record for the next world');
  const c = [...document.querySelectorAll('.dialog button')].find((b) => /two nights/.test(b.textContent)); c.click(); await bot.idle(2200);
  const nights = (g.clock.t - before) / 86400;
  if (nights < 1.5) throw new Error('No time passed');
  if (g.life.need.mood < 60) throw new Error(`A sad holiday: mood ${g.life.need.mood.toFixed(0)}`);
  return `${nights.toFixed(1)} days, mood ${g.life.need.mood.toFixed(0)}, record ${localStorage.getItem('simsg-traveller').length} letters`;
});
await step('a sister world sends the traveller back', async () => {
  const g = simsg.game;
  const [t, bank] = [g.clock.t, g.life.ledger.balance('bank')];
  localStorage.setItem('simsg-return', JSON.stringify({ version: 1, land: 'malaysia', at: t + 86400 * 1.5, spent: 4321, need: { food: 55 } }));
  await g.restore(JSON.parse(JSON.stringify(g.data()))); await bot.idle(2200);
  if (Math.abs(g.clock.t - t - 86400 * 1.5) > 600) throw new Error(`Time is ${((g.clock.t - t) / 86400).toFixed(2)} days later`);
  const paid = g.life.ledger.entries?.filter?.((e) => /MalaySim/.test(e.memo)).reduce((a, e) => a + e.amount, 0);
  if (paid !== undefined && paid !== 4321) throw new Error(`Paid ${paid}`);
  if (Math.abs(g.life.need.food - 55) > 2) throw new Error(`Food ${g.life.need.food}`);
  if (localStorage.getItem('simsg-return')) throw new Error('It would count twice');
  return `$${((bank - g.life.ledger.balance('bank')) / 100).toFixed(2)} less in the bank`;
});
await step('fly home', async () => {
  const g = simsg.game;
  walkTo('home'); choose(/^Fly home/); await bot.idle(100);
  document.querySelector('.dialog button').click(); await bot.idle(2200);
  if (g.spot.at !== 'flight' || g.spot.way !== 'in') throw new Error(`Now ${g.spot.at}`);
  for (let i = 0; i < 3000; i++) { g.step(0.05); if (i % 50 === 0) await new Promise((r) => setTimeout(r, 0)); }
  window_(1.3, -0.2);
  return g.where();
});
await shot('approach', 14000);
await step('land and get home', async () => {
  const g = simsg.game;
  g.travels.skip(); await bot.idle(900);
  for (let i = 0; i < 1200; i++) { g.step(0.05); if (i % 50 === 0) await new Promise((r) => setTimeout(r, 0)); }
  const v = g.travels.speed();
  g.travels.skip(); await bot.idle(900);
  g.step(0.05);
  choose(/^Get off/); await bot.idle(1800);
  if (g.spot.at !== 'room' || g.spot.info.kind !== 'arrivals') throw new Error(`Now ${g.spot.at}`);
  walkTo('passport'); choose(/^Show your passport/); await bot.idle(1300);
  walkTo('city'); choose(/^Go out/); await bot.idle(2500);
  if (g.spot.at !== 'street') throw new Error(`Now ${g.spot.at}`);
  if (g.travels.trip) throw new Error('The journey is not over');
  const d = Math.hypot(g.me.x - 15100, g.me.z + 7300);
  if (d > 2200) throw new Error('Not at the airport');
  return `${g.life.stamps.map((s) => `${s.land}${s.out ? ' out' : ' in'}`).join(', ')}; rolled at ${(v * 3.6).toFixed(0)} km/h after landing`;
});
await step('Tokyo on a wide plane', async () => {
  const g = simsg.game;
  const T = g.travels;
  const q = T.next('HND')[0];
  if (!T.book(q)) throw new Error('Not booked');
  g.clock.t = q.off - 1500; g.newDay();
  T.trip.stage = 'cleared';
  T.sit(q, 'out');
  for (let i = 0; i < 20; i++) g.step(0.05);
  g.cam.yaw = g.travels.pose.h + 0.35; g.cam.pitch = -0.05;
  return `${g.spot.cabin.seats.length} seats, ${q.number}`;
});
await shot('wide', 8000);
await step('arrive in Tokyo', async () => {
  const g = simsg.game;
  g.travels.cruise(g.spot); await bot.idle(2000);
  if (g.spot.info?.extra?.country !== 'japan') throw new Error('Not in Japan');
  walkTo('passport'); choose(/^Show your passport/); await bot.idle(1300);
  return g.where();
});
await shot('hnd', 1500);
await step('come back from Tokyo', async () => {
  const g = simsg.game;
  walkTo('home'); choose(/^Fly home/); await bot.idle(100);
  document.querySelector('.dialog button').click(); await bot.idle(2500);
  g.travels.getOff(); await bot.idle(1800);
  walkTo('passport'); choose(/^Show your passport/); await bot.idle(1300);
  walkTo('city'); choose(/^Go out/); await bot.idle(2500);
  if (g.travels.trip) throw new Error('The journey is not over');
});
await step('a bumboat to Pulau Ubin', async () => {
  const g = simsg.game;
  const r = g.play.harbour.routes.find((q) => q.hull === 'bumboat');
  const [dep] = g.play.harbour.next(r, 0, Math.floor(g.clock.t / 86400) * 86400 + 86400 + 10 * 3600, 1);
  g.clock.t = dep - 200; g.newDay();
  const at = { x: 0, y: 0, z: 0 };
  r.track.place(0, at);
  await g.arrive({ x: at.x, y: 2, z: at.z });
  await bot.run(0.5);
  const d = Math.hypot(g.me.x - at.x, g.me.z - at.z);
  choose(/^Board the bumboat/); await bot.idle(300);
  if (g.spot.at !== 'boat') throw new Error(`Now ${g.spot.at}`);
  return `${d.toFixed(0)} m from the boat`;
});
await shot('bumboat', 12000);
await step('under way', async () => {
  const g = simsg.game;
  for (let i = 0; i < 700; i++) { g.step(0.5 / 10); if (i % 50 === 0) await new Promise((r) => setTimeout(r, 0)); }
  g.clock.t += 200; g.step(0.05);
  const save = JSON.parse(JSON.stringify(g.data())); await g.restore(save);
  if (g.spot.at !== 'boat') throw new Error('A save on the boat does not work');
  return g.where();
});
await shot('sea', 9000);
await step('ashore on Ubin', async () => {
  const g = simsg.game;
  g.travels.skip(); await bot.idle(900);
  for (let i = 0; i < 1000 && g.spot.at === 'boat'; i++) { g.step(0.05); if (i % 50 === 0) await new Promise((r) => setTimeout(r, 0)); }
  if (g.spot.at === 'boat') { choose(/^Step ashore/); }
  await bot.idle(2500);
  if (g.spot.at !== 'street') throw new Error(`Now ${g.spot.at}`);
  await bot.run(1);
  return `${g.me.x.toFixed(0)}, ${g.me.y.toFixed(1)}, ${g.me.z.toFixed(0)}; land ${g.world.land(g.me.x, g.me.z).toFixed(1)}`;
});
await shot('ubin', 9000);
await step('the island ferry from Marina South Pier', async () => {
  const g = simsg.game;
  g.clock.t = Math.floor(g.clock.t / 86400) * 86400 + 86400 + 9.8 * 3600; g.newDay();
  const d = g.travels.doors.find((q) => q.name === 'Marina South Pier');
  await g.arrive(d); await bot.run(0.5);
  Object.assign(g.me, { x: d.x, z: d.z }); await bot.idle(200);
  choose(/^Enter Marina South Pier/); await bot.idle(900);
  walkTo('sail'); choose(/^Go on board/); await bot.idle(200);
  if (g.spot.at === 'boat') throw new Error('On board without a ticket');
  walkTo('ferry'); choose(/^Buy a ferry ticket/); document.querySelector('.dialog button').click(); await bot.idle(100);
  walkTo('sail'); choose(/^Go on board/); await bot.idle(400);
  const wait = [...document.querySelectorAll('.dialog button')].find((b) => /Wait/.test(b.textContent)); if (wait) wait.click();
  await bot.idle(1800);
  if (g.spot.at !== 'boat') throw new Error(`Now ${g.spot.at}`);
  return g.where();
});
await shot('ferry', 9000);
if (errors.length) { bad++; console.log('Errors:', [...new Set(errors)].slice(0, 6)); }
await browser.close();
console.log(bad ? `${bad} problems` : 'All good');
process.exit(bad ? 1 : 0);
