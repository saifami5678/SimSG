/** Boats on the real ferry routes, with sailing times like those of the operators. */
import type { Tile } from '../tilefile';
import { type Cents, DAY, dayKind, luck, Track, weekday } from './core';

export type Hull = 'bumboat' | 'ferry' | 'fast';
export interface Route { id: number; ends: [string, string]; track: Track; hull: Hull; minutes: number; price: Cents; abroad: boolean; ride: boolean }
export interface Sailing { route: Route; dir: 0 | 1; dep: number }
export interface BoatPose { x: number; y: number; z: number; h: number; v: number }

/** How long, how much, and how: the bumboat takes cash, the island ferry sells a day ticket. */
const KNOWN: Record<string, { hull: Hull; minutes: number; price: Cents; abroad?: boolean; ride: boolean }> = {
  'Changi Point>Pulau Ubin': { hull: 'bumboat', minutes: 13, price: 400, ride: true },
  "Marina South Pier>St John's Island": { hull: 'ferry', minutes: 30, price: 1500, ride: true },
  "St John's Island>Kusu Island": { hull: 'ferry', minutes: 15, price: 1500, ride: true },
  'Kusu Island>Marina South Pier': { hull: 'ferry', minutes: 15, price: 1500, ride: true },
  'Tanah Merah>Desaru, Malaysia': { hull: 'fast', minutes: 90, price: 7000, abroad: true, ride: true },
  'HarbourFront>Batam, Indonesia': { hull: 'fast', minutes: 60, price: 0, abroad: true, ride: false },
};
const H = 3600;
/** Times of the day in hours. Working days, then weekends and public holidays. */
const TIMES: Record<string, [number[], number[]][]> = {
  "Marina South Pier>St John's Island": [[[10, 11, 14], [15, 17]], [[9, 11, 13, 15, 17], []]],
  "St John's Island>Kusu Island": [[[10.75, 14.75], []], [[9.834, 11.834, 13.834, 15.834, 17.834], []]],
  'Kusu Island>Marina South Pier': [[[12, 16], []], [[10.25, 12.25, 14.25, 16.25, 18.25], []]],
};
/** Seconds a boat lies at the pier before it leaves, and after it has arrived. */
export const WAIT = 420;
export const REST = 150;

export function readBoats(bin: Tile): Route[] {
  const names = (bin.meta as { ferries?: [string, string][] }).ferries ?? [];
  const [p, size] = [bin.get('ferryAt'), bin.get('ferrySize')];
  const out: Route[] = [];
  let at = 0;
  names.forEach((ends, id) => {
    const n = size[id];
    let q = Array.from({ length: n }, (_, k) => ({ x: p[(at + k) * 2], z: p[(at + k) * 2 + 1] }));
    at += n;
    const k = KNOWN[ends.join('>')];
    if (!k) return;
    // the map draws some routes the other way round
    const west = { 'Changi Point': [15185, -11474], 'Marina South Pier': [1381, 1919], "St John's Island": [-271, 7195], 'Kusu Island': [818, 7067], 'Tanah Merah': [15288, -2743], HarbourFront: [-3545, 2725] }[ends[0]]!;
    const far = (v: { x: number; z: number }) => Math.hypot(v.x - west[0], v.z - west[1]);
    if (far(q[0]) > far(q[n - 1])) q = q.reverse();
    out.push({ id, ends, track: new Track(Float32Array.from(q.flatMap((v) => [v.x, 0, v.z]))), hull: k.hull, minutes: k.minutes, price: k.price, abroad: !!k.abroad, ride: k.ride });
  });
  return out;
}

export class Harbour {
  private readonly cache = new Map<string, number[]>();
  constructor(readonly routes: Route[]) {}

  /** Departures of one day, in seconds of the game clock. */
  day(r: Route, dir: 0 | 1, d: number): number[] {
    const key = `${r.id}.${dir}.${d}`;
    let list = this.cache.get(key);
    if (list) return list;
    list = [];
    const from = d * DAY;
    const plan = TIMES[r.ends.join('>')];
    if (plan) list = plan[dayKind(from) ? 1 : 0][dir].map((h) => from + Math.round(h * 60) * 60);
    else if (r.hull === 'bumboat') {
      // they leave when twelve people are on board: every few minutes when it is busy
      for (let t = 6 * H + luck(d, dir) * 400, n = 0; t < 19 * H; n++) {
        list.push(from + Math.round(t));
        const h = t / H;
        const busy = Math.exp(-(((h - (dir ? 16.5 : 10)) / 2.6) ** 2)) * (dayKind(from) ? 1 : 0.55);
        t += 60 * (6.5 + (1 - busy) * 15 * (0.6 + luck(d, dir, n) * 0.8));
      }
    } else if (r.ends[1].startsWith('Desaru')) {
      if ([4, 5, 6, 0].includes(weekday(from))) list = [from + (dir ? 17.5 : 8.5) * H]; // Thursday to Sunday
    } else for (let h = 7 + dir * 0.5; h < 21.5; h += 1) list.push(from + h * H);
    if (this.cache.size > 60) this.cache.clear();
    this.cache.set(key, list);
    return list;
  }
  /** The next sailings from one end. */
  next(r: Route, dir: 0 | 1, t: number, many = 3): number[] {
    const out: number[] = [];
    for (let d = Math.floor(t / DAY); d < Math.floor(t / DAY) + 8 && out.length < many; d++) for (const s of this.day(r, dir, d)) if (s > t && out.length < many) out.push(s);
    return out;
  }
  length(r: Route): number {
    return r.minutes * 60;
  }
  /** Boats that lie at a pier or are on their way. */
  *active(t: number): Generator<Sailing> {
    const d = Math.floor(t / DAY);
    for (const route of this.routes) for (const dir of [0, 1] as const) for (const dep of this.day(route, dir, d)) if (t > dep - WAIT && t < dep + this.length(route) + REST) yield { route, dir, dep };
  }
  /** Where the boat is: it speeds up slowly, and comes in slowly. */
  pose(s: Sailing, t: number, out: BoatPose): BoatPose {
    const { track } = s.route;
    const all = this.length(s.route);
    const u = Math.max(0, Math.min(1, (t - s.dep) / all));
    const e = Math.min(0.2, 75 / all); // share of the time for each end
    const top = 1 / (1 - e);
    const go = (k: number) => (k < e ? (top * k * k) / (2 * e) : k > 1 - e ? 1 - (top * (1 - k) ** 2) / (2 * e) : top * (k - e / 2));
    const speed = u <= 0 || u >= 1 ? 0 : top * Math.min(1, u / e, (1 - u) / e);
    const L = track.length;
    const m = go(u) * L;
    const at = (v: number, q: { x: number; y: number; z: number }) => track.place(s.dir ? L - v : v, q) + (s.dir ? Math.PI : 0);
    const q = { x: 0, y: 0, z: 0 };
    // round the corners of the route: the bow looks at a place further on
    const long = s.route.hull === 'bumboat' ? 14 : 45;
    const [a, b] = [{ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }];
    at(Math.max(0, m - long), a);
    at(Math.min(L, m + long), b);
    at(m, q);
    out.h = Math.atan2(b.x - a.x, -(b.z - a.z));
    out.x = q.x * 0.5 + (a.x + b.x) * 0.25;
    out.z = q.z * 0.5 + (a.z + b.z) * 0.25;
    out.y = 0;
    out.v = (speed * L) / all;
    return out;
  }
  /** A boat that can be boarded here now, or the time of the next one. */
  at(x: number, z: number, reach = 38): { route: Route; dir: 0 | 1; gap: number }[] {
    const q = { x: 0, y: 0, z: 0 };
    const out: { route: Route; dir: 0 | 1; gap: number }[] = [];
    for (const route of this.routes) for (const dir of [0, 1] as const) {
      route.track.place(dir ? route.track.length : 0, q);
      const gap = Math.hypot(q.x - x, q.z - z);
      if (gap < reach && route.ride) out.push({ route, dir, gap });
    }
    return out.sort((a, b) => a.gap - b.gap);
  }
}
