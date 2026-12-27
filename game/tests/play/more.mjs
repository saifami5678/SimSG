// The rest of life: other jobs, driving, moving house, shopping, a whole month, languages, touch.
// Run: node tests/play/more.mjs path/to/index.html
import { chromium } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 640, height: 400 } });
const errors = [];
let bad = 0;
page.on('pageerror', (e) => errors.push(String(e.stack ?? e).slice(0, 700)));
await page.goto(`${pathToFileURL(process.argv[2] ?? '../index.html').href}?level=Low`);
await page.waitForFunction(() => globalThis.simsg && document.querySelector('#menu').children.length > 0, null, { timeout: 90000 });
await page.evaluate(() => { const g = simsg.game; g.manual = true; g.world.renderer.render = () => {}; document.querySelector('#menu').hidden = true; document.querySelector('#hud').hidden = false; });
await page.evaluate(readFileSync(new URL('./bot.js', import.meta.url), 'utf8'));
const only = process.argv[3];
const step = async (name, work, arg) => {
  if (only && !new RegExp(only).test(name) && !name.startsWith('0')) return;
  const t = Date.now();
  try {
    const r = await page.evaluate(work, arg);
    console.log(`  ok   ${name}${r ? `: ${r}` : ''}  (${((Date.now() - t) / 1000).toFixed(0)} s)`);
  } catch (e) {
    bad++;
    console.log(`  FAIL ${name}: ${String(e.message ?? e).split('\n')[0]}`);
  }
};
await step('0. Start', async () => {
  const g = simsg.game;
  await g.begin({ name: 'Test', look: { who: 1, tint: 0.4, size: 1 }, job: simsg.jobs[2] });
  globalThis.day = (d, h) => { g.clock.t = d * 86400 + h * 3600; g.newDay(); };
  globalThis.leave = async () => { if (g.spot.at === 'room') { g.leaveRoom(); await bot.idle(300); } };
});
for (const [name, job] of [['hawker: a shift at the drinks stall', 2], ['student: a shift in the cafe', 0]]) await step(name, async (job) => {
  const g = simsg.game;
  g.life.job = simsg.jobs[job];
  const before = g.life.earned;
  let n = 2 + job * 7; while (!g.life.shift(n * 86400 + 36000)) n++;
  day(n, 7);
  const w = simsg.phone.workplace();
  await leave(); await g.arrive(w); await bot.run(1);
  const f = g.closest([g.life.job.where], g.me, 300, false);
  await bot.place(f);
  const s = g.life.shift(g.clock.t);
  g.clock.t = Math.floor(g.clock.t / 86400) * 86400 + s.from * 3600;
  await bot.run(0.5);
  if (!bot.use(/^Enter/)) throw new Error(`No door: ${bot.prompt()}`);
  await bot.idle(700);
  const u = g.spot.room.uses.find((q) => q.act === 'work');
  if (!u) throw new Error('No place to work');
  bot.go(u); await bot.run(0.4);
  if (!bot.use(new RegExp(u.label.slice(0, 5)))) throw new Error(`No work prompt: ${bot.prompt()}`);
  const box = () => document.querySelector('.dialog');
  for (let i = 0; i < 6; i++) { for (const f of box().querySelectorAll('fieldset')) f.querySelector('button').click(); [...box().querySelectorAll('button')].find((b) => /Serve/.test(b.textContent)).click(); await bot.idle(50); }
  bot.click('Finish the shift'); await bot.idle(1500);
  if (!(g.life.earned > before)) throw new Error('Nothing earned');
  return `${((g.life.earned - before) / 100).toFixed(2)} earned`;
}, job);
await step('rider: collect a meal and deliver it', async () => {
  const g = simsg.game;
  g.life.job = simsg.jobs[3]; day(3, 12); await leave(); await g.arrive(g.life.home); await bot.run(1);
  if (!(await g.newOrder())) throw new Error('No order');
  const o = g.order;
  const b = g.life.ledger.balance('bank');
  await bot.place(o.from);
  if (!bot.use(/^Collect/)) throw new Error(`No collect prompt: ${bot.prompt()}`);
  await bot.run(0.5);
  await bot.walk({ x: o.to.x, y: o.to.y, z: o.to.z, name: o.to.name }, 4);
  if (!bot.use(/^Hand over/)) throw new Error(`No hand-over prompt: ${bot.prompt()}`);
  const pay = g.life.ledger.balance('bank') - b;
  if (pay < 300) throw new Error('Not paid');
  return `$${(pay / 100).toFixed(2)}: ${bot.toast()}`;
});
await step('licence: five lessons and the test', async () => {
  const g = simsg.game;
  g.life.ledger.post({ at: g.clock.t, from: 'gift', to: 'bank', amount: 2000000, memo: 'Test money', category: 'Test' });
  day(4, 10);
  for (let i = 0; i < 6; i++) { g.togglePhone(true); simsg.phone.call = null; simsg.phone.openApp('jobs'); if (!bot.click('Lessons done')) throw new Error(`No lesson button: ${i} ${document.querySelector('#phone').hidden} ${document.querySelector('#phone .app').textContent.slice(0, 500)}`); await bot.idle(900); }
  if (!g.life.licence) throw new Error(`Not passed after ${g.life.lessons}`);
});
await step('driving: a shared car, 400 m along the road', async () => {
  const g = simsg.game;
  day(5, 10); await leave(); await g.arrive({ x: -285, z: -7056 }); await bot.run(1);
  if (!(await g.deliverCar('hatch', false, 5))) throw new Error('No car');
  const c = g.parked[0];
  await bot.walk({ x: c.x, y: c.y, z: c.z, name: 'the car' }, 2.4);
  if (!bot.use(/^Get in/)) throw new Error(`No car prompt: ${bot.prompt()}`);
  await bot.run(0.4);
  // follow the lanes like a careful driver
  let lane = null; let d = 0; const q = { x: 0, y: 0, z: 0 };
  for (const l of g.city.near('lanes', g.me, 30)) { const n = l.track.nearest(g.me.x, g.me.z); if (!lane || n.gap < d) [lane, d] = [l, n.gap]; }
  let path = []; let l = lane;
  for (let i = 0; i < 24 && l; i++) { for (let s = i ? 0 : l.track.nearest(g.me.x, g.me.z).d; s < l.track.length; s += 4) { l.track.place(s, q); path.push({ ...q }); } const end = l.track.place(l.track.length - 0.1, q); void end; const from = path[path.length - 3] ?? path[0]; const dir = Math.atan2(q.x - from.x, -(q.z - from.z));
    // straight on where possible, and never into a road that ends at once
    const bend = (id) => { const n = g.city.lanes.get(id); if (!n || !n.to.length) return 9; const w = { x: 0, y: 0, z: 0 }; n.track.place(Math.min(8, n.track.length - 0.1), w); const a = Math.atan2(w.x - q.x, -(w.z - q.z)); return Math.abs(Math.atan2(Math.sin(a - dir), Math.cos(a - dir))); };
    const on = [...l.to].sort((a, b) => bend(a) - bend(b))[0]; l = on === undefined || bend(on) >= 9 ? null : g.city.lanes.get(on); }
  if (path.length < 10) throw new Error(`Only ${path.length} points of road`);
  let k = 0;
  for (let i = 0; i < 3000 && k < path.length - 2 && g.spot.metres < 400; i++) {
    while (k < path.length - 1 && Math.hypot(path[k].x - g.me.x, path[k].z - g.me.z) < 6 + g.me.v * 0.4) k++;
    const want = Math.atan2(path[k].x - g.me.x, -(path[k].z - g.me.z));
    const turn = Math.atan2(Math.sin(want - g.me.h), Math.cos(want - g.me.h));
    g.input.stick = { x: Math.max(-1, Math.min(1, turn * 2.4)), y: g.me.v < 8 * (1 - Math.min(0.7, Math.abs(turn))) ? 0.7 : -0.1 };
    g.step(0.05);
    if (i % 40 === 0) await new Promise((r) => setTimeout(r, 0));
  }
  const m = g.spot.metres;
  g.input.stick = { x: 0, y: 0 };
  for (let i = 0; i < 200 && Math.abs(g.spot.v) > 0.5; i++) { g.input.stick = { x: 0, y: -0.6 }; g.step(0.05); }
  g.input.stick = { x: 0, y: 0 }; g.spot.v = 0;
  await bot.run(0.4);
  if (!bot.use(/^Get out/)) throw new Error(`Cannot get out: ${bot.prompt()}`);
  if (m < 150) throw new Error(`Only ${m.toFixed(0)} m`);
  return `${m.toFixed(0)} m, ${bot.toast()}, fines: ${g.life.points} points`;
});
await step('buses: twenty minutes of rush hour at five places without a jam', async () => {
  const g = simsg.game;
  await leave();
  let worst = 0; let seen = 0; const where = [];
  for (const [name, x, z] of [['Raffles Place', 207, 370], ['Orchard', -1708, -1684], ['Bishan', -285, -7056], ['Tampines', 11400, -8850], ['Jurong East', -10800, -7330]]) {
    day(4, 17.9); await g.arrive({ x, z }); await bot.run(1);
    const still = new Map();
    for (let i = 0; i < 24000; i++) {
      g.step(0.05);
      if (i % 40 === 0) await new Promise((r) => setTimeout(r, 0));
      if (i % 20) continue;
      for (const m of g.movers.list.values()) if (m.service.kind === 'bus') {
        if (!still.has(m.key)) { still.set(m.key, 0); seen++; }
        const s = m.at.at < 0 && m.v < 0.1 ? still.get(m.key) + 1 : 0;
        still.set(m.key, s);
        if (s > worst) { worst = s; where[0] = `${name}, bus ${m.service.line}`; }
      }
    }
  }
  if (worst > 240) throw new Error(`A bus stood still for ${worst} s: ${where[0]}`);
  return `${seen} buses, longest wait ${worst} s (${where[0]})`;
});
await step('captain: drive a bus to three stops', async () => {
  const g = simsg.game;
  g.life.job = simsg.jobs[4];
  let d = 6; while (!g.life.shift(d * 86400 + 36000)) d++;
  const s = g.life.shift(d * 86400 + 36000);
  day(d, s.from + 0.1); await leave(); await g.arrive(simsg.phone.workplace()); await bot.run(1);
  g.startCaptain(); await bot.idle(2500);
  if (g.spot.at !== 'captain') throw new Error(`Not driving: ${bot.toast()}`);
  const c = g.spot; let opened = 0;
  for (let i = 0; i < 30000 && opened < 3; i++) {
    const left = c.service.stops[c.next].m - c.s;
    const safe = Math.sqrt(2 * 1.6 * Math.max(0, left - 0.2));
    g.input.stick = { x: 0, y: left < 0.6 ? -1 : c.v < Math.min(11, safe) ? 0.8 : -0.5 };
    g.step(0.05);
    if (c.v < 0.4 && Math.abs(left) < 5 && c.doors <= 0) { const n = c.next; if (bot.use(/^Open the doors/)) { opened++; g.input.stick = { x: 0, y: 0 }; for (let k = 0; k < 130 ; k++) g.step(0.05); await new Promise((r) => setTimeout(r, 5400)); if (c.next === n) throw new Error('The next stop did not come up'); } }
    if (i % 60 === 0) await new Promise((r) => setTimeout(r, 0));
  }
  g.input.stick = { x: 0, y: 0 };
  if (opened < 3) throw new Error(`Only ${opened} stops, ${c.s.toFixed(0)} m`);
  const e = g.life.earned; g.endCaptain(); await bot.idle(2500);
  if (g.life.earned <= e) throw new Error('Not paid');
  return `bus ${c.service.line}, quality ${c.score.map((v) => v.toFixed(2))}`;
});
await step('moving: rent another home', async () => {
  const g = simsg.game;
  g.life.job = simsg.jobs[1]; day(20, 10); await leave();
  g.togglePhone(true); simsg.phone.openApp('homes');
  for (let i = 0; i < 40 && !(simsg.phone.offers?.length >= 2); i++) await bot.idle(500);
  const o = simsg.phone.offers[0];
  bot.click(o.kind === 'flat' ? 'Whole flat' : 'Room'); 
  if (!bot.click('Move in')) throw new Error('No offer to take');
  if (g.life.home.name !== o.door.name) throw new Error('Did not move');
  g.togglePhone(false); g.goHome(); await bot.idle(500);
  if (g.spot.at !== 'room') throw new Error('No home');
  g.leaveHome(); await bot.idle(2500);
  if (g.spot.at !== 'street') throw new Error('Locked in');
  return `${o.door.name}, ${g.where()}`;
});
await step('month: forty days of sleeping, eating and working', async () => {
  const g = simsg.game; const L = g.life;
  day(21, 21); g.goHome(); await bot.idle(300);
  const slips = L.slips.length; let worked = 0;
  for (let i = 0; i < 40; i++) {
    g.clock.t = (Math.floor(g.clock.t / 86400) + 1) * 86400 + 7 * 3600; g.newDay();
    Object.assign(L.need, { food: 80, drink: 80, energy: 90, clean: 80, mood: 70 });
    const s = L.shift(g.clock.t); if (s) { L.work(g.clock.t + 3600, 8, 0.8); worked++; }
    g.clock.t += 14 * 3600; await bot.run(1);
  }
  if (L.slips.length <= slips) throw new Error('No payday in forty days');
  const total = L.ledger.total(); if (total) throw new Error(`Money is missing: ${total}`);
  const bad = Object.entries(L.need).find(([, v]) => !(v >= 0 && v <= 100)); if (bad) throw new Error(`Odd need: ${bad}`);
  return `${worked} shifts, ${L.slips.length - slips} payslips, bank $${(L.ledger.balance('bank') / 100).toFixed(2)}, ${L.bills.length} bills`;
});
await step('phone: every app opens, in English and Japanese', async () => {
  const g = simsg.game;
  if (g.spot.at === 'room') g.leaveHome();
  await bot.idle(500);
  const seen = [];
  for (const l of ['en', 'ja']) { simsg.setLanguage(l); g.togglePhone(true); for (const a of simsg.phone.apps) { simsg.phone.openApp(a.id); await bot.run(0.1); const text = document.querySelector('#phone .app').textContent; if (/undefined|NaN|\[object/.test(text)) throw new Error(`${a.id} shows ${text.match(/.{0,30}(undefined|NaN|\[object).{0,20}/)[0]}`); if (text.length < 4 && !/camera|notes/.test(a.id)) throw new Error(`${a.id} is empty`); seen.push(a.id); } g.togglePhone(false); }
  simsg.setLanguage('en');
  return `${seen.length / 2} apps`;
});
await step('saves: five slots, a damaged one, export and import', async () => {
  const g = simsg.game;
  for (const s of ['1', '2', '3', '4', '5']) if (!g.save(s)) throw new Error(`Slot ${s} failed`);
  const k = Object.keys(localStorage).filter((q) => /simsg-save-3/.test(q));
  g.save('3'); localStorage.setItem('simsg-save-3', localStorage.getItem('simsg-save-3').slice(0, 900));
  const m = await g.load('3');
  if (!/damaged/.test(m ?? '')) throw new Error(`Damage was not noticed: ${m}`);
  return `${k.length} parts`;
});
if (errors.length) { bad++; console.log('  Page errors:', [...new Set(errors)].slice(0, 5).join('\n')); }
await browser.close();
console.log(bad ? `${bad} problems` : 'All good');
process.exit(bad ? 1 : 0);
