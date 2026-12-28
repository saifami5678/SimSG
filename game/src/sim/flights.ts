/** Changi: the timetable, the way planes roll along the real taxiways, and how they land and take off. Works without a screen, so tests use it too. */
import type { Tile } from '../tilefile';
import { clamp, type Cents, DAY, luck, mix, pick, Track } from './core';

export interface Airline { name: string; tail: number; stripe: number; body: number }
/** All of them are invented. */
export const AIRLINES: Record<string, Airline> = {
  ST: { name: 'Straitsway', tail: 0x1c3f78, stripe: 0xe0a83a, body: 0xf4f5f3 },
  SM: { name: 'Sampan Air', tail: 0xe0b52a, stripe: 0xe0b52a, body: 0xf7f6f0 },
  RB: { name: 'Rimbayu Air', tail: 0x1f7a5a, stripe: 0xc8432f, body: 0xf4f6f5 },
  HK: { name: 'Hoshikaze', tail: 0x7a2f4a, stripe: 0xe9b7c4, body: 0xf6f6f6 },
  MS: { name: 'Monsoon Lines', tail: 0x5a3f8a, stripe: 0x9f8fd0, body: 0xf3f3f6 },
  EQ: { name: 'Equator Blue', tail: 0x2a8fc4, stripe: 0x2a8fc4, body: 0xf5f7f8 },
  LT: { name: 'Lontar Air', tail: 0xc8432f, stripe: 0xf0ede2, body: 0xf7f7f5 },
  TR: { name: 'Terang Cargo', tail: 0x3b4043, stripe: 0xe07a3a, body: 0xe9eaea },
};
export interface City {
  code: string; city: string; airport: string; country: string; km: number;
  /** Minutes from gate to gate, there and back. */
  out: number; back: number;
  /** Hours ahead of Singapore. */
  ahead: number;
  /** Compass direction from Singapore. */
  bearing: number; wide: boolean; share: number; lines: string[];
  /** Can be booked by the player: price of a return ticket, before taxes, on an ordinary day. */
  price?: Cents; land?: 'malaysia' | 'japan';
}
const C = (code: string, city: string, airport: string, country: string, km: number, out: number, back: number, ahead: number, bearing: number, wide: boolean, share: number, lines: string[], price?: Cents, land?: City['land']): City => ({ code, city, airport, country, km, out, back, ahead, bearing, wide, share, lines, price, land });
export const CITIES: City[] = [
  C('KUL', 'Kuala Lumpur', 'Kuala Lumpur International', 'Malaysia', 297, 65, 65, 0, 319, false, 17, ['RB', 'SM', 'ST'], 11900, 'malaysia'),
  C('PEN', 'Penang', 'Penang International', 'Malaysia', 602, 90, 90, 0, 322, false, 6, ['RB', 'SM'], 15900, 'malaysia'),
  C('HND', 'Tokyo', 'Tokyo Haneda', 'Japan', 5300, 415, 445, 1, 32, true, 6, ['HK', 'ST'], 68000, 'japan'),
  C('KIX', 'Osaka', 'Kansai International', 'Japan', 4940, 390, 410, 1, 33, true, 4, ['HK', 'ST'], 62000, 'japan'),
  C('BKK', 'Bangkok', '', 'Thailand', 1420, 145, 145, -1, 342, false, 10, ['ST', 'LT', 'EQ']), C('CGK', 'Jakarta', '', 'Indonesia', 880, 110, 110, -1, 170, false, 10, ['LT', 'ST']),
  C('DPS', 'Denpasar', '', 'Indonesia', 1680, 160, 165, 0, 128, false, 8, ['LT', 'SM']), C('HKG', 'Hong Kong', '', 'China', 2560, 240, 240, 0, 24, true, 7, ['ST', 'MS']),
  C('MNL', 'Manila', '', 'Philippines', 2390, 220, 225, 0, 55, false, 6, ['EQ', 'SM']), C('SGN', 'Ho Chi Minh City', '', 'Vietnam', 1090, 125, 125, -1, 20, false, 6, ['EQ', 'SM']),
  C('SYD', 'Sydney', '', 'Australia', 6290, 465, 490, 3, 138, true, 5, ['ST', 'EQ']), C('PER', 'Perth', '', 'Australia', 3910, 315, 315, 0, 170, true, 3, ['ST', 'SM']),
  C('TPE', 'Taipei', '', 'Taiwan', 3230, 275, 285, 0, 32, true, 4, ['MS', 'SM']), C('ICN', 'Seoul', '', 'South Korea', 4630, 380, 395, 1, 26, true, 4, ['ST', 'MS']),
  C('DXB', 'Dubai', '', 'United Arab Emirates', 5840, 435, 445, -4, 300, true, 3, ['MS', 'EQ']), C('LHR', 'London', '', 'United Kingdom', 10880, 845, 800, -8, 321, true, 3, ['ST', 'EQ']),
  C('DEL', 'Delhi', '', 'India', 4160, 355, 345, -2.5, 317, true, 4, ['MS', 'ST']), C('CMB', 'Colombo', '', 'Sri Lanka', 2730, 235, 235, -2.5, 283, false, 3, ['MS', 'LT']),
];
export const city = (code: string): City => CITIES.find((c) => c.code === code)!;

export interface Stand { ref: string; x: number; z: number; h: number; node: number; way: number; wide: boolean; bridge: boolean; terminal: number }
export interface Runway { ref: string; x0: number; z0: number; x1: number; z1: number }
export interface Air { runways: Runway[]; stands: Stand[]; at: Int32Array; ways: Uint16Array; kinds: Uint8Array; bridges: { x: number; z: number }[][]; terminals: { n: number; x: number; z: number }[] }
/** One plane from landing to take-off. Times are in seconds of the game clock. */
export interface Turn { id: string; stand: number; from: City; to: City; line: string; numberIn: string; number: string; wide: boolean; down: number; on: number; off: number; up: number }
export interface Pose { x: number; y: number; z: number; h: number; pitch: number; bank: number; v: number }
export type Phase = 'air in' | 'landing' | 'taxi in' | 'parked' | 'pushback' | 'taxi out' | 'take-off' | 'air out';

/** Gate letters say which terminal it is, as at the real airport. */
export const terminalOf = (gate: string): number => ({ A: 3, B: 3, C: 1, D: 1, E: 2, F: 2, G: 4, H: 4 })[gate[0]] ?? 0;
export function readAir(bin: Tile): Air | null {
  const m = (bin.meta as { air?: { runways: [string, number, number, number, number][]; stands: [string, number, number, number, number, number, number, number][]; terminals: [string, number, number][] } }).air;
  if (!m) return null;
  const b = bin.get('bridgeAt');
  const size = bin.get('bridgeSize');
  const bridges: Air['bridges'] = [];
  for (let i = 0, at = 0; i < size.length; at += size[i++]) bridges.push(Array.from({ length: size[i] }, (_, k) => ({ x: b[(at + k) * 2] / 2, z: b[(at + k) * 2 + 1] / 2 })));
  return {
    runways: m.runways.map(([ref, x0, z0, x1, z1]) => (z0 > z1 ? { ref, x0, z0, x1, z1 } : { ref, x0: x1, z0: z1, x1: x0, z1: z0 })), // from the south end to the north end
    stands: m.stands.map(([ref, x, z, h, node, way, wide, bridge]) => ({ ref, x, z, h: (h / 180) * Math.PI, node, way, wide: !!wide, bridge: !!bridge, terminal: terminalOf(ref) })),
    at: bin.get('taxiAt') as Int32Array, ways: bin.get('taxiWay') as Uint16Array, kinds: bin.get('taxiKind') as Uint8Array, bridges,
    terminals: m.terminals.map(([n, x, z]) => ({ n: Number(n.at(-1)), x, z })),
  };
}

export const LONG = [39, 66] as const; // metres from nose to tail: narrow, wide
/** Seconds between the start of the approach that is drawn and the touch-down, and between take-off and the end of what is drawn. */
export const SKY = 330;
const SLOT = 120;
/** Metres along the runway that belong to the turn on and off it. */
const LINE = 90;
const angle = (a: number, b: number) => Math.atan2(Math.sin(a - b), Math.cos(a - b));

/** Round the corners of a line. */
function smooth(p: { x: number; z: number }[], rounds = 3): { x: number; z: number }[] {
  // long pieces are cut first, so that only the corners become round
  let q: { x: number; z: number }[] = [p[0]];
  for (let i = 1; i < p.length; i++) {
    const [a, b] = [p[i - 1], p[i]];
    const d = Math.hypot(b.x - a.x, b.z - a.z);
    if (d < 0.5) continue;
    const n = Math.max(1, Math.ceil(d / 45));
    for (let k = 1; k <= n; k++) q.push({ x: mix(a.x, b.x, k / n), z: mix(a.z, b.z, k / n) });
  }
  for (let r = 0; r < rounds; r++) {
    const out = [q[0]];
    for (let i = 0; i + 1 < q.length; i++) out.push({ x: q[i].x * 0.75 + q[i + 1].x * 0.25, z: q[i].z * 0.75 + q[i + 1].z * 0.25 }, { x: q[i].x * 0.25 + q[i + 1].x * 0.75, z: q[i].z * 0.25 + q[i + 1].z * 0.75 });
    out.push(q[q.length - 1]);
    q = out;
  }
  return q;
}
const track = (p: { x: number; z: number }[]): Track => new Track(Float32Array.from(p.flatMap((v) => [v.x, 0, v.z])));

/** A movement drawn as one pose for every second. */
class Film {
  constructor(readonly start: number, private readonly d: Float32Array) {}
  get end(): number {
    return this.start + this.d.length / 7 - 1;
  }
  at(t: number, out: Pose): Pose {
    const n = this.d.length / 7;
    const f = clamp(t - this.start, 0, n - 1.001);
    const i = Math.floor(f);
    const k = f - i;
    const [a, b] = [i * 7, (i + 1) * 7];
    const d = this.d;
    out.x = mix(d[a], d[b], k);
    out.y = mix(d[a + 1], d[b + 1], k);
    out.z = mix(d[a + 2], d[b + 2], k);
    out.h = d[a + 3] + angle(d[b + 3], d[a + 3]) * k;
    out.pitch = mix(d[a + 4], d[b + 4], k);
    out.bank = mix(d[a + 5], d[b + 5], k);
    out.v = mix(d[a + 6], d[b + 6], k);
    return out;
  }
}

export class Airport {
  private readonly near: [number, number][][] = [];
  private readonly px: (k: number) => number;
  private readonly pz: (k: number) => number;
  /** Runway for landing (west) and for take-off (centre). In the north-east monsoon both are used towards the north. */
  readonly land: Runway;
  readonly start: Runway;
  private readonly exit: { node: number; m: number };
  private readonly line: { node: number; m: number };
  private readonly inward: Int32Array;
  private readonly outward: Int32Array;
  private readonly routes = new Map<number, { in: number; out: number }>();
  private readonly days = new Map<number, Turn[]>();
  private readonly films = new Map<string, Film>();
  /** Stands at a gate that a plane can reach from one runway and leave to the other. */
  readonly gates: number[];

  constructor(readonly air: Air) {
    this.px = (k) => air.at[k * 2] / 2;
    this.pz = (k) => air.at[k * 2 + 1] / 2;
    for (let i = 0; i < air.at.length / 2; i++) this.near.push([]);
    for (let i = 0; i < air.kinds.length; i++) {
      const [a, b] = [air.ways[i * 2], air.ways[i * 2 + 1]];
      this.near[a].push([b, air.kinds[i]]);
      this.near[b].push([a, air.kinds[i]]);
    }
    this.land = air.runways.find((r) => r.ref.startsWith('02L'))!;
    this.start = air.runways.find((r) => r.ref.startsWith('02C'))!;
    this.exit = this.turning(this.land, 1750, 3300);
    this.line = this.turning(this.start, 0, 900);
    this.inward = this.tree(this.exit.node);
    this.outward = this.tree(this.line.node);
    this.gates = air.stands.map((_, i) => i).filter((i) => {
      const s = air.stands[i];
      return s.bridge && s.terminal > 0 && this.inward[s.way] >= 0 && this.outward[s.way] >= 0;
    });
  }

  /** The place where a taxiway leaves the runway, at least `from` metres from its start. */
  private turning(r: Runway, from: number, to: number): { node: number; m: number } {
    const [dx, dz] = [r.x1 - r.x0, r.z1 - r.z0];
    const long = Math.hypot(dx, dz);
    let best = { node: -1, m: Infinity };
    for (let k = 0; k < this.near.length; k++) {
      if (!this.near[k].some((e) => e[1] === 1) || !this.near[k].some((e) => e[1] === 0)) continue;
      const [x, z] = [this.px(k) - r.x0, this.pz(k) - r.z0];
      const m = (x * dx + z * dz) / long;
      if (Math.abs((x * dz - z * dx) / long) > 8 || m < from || m > to || m >= best.m) continue;
      best = { node: k, m };
    }
    return best;
  }

  /** The shortest ways from one point to everywhere, without rolling along a runway. For every point: the point before it. */
  private tree(root: number): Int32Array {
    const n = this.near.length;
    const d = new Float64Array(n).fill(Infinity);
    const before = new Int32Array(n).fill(-1);
    const heap: [number, number][] = [[0, root]];
    d[root] = 0;
    before[root] = root;
    const push = (v: [number, number]) => {
      let i = heap.push(v) - 1;
      while (i > 0) {
        const p = (i - 1) >> 1;
        if (heap[p][0] <= heap[i][0]) break;
        [heap[p], heap[i]] = [heap[i], heap[p]];
        i = p;
      }
    };
    const pop = (): [number, number] => {
      const top = heap[0];
      const last = heap.pop()!;
      if (heap.length) {
        heap[0] = last;
        for (let i = 0; ;) {
          const [l, r] = [i * 2 + 1, i * 2 + 2];
          let m = i;
          if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
          if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
          if (m === i) break;
          [heap[m], heap[i]] = [heap[i], heap[m]];
          i = m;
        }
      }
      return top;
    };
    while (heap.length) {
      const [g, k] = pop();
      if (g > d[k]) continue;
      for (const [q, kind] of this.near[k]) {
        if (kind !== 0) continue;
        // planes do not turn sharply: a sharp bend counts like a long detour
        const p = before[k];
        let bend = 0;
        if (p !== k) {
          const a = Math.atan2(this.px(k) - this.px(p), this.pz(k) - this.pz(p));
          const b = Math.atan2(this.px(q) - this.px(k), this.pz(q) - this.pz(k));
          const turn = Math.abs(angle(a, b));
          bend = turn > 2.3 ? 900 : turn > 1.7 ? 120 : 0;
        }
        const e = g + Math.hypot(this.px(q) - this.px(k), this.pz(q) - this.pz(k)) + bend;
        if (e < d[q]) {
          d[q] = e;
          before[q] = k;
          push([e, q]);
        }
      }
    }
    return before;
  }
  private way(before: Int32Array, to: number): { x: number; z: number }[] {
    const out: { x: number; z: number }[] = [];
    for (let k = to, guard = 0; guard < 4000; guard++) {
      out.push({ x: this.px(k), z: this.pz(k) });
      if (before[k] === k || before[k] < 0) break;
      k = before[k];
    }
    return out; // from `to` back to the root
  }

  /** The painted line from the taxiway to the place where the middle of the plane stops. */
  private lead(stand: number, wide: boolean): { x: number; z: number }[] {
    const s = this.air.stands[stand];
    const from = new Map<number, number>([[s.node, -1]]);
    const todo = [s.node];
    for (let i = 0; i < todo.length && !from.has(s.way); i++) for (const [q, kind] of this.near[todo[i]]) if (kind === 2 && !from.has(q)) {
      from.set(q, todo[i]);
      todo.push(q);
    }
    const p: { x: number; z: number }[] = [];
    if (from.has(s.way)) for (let k = s.way; k >= 0; k = from.get(k)!) p.push({ x: this.px(k), z: this.pz(k) });
    else p.push({ x: this.px(s.way), z: this.pz(s.way) }, { x: s.x, z: s.z });
    // the nose stops at the end of the line
    let cut = LONG[+wide] * 0.42;
    while (p.length > 2) {
      const [a, b] = [p[p.length - 2], p[p.length - 1]];
      const d = Math.hypot(b.x - a.x, b.z - a.z);
      if (d > cut + 1) break;
      cut -= d;
      p.pop();
    }
    const [a, b] = [p[p.length - 2], p[p.length - 1]];
    const d = Math.hypot(b.x - a.x, b.z - a.z);
    const k = Math.max(0.1, (d - cut) / d);
    p[p.length - 1] = { x: mix(a.x, b.x, k), z: mix(a.z, b.z, k) };
    return p;
  }
  /** Where the middle of the plane rolls: in to the stand, and out to the runway. The first part of the way out is the push back. */
  private rolling(stand: number, wide: boolean, inbound: boolean): { back: Track | null; main: Track } {
    const s = this.air.stands[stand];
    const lead = this.lead(stand, wide);
    const on = (r: Runway, m: number) => {
      const l = Math.hypot(r.x1 - r.x0, r.z1 - r.z0);
      return { x: r.x0 + ((r.x1 - r.x0) * m) / l, z: r.z0 + ((r.z1 - r.z0) * m) / l };
    };
    if (inbound) return { back: null, main: track(smooth([on(this.land, this.exit.m - LINE), on(this.land, this.exit.m - LINE / 2), ...this.way(this.inward, s.way).reverse(), ...lead.slice(1)])) };
    const way = lead[0];
    const route = this.way(this.outward, s.way);
    // backwards along the line, then tail first away from the way it will go
    const next = route.find((p) => Math.hypot(p.x - way.x, p.z - way.z) > 12) ?? route[route.length - 1];
    const l = Math.hypot(next.x - way.x, next.z - way.z) || 1;
    const u = { x: (next.x - way.x) / l, z: (next.z - way.z) / l };
    const tail = 48 + LONG[+wide] * 0.42;
    const end = { x: way.x - u.x * tail, z: way.z - u.z * tail };
    return { back: track(smooth([...lead.reverse(), { x: way.x - u.x * tail * 0.5, z: way.z - u.z * tail * 0.5 }, end])), main: track(smooth([end, ...route, on(this.start, this.line.m + LINE / 2), on(this.start, this.line.m + LINE)])) };
  }
  /** Roll along a line, one step a second: slowly round corners. Calls `put` with every place. */
  private roll(line: Track, v0: number, v1: number, top: number, put: (q: { x: number; y: number; z: number }, h: number, v: number) => void): void {
    const q = { x: 0, y: 0, z: 0 };
    const limit = new Float32Array(Math.ceil(line.length / 8) + 2);
    for (let i = 0; i < limit.length; i++) {
      const m = i * 8;
      const bend = Math.abs(angle(line.place(Math.min(line.length, m + 18), q), line.place(Math.max(0, m - 18), q)));
      limit[i] = Math.min(top, clamp(5.2 / Math.max(0.05, bend), 3.6, top));
    }
    limit[limit.length - 1] = Math.max(0.6, v1);
    for (let i = limit.length - 2; i >= 0; i--) limit[i] = Math.min(limit[i], Math.sqrt(limit[i + 1] ** 2 + 2 * 0.55 * 8));
    let [s, v] = [0, v0];
    let h = line.place(0.5, q);
    for (let guard = 0; s < line.length && guard < 4000; guard++) {
      h += clamp(angle(line.place(s, q), h), -0.22, 0.22); // a long plane does not turn on the spot
      put(q, h, v);
      const max = limit[Math.min(limit.length - 1, Math.floor(s / 8))];
      v = v < max ? Math.min(max, v + 0.6) : Math.max(max, v - 1);
      s += Math.max(0.5, v);
    }
    h += clamp(angle(line.place(line.length, q), h), -0.22, 0.22);
    put(q, h, v1);
  }

  /** Seconds from touch-down to the stand, and from the stand to the start of the take-off run. */
  times(stand: number): { in: number; out: number } {
    let r = this.routes.get(stand);
    if (!r) {
      const wide = this.air.stands[stand].wide;
      this.routes.set(stand, (r = { in: this.arriving(stand, wide).n, out: this.leaving(stand, wide).n }));
    }
    return r;
  }
  private arriving(stand: number, wide: boolean): { d: number[]; n: number } {
    const r = this.land;
    const course = Math.atan2(r.x1 - r.x0, -(r.z1 - r.z0));
    const [sn, cs] = [Math.sin(course), Math.cos(course)];
    const d: number[] = [];
    // from the touch-down, 350 m behind the start of the runway, to the taxiway
    let [s, v, n] = [350, 70, 0];
    const end = this.exit.m - LINE;
    while (s < end) {
      d.push(r.x0 + sn * s, 0, r.z0 - cs * s, course, clamp(0.06 - n * 0.012, 0, 0.06), 0, v);
      const need = (v * v - 14 * 14) / (2 * Math.max(5, end - s));
      v = Math.max(14, v - clamp(need, 0, 2.6));
      s += v;
      n++;
    }
    this.roll(this.rolling(stand, wide, true).main, 14, 0, 11, (q, h, w) => {
      d.push(q.x, 0, q.z, h, 0, 0, w);
      n++;
    });
    return { d, n: n - 1 };
  }
  private leaving(stand: number, wide: boolean): { d: number[]; n: number; back: number } {
    const d: number[] = [];
    let n = 0;
    const { back, main } = this.rolling(stand, wide, false);
    this.roll(back!, 0, 0, 1.9, (q, h, w) => {
      d.push(q.x, 0, q.z, h + Math.PI, 0, 0, -w);
      n++;
    });
    const pushed = n;
    // the tug drives off and the engines run up
    const last = d.slice(-7);
    last[6] = 0;
    for (let i = 0; i < 45; i++, n++) d.push(...last);
    this.roll(main, 0, 6, 11, (q, h, w) => {
      d.push(q.x, 0, q.z, h, 0, 0, w);
      n++;
    });
    return { d, n: n - 1, back: pushed };
  }

  /** All poses from the approach to the stand. */
  inFilm(t: Turn): Film {
    const key = `${t.id}<`;
    let f = this.films.get(key);
    if (f) return f;
    const r = this.land;
    const course = Math.atan2(r.x1 - r.x0, -(r.z1 - r.z0));
    const q: number[][] = [];
    // backwards in time from the touch-down: up a slope of 3 degrees, then a curve to where the plane came from
    let [x, z, y, h, v, bank] = [r.x0 + Math.sin(course) * 350, r.z0 - Math.cos(course) * 350, 0, course, 70, 0];
    const come = ((t.from.bearing + 180) / 180) * Math.PI;
    for (let i = 1; i <= SKY; i++) {
      x -= Math.sin(h) * v;
      z += Math.cos(h) * v;
      y += i < 4 ? 1.5 : v * 0.0524;
      v = Math.min(122, v + (i > 70 ? 0.35 : 0.02));
      const turn = i > 125 ? clamp(angle(come, h), -0.02, 0.02) : 0; // back in time it turns the other way
      h += turn;
      bank += (clamp(turn * -18, -0.38, 0.38) - bank) * 0.15;
      q.push([x, y, z, h, i < 5 ? 0.07 : 0.035 - Math.min(0.02, i * 0.0002), bank, v]);
    }
    const body = this.arriving(t.stand, t.wide);
    f = new Film(t.down - SKY, Float32Array.from([...q.reverse().flat(), ...body.d]));
    this.keep(key, f);
    return f;
  }
  outFilm(t: Turn): Film {
    const key = `${t.id}>`;
    let f = this.films.get(key);
    if (f) return f;
    const body = this.leaving(t.stand, t.wide);
    const d = body.d;
    const r = this.start;
    const course = Math.atan2(r.x1 - r.x0, -(r.z1 - r.z0));
    let [m, v, y, up, h, bank] = [this.line.m + LINE, 6, 0, 0, course, 0];
    let [x, z] = [r.x0 + Math.sin(course) * m, r.z0 - Math.cos(course) * m];
    const go = (t.to.bearing / 180) * Math.PI;
    let since = 0;
    for (let i = 0; i < 38 + SKY; i++) {
      const fly = v >= 76;
      if (fly) since++;
      const pitch = fly ? clamp(since * 0.045, 0, y > 1200 ? 0.12 : 0.2) : 0;
      // the course to the destination, once the plane is high enough
      const turn = y > 520 ? clamp(angle(go, h), -0.021, 0.021) : 0;
      bank += (clamp(turn * 18, -0.38, 0.38) - bank) * 0.15;
      h += turn * clamp(Math.abs(bank) * 3.2, 0, 1);
      d.push(x, y, z, h, pitch, bank, v);
      v = Math.min(fly ? (y > 900 ? 128 : 92) : 90, v + (fly ? 0.5 : 2.2));
      up += ((fly ? clamp(since * 1.6, 0, 11.5) : 0) - up) * 0.4;
      y += up;
      x += Math.sin(h) * v;
      z -= Math.cos(h) * v;
      m += v;
    }
    f = new Film(t.off, Float32Array.from(d));
    this.keep(key, f);
    return f;
  }
  private keep(key: string, f: Film): void {
    if (this.films.size > 160) this.films.delete(this.films.keys().next().value!);
    this.films.set(key, f);
  }

  /** Every plane that lands on this day. Numbers and gates are the same each time one asks. */
  day(d: number): Turn[] {
    let list = this.days.get(d);
    if (list) return list;
    list = [];
    const [down, up] = [new Set<number>(), new Set<number>()];
    const free = (used: Set<number>, at: number): number => {
      let k = Math.ceil(at / SLOT);
      while (used.has(k)) k++;
      used.add(k);
      return k * SLOT;
    };
    const share = CITIES.reduce((s, c) => s + c.share, 0);
    const numbers = new Set<string>();
    // the stands take turns, so that the runways fill evenly
    const plans: { at: number; stand: number; n: number }[] = [];
    for (const g of this.gates) for (let at = luck(d, g, 1) * 4.2 * 3600, n = 0; at < DAY; at += (3.2 + luck(d, g, n, 2) * 2) * 3600, n++) plans.push({ at: d * DAY + at, stand: g, n });
    plans.sort((a, b) => a.at - b.at);
    const busy = new Map<number, number>();
    for (const p of plans) {
      const hour = (p.at % DAY) / 3600;
      if (hour > 1.2 && hour < 5.2 && luck(d, p.stand, p.n, 3) < 0.72) continue; // the small hours are quiet
      const s = this.air.stands[p.stand];
      let k = luck(d, p.stand, p.n, 4) * share;
      let to = CITIES.find((c) => (k -= c.share) < 0) ?? CITIES[0];
      if (to.wide && !s.wide) to = CITIES[Math.floor(luck(d, p.stand, p.n, 5) * 2)];
      const line = pick(to.lines, luck(d, p.stand, p.n, 6));
      const wide = to.wide;
      const time = this.times(p.stand);
      const from = Math.max(p.at, (busy.get(p.stand) ?? 0) + 900 - time.in);
      const t0 = free(down, from);
      const stay = (wide ? 75 + luck(d, p.stand, p.n, 7) * 50 : 45 + luck(d, p.stand, p.n, 7) * 35) * 60;
      const t1 = free(up, t0 + time.in + stay + time.out);
      let number = 100 + Math.floor(luck(d, p.stand, p.n, 8) * 440) * 2;
      while (numbers.has(`${line}${number}`)) number += 2;
      numbers.add(`${line}${number}`);
      busy.set(p.stand, t1 - time.out);
      list.push({ id: `${d}.${list.length}`, stand: p.stand, from: to, to, line, numberIn: `${line} ${number + 1}`, number: `${line} ${number}`, wide, down: t0, on: t0 + time.in, off: t1 - time.out, up: t1 });
    }
    if (this.days.size > 6) this.days.clear();
    this.days.set(d, list);
    return list;
  }
  turn(id: string): Turn | null {
    const [d, k] = id.split('.').map(Number);
    return this.day(d)[k] ?? null;
  }
  /** Planes that are somewhere in sight at this moment. */
  *active(t: number): Generator<Turn> {
    const d = Math.floor(t / DAY);
    for (const k of [d - 1, d]) for (const q of this.day(k)) if (t > q.down - SKY && t < q.up + SKY) yield q;
    for (const q of this.day(d + 1)) if (q.down - SKY < t) yield q;
  }
  phase(q: Turn, t: number): Phase {
    return t < q.down ? 'air in' : t < q.down + 30 ? 'landing' : t < q.on ? 'taxi in' : t < q.off ? 'parked' : t < q.off + 90 ? 'pushback' : t < q.up ? 'taxi out' : t < q.up + 38 ? 'take-off' : 'air out';
  }
  pose(q: Turn, t: number, out: Pose): Pose {
    if (t >= q.off) return this.outFilm(q).at(t, out);
    return this.inFilm(q).at(t, out);
  }
  /** Flights to a city that can still be caught. */
  leaving_(code: string, from: number, many = 6): Turn[] {
    const out: Turn[] = [];
    for (let d = Math.floor(from / DAY) - 1; d < Math.floor(from / DAY) + 4 && out.length < many; d++) if (d >= -1) for (const q of this.day(d).filter((v) => v.to.code === code && v.off > from).sort((a, b) => a.off - b.off)) if (out.length < many) out.push(q);
    return out;
  }
  coming(code: string, from: number, many = 6): Turn[] {
    const out: Turn[] = [];
    for (let d = Math.floor(from / DAY); d < Math.floor(from / DAY) + 4 && out.length < many; d++) for (const q of this.day(d).filter((v) => v.from.code === code && v.down - v.from.back * 60 > from).sort((a, b) => a.down - b.down)) if (out.length < many) out.push(q);
    return out;
  }
}
