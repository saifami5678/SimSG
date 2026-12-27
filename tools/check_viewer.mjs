// Checks OPEN_MAP.html in a real browser (tasks 1.24 to 1.27) and writes reports/viewer_checks.json.
//   node tools/check_viewer.mjs [folder with OPEN_MAP.html] [folder for pictures]
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

const root = resolve(new URL('..', import.meta.url).pathname);
const page = resolve(process.argv[2] ?? root);
const pictures = resolve(process.argv[3] ?? `${root}/reports/places`);
const build = process.env.SGSIM_BUILD ?? `${process.env.HOME}/sgsim-build`;
const { chromium } = createRequire(`${build}/game/package.json`)('@playwright/test');
const browser = await chromium.launch({ executablePath: process.env.CHROME, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const tab = await (await browser.newContext({ viewport: { width: 1280, height: 720 }, reducedMotion: 'reduce' })).newPage();
const errors = [];
tab.on('pageerror', (e) => errors.push(e.message));
tab.on('console', (m) => m.type() === 'error' && errors.push(m.text().slice(0, 300)));
const out = {};
let start = Date.now();
await tab.goto(`${pathToFileURL(page)}/OPEN_MAP.html?detail=Medium`);
await tab.waitForFunction(() => window.sg?.map.frames > 0);
out.openMs = Date.now() - start;
await tab.evaluate(() => (sg.map.paused = true));
const settle = () => tab.waitForFunction(() => { const c = sg.map.city; c.update(sg.map.camera.position, 1e9); return c.loading === 0 && c.ready.length === 0; }, null, { timeout: 90000 });

// ---- 1.25: 50 random street names, 20 of them in short form
const long = JSON.parse(readFileSync(`${root}/shared/short_forms.json`, 'utf8'));
const short = {};
for (const [s, l] of Object.entries(long)) if (!l.includes(' ') && (!short[l] || s.length < short[l].length)) short[l] = s;
const streets = await tab.evaluate(() => sg.streets);
let seed = 65;
const dice = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const shorten = (name) => name.split(' ').map((w) => (short[w.toLowerCase()] ? short[w.toLowerCase()][0].toUpperCase() + short[w.toLowerCase()].slice(1) : w)).join(' ');
const picks = [];
const can = streets.filter((s) => shorten(s[0]) !== s[0]);
while (picks.length < 20) picks.push([shorten((picks.at(-1), can[Math.floor(dice() * can.length)])[0])]);
for (const p of picks) p.push(can.find((s) => shorten(s[0]) === p[0]));
while (picks.length < 50) { const s = streets[Math.floor(dice() * streets.length)]; picks.push([s[0], s]); }
out.search = { tried: 0, right: 0, wrong: [] };
for (const [typed, want] of picks) {
  await tab.fill('#q', typed);
  await tab.press('#q', 'Enter');
  const got = await tab.evaluate(() => ({ name: document.querySelector('#card-name').textContent, x: sg.map.controls.target.x, z: sg.map.controls.target.z }));
  const ok = Math.hypot(got.x - want[1], got.z - want[2]) < 40 || shorten(got.name) === shorten(want[0]);
  out.search.tried++;
  if (ok) out.search.right++;
  else out.search.wrong.push([typed, want[0], got.name]);
}

// ---- 1.24: how long one tile takes, from packed text to finished shapes
await tab.evaluate(() => sg.map.flyTo(0, -7000, 60000, 0.3, true));
await settle();
out.tile = await tab.evaluate(async () => {
  const c = sg.map.city;
  const ms = [];
  await c.packs.tile('58_73');
  await c.packs.tile('60_73');
  for (let e = 58; e < 62; e++) for (let n = 73; n < 77; n++) {
    const t = performance.now();
    const tile = await c.packs.tile(`${e}_${n}`);
    c.add_(`${e}_${n}`, tile, true);
    ms.push(performance.now() - t);
  }
  let triangles = 0, roads = 0;
  for (const t of c.tiles.values()) for (const m of t.group.children) triangles += (m.geometry.index?.count ?? 0) / 3;
  for (const t of [...c.tiles.values()]) c.drop(t);
  c.version++;
  return { mean: ms.reduce((a, b) => a + b) / ms.length, worst: Math.max(...ms), triangles };
});

// ---- 1.26: from Tuas to Changi, low over the ground
await tab.evaluate(() => { sg.map.flyTo(-23500, -2500, 500, 1.1, true); });
await settle();
out.flight = await tab.evaluate(async () => {
  const { map } = sg;
  const [a, b] = [[-23500, -2500], [16500, -6800]];
  const steps = 700; // 40 km at about 57 m a frame: a jet at take-off speed
  const work = [];
  let bare = 0, holes = 0;
  for (let i = 0; i <= steps; i++) {
    const x = a[0] + ((b[0] - a[0]) * i) / steps, z = a[1] + ((b[1] - a[1]) * i) / steps;
    map.camera.position.set(x, 220, z);
    map.controls.target.set(x + 200, 10, z);
    const t = performance.now();
    map.city.update(map.camera.position);
    map.pools.update(map.camera.position, [...map.city.tiles.values()], map.city.version);
    work.push(performance.now() - t);
    if (map.city.height(x, z) === null) bare++;
    if (!map.far.visible || !Number.isFinite(map.land(x, z))) holes++;
    await new Promise((r) => setTimeout(r, 12));
  }
  work.sort((p, q) => p - q);
  return { frames: steps + 1, median: work[steps >> 1], p95: work[Math.floor(steps * 0.95)], worst: work.at(-1), withoutDetailBelow: bare, holes, tilesKept: map.city.tiles.size };
});

// ---- 1.27: twenty tricky places
await tab.evaluate(() => { document.querySelector('#close').click(); document.body.classList.add('riding'); }); // hides the panels
mkdirSync(pictures, { recursive: true });
const places = [
  ['01 BKE and PIE junction', 103.7914, 1.3496, 800, 0.8, 0.4], ['02 Jurong East', 103.7423, 1.3331, 380, 0.95, 0.8], ['03 Dhoby Ghaut', 103.8456, 1.2990, 420, 0.95, 0.3], ['04 Marina Bay', 103.8580, 1.2835, 1100, 1.05, 1.9],
  ['05 Changi Airport', 103.9880, 1.3570, 1300, 0.9, 0.4], ['06 Sengkang LRT loop', 103.8953, 1.3917, 520, 0.95, 0.5], ['07 Punggol LRT loop', 103.9022, 1.4052, 520, 0.95, 0.5], ['08 Bishan station and depot', 103.8484, 1.3510, 460, 1.0, 0.5],
  ['09 Tunnel mouth of the CTE', 103.8445, 1.3110, 240, 1.0, 0.9], ['10 KPE and PIE junction', 103.8768, 1.3202, 700, 0.8, 0.2], ['11 Raffles Place', 103.8515, 1.2839, 520, 0.95, 0.9], ['12 Clarke Quay and the river', 103.8465, 1.2895, 360, 0.95, 0.4],
  ['13 Woodlands Checkpoint', 103.7690, 1.4440, 620, 0.9, 0.2], ['14 Tuas Link', 103.6370, 1.3405, 420, 1.0, 0.6], ['15 Bukit Timah Hill', 103.7764, 1.3547, 900, 1.15, 0.7], ['16 Sentosa Gateway', 103.8235, 1.2590, 700, 1.0, 0.3],
  ['17 Bukit Panjang LRT', 103.7620, 1.3785, 420, 1.0, 0.5], ['18 Orchard Road', 103.8330, 1.3035, 420, 0.95, 0.6], ['19 Tampines', 103.9455, 1.3535, 520, 0.95, 0.4], ['20 Paya Lebar', 103.8926, 1.3178, 420, 0.95, 0.4],
];
out.places = {};
for (const [name, lon, lat, d, tilt, turn] of places) {
  await tab.evaluate(([lon, lat, d, tilt, turn]) => { const p = sg.toWorld(lon, lat); sg.map.flyTo(p.x, p.z, d, tilt, true, turn); }, [lon, lat, d, tilt, turn]);
  await settle();
  out.places[name] = await tab.evaluate(() => { sg.map.frame(); sg.map.frame(); return sg.map.info.triangles; });
  await tab.screenshot({ path: `${pictures}/${name}.jpg`, type: 'jpeg', quality: 72 });
}
out.errors = errors;
writeFileSync(`${root}/reports/viewer_checks.json`, JSON.stringify(out, null, 1));
console.log(JSON.stringify(out, null, 1));
await browser.close();
