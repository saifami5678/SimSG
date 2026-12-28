/** The living part of the map around the player: lanes with their lights, the walking network and front doors. Loaded tile by tile, like the city itself. */
import { ORIGIN_E, ORIGIN_N } from '../geo';
import { type Packs, Tile } from '../tilefile';
import { Track } from '../sim/core';
import type { Light } from '../sim/lights';
import type { XZ } from '../sim/planner';

export interface Lane { id: number; track: Track; cls: number; speed: number; idx: number; bus: boolean; stop: number; light: Light | null; zebra: boolean; to: number[]; turn: number[] }
export interface Node { x: number; y: number; z: number; links: Link[] }
export interface Link { a: Node; b: Node; track: Track; kind: number; covered: boolean; cross: Cross | null | undefined; /** Streets with only a middle line: metres to the left for those who go forward and back, and whether a pavement is there. */ off: [number, number]; safe: boolean }
export interface Cross { x: number; y: number; z: number; light: Light | null; zebra: boolean; busy: number }
export interface Door { x: number; y: number; z: number; name: string; style: number; storeys: number }
export interface Signal { x: number; y: number; z: number; heading: number; light: Light }
/** One head of a traffic light. `kind`: 0 on a post, 1 over the road, 2 for people on foot, 3 a coloured arrow, 4 a green arrow. It faces `heading`. */
export interface Head { x: number; y: number; z: number; kind: number; heading: number; light: Light }
export interface Cell { key: string; lanes: Lane[]; links: Link[]; doors: Door[]; signals: Signal[]; cross: Cross[]; heads: Head[] }

/** How much longer each kind of way feels: footway, steps, cycle path, track, small street, main road, lift, link, station. */
/** The ways inside a station are only straight lines to its middle. Nobody can walk along them outdoors, so they are the very last choice. */
export const FEEL = [1, 1.6, 1.1, 1.2, 1.25, 2.6, 1, 1, 40];
const DM = 0.1;

/** Turn one tile file into objects. */
export function parseCell(t: Tile, nodeAt: (x: number, y: number, z: number) => Node): Cell {
  const cell: Cell = { key: t.key, lanes: [], links: [], doors: [], signals: [], cross: [], heads: [] };
  const world = (a: ArrayLike<number>, from: number, n: number): Float32Array => {
    const p = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      p[i * 3] = t.x + a[(from + i) * 3] * DM;
      p[i * 3 + 1] = a[(from + i) * 3 + 2] * DM;
      p[i * 3 + 2] = t.z - a[(from + i) * 3 + 1] * DM;
    }
    return p;
  };
  const [lane, laneSize, id, info, stop, lit] = [t.get('lane'), t.get('laneSize'), t.get('laneId'), t.get('laneInfo'), t.get('laneStop'), t.get('laneLight')];
  const [count, to, turn] = [t.get('linkCount'), t.get('linkTo'), t.get('linkTurn')];
  for (let i = 0, at = 0, l = 0; i < laneSize.length; at += laneSize[i], l += count[i], i++) {
    const p = lit[i * 3 + 2];
    cell.lanes.push({
      id: id[i], track: new Track(world(lane, at, laneSize[i])), cls: info[i * 4], speed: info[i * 4 + 1] / 3.6, idx: info[i * 4 + 2], bus: info[i * 4 + 3] === 1,
      stop: stop[i] === 65535 ? -1 : stop[i] / 10, light: p < 20 ? { junction: lit[i * 3], mask: lit[i * 3 + 1], phase: p } : null, zebra: p === 254, to: Array.from(to.subarray(l, l + count[i])), turn: Array.from(turn.subarray(l, l + count[i])),
    });
  }
  const [walk, walkSize, kind, off] = [t.get('walk'), t.get('walkSize'), t.get('walkKind'), t.get('walkOff')];
  for (let i = 0, at = 0; i < walkSize.length; at += walkSize[i++]) {
    const n = walkSize[i];
    const p = world(walk, at, n);
    if (n < 2) continue;
    const e = n * 3 - 3;
    const link: Link = { a: nodeAt(p[0], p[1], p[2]), b: nodeAt(p[e], p[e + 1], p[e + 2]), track: new Track(p), kind: kind[i] & 15, covered: !!(kind[i] & 16), cross: undefined, off: [(off[i * 2] ?? 23) >> 1, (off[i * 2 + 1] ?? 23) >> 1].map((v) => v / 5) as [number, number], safe: !!((off[i * 2] ?? 0) & 1) };
    if (link.track.length < 0.05 && link.kind !== 6) link.track = new Track(new Float32Array([p[0], p[1], p[2], p[0] + 0.05, p[e + 1], p[2]]));
    cell.links.push(link);
    link.a.links.push(link);
    link.b.links.push(link);
  }
  const [door, name, style, storeys] = [t.get('door'), t.get('doorName'), t.get('doorStyle'), t.get('doorStoreys')];
  for (let i = 0; i < style.length; i++) {
    const p = world(door, i, 1);
    cell.doors.push({ x: p[0], y: p[1], z: p[2], name: t.text(name[i]), style: style[i], storeys: storeys[i] });
  }
  const [sig, si] = [t.get('signal'), t.get('signalInfo')];
  for (let i = 0; i * 3 < sig.length; i++) {
    const p = world(sig, i, 1);
    cell.signals.push({ x: p[0], y: p[1], z: p[2], heading: (si[i * 4 + 3] / 128) * Math.PI, light: { junction: si[i * 4], mask: si[i * 4 + 1], phase: si[i * 4 + 2] } });
  }
  const [hd, hi] = [t.get('head'), t.get('headInfo')];
  for (let i = 0; i * 3 < hd.length; i++) {
    const p = world(hd, i, 1);
    cell.heads.push({ x: p[0], y: p[1], z: p[2], kind: hi[i * 5], heading: (hi[i * 5 + 4] / 128) * Math.PI, light: { junction: hi[i * 5 + 1], mask: hi[i * 5 + 2], phase: hi[i * 5 + 3] } });
  }
  const [cr, ci] = [t.get('cross'), t.get('crossInfo')];
  for (let i = 0; i * 3 < cr.length; i++) {
    const p = world(cr, i, 1);
    cell.cross.push({ x: p[0], y: p[1], z: p[2], light: ci[i * 4 + 2] < 20 ? { junction: ci[i * 4 + 1], mask: ci[i * 4 + 3], phase: ci[i * 4 + 2] } : null, zebra: ci[i * 4] === 2, busy: -1e9 });
  }
  return cell;
}

export class CityData {
  readonly cells = new Map<string, Cell>();
  readonly lanes = new Map<number, Lane>();
  private readonly nodes = new Map<number, Node>();
  private readonly asked = new Map<string, Promise<void>>();
  /** Tiles that must stay loaded, for a route that is being followed. */
  keep = new Set<string>();

  constructor(private readonly load: (key: string) => Promise<Tile | null>) {}
  static from(packs: Packs): CityData {
    return new CityData((k) => packs.tile(k));
  }
  static key(x: number, z: number): string {
    return `${Math.floor((x + ORIGIN_E) / 500)}_${Math.floor((ORIGIN_N - z) / 500)}`;
  }
  private nodeAt = (x: number, y: number, z: number): Node => {
    const k = (Math.round(x * 10) + 400000) * 8589934592 + (Math.round(z * 10) + 400000) * 8192 + Math.round(y * 10) + 2000;
    let n = this.nodes.get(k);
    if (!n) this.nodes.set(k, (n = { x, y, z, links: [] }));
    return n;
  };
  tile(key: string): Promise<void> {
    let p = this.asked.get(key);
    if (!p) {
      p = this.load(key).then((t) => {
        if (!t || !this.asked.has(key)) return;
        const cell = parseCell(t, this.nodeAt);
        this.cells.set(key, cell);
        for (const l of cell.lanes) this.lanes.set(l.id, l);
      });
      this.asked.set(key, p);
    }
    return p;
  }
  /** Load everything within r metres. */
  around(p: XZ, r: number): Promise<void[]> {
    const jobs: Promise<void>[] = [];
    for (let x = p.x - r; x < p.x + r + 499; x += 500) for (let z = p.z - r; z < p.z + r + 499; z += 500) jobs.push(this.tile(CityData.key(Math.min(x, p.x + r), Math.min(z, p.z + r))));
    return Promise.all(jobs);
  }
  /** Forget what is far away. */
  trim(p: XZ, r: number): void {
    for (const [key, cell] of this.cells) {
      const [e, n] = key.split('_').map(Number);
      const [cx, cz] = [e * 500 + 250 - ORIGIN_E, ORIGIN_N - n * 500 - 250];
      if (this.keep.has(key) || Math.hypot(cx - p.x, cz - p.z) < r) continue;
      this.cells.delete(key);
      this.asked.delete(key);
      for (const l of cell.lanes) this.lanes.delete(l.id);
      for (const l of cell.links)
        for (const node of [l.a, l.b]) {
          node.links = node.links.filter((q) => q !== l);
          if (!node.links.length) this.nodes.delete((Math.round(node.x * 10) + 400000) * 8589934592 + (Math.round(node.z * 10) + 400000) * 8192 + Math.round(node.y * 10) + 2000);
        }
    }
  }
  *near<K extends 'lanes' | 'links' | 'doors' | 'signals' | 'cross' | 'heads'>(what: K, p: XZ, r: number): Generator<Cell[K][number]> {
    const seen = new Set<string>();
    for (let x = p.x - r; x < p.x + r + 499; x += 500) for (let z = p.z - r; z < p.z + r + 499; z += 500) {
      const key = CityData.key(Math.min(x, p.x + r), Math.min(z, p.z + r));
      if (seen.has(key)) continue;
      seen.add(key);
      const c = this.cells.get(key);
      if (c) yield* c[what] as Cell[K][number][];
    }
  }
  /** The closest walking link to a place. `y` tells levels apart. */
  nearestLink(p: XZ & { y?: number }, r = 120, ok: (l: Link) => boolean = () => true): { link: Link; d: number; gap: number } | null {
    let best: { link: Link; d: number; gap: number } | null = null;
    let score = r;
    for (const l of this.near('links', p, r)) {
      if (l.kind === 6 || l.kind === 8 || !ok(l)) continue;
      const t = l.track.p;
      if (Math.hypot(t[0] - p.x, t[2] - p.z) - l.track.length > score) continue;
      const n = l.track.nearest(p.x, p.z);
      let s = n.gap + (l.kind === 5 ? 4 : 0);
      if (p.y !== undefined && s < score) {
        const q = { x: 0, y: 0, z: 0 };
        l.track.place(n.d, q);
        s += Math.abs(q.y - p.y) * 3;
      }
      if (s < score) [best, score] = [{ link: l, d: n.d, gap: n.gap }, s];
    }
    return best;
  }
  crossOn(l: Link): Cross | null {
    if (l.cross !== undefined) return l.cross;
    l.cross = null;
    const mid = { x: 0, y: 0, z: 0 };
    l.track.place(l.track.length / 2, mid);
    let best = 4.5;
    for (const c of this.near('cross', mid, l.track.length / 2 + 8)) {
      if (Math.abs(c.y - mid.y) > 3) continue;
      const g = l.track.nearest(c.x, c.z).gap;
      if (g < best) [l.cross, best] = [c, g];
    }
    return l.cross;
  }

  /** A walking route between two places, over loaded tiles. Loads what it needs. Returns corner points, or null. */
  async route(from: XZ & { y?: number }, to: XZ & { y?: number }, sheltered = false, stepFree = false): Promise<{ p: Float32Array; metres: number } | null> {
    const d = Math.hypot(from.x - to.x, from.z - to.z);
    if (d > 6000) return null;
    const jobs = [this.around(from, 300), this.around(to, 300)];
    for (let s = 0; s <= d; s += 300) jobs.push(this.around({ x: from.x + ((to.x - from.x) * s) / Math.max(1, d), z: from.z + ((to.z - from.z) * s) / Math.max(1, d) }, 260 + d * 0.12));
    await Promise.all(jobs);
    return this.path(from, to, sheltered, stepFree);
  }
  path(from: XZ & { y?: number }, to: XZ & { y?: number }, sheltered = false, stepFree = false): { p: Float32Array; metres: number } | null {
    // small islands of paths that lead nowhere are common near buildings, so a second place to start is tried too
    const starts = [this.nearestLink(from, 250, (l) => l.kind !== 5), this.nearestLink(from, 250, (l) => l.kind === 4 || l.kind === 5)].filter((s) => s !== null);
    const ends = [this.nearestLink(to, 250, (l) => l.kind !== 5), this.nearestLink(to, 250, (l) => l.kind === 4 || l.kind === 5)].filter((s) => s !== null);
    for (const a of starts) for (const b of ends) {
      const r = this.search(from, to, a, b, sheltered, stepFree);
      if (r) return r;
    }
    return null;
  }
  private search(from: XZ & { y?: number }, to: XZ & { y?: number }, a: { link: Link; d: number }, b: { link: Link; d: number }, sheltered: boolean, stepFree: boolean) {
    const cost = (l: Link) => l.track.length * FEEL[l.kind] * (sheltered && !l.covered ? 1.6 : 1) * (stepFree && l.kind === 1 ? 50 : 1) + 0.05;
    const heap: [number, Node][] = [];
    const push = (f: number, n: Node) => {
      let i = heap.push([f, n]) - 1;
      while (i > 0) {
        const u = (i - 1) >> 1;
        if (heap[u][0] <= heap[i][0]) break;
        [heap[u], heap[i]] = [heap[i], heap[u]];
        i = u;
      }
    };
    const pop = (): [number, Node] => {
      const top = heap[0];
      const last = heap.pop()!;
      if (heap.length) {
        heap[0] = last;
        let i = 0;
        for (;;) {
          let c = i * 2 + 1;
          if (c >= heap.length) break;
          if (c + 1 < heap.length && heap[c + 1][0] < heap[c][0]) c++;
          if (heap[i][0] <= heap[c][0]) break;
          [heap[i], heap[c]] = [heap[c], heap[i]];
          i = c;
        }
      }
      return top;
    };
    const best = new Map<Node, { g: number; by: Link | null; prev: Node | null }>();
    const guess = (n: Node) => Math.hypot(n.x - to.x, n.z - to.z);
    const start = (n: Node, g: number) => {
      best.set(n, { g, by: null, prev: null });
      push(g + guess(n), n);
    };
    const feel = FEEL[a.link.kind];
    if (a.link === b.link) return this.join(from, to, [{ link: a.link, from: a.d, to: b.d }]);
    start(a.link.a, a.d * feel);
    start(a.link.b, (a.link.track.length - a.d) * feel);
    const goal = new Map([[b.link.a, b.d * FEEL[b.link.kind]], [b.link.b, (b.link.track.length - b.d) * FEEL[b.link.kind]]]);
    let [end, total]: [Node | null, number] = [null, Infinity];
    const done = new Set<Node>();
    while (heap.length) {
      const [f, n] = pop();
      if (f >= total) break;
      if (done.has(n)) continue;
      done.add(n);
      const g = best.get(n)!.g;
      const extra = goal.get(n);
      if (extra !== undefined && g + extra < total) [end, total] = [n, g + extra];
      for (const l of n.links) {
        const m = l.a === n ? l.b : l.a;
        const h = g + cost(l);
        if (h < (best.get(m)?.g ?? Infinity)) {
          best.set(m, { g: h, by: l, prev: n });
          push(h + guess(m), m);
        }
      }
      if (done.size > 60000) return null;
    }
    if (!end) return null;
    const parts: { link: Link; from: number; to: number }[] = [{ link: b.link, from: end === b.link.a ? 0 : b.link.track.length, to: b.d }];
    let n: Node = end;
    for (;;) {
      const w = best.get(n)!;
      if (!w.by) break;
      parts.unshift({ link: w.by, from: w.by.a === w.prev ? 0 : w.by.track.length, to: w.by.a === w.prev ? w.by.track.length : 0 });
      n = w.prev!;
    }
    parts.unshift({ link: a.link, from: a.d, to: n === a.link.a ? 0 : a.link.track.length });
    return this.join(from, to, parts);
  }
  private join(from: XZ & { y?: number }, to: XZ & { y?: number }, parts: { link: Link; from: number; to: number }[]) {
    const out: number[] = [];
    let metres = 0;
    const add = (x: number, y: number, z: number) => {
      const n = out.length;
      if (n) {
        const d = Math.hypot(x - out[n - 3], z - out[n - 1]);
        if (d < 0.05 && Math.abs(y - out[n - 2]) < 0.05) return;
        metres += d;
      }
      out.push(x, y, z);
    };
    const q = { x: 0, y: 0, z: 0 };
    parts[0].link.track.place(parts[0].from, q);
    add(from.x, from.y ?? q.y, from.z);
    for (const s of parts) {
      const t = s.link.track;
      t.place(s.from, q);
      add(q.x, q.y, q.z);
      const n = t.at.length;
      for (let k = 0; k < n; k++) {
        const i = s.to >= s.from ? k : n - 1 - k;
        if (t.at[i] > Math.min(s.from, s.to) && t.at[i] < Math.max(s.from, s.to)) add(t.p[i * 3], t.p[i * 3 + 1], t.p[i * 3 + 2]);
      }
      t.place(s.to, q);
      add(q.x, q.y, q.z);
    }
    add(to.x, to.y ?? q.y, to.z);
    return { p: new Float32Array(out), metres };
  }
}
