/** Reads play.bin: stations, platforms, services, stops and places. Works without a screen, so tests use it too. */
import type { Tile } from '../tilefile';
import { Track } from './core';
import { Harbour, readBoats } from './boats';
import { Airport, readAir } from './flights';
import { makeService, type Service, Transit } from './transit';

export interface Station { code: string; codes: string[]; name: string; zh: string; ms: string; ta: string; x: number; z: number; layout: string; open: boolean; exits: Exit[]; platforms: number[] }
export interface Exit { label: string; x: number; y: number; z: number }
export interface Platform { station: number; line: string; dir: number; y: number; width: number; sx: number; sz: number; kind: string; under: boolean; p: Float32Array }
export interface BusStop { code: string; name: string; road: string; x: number; y: number; z: number }
export interface Spot { id: number; kind: string; x: number; z: number; name: string; has: number; shops: number }

export interface Play { stations: Station[]; platforms: Platform[]; stops: BusStop[]; places: Spot[]; services: Service[]; transit: Transit; kinds: string[]; station(name: string): Station; airport: Airport | null; harbour: Harbour; port: { cranes: [number, number, number][]; ships: [number, number, number, number][]; /** Blocks of containers: x, z, direction, kind. */ stacks: Float32Array } }

/** Food halls run by companies: they get an invented name, like every other shop. Public hawker centres keep theirs. */
const PRIVATE = /hawkers' street|happy hawkers|tangs|kim san leng|meng soon|^sg hawker|market square|marketplace|yi jia|kai xiang|lucky market|old street|guoco|koufu/i;
export function setup(bin: Tile, busLines: Float32Array[], busList: [string, number, number, number][]): Play {
  const m = bin.meta as {
    stations: [string, string, string, string, string, number, number, string, number][]; exits: [number, string, number, number, number][]; platforms: [number, string, number, number, number, number, number, string, string][];
    trains: { line: string; name: string; stops: [number, number, number, number][] }[]; stops: [string, string, string, number, number, number][]; placeNames: string[]; placeKinds: string[]; operators?: Record<string, string>;
  };
  const stations: Station[] = m.stations.map((s) => ({ code: s[0], codes: s[0].split(';'), name: s[1], zh: s[2], ms: s[3], ta: s[4], x: s[5], z: s[6], layout: s[7], open: !!s[8], exits: [], platforms: [] }));
  for (const [i, label, x, y, z] of m.exits) stations[i].exits.push({ label, x, y, z });
  const plat = bin.get('plat');
  const size = bin.get('platSize');
  let at = 0;
  const platforms: Platform[] = m.platforms.map((p, k) => {
    const q = new Float32Array(size[k] * 3);
    for (let i = 0; i < q.length; i++) q[i] = plat[at * 3 + i] / 10;
    at += size[k];
    stations[p[0]].platforms.push(k);
    return { station: p[0], line: p[1], dir: p[2], y: p[3], width: p[4], sx: p[5], sz: p[6], kind: p[7], under: p[8] === 'tunnel', p: q };
  });
  const services: Service[] = [];
  const [line, lineSize] = [bin.get('train'), bin.get('trainSize')];
  at = 0;
  m.trains.forEach((t, k) => {
    const p = new Float32Array(lineSize[k] * 3);
    for (let i = 0; i < p.length; i++) p[i] = line[at * 3 + i] / 10;
    at += lineSize[k];
    if (t.stops.length < 2) return;
    const track = new Track(p);
    const end = t.stops[t.stops.length - 1];
    const loop = t.stops[0][0] === end[0];
    services.push(makeService({ id: k, kind: 'train', line: t.line, name: t.name, to: loop ? `${stations[end[0]].name} (loop)` : stations[end[0]].name, dir: k % 2, track, stops: t.stops.map((s) => ({ place: s[0], m: s[1], plat: s[2], right: !!s[3] })) }));
  });
  const stops: BusStop[] = m.stops.map((s) => ({ code: s[0], name: s[1], road: s[2], x: s[3], y: s[4], z: s[5] }));
  const [order, where, count] = [bin.get('busStop'), bin.get('busAt'), bin.get('busStops')];
  at = 0;
  busList.forEach(([name, dir], k) => {
    const list = [];
    for (let i = 0; i < count[k]; i++) list.push({ place: order[at + i], m: where[at + i], plat: -1, right: false });
    at += count[k];
    if (list.length < 2) return;
    const to = stops[list[list.length - 1].place].name;
    services.push(makeService({ id: 1000 + k, kind: 'bus', line: name, name: `Bus ${name}`, to: list[0].place === list[list.length - 1].place ? `${to} (loop)` : to, dir, track: new Track(busLines[k]), stops: list, by: m.operators?.[name] }));
  });
  const [pk, xz, pn, has, shops] = [bin.get('placeKind'), bin.get('placeXZ'), bin.get('placeName'), bin.get('placeHas'), bin.get('placeShops')];
  const places: Spot[] = Array.from(pk, (k, i) => ({ id: i, kind: m.placeKinds[k], x: xz[i * 2] / 10, z: xz[i * 2 + 1] / 10, name: PRIVATE.test(m.placeNames[pn[i]] ?? '') ? '' : (m.placeNames[pn[i]] ?? ''), has: has[i] ?? 0, shops: shops[i] ?? 0 }))
    // the map also holds a strip of Johor, where no bus stop of ours is near
    .filter((s) => !(s.x < -6500 && s.z < -18500) && stops.some((b) => Math.abs(b.x - s.x) < 1500 && Math.abs(b.z - s.z) < 1500));
  const air = readAir(bin);
  const [sa, st, sk] = [bin.get('stackAt'), bin.get('stackTurn'), bin.get('stackKind')];
  const stacks = new Float32Array(sk.length * 4);
  for (let i = 0; i < sk.length; i++) stacks.set([sa[i * 2], sa[i * 2 + 1], (st[i] / 128) * Math.PI, sk[i]], i * 4);
  const port = { cranes: [], ships: [], ...(bin.meta as { port?: Partial<Play['port']> }).port, stacks };
  return { airport: air && new Airport(air), harbour: new Harbour(readBoats(bin)), port, stations, platforms, stops, places, services, transit: new Transit(services), kinds: m.placeKinds, station: (n) => stations.find((s) => s.name === n && s.open)! };
}
