import { Vector3 } from 'three';
import { credits, mapFile, services, servicesAt, stops } from './data';
import { toWorld } from './geo';
import { HEIGHT_FROM, HOUSES } from './look';
import { BRIDGE, CHECK, FUTURE, type Hit as RoadHit, SIDING, STYLES, TUNNEL } from './network';
import { Ride } from './ride';
import { type House, MapScene, pinHeight, type Quality, QUALITY, type Street } from './scene';
import { SearchIndex } from './search';

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

/** The detail level is remembered in the browser, or in the address where a browser keeps nothing. */
function startQuality(): Quality {
  const wanted = new URLSearchParams(location.search).get('detail') ?? remembered();
  const phone = matchMedia('(pointer: coarse)').matches && Math.min(innerWidth, innerHeight) < 600;
  return QUALITY.find((q) => q.name === wanted) ?? QUALITY[phone || (navigator.hardwareConcurrency ?? 4) <= 4 ? 0 : 1]!;
}
function remembered(): string | null {
  try {
    return localStorage.getItem('sg-detail');
  } catch {
    return null;
  }
}
const map = new MapScene($<HTMLCanvasElement>('view'), startQuality());

// ---- places ----
const bishan = toWorld(103.84842, 1.35085);
const orchard = toWorld(103.83417, 1.30384);
const marina = toWorld(103.8545, 1.2847);
const go: Record<string, (instant?: boolean) => void> = {
  island: (now) => map.flyTo(-3000, -8800, innerWidth < innerHeight ? 74000 : 51000, 0.72, now),
  bishan: () => map.flyTo(bishan.x, bishan.z, 620, 1.05, false, 0.5),
  orchard: () => map.flyTo(orchard.x, orchard.z, 700, 1.05),
  marina: () => map.flyTo(marina.x, marina.z, 1500, 1.12, false, 1.2),
  top: () => map.flyTo(map.controls.target.x, map.controls.target.z, map.camera.position.distanceTo(map.controls.target), 0.02),
};
$('places').addEventListener('click', (e) => go[(e.target as HTMLElement).dataset.go ?? '']?.());
go.island!(true);

// ---- the card about what was tapped ----
const { counts, stations, streets } = mapFile.header;
type StreetRow = (typeof streets)[number];
type Station = (typeof stations)[number];
const streetByName = new Map(streets.map((s) => [s[0], s]));
const busLines = mapFile.lines('bus', 0.2);
const rideLines = mapFile.lines('ride', 0.1);
const rides = mapFile.header.rides ?? [];
const buses = mapFile.header.buses ?? [];
const LINE_NAME: Record<string, string> = {
  NSL: 'North South Line', EWL: 'East West Line', NEL: 'North East Line', CCL: 'Circle Line', DTL: 'Downtown Line', TEL: 'Thomson-East Coast Line', BPLRT: 'Bukit Panjang LRT', SKLRT: 'Sengkang LRT', PGLRT: 'Punggol LRT',
  SENTOSA: 'Sentosa Express', SKYTRAIN: 'Changi Airport Skytrain',
};
const CODE_LINE: Record<string, string> = {
  NS: 'NSL', EW: 'EWL', CG: 'EWL', NE: 'NEL', CC: 'CCL', CE: 'CCL', DT: 'DTL', DE: 'DTL', TE: 'TEL', BP: 'BPLRT', SE: 'SKLRT', SW: 'SKLRT', STC: 'SKLRT', PE: 'PGLRT', PW: 'PGLRT', PTC: 'PGLRT',
};
let service: string | null = null;
let stop: number | null = null;
let road: { hit: RoadHit | null; street: StreetRow | null } | null = null;
let close: House | Street | null = null;
let station: Station | null = null;

function plural(n: number, word: string): string {
  return `${n.toLocaleString('en')} ${word}${n === 1 ? '' : 's'}`;
}

function button(text: string, act: () => void): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = text;
  b.addEventListener('click', act);
  return b;
}
function note(text: string): void {
  const p = document.createElement('p');
  p.className = 'note';
  p.textContent = text;
  $('card-body').append(p);
}

/** Everything the map knows about one building. */
function houseFacts({ tile, number: i }: House): [string, string[]] {
  const [style, high, text, info] = [tile.get('houseStyle'), tile.get('houseHigh'), tile.get('houseText'), tile.get('houseInfo')];
  const look = HOUSES[style[i]!]!;
  const [block, name] = [tile.text(text[i * 2]!), tile.text(text[i * 2 + 1]!)];
  const [from, year, storeys] = [info[i * 3]!, info[i * 3 + 1]!, info[i * 3 + 2]!];
  const facts = [from === 8 ? 'Under construction' : name && block ? `${look.name}, number ${block}` : look.name];
  const guess = from === 3 || from === 6 || from === 8;
  if (storeys) facts.push(`${guess ? 'About ' : ''}${plural(storeys, 'storey')}`);
  const tall = Math.round(high[i]! / 10 + (tile.get('houseCrown')[i * 2] ?? 0) / 4);
  facts.push(`${guess ? 'About ' : ''}${tall} m tall, from ${HEIGHT_FROM[from]}${guess && from !== 8 ? '. Nobody has published the real height' : ''}`);
  if (year) facts.push(`Built in ${1900 + year}`);
  return [name || (block ? `Block ${block}` : look.name), facts];
}
function streetFacts({ tile, number: i }: Street): [string, string[], string] {
  const [info, name] = [tile.get('edgeInfo'), tile.text(tile.get('edgeName')[i]!)];
  const [style, flags, wide, , lanes, speed] = Array.from({ length: 6 }, (_, k) => info[i * 6 + k]!) as [number, number, number, number, number, number];
  const [ahead, back] = [lanes & 15, lanes >> 4];
  const look = STYLES[style]!;
  const facts = [look.label, flags & 4 ? `${plural(ahead, 'lane')}, one way` : `${plural(ahead + back, 'lane')}, two ways`, `${(wide / 5).toFixed(1)} m wide`];
  if (flags & 8) facts.push('Has a bus lane');
  if (flags & 2) facts.push('On a bridge or flyover');
  if (speed) facts.push(`Speed limit ${speed} km/h`);
  return [name || `${look.label} with no name`, facts, flags & 16 ? 'From LTA. OpenStreetMap does not have this road yet.' : 'From OpenStreetMap. Width measured from LTA kerbs where they exist.'];
}

function drawCard(): void {
  $('card').hidden = stop === null && service === null && road === null && close === null && station === null;
  const body = $('card-body');
  body.replaceChildren();
  if (stop !== null) {
    const s = stops[stop]!;
    const here = servicesAt.get(stop) ?? [];
    $('card-name').textContent = s.name;
    $('card-sub').textContent = `${s.road}. Stop ${s.code}. ${plural(here.length, 'service')}.`;
    const chips = document.createElement('div');
    chips.className = 'chips';
    for (const n of here) {
      const b = button(n, () => {
        setService(n === service ? null : n);
        drawCard();
      });
      b.setAttribute('aria-pressed', String(n === service));
      chips.append(b);
    }
    body.append(chips);
  } else if (service !== null) {
    const d = services[service]!;
    $('card-name').textContent = `Bus ${service}`;
    const [first, last] = [stops[d[0]![0]!]!, stops[d[0]!.at(-1)!]!];
    $('card-sub').textContent = `${first.name} to ${last.name}. ${plural(new Set(d.flat()).size, 'stop')}.`;
  } else if (station) {
    const [code, , name, , , open] = station;
    $('card-name').textContent = name;
    $('card-sub').textContent = `${code === name ? 'Station' : `Station ${code.replaceAll(';', ' / ')}`}${open ? '' : '. Not open yet'}.`;
    const row = document.createElement('div');
    row.className = 'chips';
    for (const line of linesOf(station)) for (const [i, r] of rides.entries()) {
      if (r.line !== line) continue;
      const at = new Ride(r.name, rideLines[i]!, 2.7, 0);
      const d = at.nearest(station[3], station[4]);
      const p = at.place(d, new Vector3());
      if (Math.hypot(p.x - station[3], p.z - station[4]) > 260 || at.length - d < 300) continue;
      row.append(button(`Ride to ${r.to || 'the end'}`, () => board(i, d)));
    }
    if (row.childElementCount) body.append(row);
  }
  if (close) {
    const [name, facts, from] = close.kind === 'house' ? [...houseFacts(close), 'From HDB, OpenStreetMap and URA.'] as const : streetFacts(close);
    $('card-name').textContent = name;
    $('card-sub').textContent = `${facts.join('. ')}. ${from}`;
  }
  if (road) {
    const { hit, street } = road;
    const style = hit ? STYLES[hit.style]! : null;
    $('card-name').textContent = street?.[0] ?? hit?.name ?? (style ? `${style.label} with no name` : '');
    const facts = [
      style?.label,
      hit && hit.flags & TUNNEL ? 'Underground' : hit && hit.flags & BRIDGE ? 'On a bridge or viaduct' : null,
      hit && hit.flags & SIDING ? 'Siding or depot track' : null,
      hit && hit.flags & FUTURE ? 'Being built or planned' : null,
      street ? `${street[4].toLocaleString('en')} km of road, counting each side of a divided road` : null,
    ].filter(Boolean);
    const check = hit && hit.flags & CHECK;
    $('card-sub').textContent = check
      ? 'Probably gone. LTA lists this road, but a building or a construction site is there today.'
      : `${facts.join('. ')}. From OpenStreetMap.`;
  }
  if (service !== null) {
    const row = document.createElement('div');
    row.className = 'chips';
    buses.forEach(([n, d, km], i) => {
      if (n !== service || (busLines[i]?.length ?? 0) < 6) return;
      const end = stops[services[n]![d]!.at(-1)!]!;
      row.append(button(`Ride to ${end.name} (${km.toFixed(1)} km)`, () => boardBus(i, end.name)));
    });
    body.append(row);
    if (buses.some(([n, , , breaks]) => n === service && breaks)) note('One part of this route is missing: no legal road was found between two of its stops.');
  }
}

function setService(n: string | null): void {
  service = n;
  map.showRoutes(n === null ? [] : busLines.filter((_, i) => buses[i]![0] === n));
}

function clear(): void {
  close = null;
  station = null;
  stop = null;
  map.choose(null);
  setService(null);
  setRoad(null);
}

function selectStop(i: number | null, fly = false): void {
  const keep = i !== null && (servicesAt.get(i) ?? []).includes(service ?? '') ? service : null;
  clear();
  stop = i;
  if (keep) setService(keep);
  map.choose(i);
  if (i !== null && fly) map.flyTo(stops[i]!.x, stops[i]!.z, 160, 1.1);
  drawCard();
}

function setRoad(r: typeof road): void {
  road = r;
  const s = r?.street;
  if (s) map.network.highlight(s[0], s[1], s[2], s[3]);
  else map.network.highlight(null);
  map.redraw();
}

function selectRoad(hit: RoadHit): void {
  clear();
  setRoad({ hit, street: (hit.style < 20 && hit.name !== null && streetByName.get(hit.name)) || null });
  drawCard();
}

function selectClose(c: House | Street): void {
  clear();
  close = c;
  drawCard();
}

function selectStreet(s: StreetRow): void {
  clear();
  map.flyTo(s[1], s[2], Math.min(30000, Math.max(500, s[3] * 1.4)), 0.8);
  setRoad({ hit: null, street: s });
  drawCard();
}

function selectStation(s: Station): void {
  clear();
  station = s;
  map.flyTo(s[3], s[4], 420, 1);
  drawCard();
}

function selectService(n: string): void {
  clear();
  setService(n);
  const pts = services[n]!.flat().map((i) => stops[i]!);
  const [xs, zs] = [pts.map((p) => p.x), pts.map((p) => p.z)];
  const [x0, x1, z0, z1] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
  map.flyTo((x0 + x1) / 2, (z0 + z1) / 2, Math.max(2500, Math.hypot(x1 - x0, z1 - z0) * 1.5), 0.6);
  drawCard();
}

map.onPick = (i, r, c) => (c ? selectClose(c) : r ? selectRoad(r) : selectStop(i));
$('close').addEventListener('click', () => selectStop(null));

// ---- riding along ----
function linesOf(s: Station): string[] {
  if (s[1] === 'monorail') return ['SENTOSA', 'SKYTRAIN'];
  return [...new Set(s[0].split(';').map((c) => CODE_LINE[c.replace(/[0-9]/g, '')] ?? ''))].filter(Boolean);
}
function board(i: number, from = 0): void {
  const r = rides[i]!;
  begin(new Ride(`${LINE_NAME[r.line] ?? r.line}${r.to ? ` to ${r.to}` : ''}`, rideLines[i]!, 2.7, r.line.endsWith('LRT') ? 14 : 20), from);
}
function boardBus(i: number, to: string): void {
  begin(new Ride(`Bus ${buses[i]![0]} to ${to}`, busLines[i]!, 2.9, 12), 0);
}
function begin(ride: Ride, from: number): void {
  clear();
  drawCard();
  ride.metres = from;
  map.startRide(ride);
  $('ride').hidden = false;
  document.body.classList.add('riding');
  $('ride-name').textContent = ride.name;
  $('ride-pause').textContent = 'Pause';
}
map.onRideEnd = () => {
  $('ride').hidden = true;
  document.body.classList.remove('riding');
};
$('ride-pause').addEventListener('click', () => {
  const r = map.ride;
  if (!r) return;
  if (r.metres >= r.length) r.metres = 0;
  r.playing = !r.playing;
  $('ride-pause').textContent = r.playing ? 'Pause' : 'Go on';
});
$<HTMLInputElement>('ride-speed').addEventListener('input', (e) => {
  if (map.ride) map.ride.speed = Number((e.target as HTMLInputElement).value) / 3.6;
});
$('ride-stop').addEventListener('click', () => map.stopRide());

// ---- search ----
type Hit = { stop: number } | { road: string } | { service: string } | { street: StreetRow } | { station: Station } | { place: number };
// Until the real roads are loaded, a road can still be found through its bus stops.
const roads = new Map<string, number[]>();
if (!streets.length) stops.forEach((s, i) => roads.set(s.road, [...(roads.get(s.road) ?? []), i]));
const placeNames = (mapFile.header.places ?? '').split('\n').filter(Boolean);
const placeAt = mapFile.part('placeAt');
const index = new SearchIndex<Hit>([
  ...stops.map((s, i) => ({ label: s.name, also: s.code, weight: s.services, item: { stop: i } as Hit })),
  ...[...roads].map(([road, list]) => ({ label: road, weight: 100 + list.length, item: { road } as Hit })),
  ...streets.map((s) => ({ label: s[0], weight: 100 + Math.min(200, s[4]), item: { street: s } as Hit })),
  ...stations.map((s) => ({ label: s[2], also: `${s[0]} station mrt`, weight: s[5] ? 500 : 50, item: { station: s } as Hit })),
  ...placeNames.map((label, i) => ({ label, also: 'block', weight: 20, item: { place: i } as Hit })),
  ...Object.keys(services).map((n) => ({ label: n, also: 'bus service', weight: 1000, item: { service: n } as Hit })),
]);

function openHit(h: Hit): void {
  if ('stop' in h) selectStop(h.stop, true);
  else if ('street' in h) selectStreet(h.street);
  else if ('station' in h) selectStation(h.station);
  else if ('place' in h) {
    selectStop(null);
    map.flyTo(placeAt[h.place * 2]!, placeAt[h.place * 2 + 1]!, 260, 1);
  }
  else if ('service' in h) selectService(h.service);
  else {
    const list = roads.get(h.road)!.map((i) => stops[i]!);
    const [xs, zs] = [list.map((s) => s.x), list.map((s) => s.z)];
    selectStop(null);
    const span = Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs));
    map.flyTo((Math.max(...xs) + Math.min(...xs)) / 2, (Math.max(...zs) + Math.min(...zs)) / 2, Math.max(1500, span * 1.5));
  }
}

const q = $<HTMLInputElement>('q');
const results = $('results');
function search(): void {
  const hits = index.find(q.value);
  results.replaceChildren(
    ...hits.map(({ label, item }) => {
      const li = document.createElement('li');
      const b = document.createElement('button');
      b.type = 'button';
      const small = document.createElement('small');
      if ('stop' in item) {
        b.textContent = label;
        small.textContent = `Stop ${stops[item.stop]!.code}, ${stops[item.stop]!.road}`;
      } else if ('street' in item) {
        b.textContent = label;
        small.textContent = `Street, ${item.street[4].toLocaleString('en')} km`;
      } else if ('station' in item) {
        b.textContent = label;
        const [code, , name, , , open] = item.station;
        small.textContent = `Station${code === name ? '' : ` ${code.replaceAll(';', ' / ')}`}${open ? '' : ', not open yet'}`;
      } else if ('place' in item) {
        b.textContent = label;
        small.textContent = 'Building';
      } else if ('service' in item) {
        b.textContent = `Bus ${label}`;
        small.textContent = 'Bus service';
      } else {
        b.textContent = label;
        small.textContent = `Road with ${plural(roads.get(item.road)!.length, 'bus stop')}`;
      }
      b.append(small);
      b.addEventListener('click', () => {
        openHit(item);
        results.replaceChildren();
      });
      li.append(b);
      return li;
    }),
  );
  if (!hits.length && q.value.trim()) {
    const p = document.createElement('p');
    p.textContent = streets.length ? 'Nothing found. Please check the spelling.' : 'Nothing found. For now, only roads with a bus stop can be searched.';
    results.append(p);
  }
}
let soon = 0;
q.addEventListener('input', () => {
  clearTimeout(soon);
  soon = window.setTimeout(search, 90);
});
q.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    search();
    results.querySelector('button')?.click();
  }
  if (e.key === 'Escape') results.replaceChildren();
});

// ---- layers ----
if (counts.roads) map.showStops = false; // the pins would cover the roads
const { city, network, pools } = map;
const rebuild = (): void => city.rebuild();
const layers: [string, number, () => boolean, (on: boolean) => void][] = [
  ['Roads and streets', counts.roads, () => network.show.roads, (on) => ((network.show.roads = city.show.roads = on), rebuild())],
  ['Lanes and driving direction', -1, () => city.show.lanes, (on) => ((city.show.lanes = on), rebuild())],
  ['Footpaths and trails', counts.paths, () => network.show.paths, (on) => ((network.show.paths = city.show.paths = on), rebuild())],
  ['Railway tracks', counts.tracks, () => network.show.tracks, (on) => ((network.show.tracks = city.show.tracks = on), rebuild())],
  ['Buildings', counts.buildings ?? 0, () => city.show.houses, (on) => ((city.show.houses = on), map.far.houses && (map.far.houses.visible = on), city.apply())],
  ['Trees', counts.trees ?? 0, () => pools.trees, (on) => ((pools.trees = on), pools.refresh())],
  ['Street furniture', counts.furniture ?? 0, () => pools.furniture, (on) => ((pools.furniture = on), pools.refresh())],
  ['Bus stop pins', stops.length, () => map.showStops, (on) => (map.showStops = on)],
  ['500 m map tiles', -1, () => map.grid.visible, (on) => (map.grid.visible = on)],
];
if (counts.roads) layers.push(['Being built or unconfirmed', -1, () => network.show.soon, (on) => (network.show.soon = on)]);
if (counts.roads) layers.push(['Only show what is underground', -1, () => map.tunnelsOnly, (on) => (map.tunnelsOnly = on)]);
for (const [name, n, get, set] of layers) {
  const li = document.createElement('li');
  const label = document.createElement('label');
  const box = document.createElement('input');
  box.type = 'checkbox';
  box.checked = n !== 0 && get();
  box.disabled = n === 0;
  box.addEventListener('change', () => {
    set(box.checked);
    map.redraw();
  });
  const count = document.createElement('span');
  count.textContent = n > 0 ? n.toLocaleString('en') : n === 0 ? 'waiting for download' : '';
  label.append(box, name);
  li.className = n === 0 ? 'wait' : '';
  li.append(label, count);
  $('layers').append(li);
}
$('explain').textContent = counts.roads
  ? 'Tap a building, road, path or track to see what it is. Come closer for lanes, trees and street signs. Pale lines run underground.'
  : 'A taller pin means more bus services stop there. Pale squares are 500 m map tiles that have a bus stop. Grey areas have none: sea, forest or not mapped yet.';
if (counts.roads) $('credit').textContent = '© OpenStreetMap contributors. Contains information from LTA and URA under the Singapore Open Data Licence.';
for (const level of QUALITY) {
  const b = button(level.name, () => {
    try {
      localStorage.setItem('sg-detail', level.name);
    } catch {
      /* no storage here: use the address instead */
    }
    const url = new URL(location.href);
    url.searchParams.delete('detail');
    if (remembered() !== level.name) url.searchParams.set('detail', level.name);
    if (url.href === location.href) location.reload();
    else location.href = url.href;
  });
  b.setAttribute('aria-pressed', String(level === map.quality));
  $('detail').append(b);
}
if (innerWidth < 860 || innerHeight < 620) $<HTMLDetailsElement>('state').open = false;

$('credit-list').append(
  ...credits.map(([name, url, credit, licence]) => {
    const li = document.createElement('li');
    const link = document.createElement('a');
    link.href = url;
    link.textContent = name;
    link.rel = 'noopener';
    link.target = '_blank';
    const p = document.createElement('p');
    p.textContent = credit;
    const small = document.createElement('small');
    small.textContent = licence;
    li.append(link, p, small);
    return li;
  }),
);
$('open-credits').addEventListener('click', () => $<HTMLDialogElement>('credits').showModal());

// ---- place names and speed ----
interface Place { x: number; y: number; z: number; h: number; el: HTMLElement; w: number; near: number }
const place = (text: string, x: number, z: number, h: number, near = Infinity): Place => {
  const el = document.createElement('span');
  el.textContent = text;
  $('labels').append(el);
  return { x, y: map.far.height(x, z), z, h, el, w: 0, near };
};
const interchanges = stops
  .filter((s) => / (Int|Ter)$/.test(s.name) && !/^(Opp|Bef|Aft|SATS) /.test(s.name))
  .sort((a, b) => b.services - a.services)
  .filter((s, k, list) => list.findIndex((o) => o.name === s.name) === k)
  .map((s) => place(s.name.replace(/ (Int|Ter)$/, ''), s.x, s.z, pinHeight(s.services) + 40));
const towns: Place[] = [...interchanges, ...stations.map((s) => place(s[5] ? (s[1] === 'monorail' && s[2].length < 8 && /^[A-F]( South)?$/.test(s[2]) ? `Skytrain ${s[2]}` : s[2]) : `${s[2]} (future)`, s[3], s[4], 0, s[5] ? 14000 : 6000))];
for (const t of towns) t.w = t.el.offsetWidth;

const gaps: number[] = [];
map.onFrame = (ms) => {
  const placed: [number, number, number][] = [];
  const panels = ['find', 'card', 'state', 'places'].map((id) => $(id).getBoundingClientRect()).filter((r) => r.width);
  const far = map.camera.position.distanceTo(map.controls.target);
  const eye = map.camera.position;
  const horizon = Math.max(2500, eye.y * 14); // from low down, only name what is near
  for (const t of towns) {
    const p = far < t.near && !map.ride && Math.hypot(t.x - eye.x, t.z - eye.z) < horizon ? map.project(t.x, t.y + (map.showStops ? t.h : far < 3000 ? 32 : 12), t.z) : null;
    const x = p ? p.x - t.w / 2 : 0;
    const y = p ? p.y - 24 : 0;
    const ok =
      p !== null && x > 0 && x + t.w < innerWidth && y > 0 && y < innerHeight - 24 &&
      !placed.some(([a, b, w]) => Math.abs(y - b) < 18 && x < a + w + 6 && a < x + t.w + 6) &&
      !panels.some((r) => x < r.right && x + t.w > r.left && y < r.bottom && y + 18 > r.top);
    t.el.style.visibility = ok ? 'visible' : 'hidden';
    if (ok) {
      placed.push([x, y, t.w]);
      t.el.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`;
    }
  }
  if (map.ride) {
    const { metres, length, speed } = map.ride;
    $('ride-where').textContent = `${(metres / 1000).toFixed(1)} of ${(length / 1000).toFixed(1)} km, ${Math.round(speed * 3.6)} km/h`;
  }
  if (city.missing) $('near').hidden = false;
  if (ms < 400) gaps.push(ms);
  if (gaps.length >= 45) {
    const mean = gaps.reduce((a, b) => a + b, 0) / gaps.length;
    $('speed').textContent = `Speed while moving: about ${Math.round(1000 / mean)} frames a second.`;
    gaps.length = 0;
  }
};
map.redraw();

Object.assign(window, { sg: { map, selectStop, selectService, stops, services, streets, stations, rides, board, boardBus, buses, index, openHit, toWorld } });
