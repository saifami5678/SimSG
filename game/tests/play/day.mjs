// "A day in Singapore": plays one full day in the finished page, step by step, and checks every cent.
// Run: node tests/play/day.mjs path/to/index.html [times] [first]
import { chromium } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const page0 = pathToFileURL(process.argv[2] ?? '../index.html').href;
const times = Number(process.argv[3] ?? 1);
const exe = process.env.CHROME;
const browser = await chromium.launch({ executablePath: exe || undefined, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
let bad = 0;
const first = Number(process.argv[4] ?? 0);
for (let run = first; run < first + times; run++) {
  const page = await browser.newPage({ viewport: { width: 640, height: 400 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e.stack ?? e).slice(0, 700)));
  await page.goto(`${page0}?level=Low`);
  await page.waitForFunction(() => globalThis.simsg && document.querySelector('#menu').children.length > 0, null, { timeout: 90000 });
  await page.evaluate(() => { const g = simsg.game; g.manual = true; g.world.renderer.render = () => {}; document.querySelector('#menu').hidden = true; document.querySelector('#hud').hidden = false; });
  await page.evaluate(readFileSync(new URL('./bot.js', import.meta.url), 'utf8'));
  const step = async (name, work, arg) => {
    const t = Date.now();
    try {
      const r = await page.evaluate(work, arg);
      console.log(`  ok   ${name}${r ? `: ${r}` : ''}  (${((Date.now() - t) / 1000).toFixed(0)} s)`);
      return true;
    } catch (e) {
      bad++;
      console.log(`  FAIL ${name}: ${String(e.message ?? e).split('\n')[0]}`);
      return false;
    }
  };
  console.log(`Day ${run + 1} of ${first + times}`);
  await step('1. Wake up at home and shower', async (seed) => {
    const g = simsg.game;
    await g.begin({ name: 'Test', look: { who: 1, tint: 0.4, size: 1 }, job: simsg.jobs[1] });
    g.clock.t = 2 * 86400 + 6.6 * 3600 + seed * 61;
    g.day = 2;
    bot.start = g.life.ledger.total();
    const u = g.spot.room.uses.find((q) => q.act === 'shower');
    bot.go(u); await bot.run(0.4);
    if (!bot.use(/shower/i)) throw new Error(`No shower: ${bot.prompt()}`);
    await bot.idle(1500);
    if (g.life.need.clean < 99) throw new Error('Not clean');
    g.press('phone'); await bot.run(0.5);
    if (document.querySelector('#phone').hidden) throw new Error('No phone');
    bot.click('Unlock'); g.press('phone');
    return `${g.where()}`;
  }, run);
  await step('2. Kopi and breakfast downstairs, paid by phone', async () => {
    const g = simsg.game;
    const door = g.spot.room.uses.find((q) => q.act === 'leave');
    bot.go(door); await bot.run(0.4);
    if (!bot.use(/./)) throw new Error('No door');
    await bot.idle(900);
    if (g.spot.at !== 'street') throw new Error('Still at home');
    const f = g.closest(['hawker', 'food', 'cafe'], g.me, 1200);
    await bot.place(f);
    if (!bot.use(/^Enter/)) throw new Error(`No food prompt: "${bot.prompt()}"`);
    await bot.idle(700);
    const u = g.spot.room.uses.find((q) => q.act === 'shop');
    bot.go(u); await bot.run(0.4);
    if (!bot.use(/./)) throw new Error('No counter');
    const before = g.life.ledger.balance('bank');
    const goods = [...document.querySelectorAll('.good')];
    goods[0].click(); (goods.find((q) => /Kopi|white|tea/i.test(q.textContent)) ?? goods[1]).click();
    const paid = before - g.life.ledger.balance('bank');
    if (paid <= 0) throw new Error('Nothing was paid');
    bot.click('Leave the counter');
    const out = g.spot.room.uses.find((q) => q.act === 'leave');
    bot.go(out); await bot.run(0.4); bot.use(/./); await bot.idle(700);
    if (g.spot.at !== 'street') throw new Error('Still inside');
    return `$${(paid / 100).toFixed(2)} at ${f.name || f.kind}`;
  });
  await step('3. By train to Raffles Place, with a change of line', async () => {
    const g = simsg.game;
    const goal = g.play.station('Bayfront').exits[0];
    const list = g.planner.plan({ name: 'Here', x: g.me.x, z: g.me.z }, { name: 'Bayfront', x: goal.x, z: goal.z }, g.clock.t);
    const it = list.find((q) => q.steps.filter((s) => s.kind === 'train').length === 2 && !q.steps.some((s) => s.kind === 'bus')) ?? list.find((q) => q.steps.some((s) => s.kind === 'train'));
    const card = g.life.ledger.balance('card');
    await bot.follow(it);
    const paid = card - g.life.ledger.balance('card');
    if (paid !== it.cost) throw new Error(`Fare ${paid}, planner said ${it.cost}`);
    return `${it.label}, fare $${(paid / 100).toFixed(2)}, as the planner said`;
  });
  await step('4. Work a shift in the office', async () => {
    const g = simsg.game;
    const goal = g.play.station('Raffles Place').exits[0];
    await g.arrive(goal); await bot.run(0.5);
    const t = Math.max(g.clock.t, 2 * 86400 + 8.8 * 3600);
    g.clock.t = t;
    let d = null;
    await g.city.around(g.me, 330);
    for (const q of g.city.near('doors', g.me, 260)) if (q.style === 5 && (!d || Math.hypot(q.x - g.me.x, q.z - g.me.z) < Math.hypot(d.x - g.me.x, d.z - g.me.z))) d = q;
    if (!d) throw new Error('No office tower');
    await bot.walk({ x: d.x, y: d.y, z: d.z, name: d.name }, 2.5);
    if (!bot.use(/go up/)) throw new Error(`No office prompt: "${bot.prompt()}"`);
    await bot.idle(700);
    const u = g.spot.room.uses.find((q) => q.act === 'work');
    bot.go(u); await bot.run(0.4);
    if (!bot.use(/./)) throw new Error('No desk');
    for (let i = 0; i < 9 && document.querySelector('.dialog'); i++) { const c = document.querySelector('.dialog .choice'); c.click(); await bot.idle(60); }
    await bot.idle(1500);
    if (!(g.life.earned > 0)) throw new Error('Nothing earned');
    return `${bot.toast().slice(0, 70)}`;
  });
  await step('5. By bus to dinner, with the bell', async () => {
    const g = simsg.game;
    const out = g.spot.room?.uses.find((q) => q.act === 'leave');
    if (out) { bot.go(out); await bot.run(0.4); bot.use(/./); await bot.idle(700); }
    let done = null;
    for (const f of g.play.places.filter((q) => q.kind === 'hawker' && q.name && Math.hypot(q.x - g.me.x, q.z - g.me.z) > 1200 && Math.hypot(q.x - g.me.x, q.z - g.me.z) < 5200)) {
      const it = g.planner.plan({ name: 'Here', x: g.me.x, z: g.me.z }, { name: f.name, x: f.x, z: f.z }, g.clock.t).find((q) => q.steps.filter((s) => s.service).length === 1 && q.steps.some((s) => s.kind === 'bus'));
      if (it) { done = [f, it]; break; }
    }
    if (!done) throw new Error('No bus trip found');
    const card = g.life.ledger.balance('card');
    await bot.follow(done[1]);
    const paid = card - g.life.ledger.balance('card');
    if (paid !== done[1].cost) throw new Error(`Fare ${paid}, planner said ${done[1].cost}`);
    return `bus ${done[1].label} to ${done[0].name}, $${(paid / 100).toFixed(2)}`;
  });
  await step('6. Meet a friend, take a photo, send it', async () => {
    const g = simsg.game;
    const h = g.closest(['hawker'], g.me, 1500);
    g.social.meetings.push({ id: 'hafiz', at: g.clock.t + 600, place: 'hawker', text: '', state: 'yes' });
    await bot.place(h);
    if (!bot.use(/^Enter/)) throw new Error(`No hawker prompt: "${bot.prompt()}"`);
    await bot.idle(700);
    if (!bot.use(/^Meet Hafiz/)) { await bot.run(0.5); if (!bot.use(/^Meet Hafiz/)) throw new Error(`Hafiz is not there: "${bot.prompt()}"`); }
    await bot.idle(1500);
    if (!g.social.meetings.some((m) => m.state === 'met')) throw new Error('Not met');
    g.render = ((r) => function (dt) { r.call(this, dt); })(g.render);
    const shot = g.photo(); await bot.run(0.2); await shot;
    if (!g.photos.length) throw new Error('No photo');
    g.togglePhone(true); simsg.phone.openApp('photos');
    document.querySelector('.album button').click();
    bot.click('Hafiz');
    if (!g.life.notes.some((n) => n.mine && n.text.startsWith('data:image'))) throw new Error('Photo was not sent');
    g.togglePhone(false);
    const out = g.spot.room.uses.find((q) => q.act === 'leave');
    bot.go(out); await bot.run(0.4); bot.use(/./); await bot.idle(700);
    return `met, ${g.photos.length} photo sent`;
  });
  await step('7. Pay a bill and move $50 to savings', async () => {
    const g = simsg.game;
    const L = g.life.ledger;
    g.togglePhone(true); simsg.phone.openApp('bank');
    const s = L.balance('savings');
    const bills = g.life.bills.filter((b) => !b.paid).length;
    if (!bot.click(g.life.bills.find((b) => !b.paid).name)) throw new Error('No bill in the app');
    if (!bot.click('Pay now')) throw new Error('No pay button');
    if (g.life.bills.filter((b) => !b.paid).length !== bills - 1) throw new Error('Bill still open');
    bot.click('Move money'); bot.click('$50.00');
    if (L.balance('savings') - s !== 5000) throw new Error('Savings did not grow');
    for (const a of ['bank', 'cash', 'card', 'savings', 'cpf']) if (L.statement(a).closing !== L.balance(a)) throw new Error(`Statement of ${a} is wrong`);
    g.togglePhone(false);
    return 'statement adds up';
  });
  await step('8. The last train, then a taxi', async () => {
    const g = simsg.game;
    const s = g.play.services.find((q) => q.line === 'NSL' && q.stops.some((x) => g.play.stations[x.place].name === 'Orchard') && g.play.stations[q.stops.at(-1).place].name !== 'Marina South Pier');
    const a = s.stops.findIndex((x) => g.play.stations[x.place].name === 'Orchard');
    const st = g.play.stations[s.stops[a].place];
    await g.arrive(st.exits[0]); await bot.run(0.5);
    // the last train that calls here tonight
    let t = Math.max(g.clock.t, 2 * 86400 + 22.5 * 3600);
    let last = null;
    for (let i = 0; i < 80; i++) { const n = g.play.transit.next(s, a, t); if (!n || g.play.transit.eta(n, a) > 3 * 86400 + 2 * 3600) break; last = n; t = g.play.transit.eta(n, a) + 5; }
    g.clock.t = g.play.transit.eta(last, a) - 420;
    if (g.life.ledger.balance('card') < 500) g.life.ledger.post({ at: g.clock.t, from: 'bank', to: 'card', amount: 2000, memo: 'Card top-up', category: 'Transport' });
    await bot.train(s, a, a + 3);
    await bot.out(g.me);
    const home = g.life.home;
    await g.takeTaxi({ name: home.name, x: home.x, z: home.z }); await bot.idle(300);
    if (Math.hypot(g.me.x - home.x, g.me.z - home.z) > 90) throw new Error('The taxi went somewhere else');
    return `home at ${document.querySelector('#clock').textContent || 'night'}`;
  });
  await step('9. Save, load, and everything is the same', async () => {
    const g = simsg.game;
    const look = () => JSON.stringify([g.clock.t, g.life.ledger.accounts, g.life.need, g.life.bills, g.life.friends, g.spot.at, Math.round(g.me.x), Math.round(g.me.z), g.photos.length, g.life.notes.length]);
    const a = look();
    if (!g.save('1')) throw new Error('Could not save');
    g.clock.t += 5000; g.life.need.food = 1; g.me.x += 50;
    const m = await g.load('1');
    if (m) throw new Error(m);
    if (look() !== a) throw new Error(`Different after loading:\n${a}\n${look()}`);
    const total = g.life.ledger.total();
    if (total !== 0) throw new Error(`Money is missing: ${total}`);
    return 'every cent is accounted for';
  });
  if (errors.length) { bad++; console.log('  Page errors:', errors.slice(0, 3).join('\n')); }
  await page.close();
}
await browser.close();
console.log(bad ? `${bad} problems` : 'All good');
process.exit(bad ? 1 : 0);
