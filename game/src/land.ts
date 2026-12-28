/** The land of one tile. The map knows its height every 10 m. Here it gets a grid of 2.5 m that fits itself to the roads, the railway tracks and the floors of the
 *  buildings, so that grass never sticks out of a road. Footpaths and the edges of roads are not laid on top of it: they are a picture on the land itself. */
import { UNIT, type Tile } from './tilefile';

/** Points on one side of the coarse grid (10 m) and of the fine one (2.5 m). */
export const WIDE = 51;
export const FINE = 201;
const STEP = 2.5;
const PER = 4;
/** What the four colours of the picture mean. */
export const ROAD = 0, FOOT = 1, CYCLE = 2, GRAVEL = 3;
/** How much lower the land lies under a road, so that the road covers it. */
const UNDER = 0.12;
/** The grass beside a kerb ends just below its top. */
const VERGE = 0.05;

const smooth = (k: number): number => {
  const t = Math.max(0, Math.min(1, k));
  return t * t * (3 - 2 * t);
};

/** Fills shapes into a picture, and knows for every pixel exactly how much of it is covered. */
export class Coverage {
  private static room = new Float32Array(0);
  readonly data: Uint8Array;
  private readonly wide: number;
  private used = false;

  constructor(readonly size: number) {
    this.data = new Uint8Array(size * size * 4);
    this.wide = size + 2;
  }

  begin(): void {
    const n = this.wide * this.size;
    if (Coverage.room.length < n) Coverage.room = new Float32Array(n);
    else Coverage.room.fill(0, 0, n);
    this.used = false;
  }

  /** One side of a shape, in metres from the south-west corner. The sides of a shape must follow each other. */
  side(ax: number, an: number, bx: number, bn: number): void {
    const k = this.size / 500;
    let [x0, y0, x1, y1] = [ax * k, an * k, bx * k, bn * k];
    if (y0 === y1) return;
    let way = 1;
    if (y0 > y1) [x0, y0, x1, y1, way] = [x1, y1, x0, y0, -1];
    if (y1 <= 0 || y0 >= this.size) return;
    this.used = true;
    const a = Coverage.room;
    const slope = (x1 - x0) / (y1 - y0);
    let x = x0;
    if (y0 < 0) x -= y0 * slope;
    const last = Math.min(this.size, Math.ceil(y1));
    const cut = (v: number) => (v < 0 ? 0 : v > this.size ? this.size : v);
    for (let row = Math.max(0, Math.floor(y0)); row < last; row++) {
      const high = Math.min(row + 1, y1) - Math.max(row, y0);
      const next = x + slope * high;
      const d = high * way;
      const [p, q] = [cut(Math.min(x, next)), cut(Math.max(x, next))];
      const [i, j] = [Math.floor(p), Math.ceil(q)];
      const at = row * this.wide + i;
      if (j <= i + 1) {
        const mid = (p + q) / 2 - i;
        a[at] += d - d * mid;
        a[at + 1] += d * mid;
      } else {
        const s = 1 / (q - p);
        const f = p - i;
        const first = 0.5 * s * (1 - f) * (1 - f);
        const g = q - j + 1;
        const end = 0.5 * s * g * g;
        a[at] += d * first;
        if (j === i + 2) a[at + 1] += d * (1 - first - end);
        else {
          const second = s * (1.5 - f);
          a[at + 1] += d * (second - first);
          for (let c = 2; c < j - i - 1; c++) a[at + c] += d * s;
          a[at + j - i - 1] += d * (1 - (second + (j - i - 3) * s) - end);
        }
        a[at + j - i] += d * end;
      }
      x = next;
    }
  }

  /** Write what was filled since `begin` into one of the four colours. */
  end(channel: number): void {
    if (!this.used) return;
    const a = Coverage.room;
    for (let row = 0, to = channel; row < this.size; row++) {
      let sum = 0;
      const from = row * this.wide;
      for (let c = 0; c < this.size; c++, to += 4) {
        sum += a[from + c]!;
        const v = sum < 0 ? -sum : sum;
        if (v > 0.002) this.data[to] = v > 1 ? 255 : v * 255;
      }
    }
  }
}

export class Land {
  /** Height of the land as the map has it, every 10 m, and as it is drawn, every 2.5 m. */
  readonly was = new Float32Array(WIDE * WIDE);
  readonly z = new Float32Array(FINE * FINE);
  readonly paint: Coverage;
  /** How near a building is, 0 to 1: it is a little darker there. */
  readonly shade = new Float32Array(FINE * FINE);
  /** Where the apron and the runways of an airport lie, every 5 m. */
  field: Uint8Array | null = null;
  readonly known: boolean;
  private readonly none: ArrayLike<number>;
  /** How far the land must move at a point, how much lower it lies just there, and what asks for it: 0 nothing, 1 a floor, 2 a road. */
  private readonly move = new Float32Array(FINE * FINE);
  private readonly dip = new Float32Array(FINE * FINE);
  private readonly by = new Uint8Array(FINE * FINE);

  constructor(tile: Tile, readonly full: boolean) {
    const g = tile.get('ground');
    this.known = g.length > 0;
    this.none = tile.get('noCell');
    for (let i = 0; i < g.length; i++) this.was[i] = g[i]! * UNIT;
    for (let i = 0; i < FINE; i++) for (let j = 0; j < FINE; j++) this.z[i * FINE + j] = this.before(j * STEP, i * STEP);
    this.paint = new Coverage(full ? 1024 : 512);
  }

  /** Is the square of 10 m around this place whole, without a hole for water or a cutting? */
  solid(x: number, n: number): boolean {
    const [i, j] = [Math.floor(n / 10), Math.floor(x / 10)];
    if (!this.known || i < 0 || j < 0 || i > 49 || j > 49) return false;
    const c = i * 50 + j;
    return !this.none.length || !(this.none[c >> 3]! & (128 >> (c & 7)));
  }

  /** Height on the coarse grid, with the same two triangles in every square as the picture. x goes east and n north, in metres. */
  before(x: number, n: number): number {
    return look(this.was, WIDE, x / 10, n / 10);
  }

  at(x: number, n: number): number {
    return look(this.z, FINE, x / STEP, n / STEP);
  }

  /** How far the land was moved here. What stands on it moves along. */
  lift(x: number, n: number): number {
    return this.at(x, n) - this.before(x, n);
  }

  private ask(k: number, x: number, n: number, y: number, dip: number, by: number, gentle: number): void {
    if (by < this.by[k]!) return;
    let d = y - this.before(x, n);
    // a road high above the land stands on a wall, and one far below it lies in a cutting: there the land stays
    const far = Math.abs(d);
    d *= 1 - smooth((far - gentle) / 0.8);
    if (by === this.by[k] && by === 2 && d > this.move[k]!) return;
    this.move[k] = d;
    this.dip[k] = dip;
    this.by[k] = by;
  }

  /** Something flat lies here, a triangle with x, height and n at each corner: the land fits itself to it. */
  fit(ax: number, ay: number, an: number, bx: number, by: number, bn: number, cx: number, cy: number, cn: number, dip = UNDER, who = 2, gentle = 1): void {
    const d = (bn - cn) * (ax - cx) + (cx - bx) * (an - cn);
    if (Math.abs(d) < 1e-6) return;
    const lo = (a: number, b: number, c: number) => Math.max(0, Math.ceil(Math.min(a, b, c) / STEP - 0.03));
    const hi = (a: number, b: number, c: number) => Math.min(FINE - 1, Math.floor(Math.max(a, b, c) / STEP + 0.03));
    const [j0, j1, i0, i1] = [lo(ax, bx, cx), hi(ax, bx, cx), lo(an, bn, cn), hi(an, bn, cn)];
    // a little slack, so that nothing is missed on the line between two tiles
    const slack = 0.06 * Math.max(Math.hypot(bx - ax, bn - an), Math.hypot(cx - bx, cn - bn), Math.hypot(ax - cx, an - cn)) / Math.abs(d);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
      const [x, n] = [j * STEP, i * STEP];
      const u = ((bn - cn) * (x - cx) + (cx - bx) * (n - cn)) / d;
      const v = ((cn - an) * (x - cx) + (ax - cx) * (n - cn)) / d;
      if (u < -slack || v < -slack || u + v > 1 + slack) continue;
      this.ask(i * FINE + j, x, n, u * ay + v * by + (1 - u - v) * cy, dip, who, gentle);
    }
  }

  /** The floor of a building: everything inside its outline (x, n, x, n, ...) lies at one height. */
  floor(ring: ArrayLike<number>, y: number, gentle: number): void {
    const n = ring.length / 2;
    let [x0, x1, n0, n1] = [1e9, -1e9, 1e9, -1e9];
    for (let i = 0; i < n; i++) {
      [x0, x1] = [Math.min(x0, ring[i * 2]!), Math.max(x1, ring[i * 2]!)];
      [n0, n1] = [Math.min(n0, ring[i * 2 + 1]!), Math.max(n1, ring[i * 2 + 1]!)];
    }
    const cross: number[] = [];
    // the edge of a tile stays as it is, because the tile beside it knows nothing of this building
    for (let i = Math.max(1, Math.ceil(n0 / STEP)); i <= Math.min(FINE - 2, Math.floor(n1 / STEP)); i++) {
      const at = i * STEP;
      cross.length = 0;
      for (let k = 0, l = n - 1; k < n; l = k++) {
        const [a, b] = [ring[l * 2 + 1]!, ring[k * 2 + 1]!];
        if (a > at !== b > at) cross.push(ring[l * 2]! + ((ring[k * 2]! - ring[l * 2]!) * (at - a)) / (b - a));
      }
      cross.sort((a, b) => a - b);
      for (let c = 0; c + 1 < cross.length; c += 2)
        for (let j = Math.max(1, Math.ceil(cross[c]! / STEP)); j <= Math.min(FINE - 2, Math.floor(cross[c + 1]! / STEP)); j++) {
          this.shade[i * FINE + j] = 1;
          this.ask(i * FINE + j, j * STEP, at, y, 0.03, 1, gentle);
        }
    }
  }

  /** Move the land. Beside a road it goes back to its own height, the further the road is from it, the slower. */
  settle(): void {
    const [N, z, by] = [FINE, this.z, this.by];
    const near = new Int32Array(N * N).fill(-1);
    let any = false;
    for (let k = 0; k < N * N; k++) if (by[k]) [near[k], any] = [k, true];
    if (!any) return this.soften();
    const away = (k: number, s: number): number => {
      const [a, b] = [((k / N) | 0) - ((s / N) | 0), (k % N) - (s % N)];
      return a * a + b * b;
    };
    const spread = (list: (k: number, i: number, j: number) => void) => {
      for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) list(i * N + j, i, j);
    };
    const take = (k: number, from: number): void => {
      const s = near[from]!;
      if (s >= 0 && !by[k] && (near[k]! < 0 || away(k, s) < away(k, near[k]!))) near[k] = s;
    };
    // the four sides first, and only from what lies on them: the tile next door does the same and gets the same line
    const rim = (i: number, j: number) => i === 0 || j === 0 || i === N - 1 || j === N - 1;
    for (const at of [(q: number) => q, (q: number) => (N - 1) * N + q, (q: number) => q * N, (q: number) => q * N + N - 1]) {
      for (let q = 2; q < N - 1; q++) take(at(q), at(q - 1));
      for (let q = N - 3; q > 0; q--) take(at(q), at(q + 1));
    }
    const side = near.slice();
    for (let k = 0; k < N * N; k++) if (!by[k]) near[k] = -1;
    spread((k, i, j) => {
      if (j) take(k, k - 1);
      if (i) {
        take(k, k - N);
        if (j) take(k, k - N - 1);
        if (j < N - 1) take(k, k - N + 1);
      }
    });
    for (let k = N * N - 1; k >= 0; k--) {
      const [i, j] = [(k / N) | 0, k % N];
      if (j < N - 1) take(k, k + 1);
      if (i < N - 1) {
        take(k, k + N);
        if (j) take(k, k + N - 1);
        if (j < N - 1) take(k, k + N + 1);
      }
    }
    const shift = (k: number, s: number): number => {
      if (s < 0) return 0;
      if (by[k]) return this.move[k]! - this.dip[k]!;
      const m = this.move[s]! + (by[s] === 2 ? VERGE : 0);
      return m * (1 - smooth((Math.sqrt(away(k, s)) * STEP - 1.2) / (5 + 8 * Math.min(2.2, Math.abs(m)))));
    };
    const edge = (k: number) => shift(k, side[k]!);
    const add = new Float32Array(N * N);
    spread((k, i, j) => {
      let m = rim(i, j) ? edge(k) : shift(k, near[k]!);
      const d = Math.min(i, j, N - 1 - i, N - 1 - j);
      if (d > 0 && d < 5 && !by[k]) {
        const q = d === i ? j : d === j ? i * N : d === N - 1 - i ? (N - 1) * N + j : i * N + N - 1;
        m += (edge(q) - m) * (1 - smooth(d / 5));
      }
      add[k] = m;
    });
    for (let k = 0; k < N * N; k++) z[k] += add[k]!;
    this.soften();
  }

  /** Places in the strip between a road and a building, where the two are at most `wide` metres apart. */
  between(wide: number): Uint8Array {
    const N = FINE;
    const far = (who: number): Float32Array => {
      const d = new Float32Array(N * N);
      for (let k = 0; k < N * N; k++) d[k] = this.by[k] === who ? 0 : 99;
      for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
        const k = i * N + j;
        d[k] = Math.min(d[k]!, j ? d[k - 1]! + 1 : 99, i ? d[k - N]! + 1 : 99, i && j ? d[k - N - 1]! + 1.41 : 99, i && j < N - 1 ? d[k - N + 1]! + 1.41 : 99);
      }
      for (let i = N - 1; i >= 0; i--) for (let j = N - 1; j >= 0; j--) {
        const k = i * N + j;
        d[k] = Math.min(d[k]!, j < N - 1 ? d[k + 1]! + 1 : 99, i < N - 1 ? d[k + N]! + 1 : 99, i < N - 1 && j < N - 1 ? d[k + N + 1]! + 1.41 : 99, i < N - 1 && j ? d[k + N - 1]! + 1.41 : 99);
      }
      return d;
    };
    const [wall, road] = [far(1), far(2)];
    return Uint8Array.from(wall, (d, k) => (d + road[k]! <= wide / STEP ? 1 : 0));
  }

  /** Spread the shade of the buildings a few metres around them. */
  private soften(): void {
    const [N, s] = [FINE, this.shade];
    for (let round = 0; round < 2; round++) for (const [a, b] of [[1, N], [N, 1]] as const)
      for (let q = 0; q < N; q++) {
        let old = s[q * b]!;
        for (let k = 1; k + 1 < N; k++) {
          const at = q * b + k * a;
          const now = s[at]!;
          s[at] = old * 0.27 + now * 0.46 + s[at + a]! * 0.27;
          old = now;
        }
      }
  }

  /** Squares, triangles and corners. `cell` says whether a square of 10 m needs the fine grid. */
  mesh(patch: ArrayLike<number>, ring: ArrayLike<number>, fillFlat: (flat: number[]) => number[]): { pos: Float32Array; nor: Float32Array; uv: Float32Array; index: Uint16Array | Uint32Array } | null {
    const [N, z] = [FINE, this.z];
    const [pos, nor, uv, index]: [number[], number[], number[], number[]] = [[], [], [], []];
    const known = new Int32Array(N * N).fill(-1);
    const corner = (k: number): number => {
      if (known[k]! >= 0) return known[k]!;
      const [i, j] = [(k / N) | 0, k % N];
      pos.push(j * STEP, z[k]!, -i * STEP);
      uv.push(j / (N - 1), i / (N - 1));
      const [a, b, c, d] = [Math.min(N - 1, j + 1), Math.max(0, j - 1), Math.min(N - 1, i + 1), Math.max(0, i - 1)];
      const [dx, dn] = [(z[i * N + a]! - z[i * N + b]!) / ((a - b) * STEP), (z[c * N + j]! - z[d * N + j]!) / ((c - d) * STEP)];
      const l = Math.hypot(dx, 1, dn);
      nor.push(-dx / l, 1 / l, dn / l);
      return (known[k] = pos.length / 3 - 1);
    };
    const slack = this.full ? 0.03 : 0.16;
    const fine = new Uint8Array(2500);
    for (let r = 0; r < 50; r++) for (let c = 0; c < 50; c++) {
      const a = r * PER * N + c * PER;
      const [p, q, s, t] = [z[a]!, z[a + PER]!, z[a + PER * N + PER]!, z[a + PER * N]!];
      search: for (let i = 0; i <= PER; i++) for (let j = 0; j <= PER; j++) {
        const [u, v] = [j / PER, i / PER];
        const flat = u > v ? p * (1 - u) + q * (u - v) + s * v : p * (1 - v) + t * (v - u) + s * u;
        if (Math.abs(z[a + i * N + j]! - flat) > slack) {
          fine[r * 50 + c] = 1;
          break search;
        }
      }
      if (this.none.length && this.none[(r * 50 + c) >> 3]! & (128 >> ((r * 50 + c) & 7))) continue;
      const step = fine[r * 50 + c] ? 1 : PER;
      for (let i = 0; i < PER; i += step) for (let j = 0; j < PER; j += step) {
        const k = a + i * N + j;
        const [e, f, g, h] = [corner(k), corner(k + step), corner(k + step * N + step), corner(k + step * N)];
        index.push(e, f, g, e, g, h);
      }
    }
    // the pieces around holes
    for (let r = 0, at = 0; r < ring.length; at += ring[r++]!) {
      const flat: number[] = [];
      const first = pos.length / 3;
      const add = (x: number, n: number): void => {
        pos.push(x, this.at(x, n), -n);
        uv.push(x / 500, n / 500);
        nor.push(0, 1, 0);
        flat.push(x, n);
      };
      for (let k = 0; k < ring[r]!; k++) {
        const [a, b] = [(at + k) * 3, (at + ((k + 1) % ring[r]!)) * 3];
        const [x0, n0, x1, n1] = [patch[a]! * UNIT, patch[a + 1]! * UNIT, patch[b]! * UNIT, patch[b + 1]! * UNIT];
        add(x0, n0);
        // where it meets another square, it needs the same corners as that one
        const [level, up] = [Math.abs(n0 - n1) < 0.03 && Math.abs(n0 / 10 - Math.round(n0 / 10)) < 0.003, Math.abs(x0 - x1) < 0.03 && Math.abs(x0 / 10 - Math.round(x0 / 10)) < 0.003];
        if (level || up) {
          const [from, to] = level ? [x0, x1] : [n0, n1];
          const way = to > from ? 1 : -1;
          for (let q = (way > 0 ? Math.floor(from / STEP + 0.05) + 1 : Math.ceil(from / STEP - 0.05) - 1) * STEP; (to - q) * way > 0.1; q += way * STEP) level ? add(q, n0) : add(x0, q);
        }
      }
      for (const k of fillFlat(flat)) index.push(first + k);
    }
    if (!index.length) return null;
    return { pos: new Float32Array(pos), nor: new Float32Array(nor), uv: new Float32Array(uv), index: pos.length / 3 > 65535 ? new Uint32Array(index) : new Uint16Array(index) };
  }
}

function look(h: Float32Array, N: number, x: number, y: number): number {
  const [u, v] = [Math.max(0, Math.min(N - 1.0001, x)), Math.max(0, Math.min(N - 1.0001, y))];
  const [j, i] = [Math.floor(u), Math.floor(v)];
  const [a, b, k] = [u - j, v - i, i * N + j];
  return a > b ? h[k]! * (1 - a) + h[k + 1]! * (a - b) + h[k + N + 1]! * b : h[k]! * (1 - b) + h[k + N]! * (b - a) + h[k + N + 1]! * a;
}
