/** What a person can stand on and bump into, taken from the shapes that are drawn. */
import type { Mesh } from 'three';
import type { City, Loaded } from '../city';
import { ORIGIN_E, ORIGIN_N } from '../geo';
import { DECK_MARK } from '../build';
import { CORE, deck, POST } from '../deck';
import { BARRIER, HOUSES } from '../look';
import { UNIT } from '../tilefile';
import type { Interiors } from './interiors';

const CELL = 5;
const N = 100;
interface Grid { first: Uint32Array; list: Uint32Array; corners: Float32Array; walls: Map<number, number[]>; wall: Float32Array; /** Numbers from here on are fences and garden walls. */ houseWalls: number; /** The building that each wall belongs to. */ owner: number[] }
export interface Wall { x0: number; z0: number; x1: number; z1: number; low: number; high: number }

/** Sort every triangle that faces up into squares of 5 m. */
function gridOf(t: Loaded): Grid {
  const corners: number[] = [];
  for (const m of [...(t.floors as Mesh[]), ...(t.houses ? [t.houses] : [])]) {
    // of the buildings, only the void decks can be walked on
    const mark = m === t.houses ? (m.geometry.getAttribute('extra')?.array as Float32Array | undefined) : null;
    const p = m.geometry.getAttribute('position');
    const index = m.geometry.getIndex()!.array;
    const a = p.array as Float32Array;
    for (let i = 0; i < index.length; i += 3) {
      if (mark !== null && mark?.[index[i] * 4 + 2] !== DECK_MARK) continue;
      const [u, v, w] = [index[i] * 3, index[i + 1] * 3, index[i + 2] * 3];
      const [x0, y0, z0, x1, y1, z1, x2, y2, z2] = [a[u], a[u + 1], a[u + 2], a[v], a[v + 1], a[v + 2], a[w], a[w + 1], a[w + 2]];
      const nx = (y1 - y0) * (z2 - z0) - (z1 - z0) * (y2 - y0);
      const ny = (z1 - z0) * (x2 - x0) - (x1 - x0) * (z2 - z0);
      const nz = (x1 - x0) * (y2 - y0) - (y1 - y0) * (x2 - x0);
      if (ny <= 0.5 * Math.hypot(nx, nz) || ny < 1e-5) continue;
      corners.push(x0, y0, z0, x1, y1, z1, x2, y2, z2);
    }
  }
  const c = new Float32Array(corners);
  const count = new Uint32Array(N * N + 1);
  const cells = (i: number, each: (k: number) => void) => {
    const cl = (v: number) => Math.max(0, Math.min(N - 1, Math.floor(v / CELL)));
    const [xa, xb] = [cl(Math.min(c[i], c[i + 3], c[i + 6])), cl(Math.max(c[i], c[i + 3], c[i + 6]))];
    const [za, zb] = [cl(-Math.max(c[i + 2], c[i + 5], c[i + 8])), cl(-Math.min(c[i + 2], c[i + 5], c[i + 8]))];
    for (let z = za; z <= zb; z++) for (let x = xa; x <= xb; x++) each(z * N + x);
  };
  for (let i = 0; i < c.length; i += 9) cells(i, (k) => count[k + 1]++);
  for (let k = 0; k < N * N; k++) count[k + 1] += count[k];
  const list = new Uint32Array(count[N * N]);
  const at = count.slice();
  for (let i = 0; i < c.length; i += 9) cells(i, (k) => (list[at[k]++] = i));

  // walls of buildings
  const wall: number[] = [];
  const owner: number[] = [];
  let own = -1;
  const walls = new Map<number, number[]>();
  const decks: Record<number, Float64Array[]> = {};
  const [p, size, of, base, low, high, style] = ['house', 'houseRing', 'houseRingOf', 'houseBase', 'houseLow', 'houseHigh', 'houseStyle'].map((k) => t.tile.get(k));
  const put = (x0: number, z0: number, x1: number, z1: number, a: number, b: number) => {
    const i = wall.push(x0, z0, x1, z1, a, b) - 6;
    owner.push(own);
    const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, z1 - z0) / 4));
    const seen = new Set<number>();
    for (let s = 0; s <= n; s++) {
      const k = Math.floor(-(z0 + ((z1 - z0) * s) / n) / CELL) * 1000 + Math.floor((x0 + ((x1 - x0) * s) / n) / CELL);
      if (seen.has(k)) continue;
      seen.add(k);
      const l = walls.get(k);
      if (l) l.push(i);
      else walls.set(k, [i]);
    }
  };
  for (let r = 0, k = 0; r < size.length; k += size[r++]) {
    const b = of[r];
    own = b;
    const g = base[b] * UNIT;
    const look = HOUSES[style[b]];
    if (look?.name === 'Canopy') continue;
    const open = t.full && look?.open > 0 && !low[b] && high[b] / 10 > 8;
    if (open) (decks[b] ??= []).push(Float64Array.from({ length: size[r] * 2 }, (_, i) => p[k * 2 + i] * (i % 2 ? -UNIT : UNIT)));
    for (let i = 0; i < size[r]; i++) {
      const [u, v] = [k + i, k + ((i + 1) % size[r])];
      put(p[u * 2] * UNIT, -p[u * 2 + 1] * UNIT, p[v * 2] * UNIT, -p[v * 2 + 1] * UNIT, low[b] ? g + low[b] / 10 : open ? g + look.open : g - 3, g + high[b] / 10);
    }
  }
  own = -1; // the columns stay when a block is opened
  for (const [b, rings] of Object.entries(decks)) {
    const g = base[+b] * UNIT;
    const d = deck(rings);
    const box = (x: number, z: number, a: number, across: number, along: number) => {
      const [ux, uz] = [Math.sin(a), -Math.cos(a)];
      const c = [[1, 1], [1, -1], [-1, -1], [-1, 1]].map(([l, w]) => [x + ux * l * along - uz * w * across, z + uz * l * along + ux * w * across]);
      c.forEach((q, i) => put(q[0], q[1], c[(i + 1) % 4][0], c[(i + 1) % 4][1], g, g + 2.8));
    };
    for (const [x, z, a] of d.posts) box(x, z, a, POST[0], POST[1]);
    for (const [x, z, a] of d.cores) box(x, z, a, CORE[1], CORE[0]);
  }
  // fences and walls beside paths
  const [line, ls, lk] = [t.tile.get('line'), t.tile.get('lineSize'), t.tile.get('lineKind')];
  const houseWalls = wall.length;
  for (let i = 0, k = 0; i < ls.length; k += ls[i++]) {
    const tall = BARRIER[lk[i]];
    if (tall) for (let j = 0; j + 1 < ls[i]; j++) {
      const v = (n: number, q: number) => line[(k + n) * 3 + q] * UNIT;
      put(v(j, 0), -v(j, 1), v(j + 1, 0), -v(j + 1, 1), v(j, 2) - 0.6, v(j, 2) + tall);
    }
  }
  return { first: count, list, corners: c, walls, wall: new Float32Array(wall), houseWalls, owner };
}

export class Surface {
  private readonly grids = new Map<Loaded, Grid>();
  /** Extra walls in world metres, for example platform edges. */
  extra: Wall[] = [];
  /** Buildings that are open now: their floors and walls take the place of the closed shell. */
  rooms: Interiors | null = null;
  constructor(private readonly city: City) {}

  private grid(x: number, z: number): [Loaded, Grid] | null {
    const t = this.city.tiles.get(`${Math.floor((x + ORIGIN_E) / 500)}_${Math.floor((ORIGIN_N - z) / 500)}`);
    if (!t) return null;
    let g = this.grids.get(t);
    if (!g) {
      for (const k of this.grids.keys()) if (this.city.tiles.get(k.key) !== k) this.grids.delete(k);
      this.grids.set(t, (g = gridOf(t)));
    }
    return [t, g];
  }
  /** Get the tiles around ready, one at a time, because their buildings may reach over here. */
  warm(x: number, z: number): void {
    for (const [a, b] of [[-140, 0], [140, 0], [0, -140], [0, 140]]) {
      const t = this.city.tiles.get(`${Math.floor((x + a + ORIGIN_E) / 500)}_${Math.floor((ORIGIN_N - z - b) / 500)}`);
      if (t?.full && !this.grids.has(t)) return void this.grid(x + a, z + b);
    }
  }
  ready(x: number, z: number): boolean {
    return this.grid(x, z) !== null;
  }
  /** Height of the highest floor not above `y + step`, or null. */
  floor(x: number, y: number, z: number, step = 0.6): number | null {
    const inside = this.rooms?.floor(x, y, z, step);
    return inside === undefined ? this.ground(x, y, z, step) : inside;
  }
  /** The same outdoors, as if no building were open. */
  ground(x: number, y: number, z: number, step = 0.6): number | null {
    const f = this.grid(x, z);
    if (!f) return null;
    const [t, g] = f;
    const [u, v] = [x - t.x, z - t.z];
    const k = Math.min(N - 1, Math.max(0, Math.floor(-v / CELL))) * N + Math.min(N - 1, Math.max(0, Math.floor(u / CELL)));
    let best = -Infinity;
    const c = g.corners;
    for (let j = g.first[k]; j < g.first[k + 1]; j++) {
      const i = g.list[j];
      const [x0, z0, x1, z1, x2, z2] = [c[i], c[i + 2], c[i + 3], c[i + 5], c[i + 6], c[i + 8]];
      const d = (z1 - z2) * (x0 - x2) + (x2 - x1) * (z0 - z2);
      const a = ((z1 - z2) * (u - x2) + (x2 - x1) * (v - z2)) / d;
      const b = ((z2 - z0) * (u - x2) + (x0 - x2) * (v - z2)) / d;
      if (a < -0.002 || b < -0.002 || a + b > 1.002) continue;
      const h = a * c[i + 1] + b * c[i + 4] + (1 - a - b) * c[i + 7];
      if (h <= y + step && h > best) best = h;
    }
    return best === -Infinity ? null : best;
  }
  /** Is there something overhead, such as a roof, a bridge or a building? */
  roof(x: number, y: number, z: number): boolean {
    if (this.rooms?.floor(x, y, z, 0.6) !== undefined) return true;
    const top = this.floor(x, 1e4, z, 0);
    return top !== null && top > y + 2;
  }
  /** Height of the ground for something that rolls or walks along a line of the network, whose own heights are a little coarse. */
  settle(x: number, y: number, z: number): number {
    const f = this.ground(x, y, z, 0.9);
    return f === null || f < y - 2.2 ? y : f;
  }
  /** The nearest outer wall that stands on the ground here and can be reached: a place on it, the way it looks, and how much room it has. */
  wallBy(x: number, y: number, z: number, reach: number, good: (x: number, z: number) => number): { x: number; z: number; turn: number; room: number; score: number } | null {
    const f = this.grid(x, z);
    if (!f) return null;
    const [t, g] = f;
    const [i, j] = [Math.floor((x - t.x) / CELL), Math.floor(-(z - t.z) / CELL)];
    const n = Math.ceil(reach / CELL);
    const seen = new Set<number>();
    const all: { d: number; x: number; z: number; nx: number; nz: number; room: number }[] = [];
    for (let a = -n; a <= n; a++) for (let b = -n; b <= n; b++) for (const w of g.walls.get((j + a) * 1000 + i + b) ?? []) {
      if (seen.has(w) || w >= g.houseWalls) continue;
      seen.add(w);
      const [x0, z0, x1, z1, low, high] = [t.x + g.wall[w], t.z + g.wall[w + 1], t.x + g.wall[w + 2], t.z + g.wall[w + 3], g.wall[w + 4], g.wall[w + 5]];
      const len = Math.hypot(x1 - x0, z1 - z0);
      if (low > y + 0.6 || high < y + 3.1 || len < 1.8) continue;
      const [ux, uz] = [(x1 - x0) / len, (z1 - z0) / len];
      const half = Math.min(len / 2, 2.7);
      const s = Math.max(half, Math.min(len - half, (x - x0) * ux + (z - z0) * uz));
      const [px, pz] = [x0 + ux * s, z0 + uz * s];
      const d = Math.hypot(px - x, pz - z);
      if (d < reach) all.push({ d, x: px, z: pz, nx: -uz, nz: ux, room: len });
    }
    all.sort((a, b) => a.d - b.d);
    let best: { score: number; x: number; z: number; turn: number; room: number } | null = null;
    for (const w of all.slice(0, 40)) {
      if (best && w.d > best.score) break;
      for (const side of [1, -1]) {
        const [nx, nz] = [w.nx * side, w.nz * side];
        const [qx, qz] = [w.x + nx * 0.9, w.z + nz * 0.9];
        // outside there is no floor of a building overhead, and one can stand there
        const top = this.floor(qx, 1e4, qz, 0);
        if (top === null || top > y + 5 || Math.abs((this.floor(qx, y + 0.5, qz, 1) ?? 1e3) - y) > 2.5 || this.push(qx, y, qz, 0.3).hit) continue;
        const score = w.d + good(qx, qz);
        if (score < (best?.score ?? 1e3)) best = { score, x: w.x + nx * 0.06, z: w.z + nz * 0.06, turn: Math.atan2(nx, -nz), room: w.room };
      }
    }
    return best;
  }
  /** Push a round body out of the walls. Returns the free place. `over`: it climbs over a fence. `below`: it is in a subway, under the houses. */
  push(x: number, y: number, z: number, r: number, tall = 1.7, over = false, below = false): { x: number; z: number; hit: boolean; fence: number } {
    let hit = false;
    let fence = 0; // height of a fence that is in the way, if it is nothing worse
    for (let round = 0; round < 3; round++) {
      let moved = false;
      const test = (x0: number, z0: number, x1: number, z1: number, low: number, high: number) => {
        if (y + tall < low || y + 0.35 > high) return;
        const [dx, dz] = [x1 - x0, z1 - z0];
        const s = Math.max(0, Math.min(1, ((x - x0) * dx + (z - z0) * dz) / (dx * dx + dz * dz || 1)));
        const [ox, oz] = [x - x0 - dx * s, z - z0 - dz * s];
        const d = Math.hypot(ox, oz);
        if (d >= r || d < 1e-6) return;
        x += (ox / d) * (r - d);
        z += (oz / d) * (r - d);
        moved = hit = true;
      };
      this.grid(x, z); // buildings may reach over from the tiles around, so those count too
      for (const [t, g] of this.grids) {
        if (x < t.x - 160 || x > t.x + 660 || z > t.z + 160 || z < t.z - 660) continue;
        const [i0, i1, j0, j1] = [Math.floor((x - r - t.x) / CELL), Math.floor((x + r - t.x) / CELL), Math.floor(-(z + r - t.z) / CELL), Math.floor(-(z - r - t.z) / CELL)];
        for (let j = j0 - 1; j <= j1 + 1; j++) for (let i = i0 - 1; i <= i1 + 1; i++) {
          const l = g.walls.get(j * 1000 + i);
          if (l) for (const w of l) {
            const b = g.owner[w / 6];
            if (w >= g.houseWalls) {
              if (over || below) continue;
              const [px, pz] = [x, z];
              test(t.x + g.wall[w], t.z + g.wall[w + 1], t.x + g.wall[w + 2], t.z + g.wall[w + 3], g.wall[w + 4], g.wall[w + 5]);
              if (px !== x || pz !== z) fence = Math.max(fence, g.wall[w + 5] - y);
              continue;
            }
            if (below || (b >= 0 && this.rooms?.isOpen(t, b))) continue;
            test(t.x + g.wall[w], t.z + g.wall[w + 1], t.x + g.wall[w + 2], t.z + g.wall[w + 3], g.wall[w + 4], g.wall[w + 5]);
          }
        }
      }
      if (!below) this.rooms?.walls(x, z, r, test);
      for (const w of this.extra) test(w.x0, w.z0, w.x1, w.z1, w.low, w.high);
      if (!moved) break;
    }
    return { x, z, hit, fence };
  }
  /** How far one can see from a place in a direction before a wall is in the way. */
  clear(x: number, y: number, z: number, dx: number, dz: number, far: number): number {
    const step = 0.4;
    for (let s = step; s <= far; s += step) {
      const [px, pz] = [x + dx * s, z + dz * s];
      if (this.push(px, y, pz, 0.28, 0.2).hit) return Math.max(0, s - step);
    }
    return far;
  }
}
