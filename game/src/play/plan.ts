/** The inside of a building, worked out from its real outline and its real number of storeys: where the floors, the stairs, the lift, the walls and the doors are.
 *  Nobody has mapped what is really inside, so the rooms are a rule for each kind of building. Every room can be reached: that is checked here for every storey.
 *  All places are on two axes, u along the building and v across it. Nothing here knows about graphics. */
import { CORE, deck } from '../deck';
import { HOUSES } from '../look';
import { luck } from '../sim/core';

export type Ring = ArrayLike<number>;
export type RoomKind = 'living' | 'dining' | 'kitchen' | 'bed' | 'bath' | 'hall' | 'lobby' | 'desks' | 'meeting' | 'shop' | 'aisle' | 'stock' | 'class' | 'pews' | 'guest' | 'parking' | 'counter' | 'plain' | 'work';
/** A wall inside. `on` says which axis stays the same: a wall on u = `at` runs along v from `a` to `b`. Doors are given by their middle. */
export interface Inner { on: 'u' | 'v'; at: number; a: number; b: number; doors: Gap[]; glass: boolean; /** Every piece of this wall gets a door in its middle. */ mid?: boolean }
export interface Gap { at: number; w: number; /** An opening without a door. */ open?: boolean }
export interface Box { u0: number; u1: number; v0: number; v1: number }
export interface RoomBox extends Box { kind: RoomKind; seed: number; /** Side where one comes in: -1 low v, 1 high v, 0 unknown. */ from: number }
/** One straight piece of the outer wall. `run` is the distance along the outline to its first corner. (nx, nz) looks outside. */
export interface Shell { x0: number; z0: number; x1: number; z1: number; nx: number; nz: number; len: number; run: number }
export interface Door { shell: number; /** Metres from the first corner of that wall. */ a: number; b: number; /** Its lower edge, and its height. */ sill: number; high: number; storey: number; /** Height of the land outside. */ land: number; x: number; z: number; u: number; v: number }
/** The stairs: s runs along them, t across. */
export interface Stairs extends Box { on: 'u' | 'v'; dir: 1 | -1; run: number; wide: number; rest: number }
export interface Lift extends Box { fu: number; fv: number; /** Direction in which its door looks. */ du: number; dv: number }
export interface Storey { k: number; walls: Inner[]; rooms: RoomBox[]; /** The share of the floor that one can walk to. */ reach: number }
export interface Facts { rings: Ring[]; /** Other buildings that stand in the middle of this one. */ cut?: Ring[]; style: number; ground: number; tall: number; floors: number; full: boolean; seed: number }

interface Way { cost: number; storey: number; raise: number }
const EPS = 1e-6;
/** Which kinds can be opened: not canopies, tanks or protected places. */
export const canOpen = (style: number): boolean => style < 13 || style === 14 || style === 15;

export class Plan {
  readonly shells: Shell[] = [];
  readonly bounds: Box;
  readonly area: number;
  /** Height of one storey and of the first floor of this plan. */
  readonly H: number;
  /** The outline turned to u and v. */
  readonly uv: Float64Array[];
  readonly count: number;
  /** An HDB block on columns: its storeys begin above the open ground floor. */
  readonly onColumns: boolean;
  readonly floorY: number[] = [];
  /** How many metres of the window pattern go into one real metre. */
  readonly fit: number;
  readonly window: readonly [number, number, number, number];
  door: Door | null = null;
  stairs: Stairs | null = null;
  lifts: Lift[] = [];
  /** Solid cores of an HDB block. */
  cores: Box[] = [];
  /** Inside the front door, when the land outside is higher than the floor. */
  ramp: (Box & { du: number; dv: number; high: number }) | null = null;
  /** Length of the steps outside, when the floor is higher than the land. */
  porch = 0;
  /** The lift is not part of the open ground floor that the city draws. */
  lonely = false;
  readonly ox: number;
  readonly oz: number;
  readonly ux: number;
  readonly uz: number;
  readonly cell: number;
  readonly nu: number;
  readonly nv: number;
  /** 1 where a cell of the grid lies inside the outline. */
  readonly inside: Uint8Array;
  private readonly sum: Int32Array;

  constructor(readonly facts: Facts) {
    const { rings, style, ground, tall, floors } = facts;
    const look = HOUSES[style]!;
    this.window = look.window;
    let [long, dir, run] = [0, 0, 0];
    let [cx, cz, all, twice] = [0, 0, 0, 0];
    rings.forEach((r, k) => {
      const n = r.length / 2;
      let a = 0;
      for (let i = 0, j = n - 1; i < n; j = i++) a += r[j * 2]! * r[i * 2 + 1]! - r[i * 2]! * r[j * 2 + 1]!;
      twice += k ? -Math.abs(a) : Math.abs(a);
      const g = a < 0 === (k === 0) ? 1 : -1; // z points south, so the turn is the other way round
      run = 0;
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        const [x0, z0, x1, z1] = [r[i * 2]!, r[i * 2 + 1]!, r[j * 2]!, r[j * 2 + 1]!];
        const len = Math.hypot(x1 - x0, z1 - z0);
        if (len < 0.05) continue;
        this.shells.push({ x0, z0, x1, z1, nx: (-(z1 - z0) / len) * g, nz: ((x1 - x0) / len) * g, len, run });
        run += len;
        if (k === 0) {
          cx += ((x0 + x1) / 2) * len;
          cz += ((z0 + z1) / 2) * len;
          all += len;
          if (len > long) [long, dir] = [len, Math.atan2(z1 - z0, x1 - x0)];
        }
      }
    });
    this.area = twice / 2;
    [this.ox, this.oz] = [cx / (all || 1), cz / (all || 1)];
    this.onColumns = facts.full && look.open > 0 && tall > 8;
    let [ux, uz] = [Math.cos(dir), Math.sin(dir)];
    const span = (ax: number, az: number): number => {
      let [lo, hi] = [Infinity, -Infinity];
      for (let i = 0; i < rings[0]!.length; i += 2) {
        const v = (rings[0]![i]! - this.ox) * ax + (rings[0]![i + 1]! - this.oz) * az;
        [lo, hi] = [Math.min(lo, v), Math.max(hi, v)];
      }
      return hi - lo;
    };
    if (!this.onColumns && span(ux, uz) < span(-uz, ux) - 0.5) [ux, uz] = [-uz, ux]; // u is the longer way
    [this.ux, this.uz] = [ux, uz];
    this.uv = [...rings, ...(facts.cut ?? [])].map((r) => Float64Array.from({ length: r.length }, (_, i) => (i % 2 ? this.toV(r[i - 1]!, r[i]!) : this.toU(r[i]!, r[i + 1]!))));
    const b = { u0: Infinity, u1: -Infinity, v0: Infinity, v1: -Infinity };
    for (let i = 0; i < this.uv[0]!.length; i += 2) {
      const [u, v] = [this.uv[0]![i]!, this.uv[0]![i + 1]!];
      [b.u0, b.u1, b.v0, b.v1] = [Math.min(b.u0, u), Math.max(b.u1, u), Math.min(b.v0, v), Math.max(b.v1, v)];
    }
    this.bounds = b;

    // ---- storeys, in step with the rows of windows on the wall
    this.fit = style > 1 && floors > 1 && tall > 6 ? Math.min(1.5, Math.max(0.7, (look.window[0] * floors) / (tall - 1))) : 1;
    this.H = Math.min(look.window[0] / this.fit, Math.max(2.4, tall - 0.2));
    const base = ground + (this.onColumns ? look.open : 0);
    const room = tall - (this.onColumns ? look.open : 0);
    let n = Math.max(1, Math.floor(room / this.H + 0.3));
    while (n > 1 && room - (n - 1) * this.H < 2.15) n--;
    this.count = n;
    for (let k = 0; k < n; k++) this.floorY.push(base + k * this.H + (this.onColumns ? 0.02 : 0.06));

    // ---- a grid over the outline, to test quickly what fits where
    const [L, D] = [b.u1 - b.u0, b.v1 - b.v0];
    this.cell = Math.max(0.25, Math.min(1, Math.sqrt(L * D) / 220));
    this.nu = Math.max(1, Math.ceil(L / this.cell));
    this.nv = Math.max(1, Math.ceil(D / this.cell));
    this.inside = new Uint8Array(this.nu * this.nv);
    const hits: number[] = [];
    for (let j = 0; j < this.nv; j++) {
      const v = b.v0 + (j + 0.5) * this.cell;
      hits.length = 0;
      for (const r of this.uv) for (let i = 0, q = r.length - 2; i < r.length; q = i, i += 2) {
        const [v0, v1] = [r[q + 1]!, r[i + 1]!];
        if (v0 > v !== v1 > v) hits.push(r[q]! + ((r[i]! - r[q]!) * (v - v0)) / (v1 - v0));
      }
      hits.sort((p, q) => p - q);
      for (let h = 0; h + 1 < hits.length; h += 2)
        for (let i = Math.max(0, Math.ceil((hits[h]! - b.u0) / this.cell - 0.5)); i < this.nu && b.u0 + (i + 0.5) * this.cell < hits[h + 1]!; i++) this.inside[j * this.nu + i] = 1;
    }
    this.sum = new Int32Array((this.nu + 1) * (this.nv + 1));
    for (let j = 0; j < this.nv; j++) for (let i = 0; i < this.nu; i++)
      this.sum[(j + 1) * (this.nu + 1) + i + 1] = this.inside[j * this.nu + i]! + this.sum[j * (this.nu + 1) + i + 1]! + this.sum[(j + 1) * (this.nu + 1) + i]! - this.sum[j * (this.nu + 1) + i]!;
  }

  toU(x: number, z: number): number {
    return (x - this.ox) * this.ux + (z - this.oz) * this.uz;
  }
  toV(x: number, z: number): number {
    return -(x - this.ox) * this.uz + (z - this.oz) * this.ux;
  }
  toX(u: number, v: number): number {
    return this.ox + u * this.ux - v * this.uz;
  }
  toZ(u: number, v: number): number {
    return this.oz + u * this.uz + v * this.ux;
  }
  /** Is this place inside the outline? */
  has(u: number, v: number): boolean {
    let odd = false;
    for (const r of this.uv) for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2)
      if (r[i + 1]! > v !== r[j + 1]! > v && u < ((r[j]! - r[i]!) * (v - r[i + 1]!)) / (r[j + 1]! - r[i + 1]!) + r[i]!) odd = !odd;
    return odd;
  }
  /** Does this box lie inside the outline as a whole? */
  fits(q: Box, gap = 0.12): boolean {
    const b = this.bounds;
    const [i0, i1, j0, j1] = [Math.floor((q.u0 - gap - b.u0) / this.cell), Math.ceil((q.u1 + gap - b.u0) / this.cell), Math.floor((q.v0 - gap - b.v0) / this.cell), Math.ceil((q.v1 + gap - b.v0) / this.cell)];
    // the grid is a little coarse: only the cells whose middle lies in the box count
    const [a0, a1, c0, c1] = [Math.max(i0, Math.ceil((q.u0 - gap - b.u0) / this.cell - 0.5)), Math.min(i1, Math.floor((q.u1 + gap - b.u0) / this.cell + 0.5)), Math.max(j0, Math.ceil((q.v0 - gap - b.v0) / this.cell - 0.5)), Math.min(j1, Math.floor((q.v1 + gap - b.v0) / this.cell + 0.5))];
    if (a0 < 0 || c0 < 0 || a1 > this.nu || c1 > this.nv || a1 <= a0 || c1 <= c0) return false;
    const w = this.nu + 1;
    return this.sum[c1 * w + a1]! - this.sum[c0 * w + a1]! - this.sum[c1 * w + a0]! + this.sum[c0 * w + a0]! === (a1 - a0) * (c1 - c0);
  }
  /** The parts of a straight line that lie inside the outline. */
  clip(on: 'u' | 'v', at: number, from: number, to: number): [number, number][] {
    const [k, l] = on === 'u' ? [0, 1] : [1, 0];
    const cut = [from, to];
    for (const r of this.uv) for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
      const [a, b] = [r[j + k]!, r[i + k]!];
      if (a > at === b > at) continue;
      const s = r[j + l]! + ((r[i + l]! - r[j + l]!) * (at - a)) / (b - a);
      if (s > from && s < to) cut.push(s);
    }
    cut.sort((p, q) => p - q);
    const out: [number, number][] = [];
    for (let i = 0; i + 1 < cut.length; i++) {
      const m = (cut[i]! + cut[i + 1]!) / 2;
      if (cut[i + 1]! - cut[i]! < 0.02 || !(on === 'u' ? this.has(at, m) : this.has(m, at))) continue;
      const last = out[out.length - 1];
      if (last && cut[i]! - last[1] < 0.03) last[1] = cut[i + 1]!;
      else out.push([cut[i]!, cut[i + 1]!]);
    }
    return out;
  }

  /** Windows of one wall in one storey: [from, to, bottom, top] in metres along the wall and in height. */
  windows(s: Shell, k: number): [number, number, number, number][] {
    const [high, wide, w, h] = this.window;
    if (w <= 0) return [];
    const out: [number, number, number, number][] = [];
    const y0 = this.facts.ground + (this.onColumns ? HOUSES[this.facts.style]!.open : 0) + (k * high) / this.fit;
    const [low, top] = [y0 + ((0.5 - h / 2) * high) / this.fit, y0 + ((0.5 + h / 2) * high) / this.fit];
    if (top > this.facts.ground + this.facts.tall - 0.7 / this.fit) return [];
    const frame = 0.055;
    if (wide > 20) { // the long open strips of a car park
      if (s.len > 1.2) out.push([0.25, s.len - 0.25, low, top]);
      return out;
    }
    for (let c = Math.floor(s.run / wide); c * wide < s.run + s.len; c++) {
      const [a, b] = [Math.max((c + 0.5 - w / 2) * wide - s.run + frame, 0.2), Math.min((c + 0.5 + w / 2) * wide - s.run - frame, s.len - 0.2)];
      if (b - a > Math.min(0.7, wide * w - 0.15)) out.push([a, b, low + frame, top - frame]); // slivers at corners stay painted
    }
    return out;
  }

  // ---- the way in, and up
  /** Choose the front door. `near`: the place on the wall nearest to a street or path. `land`: height of the ground outside, or null where nobody can stand. */
  enterBy(near: { x: number; z: number } | null, land: (x: number, z: number) => number | null): boolean {
    if (this.onColumns) {
      this.liftCores();
      if (!this.lifts.length) this.lonelyLift();
      return this.lifts.length > 0;
    }
    const style = this.facts.style;
    const big = !(style === 3 || style === 4 || style === 15);
    const [, step, share] = this.window;
    const wish = style === 7 || style === 12 ? 3 : Math.max(big ? 1.5 : 1, Math.min(big ? 2.4 : 1.4, step * share - 0.1));
    let best: (Way & { i: number; a: number; w: number; land: number }) | null = null;
    this.shells.forEach((s, i) => {
      if (s.len < 1.3) return;
      const w = Math.min(wish, s.len - 0.3);
      const spots: number[] = [];
      if (near) spots.push((near.x - s.x0) * ((s.x1 - s.x0) / s.len) + (near.z - s.z0) * ((s.z1 - s.z0) / s.len));
      for (let a = Math.min(s.len / 2, 2); a < s.len; a += Math.max(4, s.len / 6)) spots.push(a);
      for (let a of spots) {
        if (step < 20 && s.len > w + step) a = (Math.floor((s.run + a) / step) + 0.5) * step - s.run; // under a window
        a = Math.max(w / 2 + 0.15, Math.min(s.len - w / 2 - 0.15, a));
        const [x, z] = [s.x0 + ((s.x1 - s.x0) * a) / s.len, s.z0 + ((s.z1 - s.z0) * a) / s.len];
        const away = near ? Math.hypot(x - near.x, z - near.z) : 0;
        if (best && away * 0.3 > best.cost) continue;
        const h = land(x + s.nx * 0.75, z + s.nz * 0.75);
        if (h === null) continue;
        const way = this.level(h);
        const cost = away * 0.3 + way.cost - Math.min(s.len, 6) * 0.05;
        if (!best || cost < best.cost) best = { ...way, cost, i, a, w, land: h };
      }
    });
    const found = best as (Way & { i: number; a: number; w: number; land: number }) | null;
    if (!found || found.cost > 60) return false;
    const s = this.shells[found.i]!;
    this.floorY[found.storey] = this.floorY[found.storey]! + found.raise;
    const floor = this.floorY[found.storey]!;
    const [x, z] = [s.x0 + ((s.x1 - s.x0) * found.a) / s.len, s.z0 + ((s.z1 - s.z0) * found.a) / s.len];
    const drop = found.land - floor;
    const sill = drop > 0.3 ? found.land + 0.04 : floor;
    const ceiling = found.storey + 1 < this.count ? this.floorY[found.storey + 1]! - 0.2 : this.facts.ground + this.facts.tall - 0.15;
    const door: Door = (this.door = { shell: found.i, a: found.a - found.w / 2, b: found.a + found.w / 2, sill, high: Math.min(style === 7 || style === 12 ? 2.4 : 2.2, ceiling - sill), storey: found.storey, land: found.land, x, z, u: this.toU(x, z), v: this.toV(x, z) });
    if (drop > 0.3) {
      // steps down from the door
      const [du, dv] = [-(s.nx * this.ux + s.nz * this.uz), -(-s.nx * this.uz + s.nz * this.ux)];
      const long = drop / 0.6 + 0.9;
      const [eu, ev] = [door.u + du * long, door.v + dv * long];
      const half = found.w / 2 + 0.1;
      this.ramp = { u0: Math.min(door.u, eu) - Math.abs(dv) * half, u1: Math.max(door.u, eu) + Math.abs(dv) * half, v0: Math.min(door.v, ev) - Math.abs(du) * half, v1: Math.max(door.v, ev) + Math.abs(du) * half, du, dv, high: drop };
    } else if (drop < -0.5) this.porch = -drop / 0.62 + 0.5;
    if (this.count > 1) this.stairWell();
    return true;
  }

  /** On which storey one steps in from land at this height, how much its floor is raised to meet the street, and how awkward that is. */
  private level(land: number): Way {
    let best: Way = { cost: 1e3, storey: 0, raise: 0 };
    for (let k = 0; k < Math.min(this.count, 5); k++) {
      const up = land - this.floorY[k]!;
      const high = (k + 1 < this.count ? this.floorY[k + 1]! - 0.2 : this.facts.ground + this.facts.tall - 0.15) - this.floorY[k]!;
      const raise = Math.max(0, Math.min(up + 0.05, high - 2.1));
      const cost = up > 0.3 ? (high - up < 1.9 ? 1e3 : 0.4 + (up - raise) * 2 + up * 0.3) : up < -0.5 ? (up < -2.6 ? 200 - up : 1 - up * 1.6) : k * 0.2;
      if (cost + k * 0.3 < best.cost) best = { cost: cost + k * 0.3, storey: k, raise: up > 0.02 ? raise : 0 };
    }
    return best;
  }

  /** Lifts of an HDB block stand where the columns end: one sees them on the open ground floor too. */
  private liftCores(): void {
    const d = deck(this.facts.rings);
    for (const [x, z, a] of d.cores) {
      const [u, v] = [this.toU(x, z), this.toV(x, z)];
      const along = Math.abs(Math.sin(a) * this.ux - Math.cos(a) * this.uz) > 0.7; // does the core lie along u?
      const [hu, hv] = along ? [CORE[0], CORE[1]] : [CORE[1], CORE[0]];
      this.cores.push({ u0: u - hu, u1: u + hu, v0: v - hv, v1: v + hv });
      for (const s of [1, -1]) this.lifts.push({ u0: u - hu, u1: u + hu, v0: v - hv, v1: v + hv, fu: along ? u - 1.1 : u + s * (hu + 0.8), fv: along ? v + s * (hv + 0.8) : v - 1.1, du: along ? 0 : s, dv: along ? s : 0 });
    }
  }

  /** A block that is too small or too crooked for the usual core gets one lift, as near to its middle as it fits. */
  private lonelyLift(): void {
    const b = this.bounds;
    const mid = { u: (b.u0 + b.u1) / 2, v: (b.v0 + b.v1) / 2 };
    let best: { cost: number; u: number; v: number; du: number; dv: number } | null = null;
    const step = Math.max(0.4, Math.sqrt(this.area) / 30);
    for (let u = b.u0 + 1; u < b.u1 - 1; u += step) for (let v = b.v0 + 1; v < b.v1 - 1; v += step) for (const [du, dv] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) {
      let cost = Math.hypot(u - mid.u, v - mid.v);
      if (best && cost >= best.cost) continue;
      if (!this.fits({ u0: u - 2.6, u1: u + 2.6, v0: v - 2.6, v1: v + 2.6 }, 0)) cost += 1000; // better not in a narrow neck
      if (best && cost >= best.cost) continue;
      if (!this.fits({ u0: u - 0.95, u1: u + 0.95, v0: v - 0.95, v1: v + 0.95 }, 0) || !this.fits({ u0: u + du! * 1.7 - 0.6, u1: u + du! * 1.7 + 0.6, v0: v + dv! * 1.7 - 0.6, v1: v + dv! * 1.7 + 0.6 }, 0)) continue;
      best = { cost, u, v, du: du!, dv: dv! };
    }
    if (!best) return;
    const box = { u0: best.u - 0.95, u1: best.u + 0.95, v0: best.v - 0.95, v1: best.v + 0.95 };
    this.cores.push(box);
    this.lifts.push({ ...box, fu: best.u + best.du * 1.75, fv: best.v + best.dv * 1.75, du: best.du, dv: best.dv });
    this.lonely = true;
  }

  private cellAt(u: number, v: number): number {
    const i = Math.max(0, Math.min(this.nu - 1, Math.floor((u - this.bounds.u0) / this.cell)));
    return Math.max(0, Math.min(this.nv - 1, Math.floor((v - this.bounds.v0) / this.cell))) * this.nu + i;
  }
  /** The part of the outline that a person can walk to from the front door: narrow necks between two wings are too tight. */
  private fromDoor(): Uint8Array | null {
    const { nu, nv, inside } = this;
    const d = this.door!;
    const s = this.shells[d.shell]!;
    const out = new Uint8Array(nu * nv);
    const queue: number[] = [];
    const r = Math.max(1, Math.round(0.36 / this.cell));
    const free = (c: number): boolean => {
      const [i, j] = [c % nu, Math.floor(c / nu)];
      return i >= r && j >= r && i + r < nu && j + r < nv && !!inside[c] && !!inside[c + r] && !!inside[c - r] && !!inside[c + r * nu] && !!inside[c - r * nu];
    };
    for (let q = 0.5; q < 2.5 && !queue.length; q += 0.25) {
      const c = this.cellAt(this.toU(d.x - s.nx * q, d.z - s.nz * q), this.toV(d.x - s.nx * q, d.z - s.nz * q));
      if (free(c)) {
        out[c] = 1;
        queue.push(c);
      }
    }
    if (!queue.length) return null;
    while (queue.length) {
      const c = queue.pop()!;
      for (const q of [c + 1, c - 1, c + nu, c - nu]) if (!out[q] && free(q)) {
        out[q] = 1;
        queue.push(q);
      }
    }
    return out;
  }

  /** Find room for the stairs, and for a lift in high buildings. They stand at the same place on every storey. */
  private stairWell(): void {
    const { style } = this.facts;
    const b = this.bounds;
    const d = this.door!;
    const home = style === 3 || style === 4 || style === 15;
    const wantLift = this.count >= 4 || (!home && this.count >= 3) || style === 6 || style === 11 || style === 12;
    const sizes: { run: number; wide: number; rest: number; lift: boolean }[] = [];
    const rise = this.H / 2;
    for (const lift of wantLift ? [true, false] : [false])
      for (const [slope, wide] of home ? [[0.8, 0.85], [0.95, 0.8], [1.1, 0.7]] : [[0.62, 1.2], [0.72, 1.05], [0.9, 0.9], [1.1, 0.75]]) sizes.push({ run: rise / slope!, wide: wide!, rest: wide!, lift });
    const mid = { u: (b.u0 + b.u1) / 2, v: (b.v0 + b.v1) / 2 };
    const near = this.fromDoor();
    const step = Math.max(0.35, Math.min(2, Math.sqrt(this.area) / 40));
    for (const q of sizes) {
      const [ls, lt] = [1.0 + q.run + q.rest, q.wide * 2 + 0.1];
      const extra = q.lift ? 1.95 : 0;
      let best: { cost: number; on: 'u' | 'v'; dir: 1 | -1; u: number; v: number; side: 1 | -1 } | null = null;
      for (const on of ['u', 'v'] as const) for (const dir of [1, -1] as const) for (const side of q.lift ? ([1, -1] as const) : ([1] as const)) {
        // length and width of the whole core on the axes
        const [du, dv] = on === 'u' ? [ls, lt + extra] : [lt + extra, ls];
        for (let u = b.u0 + 0.2; u + du < b.u1 - 0.1; u += step) for (let v = b.v0 + 0.2; v + dv < b.v1 - 0.1; v += step) {
          const box = { u0: u, u1: u + du, v0: v, v1: v + dv };
          // free space of 1.3 m in front of the stairs
          const front = on === 'u' ? { u0: dir > 0 ? u - 1.3 : u + du, u1: dir > 0 ? u : u + du + 1.3, v0: v, v1: v + dv } : { u0: u, u1: u + du, v0: dir > 0 ? v - 1.3 : v + dv, v1: dir > 0 ? v : v + dv + 1.3 };
          const c = { u: u + du / 2, v: v + dv / 2 };
          // small houses have their stairs at a side wall, other buildings in the middle
          const wall = Math.min(v - b.v0, b.v1 - v - dv);
          const cost = home ? wall * 1.2 + Math.abs(c.u - mid.u) * 0.5 : Math.abs(c.u - mid.u) * 0.6 + Math.abs(c.v - mid.v) + (on === 'v' ? 1 : 0);
          if (best && cost >= best.cost) continue;
          const wayIn = { u0: d.u - 1.2, u1: d.u + 1.2, v0: d.v - 1.2, v1: d.v + 1.2 };
          if (over(box, wayIn) || (this.ramp && over(grow(box, 0.4), this.ramp)) || !this.fits(box, 0.05) || !this.fits(front, 0)) continue;
          if (near && !near[this.cellAt((front.u0 + front.u1) / 2, (front.v0 + front.v1) / 2)]) continue; // in a wing that one cannot walk to
          // people must still get past, on one side at least
          if (!this.fits({ ...box, v0: v - 1, v1: v }, 0) && !this.fits({ ...box, v0: v + dv, v1: v + dv + 1 }, 0) && !this.fits({ ...box, u0: u - 1, u1: u }, 0) && !this.fits({ ...box, u0: u + du, u1: u + du + 1 }, 0)) continue;
          best = { cost, on, dir, u, v, side };
        }
      }
      if (!best) continue;
      const f = best as { cost: number; on: 'u' | 'v'; dir: 1 | -1; u: number; v: number; side: 1 | -1 };
      const shift = q.lift && f.side < 0 ? extra : 0;
      const [u, v] = f.on === 'u' ? [f.u, f.v + shift] : [f.u + shift, f.v];
      this.stairs = { on: f.on, dir: f.dir, run: q.run, wide: q.wide, rest: q.rest, u0: u, u1: u + (f.on === 'u' ? ls : lt), v0: v, v1: v + (f.on === 'u' ? lt : ls) };
      if (q.lift) {
        const t = f.side > 0 ? lt + 0.12 : -extra;
        const w = 1.8;
        const box = f.on === 'u' ? { u0: f.dir > 0 ? u : u + ls - w, u1: f.dir > 0 ? u + w : u + ls, v0: v + t, v1: v + t + w } : { u0: u + t, u1: u + t + w, v0: f.dir > 0 ? v : v + ls - w, v1: f.dir > 0 ? v + w : v + ls };
        this.lifts.push({ ...box, fu: f.on === 'u' ? (f.dir > 0 ? box.u0 - 0.8 : box.u1 + 0.8) : (box.u0 + box.u1) / 2, fv: f.on === 'u' ? (box.v0 + box.v1) / 2 : f.dir > 0 ? box.v0 - 0.8 : box.v1 + 0.8, du: f.on === 'u' ? -f.dir : 0, dv: f.on === 'u' ? 0 : -f.dir });
      }
      return;
    }
  }
  /** Where on the stairs a place is: s from 0 at the way in, t from 0 at the flight that goes up. */
  onStairs(u: number, v: number): [number, number] | null {
    const q = this.stairs;
    if (!q || u < q.u0 || u > q.u1 || v < q.v0 || v > q.v1) return null;
    const s = q.on === 'u' ? (q.dir > 0 ? u - q.u0 : q.u1 - u) : q.dir > 0 ? v - q.v0 : q.v1 - v;
    return [s, q.on === 'u' ? v - q.v0 : u - q.u0];
  }
  /** The other way round: from s and t to u and v. */
  stairAt(s: number, t: number): [number, number] {
    const q = this.stairs!;
    return q.on === 'u' ? [q.dir > 0 ? q.u0 + s : q.u1 - s, q.v0 + t] : [q.u0 + t, q.dir > 0 ? q.v0 + s : q.v1 - s];
  }
  /** The hole that the stairs need in the floor of every storey but the lowest. */
  well(): Box | null {
    const q = this.stairs;
    if (!q) return null;
    const [a, b] = [this.stairAt(1, 0), this.stairAt(1 + q.run + q.rest, q.wide * 2 + 0.1)];
    return { u0: Math.min(a[0], b[0]), u1: Math.max(a[0], b[0]), v0: Math.min(a[1], b[1]), v1: Math.max(a[1], b[1]) };
  }
  /** Stairs, lifts and cores with the free space that people need in front of them. */
  private zones(): Box[] {
    const W = 1.35;
    const out: Box[] = [];
    if (this.stairs) {
      const q = this.stairs;
      out.push(q.on === 'u' ? { ...grow(q, 0), u0: q.u0 - (q.dir > 0 ? W : 0), u1: q.u1 + (q.dir > 0 ? 0 : W) } : { ...grow(q, 0), v0: q.v0 - (q.dir > 0 ? W : 0), v1: q.v1 + (q.dir > 0 ? 0 : W) });
    } else out.push(...this.cores);
    for (const l of this.lifts) if (this.stairs || this.lonely) out.push({ u0: l.u0 - (l.du < 0 ? W : 0), u1: l.u1 + (l.du > 0 ? W : 0), v0: l.v0 - (l.dv < 0 ? W : 0), v1: l.v1 + (l.dv > 0 ? W : 0) });
    return out;
  }
  /** Height of the highest floor or stair not above `most`. */
  floorAt(u: number, v: number, most: number): number | null {
    let best: number | null = null;
    const put = (y: number) => {
      if (y <= most && (best === null || y > best)) best = y;
    };
    const q = this.stairs;
    const on = this.onStairs(u, v);
    const n = this.count;
    if (q && on && on[0] > 1) {
      put(this.floorY[0]!);
      const [s, t] = on;
      const share = Math.min(1, (s - 1) / q.run);
      for (let k = 0; k + 1 < n; k++) {
        const [a, b] = [this.floorY[k]!, this.floorY[k + 1]!];
        const half = (a + b) / 2;
        if (s > 1 + q.run) put(half);
        else if (t < q.wide + 0.05) put(a + (half - a) * share);
        else put(b - (b - half) * share);
      }
      return best;
    }
    for (const y of this.floorY) put(y);
    const r = this.ramp;
    if (r && u > r.u0 && u < r.u1 && v > r.v0 && v < r.v1) {
      const d = this.door!;
      const away = (u - d.u) * r.du + (v - d.v) * r.dv;
      const y = this.floorY[d.storey]!;
      put(y + r.high * Math.max(0, Math.min(1, 1 - (away - 0.5) / (r.high / 0.6))));
    }
    return best;
  }
  /** The storey on which something at this height stands. */
  storeyAt(y: number): number {
    let k = 0;
    while (k + 1 < this.count && this.floorY[k + 1]! <= y + 0.7) k++;
    return k;
  }

  // ---- rooms
  storey(k: number): Storey {
    const { style, seed } = this.facts;
    const b = this.bounds;
    const [L, D] = [b.u1 - b.u0, b.v1 - b.v0];
    const lines: Inner[] = [];
    const rooms: RoomBox[] = [];
    const R = (n: number) => luck(seed, k, n);
    const wall = (on: 'u' | 'v', at: number, a: number, b_: number, doors: number[] = [], w = 0.95, open = false, glass = false) => lines.push({ on, at, a, b: b_, doors: doors.map((d) => ({ at: d, w, open })), glass });
    const room = (kind: RoomKind, u0: number, u1: number, v0: number, v1: number, from = 0) => rooms.push({ kind, u0, u1, v0, v1, from, seed: Math.floor(R(rooms.length + 40) * 1e6) });
    const parts = this.stairs ? [this.stairs, ...this.lifts] : this.cores.slice(0, 1);
    const core = parts.length ? { u0: Math.min(...parts.map((q) => q.u0)), u1: Math.max(...parts.map((q) => q.u1)), v0: Math.min(...parts.map((q) => q.v0)), v1: Math.max(...parts.map((q) => q.v1)) } : null;
    const front = this.door && this.door.storey === k;
    if (style <= 2 || style === 11) {
      if (style === 11 && front) this.lobby(room, L, D);
      else if (style === 2 && front && this.count > 3) this.lobby(room, L, D);
      else this.along(k, style === 11 ? 'guest' : 'flat', wall, room, core);
    } else if (style === 3 || style === 4 || (style === 15 && this.area > 40)) this.house(k, wall, room);
    else if (style === 8 && !(front && L * D > 900 && this.count > 1)) this.along(k, 'class', wall, room, core);
    else if (style === 6) this.mall(k, wall, room, core);
    else if (style === 5 || style === 10) {
      if (front && (style === 5 || this.area > 250)) this.lobby(room, L, D);
      else if (L > 14 && D > 8) {
        // open plan, with a row of meeting rooms at one end
        const end = Math.min(4.2, L * 0.25);
        const at = R(1) < 0.5 ? b.u0 + end : b.u1 - end;
        const n = Math.max(1, Math.round(D / 4.5));
        const mids = Array.from({ length: n }, (_, i) => b.v0 + ((i + 0.5) * D) / n);
        wall('u', at, b.v0, b.v1, mids, 0.95, false, true);
        const [e0, e1] = at - b.u0 < b.u1 - at ? [b.u0, at] : [at, b.u1];
        for (let i = 0; i < n; i++) {
          if (i) wall('v', b.v0 + (i * D) / n, e0, e1);
          room('meeting', e0, e1, b.v0 + (i * D) / n, b.v0 + ((i + 1) * D) / n);
        }
        room('desks', e0 === b.u0 ? at : b.u0, e0 === b.u0 ? b.u1 : at, b.v0, b.v1);
      } else room(style === 5 ? 'desks' : front ? 'counter' : 'desks', b.u0, b.u1, b.v0, b.v1);
    } else if (style === 7) {
      if (L > 18 && D > 10) {
        const at = b.u0 + 5;
        const v = b.v0 + Math.min(D * 0.5, 7);
        wall('u', at, b.v0, v, [(b.v0 + v) / 2]);
        wall('v', v, b.u0, at);
        room('desks', b.u0, at, b.v0, v);
        room(k ? 'work' : R(3) < 0.6 ? 'stock' : 'work', at, b.u1, b.v0, b.v1);
        room('plain', b.u0, at, v, b.v1);
      } else room('stock', b.u0, b.u1, b.v0, b.v1);
    } else if (style === 9) room('pews', b.u0, b.u1, b.v0, b.v1, this.door && this.door.u > (b.u0 + b.u1) / 2 ? 1 : -1);
    else if (style === 12) room('parking', b.u0, b.u1, b.v0, b.v1);
    else if (style === 14) room('lobby', b.u0, b.u1, b.v0, b.v1);
    else if (style === 8) this.lobby(room, L, D);
    else room(this.area > 14 ? 'counter' : 'stock', b.u0, b.u1, b.v0, b.v1);
    const done = this.join(k, lines, rooms);
    if (done.reach > 0.72 || (style > 2 && style !== 8 && style !== 11)) return done;
    // a crooked outline, where one corridor does not reach everything: rooms in rows and columns, each with a door to the next
    lines.length = rooms.length = 0;
    const [nu, nv] = [Math.max(1, Math.round(L / 6.5)), Math.max(1, Math.round(D / 5.5))];
    for (let i = 1; i < nu; i++) lines.push({ on: 'u', at: b.u0 + (i * L) / nu, a: b.v0, b: b.v1, doors: [], glass: false, mid: true });
    for (let j = 1; j < nv; j++) for (let i = 0; i < nu; i++) lines.push({ on: 'v', at: b.v0 + (j * D) / nv, a: b.u0 + (i * L) / nu, b: b.u0 + ((i + 1) * L) / nu, doors: [], glass: false, mid: true });
    const kinds: RoomKind[] = style === 8 ? ['class', 'desks'] : style === 11 ? ['guest'] : ['living', 'bed', 'kitchen', 'bed', 'dining'];
    for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) room(kinds[(i * 2 + j) % kinds.length]!, b.u0 + (i * L) / nu, b.u0 + ((i + 1) * L) / nu, b.v0 + (j * D) / nv, b.v0 + ((j + 1) * D) / nv);
    const other = this.join(k, lines, rooms);
    return other.reach > done.reach ? other : done;
  }

  private lobby(room: (k: RoomKind, u0: number, u1: number, v0: number, v1: number, from?: number) => void, _L: number, _D: number): void {
    const b = this.bounds;
    room('lobby', b.u0, b.u1, b.v0, b.v1);
  }

  /** Rooms on both sides of a corridor, or on one side of a gallery when the building is narrow. */
  private along(k: number, what: 'flat' | 'guest' | 'class', wall: (on: 'u' | 'v', at: number, a: number, b: number, doors?: number[], w?: number, open?: boolean, glass?: boolean) => void, room: (k: RoomKind, u0: number, u1: number, v0: number, v1: number, from?: number) => void, core: Box | null): void {
    const b = this.bounds;
    const wide = what === 'class' ? 2 : 1.5;
    const c = core ?? { u0: 0, u1: 0, v0: (b.v0 + b.v1) / 2 - 0.1, v1: (b.v0 + b.v1) / 2 - 0.1 };
    // the corridor runs beside the core, on the side with more room
    const up = b.v1 - c.v1 >= c.v0 - b.v0;
    let [lo, hi] = up ? [c.v1 + 0.05, c.v1 + 0.05 + wide] : [c.v0 - 0.05 - wide, c.v0 - 0.05];
    const least = what === 'guest' ? 4.5 : 5;
    const over_ = up ? b.v1 - hi : lo - b.v0;
    const gallery = over_ < least;
    if (gallery) [lo, hi] = up ? [b.v1 - wide, b.v1] : [b.v0, b.v0 + wide];
    const size = what === 'flat' ? (this.facts.style === 2 ? 10.5 : 9) : what === 'guest' ? 3.9 : 8.5;
    const blocks = this.zones();
    if (this.door?.storey === k) blocks.push({ u0: this.door.u - 1.6, u1: this.door.u + 1.6, v0: this.door.v - 0.5, v1: this.door.v + 0.5 }); // the way in stays free
    for (const side of [-1, 1]) {
      const [v0, v1] = side < 0 ? [b.v0, lo] : [hi, b.v1];
      if (v1 - v0 < 2.2) continue;
      // the parts of this side that are not taken by lifts and stairs
      let free: [number, number][] = [[b.u0, b.u1]];
      for (const q of blocks) {
        if (q.v1 < v0 + 0.1 || q.v0 > v1 - 0.1) continue;
        free = free.flatMap(([p, r]) => ([[p, Math.min(r, q.u0 - 0.1)], [Math.max(p, q.u1 + 0.1), r]] as [number, number][]).filter(([x, y]) => y - x > 2.2));
      }
      const cv = side < 0 ? v1 : v0; // the wall to the corridor
      for (const [a, e] of free) {
        const n = Math.max(1, Math.round((e - a) / size));
        const w = (e - a) / n;
        const ends = [a, ...Array.from({ length: n - 1 }, (_, i) => a + (i + 1) * w), e];
        ends.forEach((u, i) => {
          if ((i === 0 && u < b.u0 + 0.05) || (i === n && u > b.u1 - 0.05)) return;
          wall('u', u, v0, v1);
        });
        for (let i = 0; i < n; i++) {
          const [u0, u1] = [ends[i]!, ends[i + 1]!];
          const flip = i % 2 === 1;
          const at = (s: number) => (flip ? u1 - s * (u1 - u0) : u0 + s * (u1 - u0));
          const span = (s: number, t: number): [number, number] => [Math.min(at(s), at(t)), Math.max(at(s), at(t))];
          if (what === 'class') {
            wall('v', cv, u0, u1, [at(0.12), at(0.88)]);
            room(luck(this.facts.seed, k, i, 5) < 0.75 ? 'class' : 'desks', u0, u1, v0, v1, -side);
          } else if (what === 'guest') {
            wall('v', cv, u0, u1, [at(0.72)]);
            const bath = cv + side * 2.1;
            if (Math.abs(v1 - v0) > 5) {
              wall('v', bath, ...span(0, 0.5));
              wall('u', at(0.5), Math.min(cv, bath), Math.max(cv, bath), [(cv + bath) / 2], 0.75);
              room('bath', ...span(0, 0.5), Math.min(cv, bath), Math.max(cv, bath));
              room('guest', u0, u1, side < 0 ? v0 : bath, side < 0 ? bath : v1, -side);
            } else room('guest', u0, u1, v0, v1, -side);
          } else {
            wall('v', cv, u0, u1, [at(0.3)]);
            const deep = v1 - v0;
            if (deep > 6.4) {
              const m = cv + side * deep * 0.48;
              const back: [number, number] = side < 0 ? [v0, m] : [m, v1];
              const head: [number, number] = side < 0 ? [m, v1] : [v0, m];
              wall('v', m, u0, u1, [at(0.2), at(0.5), at(0.84)], 0.85);
              wall('u', at(0.66), ...head, [m - side * deep * 0.24], 1.1, true);
              wall('u', at(0.4), ...back);
              wall('u', at(0.62), ...back);
              room('living', ...span(0, 0.66), ...head, -side);
              room('kitchen', ...span(0.66, 1), ...head, -side);
              room('bed', ...span(0, 0.4), ...back, -side);
              room('bath', ...span(0.4, 0.62), ...back, -side);
              room('bed', ...span(0.62, 1), ...back, -side);
            } else {
              wall('u', at(0.55), v0, v1, [(v0 + v1) / 2 + side * Math.min(0.8, deep * 0.15)], 0.85);
              wall('u', at(0.8), v0, v1, [(v0 + v1) / 2 + side * Math.min(0.8, deep * 0.15)], 0.75);
              room('living', ...span(0, 0.55), v0, v1, -side);
              room('bed', ...span(0.55, 0.8), v0, v1, -side);
              room('bath', ...span(0.8, 1), v0, v1, -side);
            }
          }
        }
      }
    }
    room('hall', b.u0, b.u1, lo, hi);
  }

  /** A house or shophouse: a few rooms one behind the other. */
  private house(k: number, wall: (on: 'u' | 'v', at: number, a: number, b: number, doors?: number[], w?: number, open?: boolean) => void, room: (k: RoomKind, u0: number, u1: number, v0: number, v1: number, from?: number) => void): void {
    const b = this.bounds;
    const [L, D] = [b.u1 - b.u0, b.v1 - b.v0];
    const { style, seed } = this.facts;
    const n = L < 6 ? 1 : L < 10.5 ? 2 : L < 17 ? 3 : Math.min(6, Math.round(L / 4.6));
    const flip = this.door ? this.door.u > (b.u0 + b.u1) / 2 : false; // the first room is the one with the front door
    const ground = this.door?.storey === k;
    const kinds: RoomKind[] = style === 4 && ground ? ['shop', 'dining', 'kitchen', 'stock', 'bed', 'bed'] : ground ? ['living', 'dining', 'kitchen', 'bed', 'bed', 'bed'] : style === 4 && luck(seed, k) < 0.4 ? ['desks', 'meeting', 'desks', 'plain', 'plain', 'plain'] : ['bed', 'living', 'bed', 'bed', 'bed', 'bed'];
    // cuts between the rooms keep clear of the stairs
    const q = this.stairs;
    const cuts = Array.from({ length: n - 1 }, (_, i) => b.u0 + ((i + 1) * L) / n).map((u) => {
      for (const s of q ? this.zones() : []) if (u > s.u0 - 0.15 && u < s.u1 + 0.15) return u - s.u0 < s.u1 - u ? s.u0 - 0.15 : s.u1 + 0.15;
      return u;
    }).filter((u, i, all) => u > b.u0 + 1.6 && u < b.u1 - 1.6 && (!i || u - all[i - 1]! > 1.2));
    const ends = [b.u0, ...cuts, b.u1];
    const zones = q ? this.zones() : [];
    const doorAt = (u: number): number => {
      const all = [0.5, 0.25, 0.75, 0.12, 0.88].map((s) => b.v0 + D * s).filter((v) => !zones.some((z) => u > z.u0 - 1 && u < z.u1 + 1 && v > z.v0 - 0.65 && v < z.v1 + 0.65) && this.has(u - 0.5, v) && this.has(u + 0.5, v));
      return all.length ? all[Math.floor(luck(seed, k, Math.round(u * 10)) * Math.min(3, all.length))]! : b.v0 + D / 2;
    };
    for (const u of cuts) wall('u', u, b.v0, b.v1, [doorAt(u)], ground ? 1.2 : 0.9, ground && style === 3);
    for (let i = 0; i + 1 < ends.length; i++) {
      const [u0, u1] = [ends[i]!, ends[i + 1]!];
      const kind = kinds[flip ? ends.length - 2 - i : i] ?? 'plain';
      const first = kind === kinds[0] && ground;
      if (D > 7.4 && !first && u1 - u0 > 2.4) {
        // wide houses: a bathroom or a second room beside it
        const v = b.v0 + D * (luck(seed, k, i, 2) < 0.5 ? 0.36 : 0.64);
        const small = v - b.v0 < b.v1 - v;
        wall('v', v, u0, u1, [(u0 + u1) / 2], 0.85);
        room(D < 11 ? 'bath' : 'bed', u0, u1, small ? b.v0 : v, small ? v : b.v1);
        room(kind, u0, u1, small ? v : b.v0, small ? b.v1 : v);
      } else room(kind, u0, u1, b.v0, b.v1, flip ? 1 : -1);
    }
  }

  /** Shops along the walls with wide openings, and an aisle between them. */
  private mall(k: number, wall: (on: 'u' | 'v', at: number, a: number, b: number, doors?: number[], w?: number, open?: boolean, glass?: boolean) => void, room: (k: RoomKind, u0: number, u1: number, v0: number, v1: number, from?: number) => void, core: Box | null): void {
    const b = this.bounds;
    const D = b.v1 - b.v0;
    const deep = D > 26 ? 9 : D > 15 ? (D - 6) / 2 : 0;
    if (!deep) return room('shop', b.u0, b.u1, b.v0, b.v1);
    const d = this.door?.storey === k ? this.door : null;
    const blocks: Box[] = [...(core ? [core] : []), ...this.zones()];
    for (const side of [-1, 1]) {
      const [v0, v1] = side < 0 ? [b.v0, b.v0 + deep] : [b.v1 - deep, b.v1];
      const cv = side < 0 ? v1 : v0;
      const n = Math.max(1, Math.round((b.u1 - b.u0) / 9));
      const w = (b.u1 - b.u0) / n;
      for (let i = 0; i < n; i++) {
        const [u0, u1] = [b.u0 + i * w, b.u0 + (i + 1) * w];
        const box = { u0, u1, v0, v1 };
        if ((d && over(box, { u0: d.u - 1.4, u1: d.u + 1.4, v0: d.v - 1.4, v1: d.v + 1.4 })) || blocks.some((q) => over(box, grow(q, 0.5)))) {
          if (i) wall('u', u0, v0, v1);
          if (i + 1 < n) wall('u', u1, v0, v1);
          continue;
        }
        if (i) wall('u', u0, v0, v1);
        wall('v', cv, u0, u1, [(u0 + u1) / 2], Math.min(3.2, w * 0.45), true, true);
        room('shop', u0, u1, v0, v1, -side);
      }
    }
    room('aisle', b.u0, b.u1, b.v0 + deep, b.v1 - deep);
  }

  /** Cut the walls to the outline, keep them out of the stairs and lifts, and add doors until every room can be reached. */
  private join(k: number, lines: Inner[], rooms: RoomBox[]): Storey {
    const solid: Box[] = [...(this.stairs ? [this.stairs] : []), ...(this.stairs ? this.lifts : this.cores)];
    const walls: Inner[] = [];
    const seen = new Set<string>();
    for (const w of lines) {
      for (let [a, b] of this.clip(w.on, w.at, w.a, w.b)) {
        // take out what lies in the core
        let parts: [number, number][] = [[a, b]];
        for (const q of solid) {
          const [lo, hi, p, r] = w.on === 'u' ? [q.u0, q.u1, q.v0, q.v1] : [q.v0, q.v1, q.u0, q.u1];
          if (w.at < lo + 0.02 || w.at > hi - 0.02) continue;
          parts = parts.flatMap(([x, y]) => ([[x, Math.min(y, p)], [Math.max(x, r), y]] as [number, number][]).filter(([s, t]) => t - s > 0.05));
        }
        for ([a, b] of parts) {
          const key = `${w.on}${Math.round(w.at * 20)}_${Math.round(a * 20)}`;
          if (b - a < 0.25 || seen.has(key)) continue;
          seen.add(key);
          // a door stays only where it fits
          const doors = w.doors.filter((d) => d.at - 0.3 > a && d.at + 0.3 < b && b - a > 1).map((d) => {
            const wide = Math.min(d.w, b - a - 0.1);
            return { ...d, w: wide, at: Math.max(a + wide / 2 + 0.05, Math.min(b - wide / 2 - 0.05, d.at)) };
          });
          if (w.mid && b - a > 1.05) doors.push({ at: (a + b) / 2, w: 0.95 });
          walls.push({ on: w.on, at: w.at, a, b, doors, glass: w.glass });
        }
      }
    }
    // the front door and the ramp behind it must not be walled up
    if (this.door?.storey === k) {
      const d = this.door;
      const way = this.ramp ?? { u0: d.u - 0.9, u1: d.u + 0.9, v0: d.v - 0.9, v1: d.v + 0.9 };
      for (const w of walls) {
        const [p, q, lo, hi] = w.on === 'u' ? [way.u0, way.u1, way.v0, way.v1] : [way.v0, way.v1, way.u0, way.u1];
        if (w.at < p || w.at > q || w.b < lo || w.a > hi) continue;
        const wide = Math.min(hi - lo + 0.2, w.b - w.a - 0.02);
        w.doors.push({ at: Math.max(w.a + wide / 2, Math.min(w.b - wide / 2, (lo + hi) / 2)), w: wide, open: true });
      }
    }
    return this.mend({ k, walls, rooms, reach: this.reach(k, walls, solid) });
  }

  /** The place where one arrives on a storey. */
  arrive(k: number): { u: number; v: number } | null {
    if (this.door?.storey === k) {
      const s = this.shells[this.door.shell]!;
      const [x, z] = [this.door.x - s.nx * 0.7, this.door.z - s.nz * 0.7];
      return { u: this.toU(x, z), v: this.toV(x, z) };
    }
    if (this.stairs) {
      const [u, v] = this.stairAt(-0.6, this.stairs.wide);
      return { u, v };
    }
    return this.lifts[0] ? { u: this.lifts[0].fu, v: this.lifts[0].fv } : null;
  }

  /** The rooms are joined on a grid that knows nothing of shoulders. In a slanting corner a wall can still shut off the stairs: then it gets a door where a person fits through. */
  private mend(st: Storey): Storey {
    if (!this.stairs) return st;
    const { cell, nu, nv, bounds: b } = this;
    const R = 0.36;
    for (let round = 0; round < 4; round++) {
      const { shut, back, at } = this.walked(st);
      const goal = at(...this.stairAt(-0.6, this.stairs.wide / 2));
      if (!back || goal < 0 || back[goal]! >= 0) break;
      let best: { w: Inner; at: number; long: number } | null = null;
      for (const w of st.walls) {
        const u = w.on === 'u';
        const side = (s: number, d: number): number => {
          const [p, q] = u ? [w.at + d, s] : [s, w.at + d];
          const [i, j] = [Math.floor((p - b.u0) / cell), Math.floor((q - b.v0) / cell)];
          return i < 0 || j < 0 || i >= nu || j >= nv ? -1 : j * nu + i;
        };
        const off = R + cell * 1.1;
        let [since, run] = [0, 0];
        for (let s = w.a; ; s += cell) {
          const [p, q] = [side(s, -off), side(s, off)];
          const cut = s <= w.b && p >= 0 && q >= 0 && !shut[p] && !shut[q] && back[p]! >= 0 !== back[q]! >= 0;
          if (cut) {
            if (!run) since = s;
            run += cell;
          } else {
            if (run >= 0.5 && run > (best?.long ?? 0)) best = { w, at: since + (run - cell) / 2, long: run };
            run = 0;
            if (s > w.b) break;
          }
        }
      }
      if (!best) break;
      best.w.doors.push({ at: best.at, w: 0.95 });
    }
    return st;
  }

  /** Where a person fits on this storey (`shut` is 0), and how one gets there from the way in (`back` is not -1). */
  private walked(st: Storey): { shut: Uint8Array; back: Int32Array | null; at: (u: number, v: number) => number } {
    const { cell, nu, nv, bounds: b } = this;
    const R = 0.36;
    const shut = new Uint8Array(nu * nv);
    const block = (q: Box, by: number) => {
      const [i0, i1, j0, j1] = [Math.max(0, Math.ceil((q.u0 - by - b.u0) / cell - 0.5)), Math.min(nu - 1, Math.floor((q.u1 + by - b.u0) / cell - 0.5)), Math.max(0, Math.ceil((q.v0 - by - b.v0) / cell - 0.5)), Math.min(nv - 1, Math.floor((q.v1 + by - b.v0) / cell - 0.5))];
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) shut[j * nu + i] = 1;
    };
    const near = Math.max(1, Math.round(R / cell));
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) if (!this.inside[j * nu + i]) shut[j * nu + i] = 1;
    // keep away from the outer wall
    const raw = shut.slice();
    if (cell < R * 1.6) for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) if (!raw[j * nu + i]) {
      for (const [di, dj] of [[near, 0], [-near, 0], [0, near], [0, -near]]) {
        const [p, q] = [i + di!, j + dj!];
        if (p < 0 || q < 0 || p >= nu || q >= nv || raw[q * nu + p]) shut[j * nu + i] = 1;
      }
    }
    for (const q of this.stairs ? [this.stairs, ...this.lifts] : this.cores) block(q, R);
    const slack = Math.max(0, cell / 2 - 0.02);
    for (const w of st.walls) {
      let a = w.a - R;
      const piece = (p: number, q: number) => q > p && block(w.on === 'u' ? { u0: w.at, u1: w.at, v0: p, v1: q } : { u0: p, u1: q, v0: w.at, v1: w.at }, Math.max(R, cell / 2));
      for (const d of [...w.doors].sort((p, q) => p.at - q.at)) {
        const half = Math.max(0.05, d.w / 2 - R) + slack + Math.max(R, cell / 2);
        piece(a, d.at - half);
        a = d.at + half;
      }
      piece(a, w.b + R);
    }
    const at = (u: number, v: number): number => {
      const [ci, cj] = [Math.floor((u - b.u0) / cell), Math.floor((v - b.v0) / cell)];
      let [best, far] = [-1, 9];
      const r = Math.max(1, Math.round(0.8 / cell));
      for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) {
        const [i, j] = [ci + di, cj + dj];
        if (i >= 0 && j >= 0 && i < nu && j < nv && !shut[j * nu + i] && Math.hypot(di, dj) < far) [best, far] = [j * nu + i, Math.hypot(di, dj)];
      }
      return best;
    };
    const start = this.arrive(st.k);
    const from = start ? at(start.u, start.v) : -1;
    if (from < 0) return { shut, back: null, at };
    const back = new Int32Array(nu * nv).fill(-1);
    back[from] = from;
    const queue = [from];
    for (let h = 0; h < queue.length; h++) {
      const c = queue[h]!;
      const i = c % nu;
      for (const q of [i + 1 < nu ? c + 1 : -1, i ? c - 1 : -1, c + nu < back.length ? c + nu : -1, c - nu]) if (q >= 0 && !shut[q] && back[q]! < 0) {
        back[q] = c;
        queue.push(q);
      }
    }
    return { shut, back, at };
  }

  /** The ways that people take on a storey, as cells of the grid: from the way in to the stairs, the lifts and through every door. Furniture keeps off them. */
  ways(st: Storey): Uint8Array {
    const { nu, nv } = this;
    const out = new Uint8Array(nu * nv);
    const { back, at } = this.walked(st);
    if (!back) return out;
    const goals: [number, number][] = [];
    if (this.stairs) goals.push(this.stairAt(-0.6, this.stairs.wide / 2), this.stairAt(-0.6, this.stairs.wide * 1.5));
    for (const l of this.lifts) goals.push([l.fu, l.fv]);
    for (const w of st.walls) for (const d of w.doors) for (const s of [-0.7, 0.7]) goals.push(w.on === 'u' ? [w.at + s, d.at] : [d.at, w.at + s]);
    for (const [u, v] of goals) for (let c = at(u, v); c >= 0 && back[c]! >= 0 && !out[c]; c = back[c]!) {
      out[c] = 1;
      if (back[c] === c) break;
    }
    return out;
  }

  /** A way over the free floor from one place to another on the same storey, as places on u and v. */
  way(st: Storey, u0: number, v0: number, u1: number, v1: number): [number, number][] | null {
    const { cell, nu, bounds: b } = this;
    const w = this.ways(st);
    const mid = (i: number): [number, number] => [b.u0 + ((i % nu) + 0.5) * cell, b.v0 + (Math.floor(i / nu) + 0.5) * cell];
    const near = (u: number, v: number): number => {
      let [best, far] = [-1, Infinity];
      for (let i = 0; i < w.length; i++) if (w[i]) {
        const [p, q] = mid(i);
        const d = Math.hypot(p - u, q - v);
        if (d < far) [best, far] = [i, d];
      }
      return best;
    };
    const [from, to] = [near(u0, v0), near(u1, v1)];
    if (from < 0 || to < 0) return null;
    const back = new Int32Array(w.length).fill(-1);
    back[to] = to;
    const queue = [to];
    for (let h = 0; h < queue.length && back[from]! < 0; h++) {
      const c = queue[h]!;
      const i = c % nu;
      for (const q of [i + 1 < nu ? c + 1 : -1, i ? c - 1 : -1, c + nu, c - nu]) if (q >= 0 && q < w.length && w[q] && back[q]! < 0) {
        back[q] = c;
        queue.push(q);
      }
    }
    if (back[from]! < 0) return null;
    const out: [number, number][] = [];
    for (let i = from, n = 0; ; i = back[i]!, n++) {
      if (n % Math.max(1, Math.round(0.7 / cell)) === 0 || i === to) out.push(mid(i));
      if (i === to) return out;
    }
  }

  /** Walk through the storey from where one arrives, and add a door wherever a part of it is shut off. Returns the share of the floor that can be reached. */
  reach(k: number, walls: Inner[], solid: Box[], fix = true): number {
    const { cell, nu, nv, bounds: b } = this;
    const right = new Uint8Array(nu * nv); // a wall between this cell and the next one along u
    const down = new Uint8Array(nu * nv);
    const mark = (w: Inner, on: 0 | 1) => {
      const u = w.on === 'u';
      const line = Math.floor((w.at - (u ? b.u0 : b.v0)) / cell - 0.5);
      if (line < 0 || line >= (u ? nu : nv)) return;
      const n = u ? nv : nu;
      // where a wall meets a slanting outline the grid leaves a crack: go on for a cell or two, unless another wall begins there
      const more = cell * 1.6;
      for (let i = Math.max(0, Math.floor((w.a - more - (u ? b.v0 : b.u0)) / cell - 0.5)); i < n; i++) {
        const s = (u ? b.v0 : b.u0) + (i + 0.5) * cell;
        if (s < w.a - more) continue;
        if (s > w.b + more) break;
        if ((s < w.a - cell / 2 || s > w.b + cell / 2) && walls.some((q) => q !== w && q.on === w.on && Math.abs(q.at - w.at) < cell && s > q.a - cell / 2 && s < q.b + cell / 2)) continue;
        const free = w.doors.some((d) => Math.abs(s - d.at) < d.w / 2 + cell * 0.1);
        (u ? right : down)[u ? i * nu + line : line * nu + i] = on && !free ? 1 : 0;
      }
    };
    for (const w of walls) mark(w, 1);
    const open = this.inside.slice();
    for (const q of solid) for (let j = Math.max(0, Math.floor((q.v0 - b.v0) / cell)); j < nv && b.v0 + (j + 0.5) * cell < q.v1; j++) for (let i = Math.max(0, Math.floor((q.u0 - b.u0) / cell)); i < nu && b.u0 + (i + 0.5) * cell < q.u1; i++) open[j * nu + i] = 0;
    const from = this.arrive(k);
    if (!from) return 0;
    const been = new Uint8Array(nu * nv);
    const queue: number[] = [];
    const add = (i: number) => {
      if (open[i] && !been[i]) {
        been[i] = 1;
        queue.push(i);
      }
    };
    const start = [Math.floor((from.u - b.u0) / cell), Math.floor((from.v - b.v0) / cell)] as const;
    for (let r = 0; r < 6 && !queue.length; r++) for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) {
      const [i, j] = [start[0] + di, start[1] + dj];
      if (i >= 0 && j >= 0 && i < nu && j < nv && !queue.length) add(j * nu + i);
    }
    // on an HDB storey one can arrive by any of the lifts
    if (!this.stairs) for (const l of this.lifts) {
      const [i, j] = [Math.floor((l.fu - b.u0) / cell), Math.floor((l.fv - b.v0) / cell)];
      if (i >= 0 && j >= 0 && i < nu && j < nv) add(j * nu + i);
    }
    const flood = () => {
      while (queue.length) {
        const c = queue.pop()!;
        const i = c % nu;
        if (i + 1 < nu && !right[c]) add(c + 1);
        if (i > 0 && !right[c - 1]) add(c - 1);
        if (c + nu < nu * nv && !down[c]) add(c + nu);
        if (c >= nu && !down[c - nu]) add(c - nu);
      }
    };
    flood();
    for (let round = 0; fix && round < 60; round++) {
      let best: { w: Inner; at: number; long: number; cell: number } | null = null;
      for (const w of walls) {
        const u = w.on === 'u';
        const line = Math.floor((w.at - (u ? b.u0 : b.v0)) / cell - 0.5);
        if (line < 0 || line + 1 >= (u ? nu : nv)) continue;
        let [run, since] = [0, 0];
        const n = u ? nv : nu;
        for (let i = Math.max(0, Math.ceil((w.a - (u ? b.v0 : b.u0)) / cell - 0.5)); i <= n; i++) {
          const s = (u ? b.v0 : b.u0) + (i + 0.5) * cell;
          const [p, q] = u ? [i * nu + line, i * nu + line + 1] : [line * nu + i, (line + 1) * nu + i];
          const cut = i < n && s < w.b && open[p] && open[q] && been[p] !== been[q];
          if (cut) {
            if (!run) since = s;
            run += cell;
          } else {
            if (run > 0.95 && (!best || run > best.long)) best = { w, at: since + (run - cell) / 2, long: run, cell: u ? Math.floor((since + run / 2 - b.v0) / cell) * nu + line : line * nu + Math.floor((since + run / 2 - b.u0) / cell) };
            run = 0;
            if (i < n && s >= w.b) break;
          }
        }
      }
      if (!best) break;
      best.w.doors.push({ at: best.at, w: 0.85 });
      mark(best.w, 1);
      const step = best.w.on === 'u' ? 1 : nu;
      for (const c of [best.cell, best.cell + step]) if (been[c]) queue.push(c);
      // look again from everything next to the new door
      for (let c = 0; c < been.length; c++) if (been[c]) queue.push(c);
      flood();
    }
    let [all, got] = [0, 0];
    for (let i = 0; i < open.length; i++) {
      all += open[i]!;
      got += been[i]!;
    }
    return all ? got / all : 1;
  }
}

export const over = (p: Box, q: Box): boolean => p.u0 < q.u1 - EPS && p.u1 > q.u0 + EPS && p.v0 < q.v1 - EPS && p.v1 > q.v0 + EPS;
export const grow = (p: Box, by: number): Box => ({ u0: p.u0 - by, u1: p.u1 + by, v0: p.v0 - by, v1: p.v1 + by });
