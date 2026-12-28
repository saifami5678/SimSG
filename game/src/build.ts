/** Turns one tile file into triangles. Everything is measured from the tile's south-west corner: x east, z south (so z is negative), y up. */
import { CORE, deck, POST } from './deck';
import { ASPHALT, BOX_COLOUR, CONCRETE, DECK, dice, HOUSES, KERB, mapped, PAINT, PATH_COLOUR, PATH_HALF, roofTint, shade, STEEL } from './look';
import { CYCLE, FOOT, GRAVEL, Land, ROAD } from './land';
import { fill, Mesher, turnOf } from './mesher';
import { STYLES } from './network';
import { type Tile, UNIT } from './tilefile';

const NOTHING = 0, KERB_SIDE = 1, WALL_DOWN = 2, PARAPET = 3, WALL_UP = 4;
const RAISED = 2, TUNNEL = 3, RAIL_CUT = 4;
export const TILE = 500;
export type MarkStyle = [colour: number, width: number, dash: number, gap: number, lines: number, code: string];

export interface Built {
  /** Roads, kerbs, walls, paths, tracks, boxes. */
  solid: Mesher;
  /** The same, below the ground. */
  under: Mesher;
  houses: Mesher;
  paint: Mesher;
  /** Bars, wire and gates: one flat strip for each, the shader cuts the gaps. */
  rails: Mesher;
  water: Mesher;
  /** First wall corner of every building, to find out which one was tapped. */
  houseStart: number[];
  /** For every building: where the triangles of its walls begin and end. */
  houseWalls: number[];
  land: Land;
}

/** Unpack an outline: metres, z turned round. */
function ring(a: ArrayLike<number>, from: number, n: number, stride: number): Float64Array {
  const out = new Float64Array(n * 3);
  for (let i = 0; i < n; i++) {
    out[i * 3] = a[(from + i) * stride]! * UNIT;
    out[i * 3 + 1] = stride > 2 ? a[(from + i) * stride + 2]! * UNIT : 0;
    out[i * 3 + 2] = -a[(from + i) * stride + 1]! * UNIT;
  }
  return out;
}

/** Fill outlines (first one outside, the rest holes) and call `emit` for each corner to get its number. */
function surface(rings: Float64Array[], emit: (x: number, y: number, z: number) => number, m: Mesher, down = false): void {
  const flat: number[] = [];
  const holes: number[] = [];
  const at: number[] = [];
  for (const [k, r] of rings.entries()) {
    if (k) holes.push(flat.length / 2);
    for (let i = 0; i < r.length; i += 3) {
      flat.push(r[i]!, r[i + 2]!);
      at.push(emit(r[i]!, r[i + 1]!, r[i + 2]!));
    }
  }
  const t = fill(flat, holes);
  for (let i = 0; i < t.length; i += 3) {
    const [a, b, c] = [t[i]!, t[i + 1]!, t[i + 2]!];
    const up = (flat[b * 2]! - flat[a * 2]!) * (flat[c * 2 + 1]! - flat[a * 2 + 1]!) - (flat[c * 2]! - flat[a * 2]!) * (flat[b * 2 + 1]! - flat[a * 2 + 1]!) < 0;
    if (up !== down) m.triangle(at[a]!, at[b]!, at[c]!);
    else m.triangle(at[a]!, at[c]!, at[b]!);
  }
}

function groups(of: ArrayLike<number>): number[][] {
  const out: number[][] = [];
  for (let i = 0; i < of.length; i++) (out[of[i]!] ??= []).push(i);
  return out;
}

export interface Show {
  roads: boolean;
  paths: boolean;
  tracks: boolean;
  lanes: boolean;
}

export function build(tile: Tile, full: boolean, marks: MarkStyle[], show: Show): Built {
  const out: Built = { solid: new Mesher(), under: new Mesher(), houses: new Mesher(true), paint: new Mesher(true), rails: new Mesher(true), water: new Mesher(), houseStart: [], houseWalls: [], land: new Land(tile, full) };
  if (show.roads) roads(tile, out, full);
  field(tile, out);
  decks(tile, out);
  if (show.tracks) beds(tile, out.land);
  floors(tile, out.land, full);
  out.land.settle();
  water(tile, out);
  if (show.tracks) tracks(tile, out, full);
  boxes(tile, out);
  houses(tile, out, full);
  if (show.paths) paths(tile, out);
  if (show.roads) paint(tile, out, marks);
  stripes(tile, out);
  lines(tile, out, full);
  if (full && show.lanes) lanes(tile, out);
  return out;
}

/** Room above a road in a tunnel: 5.6 m, or less where the tunnel lies just under the ground. */
const ceiling = (road: number, land: number): number => Math.max(3.2, Math.min(5.6, land - road - 0.5));

function roads(t: Tile, out: Built, full: boolean): void {
  const p = t.get('road');
  const [size, of, side, land, kind] = [t.get('roadRing'), t.get('roadRingOf'), t.get('roadSide'), t.get('roadLand'), t.get('roadKind')];
  const first: number[] = [];
  for (let i = 0, s = 0; i < size.length; s += size[i++]!) first.push(s);
  out.land.paint.begin();
  groups(of).forEach((ids, poly) => {
    const what = kind[poly]!;
    const m = what === TUNNEL ? out.under : out.solid;
    const rings = ids.map((i) => ring(p, first[i]!, size[i]!, 3));
    const colour = what === TUNNEL ? 0x6a6d6e : what === RAIL_CUT ? 0x857e72 : ASPHALT;
    const from = m.ni;
    surface(rings, (x, y, z) => m.vertex(x, y, z, 0, 1, 0, colour), m);
    if (what !== RAISED && what !== TUNNEL) {
      // the land fits itself to the road, and makes room for it
      const q = m.pos;
      for (let i = from; i < m.ni; i += 3) {
        const [a, b, c] = [m.index[i]! * 3, m.index[i + 1]! * 3, m.index[i + 2]! * 3];
        out.land.fit(q[a]!, q[a + 1]!, -q[a + 2]!, q[b]!, q[b + 1]!, -q[b + 2]!, q[c]!, q[c + 1]!, -q[c + 2]!);
      }
      rings.forEach((r, k) => {
        // every outline must run the same way round, and every hole the other way
        const way = turnOf(p, first[ids[k]!]! * 3, size[ids[k]!]!, 3) > 0 === (k === 0);
        for (let i = 0; i < r.length; i += 3) {
          const j = (i + 3) % r.length;
          const [u, v] = way ? [i, j] : [j, i];
          out.land.paint.side(r[u]!, -r[u + 2]!, r[v]!, -r[v + 2]!);
        }
      });
    }
    if (what === RAISED) surface(rings, (x, y, z) => m.vertex(x, y - 1.2, z, 0, -1, 0, shade(DECK, 0.62)), m, true);
    if (what === TUNNEL) {
      let k = 0;
      const roof = ids.flatMap((i) => Array.from({ length: size[i]! }, (_, j) => first[i]! + j)); // corners in the order `surface` walks them
      surface(rings, (x, y, z) => m.vertex(x, y + ceiling(y, land[roof[k++]!]! * UNIT), z, 0, -1, 0, 0x8c8f8d), m, true);
    }
    ids.forEach((id, k) => {
      const r = rings[k]!;
      const n = size[id]!;
      // Away from the road is on the right of an anticlockwise outline, seen from above with north up. Holes run the other way.
      const turn = turnOf(p, first[id]! * 3, n, 3) > 0 === (k === 0) ? 1 : -1;
      const at = first[id]!;
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        const s = side[at + i]!;
        if (s === NOTHING || (s === KERB_SIDE && !full)) continue;
        const [x0, y0, z0, x1, y1, z1] = [r[i * 3]!, r[i * 3 + 1]!, r[i * 3 + 2]!, r[j * 3]!, r[j * 3 + 1]!, r[j * 3 + 2]!];
        const [dx, dz] = [x1 - x0, z1 - z0];
        const len = Math.hypot(dx, dz);
        if (len < 0.02) continue;
        // outward, on the map
        const ox = (-dz / len) * turn;
        const oz = (dx / len) * turn;
        if (s === KERB_SIDE) {
          m.wall(x0, z0, x1, z1, y0 - 0.02, y1 - 0.02, y0 + 0.13, y1 + 0.13, -ox, -oz, KERB);
          strip(m, x0, y0 + 0.13, z0, x1, y1 + 0.13, z1, ox * 0.28, oz * 0.28, KERB);
          m.wall(x0 + ox * 0.28, z0 + oz * 0.28, x1 + ox * 0.28, z1 + oz * 0.28, y0 - 0.45, y1 - 0.45, y0 + 0.13, y1 + 0.13, ox, oz, KERB);
          continue;
        }
        const [g0, g1] = [land[at + i]! * UNIT, land[at + j]! * UNIT];
        if (s === WALL_UP) {
          m.wall(x0, z0, x1, z1, y0 - 0.1, y1 - 0.1, Math.max(g0, y0) + 0.9, Math.max(g1, y1) + 0.9, -ox, -oz, CONCRETE);
          strip(m, x0, Math.max(g0, y0) + 0.9, z0, x1, Math.max(g1, y1) + 0.9, z1, ox * 0.3, oz * 0.3, CONCRETE);
          m.wall(x0 + ox * 0.3, z0 + oz * 0.3, x1 + ox * 0.3, z1 + oz * 0.3, g0 - 0.4, g1 - 0.4, Math.max(g0, y0) + 0.9, Math.max(g1, y1) + 0.9, ox, oz, CONCRETE);
        } else if (s === WALL_DOWN || s === PARAPET) {
          const drop = s === PARAPET;
          const [ax, az, bx, bz] = [x0 + ox * 0.28, z0 + oz * 0.28, x1 + ox * 0.28, z1 + oz * 0.28];
          m.wall(x0, z0, x1, z1, y0, y1, y0 + 0.9, y1 + 0.9, -ox, -oz, DECK);
          strip(m, x0, y0 + 0.9, z0, x1, y1 + 0.9, z1, ox * 0.28, oz * 0.28, DECK);
          m.wall(ax, az, bx, bz, drop ? y0 - 1.2 : Math.min(g0, y0) - 0.6, drop ? y1 - 1.2 : Math.min(g1, y1) - 0.6, y0 + 0.9, y1 + 0.9, ox, oz, drop ? DECK : CONCRETE);
        } else {
          m.wall(x0, z0, x1, z1, y0 - 0.05, y1 - 0.05, y0 + ceiling(y0, g0), y1 + ceiling(y1, g1), -ox, -oz, 0xa9aba6);
        }
      }
    });
  });
  out.land.paint.end(ROAD);
}

/** Jetties: a deck of concrete on posts. */
function decks(t: Tile, out: Built): void {
  const [p, size, of] = [t.get('deck'), t.get('deckRing'), t.get('deckRingOf')];
  const first: number[] = [];
  for (let i = 0, s = 0; i < size.length; s += size[i++]!) first.push(s);
  groups(of).forEach((ids) => {
    const m = out.solid;
    const rings = ids.map((i) => ring(p, first[i]!, size[i]!, 3));
    surface(rings, (x, y, z) => m.vertex(x, y - 0.03, z, 0, 1, 0, 0xb5afa2), m);
    ids.forEach((id, k) => {
      const r = rings[k]!;
      const n = size[id]!;
      const turn = turnOf(p, first[id]! * 3, n, 3) > 0 === (k === 0) ? 1 : -1;
      let run = 0;
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        const [x0, y, z0, x1, z1] = [r[i * 3]!, r[i * 3 + 1]! - 0.03, r[i * 3 + 2]!, r[j * 3]!, r[j * 3 + 2]!];
        const d = Math.hypot(x1 - x0, z1 - z0);
        if (d < 0.02) continue;
        // the line between two tiles is no edge
        const cut = [x0, x1].every((v) => v < 0.03) || [x0, x1].every((v) => v > TILE - 0.03) || [z0, z1].every((v) => v > -0.03) || [z0, z1].every((v) => v < 0.03 - TILE);
        if (cut) continue;
        const [ox, oz] = [(-(z1 - z0) / d) * turn, ((x1 - x0) / d) * turn];
        m.wall(x0, z0, x1, z1, y - 0.55, y - 0.55, y, y, ox, oz, 0x9b968b);
        for (let s = 6 - (run % 6); s < d; s += 6) m.box(x0 + ((x1 - x0) * s) / d - ox * 0.45, y - 5, z0 + ((z1 - z0) * s) / d - oz * 0.45, 0.22, 0.22, 4.5, 0, 0x8a857b);
        run += d;
      }
    });
  });
}
/** The airport: concrete for the aprons, tar for runways and taxiways, and the paint on them. All of it is flat on the land. */
function field(t: Tile, out: Built): void {
  const [p, size, of, kind] = [t.get('field'), t.get('fieldRing'), t.get('fieldRingOf'), t.get('fieldKind')];
  if (!size.length) return;
  const { paint } = out.land;
  for (const [what, channel] of [[0, FOOT], [1, GRAVEL]] as const) {
    paint.begin();
    for (let i = 0, at = 0, last = -1; i < size.length; at += size[i++]!) {
      const n = size[i]!;
      const outer = of[i] !== last;
      last = of[i]!;
      if (kind[of[i]!] !== what) continue;
      const way = turnOf(p, at * 2, n, 2) > 0 === outer;
      for (let k = 0; k < n; k++) {
        const [a, b] = [(at + k) * 2, (at + ((k + 1) % n)) * 2];
        const [u, v] = way ? [a, b] : [b, a];
        paint.side(p[u]! * UNIT, p[u + 1]! * UNIT, p[v]! * UNIT, p[v + 1]! * UNIT);
      }
    }
    paint.end(channel);
  }
  const N = 101;
  const mask = new Uint8Array(N * N);
  const S = paint.size;
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
    const [r, c] = [Math.min(S - 1, Math.floor((i / 100) * S)), Math.min(S - 1, Math.floor((j / 100) * S))];
    const k = (r * S + c) * 4;
    if (paint.data[k + FOOT]! + paint.data[k + GRAVEL]! > 90) for (let a = Math.max(0, i - 1); a <= Math.min(N - 1, i + 1); a++) for (let b = Math.max(0, j - 1); b <= Math.min(N - 1, j + 1); b++) mask[a * N + b] = 1;
  }
  out.land.field = mask;
}
/** Yellow and white paint of the airport, once the land has its final shape. */
function stripes(t: Tile, out: Built): void {
  const [p, size, kind] = [t.get('stripe'), t.get('stripeSize'), t.get('stripeKind')];
  const m = out.paint;
  for (let i = 0, at = 0; i < size.length; at += size[i++]!) {
    const [wide, colour] = STRIPES[kind[i]!]!;
    for (let k = 0; k + 1 < size[i]!; k++) {
      const [x0, n0, x1, n1] = [p[(at + k) * 2]! * UNIT, p[(at + k) * 2 + 1]! * UNIT, p[(at + k) * 2 + 2]! * UNIT, p[(at + k) * 2 + 3]! * UNIT];
      const d = Math.hypot(x1 - x0, n1 - n0);
      if (d < 0.05) continue;
      const [ax, an] = [(-(n1 - n0) / d) * wide * 0.5, ((x1 - x0) / d) * wide * 0.5];
      const steps = Math.ceil(d / 5);
      let last = -1;
      for (let s = 0; s <= steps; s++) {
        const [x, q] = [x0 + ((x1 - x0) * s) / steps, n0 + ((n1 - n0) * s) / steps];
        const y = out.land.at(clip(x), clip(q)) + 0.035;
        const a = m.vertex(x + ax, y, -(q + an), 0, 1, 0, colour, 0, 0, 0);
        m.vertex(x - ax, y, -(q - an), 0, 1, 0, colour, 0, 0, 0);
        if (last >= 0) {
          m.triangle(last, last + 1, a + 1);
          m.triangle(last, a + 1, a);
        }
        last = a;
      }
    }
  }
}
const clip = (v: number): number => Math.max(0, Math.min(TILE, v));
/** Width and colour: yellow line, middle of the runway, bars, edge of the runway, letters. */
const STRIPES: [number, number][] = [[0.34, 0xd9a92a], [0.9, 0xf2f2ee], [1.8, 0xf2f2ee], [0.9, 0xf2f2ee], [0.9, 0xf2f2ee]];

/** Tracks on the ground lie in a bed of stones. */
function beds(t: Tile, land: Land): void {
  const info = t.get('railInfo');
  land.paint.begin();
  along(t, 'rail', (i, p, c, n) => {
    if ((info[i]! & 3) !== 0) return;
    for (let k = 0; k + 1 < n; k++) {
      const at = (q: number, side: number): [number, number, number] => [p[q * 3]! + c[q * 2]! * side, p[q * 3 + 1]! - 0.12, -(p[q * 3 + 2]! + c[q * 2 + 1]! * side)];
      const [a, b, d, e] = [at(k, 2.1), at(k, -2.1), at(k + 1, -2.1), at(k + 1, 2.1)];
      land.fit(...a, ...b, ...d, 0.08);
      land.fit(...a, ...d, ...e, 0.08);
      quad(land, a[0], a[2], b[0], b[2], d[0], d[2], e[0], e[2]);
    }
  });
  land.paint.end(GRAVEL);
}

function quad(land: Land, ...q: number[]): void {
  let area = 0;
  for (let i = 0; i < 8; i += 2) area += q[i]! * q[(i + 3) % 8]! - q[(i + 2) % 8]! * q[i + 1]!;
  for (let i = 0; i < 8; i += 2) {
    const j = (i + 2) % 8;
    if (area > 0) land.paint.side(q[i]!, q[i + 1]!, q[j]!, q[j + 1]!);
    else land.paint.side(q[j]!, q[j + 1]!, q[i]!, q[i + 1]!);
  }
}

/** The land comes up, or goes down, to the ground floor of every building. */
function floors(t: Tile, land: Land, full: boolean): void {
  const [p, size, of, base, low, high, style] = [t.get('house'), t.get('houseRing'), t.get('houseRingOf'), t.get('houseBase'), t.get('houseLow'), t.get('houseHigh'), t.get('houseStyle')];
  for (let r = 0, at = 0, last = -1; r < size.length; at += size[r++]!) {
    const b = of[r]!;
    if (b === last) continue; // courtyards inside a building stay as they are
    last = b;
    const look = HOUSES[style[b]!]!;
    if (low[b] || look.name === 'Canopy') continue;
    const ring = Float64Array.from({ length: size[r]! * 2 }, (_, k) => p[at * 2 + k]! * UNIT);
    const deck = full && look.open > 0 && high[b]! / 10 > 8;
    land.floor(ring, base[b]! * UNIT + (deck ? 0.03 : 0), deck ? 2.4 : 0.7);
  }
}

/** A flat strip that runs along a line and reaches (wx, wz) to one side. */
function strip(m: Mesher, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, wx: number, wz: number, colour: number): void {
  const up = (x1 - x0) * wz - (z1 - z0) * wx < 0;
  m.quad(up ? [x0, y0, z0, x1, y1, z1, x1 + wx, y1, z1 + wz, x0 + wx, y0, z0 + wz] : [x0 + wx, y0, z0 + wz, x1 + wx, y1, z1 + wz, x1, y1, z1, x0, y0, z0], 0, 1, 0, colour);
}

function water(t: Tile, out: Built): void {
  const [p, bank, size, of] = [t.get('water'), t.get('waterBank'), t.get('waterRing'), t.get('waterRingOf')];
  const first: number[] = [];
  for (let i = 0, s = 0; i < size.length; s += size[i++]!) first.push(s);
  for (const ids of groups(of)) {
    const rings = ids.map((i) => ring(p, first[i]!, size[i]!, 3));
    surface(rings, (x, y, z) => out.water.vertex(x, y, z, 0, 1, 0, 0x6d9aa6), out.water);
    ids.forEach((id, k) => {
      const r = rings[k]!;
      const n = size[id]!;
      const turn = turnOf(p, first[id]! * 3, n, 3) > 0 === (k === 0) ? 1 : -1;
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        const [x0, z0, x1, z1] = [r[i * 3]!, r[i * 3 + 2]!, r[j * 3]!, r[j * 3 + 2]!];
        const len = Math.hypot(x1 - x0, z1 - z0);
        const edge = (Math.abs(x0) < 0.03 && Math.abs(x1) < 0.03) || (Math.abs(x0 - TILE) < 0.03 && Math.abs(x1 - TILE) < 0.03) || (Math.abs(z0) < 0.03 && Math.abs(z1) < 0.03) || (Math.abs(z0 + TILE) < 0.03 && Math.abs(z1 + TILE) < 0.03);
        if (len < 0.02 || edge) continue;
        const [b0, b1] = [bank[first[id]! + i]! * UNIT + out.land.lift(x0, -z0), bank[first[id]! + j]! * UNIT + out.land.lift(x1, -z1)];
        out.solid.wall(x0, z0, x1, z1, r[i * 3 + 1]! - 1, r[j * 3 + 1]! - 1, Math.max(b0, r[i * 3 + 1]!), Math.max(b1, r[j * 3 + 1]!), ((z1 - z0) / len) * turn, (-(x1 - x0) / len) * turn, 0xa5a294);
      }
    });
  }
}

/** Walk along every line of a layer and hand over its corners, with the direction across it at each corner. */
function along(t: Tile, layer: string, each: (i: number, p: Float64Array, across: Float64Array, n: number) => void): void {
  const [a, size] = [t.get(layer), t.get(`${layer}Size`)];
  for (let i = 0, at = 0; i < size.length; at += size[i++]!) {
    const n = size[i]!;
    const p = ring(a, at, n, 3);
    const c = new Float64Array(n * 2);
    for (let k = 0; k < n; k++) {
      const [u, v] = [Math.max(0, k - 1), Math.min(n - 1, k + 1)];
      let [dx, dz] = [p[v * 3]! - p[u * 3]!, p[v * 3 + 2]! - p[u * 3 + 2]!];
      const len = Math.hypot(dx, dz) || 1;
      dx /= len;
      dz /= len;
      c[k * 2] = dz; // to the left, looking along the line
      c[k * 2 + 1] = -dx;
    }
    each(i, p, c, n);
  }
}

/** A ribbon between two distances from a line (positive = left), at a height above it. */
function ribbon(m: Mesher, p: Float64Array, c: Float64Array, n: number, from: number, to: number, lift: number, colour: number, down = false): void {
  let last = -1;
  for (let k = 0; k < n; k++) {
    const y = p[k * 3 + 1]! + lift;
    const a = m.vertex(p[k * 3]! + c[k * 2]! * from, y, p[k * 3 + 2]! + c[k * 2 + 1]! * from, 0, down ? -1 : 1, 0, colour);
    m.vertex(p[k * 3]! + c[k * 2]! * to, y, p[k * 3 + 2]! + c[k * 2 + 1]! * to, 0, down ? -1 : 1, 0, colour);
    if (last >= 0) {
      if (from < to !== down) {
        m.triangle(last, a, a + 1);
        m.triangle(last, a + 1, last + 1);
      } else {
        m.triangle(last, a + 1, a);
        m.triangle(last, last + 1, a + 1);
      }
    }
    last = a;
  }
}

/** An upright band along a line. Seen from the left when `left` is true. */
function band(m: Mesher, p: Float64Array, c: Float64Array, n: number, at: number, low: number, high: number, left: boolean, colour: number): void {
  let last = -1;
  const s = left ? 1 : -1;
  for (let k = 0; k < n; k++) {
    const [x, y, z] = [p[k * 3]! + c[k * 2]! * at, p[k * 3 + 1]!, p[k * 3 + 2]! + c[k * 2 + 1]! * at];
    const a = m.vertex(x, y + low, z, c[k * 2]! * s, 0, c[k * 2 + 1]! * s, colour);
    m.vertex(x, y + high, z, c[k * 2]! * s, 0, c[k * 2 + 1]! * s, colour);
    if (last >= 0) {
      if (left) {
        m.triangle(last, last + 1, a + 1);
        m.triangle(last, a + 1, a);
      } else {
        m.triangle(last, a + 1, last + 1);
        m.triangle(last, a, a + 1);
      }
    }
    last = a;
  }
}

interface Passage { p: Float64Array; c: Float64Array; n: number; half: number }
/** Does this place lie nearer to the line than `reach`? */
function within(a: Passage, x: number, z: number, reach: number): boolean {
  for (let k = 0; k + 1 < a.n; k++) {
    const [ax, az] = [a.p[k * 3]!, a.p[k * 3 + 2]!];
    const [dx, dz] = [a.p[k * 3 + 3]! - ax, a.p[k * 3 + 5]! - az];
    const u = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    if (Math.hypot(x - ax - dx * u, z - az - dz * u) < reach) return true;
  }
  return false;
}
function paths(t: Tile, out: Built): void {
  const [kind, info] = [t.get('pathKind'), t.get('pathInfo')];
  const land = out.land;
  const flat: { p: Float64Array; c: Float64Array; from: number; to: number; half: number; paint: number }[] = [];
  const low: Passage[] = [];
  along(t, 'path', (i, p, c, n) => {
    const level = (info[i]! & 3) - 1;
    const half = PATH_HALF[kind[i]!] ?? 1;
    const colour = PATH_COLOUR[kind[i]!] ?? 0xc3b9a6;
    if (level === 0) {
      // where the land carries the path, it is painted on the land. Elsewhere, such as on a bank or over a drain, it is a strip of its own
      const paint = kind[i] === 9 ? CYCLE : kind[i] === 10 ? GRAVEL : FOOT;
      const lies = (k: number): boolean => {
        const [x0, y0, n0, x1, y1, n1] = [p[k * 3]!, p[k * 3 + 1]!, -p[k * 3 + 2]!, p[k * 3 + 3]!, p[k * 3 + 4]!, -p[k * 3 + 5]!];
        const steps = Math.max(1, Math.ceil(Math.hypot(x1 - x0, n1 - n0) / 4));
        for (let s = 0; s <= steps; s++) {
          const f = s / steps;
          const [x, q] = [x0 + (x1 - x0) * f, n0 + (n1 - n0) * f];
          const inside = x > 0.02 && q > 0.02 && x < TILE - 0.02 && q < TILE - 0.02;
          if ((inside && !land.solid(x, q)) || Math.abs(y0 + (y1 - y0) * f - land.at(x, q)) > 0.5) return false;
        }
        return true;
      };
      const on = Array.from({ length: n - 1 }, (_, k) => lies(k));
      for (let a = 0; a < n - 1; ) {
        let b = a + 1;
        while (b < n - 1 && on[b] === on[a]) b++;
        if (on[a]) flat.push({ p, c, from: a, to: b, half, paint });
        else drape(out.solid, land, p, c, a, b, half, colour);
        a = b;
      }
      return;
    }
    const m = level < 0 ? out.under : out.solid;
    ribbon(m, p, c, n, -half, half, level > 0 ? 0 : 0.03, colour);
    if (level > 0) {
      ribbon(m, p, c, n, -half, half, -0.45, shade(DECK, 0.65), true);
      for (const s of [-1, 1]) {
        band(m, p, c, n, half * s, -0.45, 0.12, s > 0, DECK);
        band(m, p, c, n, half * s, 0.95, 1.05, s > 0, STEEL);
        band(m, p, c, n, half * s, 0.95, 1.05, s < 0, STEEL);
        band(m, p, c, n, half * s, 0.12, 0.5, s > 0, 0xc9cfce);
        band(m, p, c, n, half * s, 0.12, 0.5, s < 0, 0xc9cfce);
      }
      if (info[i]! & 4) {
        ribbon(m, p, c, n, -half - 0.4, half + 0.4, 2.75, 0xd5d8d6);
        ribbon(m, p, c, n, -half - 0.4, half + 0.4, 2.65, 0xb9bebc, true);
      }
    }
    if (level < 0) low.push({ p, c, n, half });
  });
  // the walls of subways stay open where another passage joins
  for (const a of low) for (const s of [-1, 1]) for (let k = 0; k + 1 < a.n; k++) {
    const at = (q: number, v: number) => a.p[(k + q) * 3 + v]! + (v === 1 ? 0 : a.c[(k + q) * 2 + (v >> 1)]! * a.half * s);
    const [x0, y0, z0, x1, y1, z1] = [at(0, 0), at(0, 1), at(0, 2), at(1, 0), at(1, 1), at(1, 2)];
    const d = Math.hypot(x1 - x0, z1 - z0);
    if (d < 0.05) continue;
    const steps = Math.max(1, Math.ceil(d / 0.8));
    const [ox, oz] = [-a.c[k * 2]! * s, -a.c[k * 2 + 1]! * s];
    let from = -1;
    for (let q = 0; q <= steps; q++) {
      const f = (q + 0.5) / steps;
      const open = q === steps || low.some((b) => b !== a && within(b, x0 + (x1 - x0) * f, z0 + (z1 - z0) * f, b.half - 0.05));
      if (!open && from < 0) from = q;
      if (open && from >= 0) {
        const [u, v] = [from / steps, q / steps];
        out.under.wall(x0 + (x1 - x0) * u, z0 + (z1 - z0) * u, x0 + (x1 - x0) * v, z0 + (z1 - z0) * v, y0 + (y1 - y0) * u, y0 + (y1 - y0) * v, y0 + (y1 - y0) * u + 2.8, y0 + (y1 - y0) * v + 2.8, ox, oz, 0xc7c4ba);
        from = -1;
      }
    }
  }
  for (const paint of [FOOT, CYCLE]) {
    land.paint.begin();
    if (paint === FOOT) pavements(t, land);
    for (const f of flat) if (f.paint === paint) for (let k = f.from; k < f.to; k++) {
      const [x0, n0, x1, n1] = [f.p[k * 3]!, -f.p[k * 3 + 2]!, f.p[k * 3 + 3]!, -f.p[k * 3 + 5]!];
      const [a, b, c, d] = [f.c[k * 2]! * f.half, -f.c[k * 2 + 1]! * f.half, f.c[k * 2 + 2]! * f.half, -f.c[k * 2 + 3]! * f.half];
      quad(land, x0 + a, n0 + b, x0 - a, n0 - b, x1 - c, n1 - d, x1 + c, n1 + d);
    }
    land.paint.end(paint);
  }
  // gravel tracks share their colour with the beds of the railway, which are in the picture already
  if (flat.some((f) => f.paint === GRAVEL)) {
    land.paint.begin();
    for (const f of flat) if (f.paint === GRAVEL) for (let k = f.from; k < f.to; k++) {
      const [x0, n0, x1, n1] = [f.p[k * 3]!, -f.p[k * 3 + 2]!, f.p[k * 3 + 3]!, -f.p[k * 3 + 5]!];
      const [a, b, c, d] = [f.c[k * 2]! * f.half, -f.c[k * 2 + 1]! * f.half, f.c[k * 2 + 2]! * f.half, -f.c[k * 2 + 3]! * f.half];
      quad(land, x0 + a, n0 + b, x0 - a, n0 - b, x1 - c, n1 - d, x1 + c, n1 + d);
    }
    land.paint.end(GRAVEL);
  }
}

/** The pavements beside the roads, with their real outlines. */
function pavements(t: Tile, land: Land): void {
  const [p, size, of] = [t.get('pave'), t.get('paveRing'), t.get('paveRingOf')];
  for (let i = 0, at = 0, last = -1; i < size.length; at += size[i++]!) {
    const n = size[i]!;
    const outer = of[i] !== last;
    last = of[i]!;
    const way = turnOf(p, at * 2, n, 2) > 0 === outer;
    for (let k = 0; k < n; k++) {
      const [a, b] = [(at + k) * 2, (at + ((k + 1) % n)) * 2];
      const [u, v] = way ? [a, b] : [b, a];
      land.paint.side(p[u]! * UNIT, p[u + 1]! * UNIT, p[v]! * UNIT, p[v + 1]! * UNIT);
    }
  }
}

/** A path that lies on its own strip: never below the land. */
function drape(m: Mesher, land: Land, p: Float64Array, c: Float64Array, from: number, to: number, half: number, colour: number): void {
  let last = -1;
  for (let k = from; k < to; k++) {
    const len = Math.hypot(p[k * 3 + 3]! - p[k * 3]!, p[k * 3 + 5]! - p[k * 3 + 2]!);
    const steps = Math.max(1, Math.ceil(len / 3));
    for (let s = k === from ? 0 : 1; s <= steps; s++) {
      const f = s / steps;
      const mix = (a: ArrayLike<number>, i: number, j: number) => a[i]! + (a[j]! - a[i]!) * f;
      const [x, y, z, cx, cz] = [mix(p, k * 3, k * 3 + 3), mix(p, k * 3 + 1, k * 3 + 4), mix(p, k * 3 + 2, k * 3 + 5), mix(c, k * 2, k * 2 + 2), mix(c, k * 2 + 1, k * 2 + 3)];
      const top = (side: number): number => {
        const [u, v] = [x + cx * side, -(z + cz * side)];
        const g = land.solid(u, v) ? land.at(u, v) : -1e9;
        return Math.max(y, g < y + 1.2 ? g : -1e9) + 0.04;
      };
      const a = m.vertex(x - cx * half, top(-half), z - cz * half, 0, 1, 0, colour);
      m.vertex(x + cx * half, top(half), z + cz * half, 0, 1, 0, colour);
      if (last >= 0) {
        m.triangle(last, a, a + 1);
        m.triangle(last, a + 1, last + 1);
      }
      last = a;
    }
  }
}

function tracks(t: Tile, out: Built, full: boolean): void {
  const [kind, info] = [t.get('railKind'), t.get('railInfo')];
  along(t, 'rail', (i, p, c, n) => {
    const how = info[i]! & 3;
    const style = kind[i]!;
    const m = how === 2 ? out.under : out.solid;
    if (how === 3) return band(m, p, c, n, 0, -0.05, 0.05, true, 0x4a5154); // cable car: one rope
    const guided = style === 26 || style === 27; // light rail and people movers run on rubber tyres
    const bed = guided ? 1.5 : 1.75;
    const floor = how === 2 && !(info[i]! & 4) ? 2.36 : bed; // in a round tunnel the floor reaches the walls
    ribbon(m, p, c, n, -floor, floor, -0.12, how === 0 ? 0x8d867a : 0xa9a79f);
    if (how === 1) {
      const wide = bed + 0.65;
      ribbon(m, p, c, n, bed, wide, -0.12, DECK);
      ribbon(m, p, c, n, -wide, -bed, -0.12, DECK);
      for (const s of [-1, 1]) {
        band(m, p, c, n, wide * s, -1.2, guided ? 0.45 : 0.95, s > 0, DECK);
        band(m, p, c, n, (wide - 0.15) * s, -0.12, guided ? 0.45 : 0.95, s < 0, DECK);
        ribbon(m, p, c, n, wide * s, (wide - 0.15) * s, guided ? 0.45 : 0.95, DECK);
        // The beam gets narrower towards the bottom.
        band(m, p, c, n, wide * 0.55 * s, -2, -1.2, s > 0, shade(DECK, 0.85));
      }
      ribbon(m, p, c, n, -wide, wide, -1.2, shade(DECK, 0.6), true);
    } else if (how === 2 && !(info[i]! & 4)) {
      // a round tunnel, drawn as six flat sides
      band(m, p, c, n, 2.35, -0.2, 1.9, false, 0x9b9d98);
      band(m, p, c, n, -2.35, -0.2, 1.9, true, 0x9b9d98);
      ribbon(m, p, c, n, -1.3, 1.3, 4.3, 0x7f827e, true);
      slope(m, p, c, n, 2.35, 1.9, 1.3, 4.3, 0x8d908b);
      slope(m, p, c, n, -2.35, 1.9, -1.3, 4.3, 0x8d908b);
    }
    // a thin line in the colour of the railway line, so that you can follow it
    const colour = STYLES[style]?.colour ?? 0x555555;
    ribbon(m, p, c, n, -0.12, 0.12, -0.08, colour);
    if (!full) return;
    if (guided) {
      ribbon(m, p, c, n, 0.75, 1.15, 0, 0x8b8a84);
      ribbon(m, p, c, n, -1.15, -0.75, 0, 0x8b8a84);
      return;
    }
    for (const s of [-0.75, 0.75]) {
      ribbon(m, p, c, n, s - 0.04, s + 0.04, 0.05, 0xb5b9ba);
      band(m, p, c, n, s + 0.04, -0.12, 0.05, true, 0x6b6460);
      band(m, p, c, n, s - 0.04, -0.12, 0.05, false, 0x6b6460);
    }
    if (style === 22) {
      if (how !== 2) band(m, p, c, n, 0, 5.2, 5.25, true, 0x333a3d); // the North East Line takes its power from a wire
    } else {
      ribbon(m, p, c, n, 1.42, 1.55, 0.1, 0xd9c98a);
      band(m, p, c, n, 1.42, -0.1, 0.1, false, 0xc9b878);
    }
  });
}

/** A sloping strip between two heights, seen from inside a tunnel. */
function slope(m: Mesher, p: Float64Array, c: Float64Array, n: number, a: number, ya: number, b: number, yb: number, colour: number): void {
  let last = -1;
  const s = a > 0 ? -1 : 1;
  for (let k = 0; k < n; k++) {
    const nx = c[k * 2]! * s * 0.8;
    const nz = c[k * 2 + 1]! * s * 0.8;
    const v = m.vertex(p[k * 3]! + c[k * 2]! * a, p[k * 3 + 1]! + ya, p[k * 3 + 2]! + c[k * 2 + 1]! * a, nx, -0.6, nz, colour);
    m.vertex(p[k * 3]! + c[k * 2]! * b, p[k * 3 + 1]! + yb, p[k * 3 + 2]! + c[k * 2 + 1]! * b, nx, -0.6, nz, colour);
    if (last >= 0) {
      if (a > 0) {
        m.triangle(last, v + 1, last + 1);
        m.triangle(last, v, v + 1);
      } else {
        m.triangle(last, last + 1, v + 1);
        m.triangle(last, v + 1, v);
      }
    }
    last = v;
  }
}

function boxes(t: Tile, out: Built): void {
  const [b, info] = [t.get('box'), t.get('boxInfo')];
  for (let i = 0; i * 6 < b.length; i++) {
    const v = (k: number) => b[i * 6 + k]! * UNIT;
    const what = info[i * 2 + 1]!;
    (what & 16 ? out.under : out.solid).box(v(0), v(2), -v(1), v(3), v(4), v(5), (info[i * 2]! / 128) * Math.PI, BOX_COLOUR[what & 15] ?? CONCRETE, [2, 6, 7].includes(what & 15));
  }
}

/** What the shader of `rails` draws on a strip. The numbers are used in materials.ts. */
export const RAIL = { rail: 0, wire: 1, bars: 2, gate: 3, boom: 4, net: 5, guard: 6 } as const;
const GARDEN = [0xe6e0d2, 0xd8d3c6, 0xcac6ba, 0xdccfb6, 0xc7b69c, 0xb9a48c, 0xe9e7e0];
const BARS = [0x2b2f31, 0x2b2f31, 0xd6d6d0, 0x4e3f30, 0x6d7674, 0x33413a];

function lines(t: Tile, out: Built, full: boolean): void {
  const kind = t.get('lineKind');
  const [m, r] = [out.solid, out.rails];
  /** A strip for the shader: metres along it, metres above its foot, what it is + luck, length. */
  const strip_ = (p: Float64Array, c: Float64Array, n: number, low: number, high: number, what: number, colour: number, luck = 0): void => {
    let whole = 0;
    for (let k = 1; k < n; k++) whole += Math.hypot(p[k * 3]! - p[k * 3 - 3]!, p[k * 3 + 2]! - p[k * 3 - 1]!);
    let [run, last] = [0, -1];
    for (let k = 0; k < n; k++) {
      if (k) run += Math.hypot(p[k * 3]! - p[k * 3 - 3]!, p[k * 3 + 2]! - p[k * 3 - 1]!);
      const [x, y, z, nx, nz] = [p[k * 3]!, p[k * 3 + 1]!, p[k * 3 + 2]!, c[k * 2]!, c[k * 2 + 1]!];
      const a = r.vertex(x, y + low, z, nx, 0, nz, colour, run, low, what + luck * 0.9, whole);
      r.vertex(x, y + high, z, nx, 0, nz, colour, run, high, what + luck * 0.9, whole);
      if (last >= 0) {
        r.triangle(last, last + 1, a + 1);
        r.triangle(last, a + 1, a);
      }
      last = a;
    }
  };
  /** A wall with a top, `half` metres thick on each side. */
  const wall = (p: Float64Array, c: Float64Array, n: number, half: number, low: number, high: number, colour: number, top = colour): void => {
    band(m, p, c, n, half, low, high, true, colour);
    band(m, p, c, n, -half, low, high, false, colour);
    ribbon(m, p, c, n, -half, half, high, top);
  };
  const pillar = (x: number, y: number, z: number, turn: number, high: number, colour: number): void => {
    m.box(x, y - 0.5, z, 0.2, 0.2, high + 0.5, turn, colour);
    m.box(x, y + high, z, 0.25, 0.25, 0.08, turn, shade(colour, 0.85));
  };
  along(t, 'line', (i, p, c, n) => {
    const k = kind[i]!;
    for (let q = 0; q < n * 3; q += 3) {
      // what stands on the land moves with it
      const [x, y] = [p[q]!, -p[q + 2]!];
      if (Math.abs(p[q + 1]! - out.land.before(x, y)) < 0.5) p[q + 1]! += out.land.lift(x, y);
    }
    const luck = dice(i * 13 + Math.round(p[0]! * 3));
    const end = n * 3 - 3;
    const turn = Math.atan2(p[end]! - p[0]!, -(p[end + 2]! - p[2]!));
    if (k === 0) strip_(p, c, n, 0, 1.02, RAIL.rail, 0x9aa6a5);
    else if (k === 1) strip_(p, c, n, 0, 0.78, RAIL.guard, 0xc3c9c9);
    else if (k === 2) {
      // a gantry over the road: two posts, a beam and a sign box
      const [x0, y0, z0, x1, y1, z1] = [p[0]!, p[1]!, p[2]!, p[end]!, p[end + 1]!, p[end + 2]!];
      const len = Math.hypot(x1 - x0, z1 - z0);
      if (len < 3) return;
      const y = Math.max(y0, y1) + 5.8;
      m.box(x0, y0 - 0.5, z0, 0.18, 0.18, y - y0 + 1.2, turn, STEEL);
      m.box(x1, y1 - 0.5, z1, 0.18, 0.18, y - y1 + 1.2, turn, STEEL);
      m.box((x0 + x1) / 2, y, (z0 + z1) / 2, 0.22, len / 2, 0.5, turn, STEEL, true);
      m.box((x0 + x1) / 2, y + 0.1, (z0 + z1) / 2, 0.3, len * 0.22, 1.6, turn, 0x2f6b4f, true);
    } else if (k === 3) wall(p, c, n, 0.12, -0.5, 1.1, 0xb8b2a4);
    else if (k === 4) ribbon(m, p, c, n, -0.9, 0.9, 0.2, 0x6a5a50);
    else if (k === 5) ribbon(m, p, c, n, -0.25, 0.25, 0.17, 0xd9cf9a);
    else if (k === 6) {
      strip_(p, c, n, 0, 2.3, RAIL.wire, 0x8f9c8d);
      if (full) posts(m, p, n, 3, 2.4, 0.035, 0x808a7e);
    } else if (k === 7) wall(p, c, n, 0.4, -0.2, 1.1 + luck * 0.4, shade(0x4c6a3a, 0.85 + luck * 0.3), shade(0x5f7f49, 0.9 + luck * 0.25));
    else if (k === 8) wall(p, c, n, 0.08, -0.6, 1.55 + luck * 0.3, GARDEN[Math.floor(luck * GARDEN.length)]!, 0xaaa69b);
    else if (k === 9) {
      const paint = GARDEN[Math.floor(luck * 7919) % GARDEN.length]!;
      if (luck < 0.3) wall(p, c, n, 0.1, -0.6, 1.5, paint, shade(paint, 0.85));
      else {
        wall(p, c, n, 0.1, -0.6, 0.6, paint, shade(paint, 0.85));
        strip_(p, c, n, 0.6, 1.6, RAIL.bars, BARS[Math.floor(luck * 104729) % BARS.length]!, luck);
      }
      if (full) for (const q of [0, end]) pillar(p[q]!, p[q + 1]!, p[q + 2]!, turn, 1.75, paint);
    } else if (k === 10) {
      const len = Math.hypot(p[end]! - p[0]!, p[end + 2]! - p[2]!);
      const paint = GARDEN[Math.floor(luck * 7919) % GARDEN.length]!;
      strip_(p, c, n, 0.08, 1.7, RAIL.gate, BARS[Math.floor(luck * 104729) % BARS.length]!, luck);
      if (!full) return;
      for (const q of [0, end]) pillar(p[q]!, p[q + 1]!, p[q + 2]!, turn, 1.95, paint);
      if (len > 4.5) return;
      // the letter box and the bell beside the gate, on the side of the street
      m.box(p[0]! - c[0]! * 0.24, p[1]! + 1.05, p[2]! - c[1]! * 0.24, 0.07, 0.15, 0.24, turn, luck > 0.5 ? 0xa33a2c : 0x59656b, true);
      m.box(p[end]! - c[0]! * 0.22, p[end + 1]! + 1.25, p[end + 2]! - c[1]! * 0.22, 0.03, 0.05, 0.12, turn, 0xdedfdc, true);
    } else if (k === 11) {
      strip_(p, c, n, 0.86, 0.98, RAIL.boom, 0xf0efe9);
      if (!full) return;
      m.box(p[0]!, p[1]! - 0.3, p[2]!, 0.2, 0.2, 1.4, turn, 0xd9b23c);
      m.box(p[0]!, p[1]! + 1.1, p[2]!, 0.22, 0.22, 0.05, turn, 0x4a5053);
      m.box(p[end]!, p[end + 1]! - 0.3, p[end + 2]!, 0.05, 0.05, 1.15, turn, 0x8a9294);
      // the machine that reads the card
      m.box(p[0]! + c[0]! * 2.6, p[1]! - 0.3, p[2]! + c[1]! * 2.6, 0.16, 0.12, 1.5, turn, 0x4d5b63);
      m.box(p[0]! + c[0]! * 2.6, p[1]! + 0.92, p[2]! + c[1]! * 2.6, 0.17, 0.09, 0.18, turn, 0x9fd0d8);
    } else if (k === 12) {
      wall(p, c, n, 0.08, -0.6, 0.25, 0xbdb8ac);
      strip_(p, c, n, 0.25, 1.95, RAIL.bars, luck > 0.5 ? 0x2f3a35 : 0x35383a, luck);
      if (full) posts(m, p, n, 3, 2, 0.04, 0x2f3533);
    } else if (k === 13) {
      wall(p, c, n, 0.28, -0.3, 0.25, 0xc4c2ba);
      wall(p, c, n, 0.12, 0.25, 0.85, 0xc4c2ba);
    } else if (k === 14) {
      strip_(p, c, n, 0, 6, RAIL.net, 0x5f7466);
      if (full) posts(m, p, n, 6, 6.1, 0.06, 0x7d8784);
    } else if (k === 15) {
      const at = (q: number, y: number, h: number) => m.box(p[q]!, p[q + 1]! + y, p[q + 2]!, 0.06, 0.06, h, turn, 0xd9b23c);
      at(0, -0.3, 2.5);
      at(end, -0.3, 2.5);
      m.box((p[0]! + p[end]!) / 2, Math.max(p[1]!, p[end + 1]!) + 2.15, (p[2]! + p[end + 2]!) / 2, 0.06, Math.hypot(p[end]! - p[0]!, p[end + 2]! - p[2]!) / 2, 0.14, turn, 0xd9b23c, true);
    }
  });
}

function posts(m: Mesher, p: Float64Array, n: number, gap: number, high: number, half: number, colour: number): void {
  for (let k = 0; k + 1 < n; k++) {
    const [x, y, z] = [p[k * 3]!, p[k * 3 + 1]!, p[k * 3 + 2]!];
    const [dx, dy, dz] = [p[k * 3 + 3]! - x, p[k * 3 + 4]! - y, p[k * 3 + 5]! - z];
    const count = Math.max(1, Math.round(Math.hypot(dx, dz) / gap));
    for (let i = 0; i < count; i++) {
      const s = i / count;
      const [a, b, d] = [x + dx * s, y + dy * s, z + dz * s];
      m.wall(a - half, d, a + half, d, b, b, b + high, b + high, 0, 1, colour);
      m.wall(a - half, d, a + half, d, b, b, b + high, b + high, 0, -1, colour);
      m.wall(a, d - half, a, d + half, b, b, b + high, b + high, 1, 0, colour);
      m.wall(a, d - half, a, d + half, b, b, b + high, b + high, -1, 0, colour);
    }
  }
}

function paint(t: Tile, out: Built, marks: MarkStyle[]): void {
  const m = out.paint;
  const kind = t.get('markKind');
  along(t, 'mark', (i, p, c, n) => {
    const style = marks[kind[i]!];
    if (!style) return;
    const [colour, width, dash, gap, count] = style;
    for (const side of count === 2 ? [-1, 1] : [0]) {
      const mid = side * width;
      let run = 0;
      let last = -1;
      for (let k = 0; k < n; k++) {
        if (k) run += Math.hypot(p[k * 3]! - p[k * 3 - 3]!, p[k * 3 + 2]! - p[k * 3 - 1]!);
        const [x, y, z] = [p[k * 3]!, p[k * 3 + 1]! + 0.02, p[k * 3 + 2]!];
        const a = m.vertex(x + c[k * 2]! * (mid - width / 2), y, z + c[k * 2 + 1]! * (mid - width / 2), 0, 1, 0, PAINT[colour]!, run, dash, dash + gap);
        m.vertex(x + c[k * 2]! * (mid + width / 2), y, z + c[k * 2 + 1]! * (mid + width / 2), 0, 1, 0, PAINT[colour]!, run, dash, dash + gap);
        if (last >= 0) {
          m.triangle(last, a, a + 1);
          m.triangle(last, a + 1, last + 1);
        }
        last = a;
      }
    }
  });
}

/** The lanes traffic will use: blue, with arrow heads in the direction of travel. Bus lanes are red. */
function lanes(t: Tile, out: Built): void {
  const info = t.get('edgeInfo');
  const m = out.paint;
  along(t, 'edge', (i, p, c, n) => {
    const flags = info[i * 6 + 1]!;
    if (flags & 1) return; // in a tunnel
    const [wide, shift, count] = [info[i * 6 + 2]! / 5, (info[i * 6 + 3]! - 128) / 10, info[i * 6 + 4]!];
    const [ahead, back] = [count & 15, count >> 4];
    const w = wide / Math.max(1, ahead + back);
    for (let k = 0; k < ahead + back; k++) {
      const forward = k < ahead;
      const at = forward ? shift + wide / 2 - (k + 0.5) * w : shift - wide / 2 + (k - ahead + 0.5) * w;
      const colour = flags & 8 && k === 0 && ahead > 1 ? 0xd0402f : 0x2f74c0;
      ribbon(m, p, c, n, at - 0.12, at + 0.12, 0.12, colour);
      let run = 12;
      for (let q = 0; q + 1 < n; q++) {
        const [x0, y0, z0] = [p[q * 3]!, p[q * 3 + 1]!, p[q * 3 + 2]!];
        const [dx, dy, dz] = [p[q * 3 + 3]! - x0, p[q * 3 + 4]! - y0, p[q * 3 + 5]! - z0];
        const len = Math.hypot(dx, dz);
        for (; run < len; run += 28) {
          const s = run / len;
          const [ux, uz] = [(dx / len) * (forward ? 1 : -1), (dz / len) * (forward ? 1 : -1)];
          const [x, y, z] = [x0 + dx * s + c[q * 2]! * at, y0 + dy * s + 0.13, z0 + dz * s + c[q * 2 + 1]! * at];
          const v = [[-0.6, 0.65], [-0.6, -0.65], [0.9, 0]].map(([f, r]) => m.vertex(x + ux * f! - uz * r!, y, z + uz * f! + ux * r!, 0, 1, 0, colour, 0, 0, 0));
          m.triangle(v[0]!, v[2]!, v[1]!);
        }
        run -= len;
      }
    }
  });
}

/** Buildings. `extra` on a wall is: metres along the wall, metres above the ground, style number + a lucky number below 1, height of the wall. */
function houses(t: Tile, out: Built, full: boolean): void {
  const m = out.houses;
  const p = t.get('house');
  const [size, of, base, low, high, style, roof] = [t.get('houseRing'), t.get('houseRingOf'), t.get('houseBase'), t.get('houseLow'), t.get('houseHigh'), t.get('houseStyle'), t.get('houseRoof')];
  const [crown, coat, facts, lucky] = [t.get('houseCrown'), t.get('housePaint'), t.get('houseInfo'), t.get('houseLuck')];
  const first: number[] = [];
  for (let i = 0, s = 0; i < size.length; s += size[i++]!) first.push(s);
  const seed = Math.round(t.x * 7 + t.z * 13);
  groups(of).forEach((ids, b) => {
    out.houseStart.push(m.n);
    const s = style[b]!;
    const look = HOUSES[s]!;
    const luck = lucky.length ? lucky[b]! / 256 : dice(seed + b * 31);
    const wall = mapped(coat[b * 2]) ?? look.walls[Math.floor(luck * look.walls.length)]!;
    const ground = base[b]! * UNIT;
    const tall = high[b]! / 10;
    const open = full && look.open > 0 && !low[b] && tall > 8;
    const bottom = low[b] ? ground + low[b]! / 10 : open ? ground + look.open : ground - 2.5;
    const top = ground + tall;
    const floors = facts[b * 3 + 2] || 0;
    // as many rows of windows as the building has storeys
    const fit = s > 1 && floors > 1 && tall > 6 ? Math.min(1.5, Math.max(0.7, (look.window[0] * floors) / (tall - 1))) : 1;
    const rings = ids.map((i) => ring(p, first[i]!, size[i]!, 2));
    if (open) voidDeck(m, rings, ground, look.open, wall);
    const wallsFrom = m.ni;
    ids.forEach((id, k) => {
      const r = rings[k]!;
      const n = size[id]!;
      const g = turnOf(p, first[id]! * 2, n, 2) > 0 === (k === 0) ? 1 : -1;
      let run = 0;
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        const [x0, z0, x1, z1] = [r[i * 3]!, r[i * 3 + 2]!, r[j * 3]!, r[j * 3 + 2]!];
        const [dx, dz] = [x1 - x0, z1 - z0];
        const len = Math.hypot(dx, dz);
        if (len < 0.05) continue;
        const [nx, nz] = [(-dz / len) * g, (dx / len) * g];
        const tag = s + luck * 0.98;
        const [v0, v1] = [(bottom - ground) * fit, tall * fit];
        const flip = dx * nz - dz * nx > 0;
        const a = m.vertex(x0, bottom, z0, nx, 0, nz, wall, run, v0, tag, v1);
        m.vertex(x1, bottom, z1, nx, 0, nz, wall, run + len, v0, tag, v1);
        m.vertex(x1, top, z1, nx, 0, nz, wall, run + len, v1, tag, v1);
        m.vertex(x0, top, z0, nx, 0, nz, wall, run, v1, tag, v1);
        if (flip) {
          m.triangle(a, a + 1, a + 2);
          m.triangle(a, a + 2, a + 3);
        } else {
          m.triangle(a, a + 2, a + 1);
          m.triangle(a, a + 3, a + 2);
        }
        run += len;
      }
    });
    out.houseWalls.push(wallsFrom, m.ni);
    const tint = roofTint(s, mapped(coat[b * 2 + 1]), luck, true);
    const rise = (crown[b * 2] || 0) / 4;
    const turn = crown[b * 2 + 1] ? ((crown[b * 2 + 1] - 1) * 1.5 * Math.PI) / 180 : null;
    if (roof[b] && ids.length === 1 && crowned(m, rings[0]!, top, roof[b], rise, turn, tint, wall, s === 3 || s === 4 || s === 9 || s === 8 ? 1 : 2)) {
      if (low[b]) surface(rings, (x, _, z) => m.vertex(x, bottom, z, 0, -1, 0, shade(wall, 0.7), 0, 0, -1, 0), m, true);
      return;
    }
    const flat = roof[b] ? tint : roofTint(s, mapped(coat[b * 2 + 1]), luck, false);
    for (const r of rings) for (let i = 1; i < r.length; i += 3) r[i] = top;
    surface(rings, (x, y, z) => m.vertex(x, y, z, 0, 1, 0, flat, 0, 0, -1, 0), m);
    if (low[b]) surface(rings, (x, _, z) => m.vertex(x, bottom, z, 0, -1, 0, shade(wall, 0.7), 0, 0, -1, 0), m, true);
  });
}

/** The open ground floor: a floor, a ceiling, columns, lift cores, letter boxes and a stone table. The mark -2.5 tells the shader that it is lit at night. */
export const DECK_MARK = -2.5;
function voidDeck(m: Mesher, rings: Float64Array[], ground: number, high: number, wall: number): void {
  const flat = rings.map((r) => Float64Array.from({ length: (r.length / 3) * 2 }, (_, i) => r[Math.floor(i / 2) * 3 + (i % 2) * 2]!));
  const from = m.n;
  surface(rings, (x, _, z) => m.vertex(x, ground + 0.06, z, 0, 1, 0, 0xb9b3a6), m);
  surface(rings, (x, _, z) => m.vertex(x, ground + high, z, 0, -1, 0, 0xd9d6cc), m, true);
  for (const [k, r] of rings.entries()) for (let i = 0; i < r.length; i += 3) {
    const j = (i + 3) % r.length;
    const [dx, dz] = [r[j]! - r[i]!, r[j + 2]! - r[i + 2]!];
    const l = Math.hypot(dx, dz) || 1;
    for (const side of [1, -1]) m.wall(r[i]!, r[i + 2]!, r[j]!, r[j + 2]!, ground - 2.5, ground - 2.5, ground + 0.06, ground + 0.06, (-dz / l) * side, (dx / l) * side, 0x8f8b82);
    void k;
  }
  const d = deck(flat);
  for (const [x, z, a] of d.posts) m.box(x, ground, z, POST[0], POST[1], high, a, shade(wall, 0.96));
  d.cores.forEach(([x, z, a], n) => {
    const [ux, uz] = [Math.sin(a), -Math.cos(a)];
    const at = (along: number, across: number): [number, number] => [x + ux * along - uz * across, z + uz * along + ux * across];
    m.box(x, ground, z, CORE[1], CORE[0], high, a, shade(wall, 0.9));
    for (const side of [1, -1]) {
      for (const k of [-1.1, 1.1]) { // two lifts on each side
        const [px, pz] = at(k, side * (CORE[1] + 0.02));
        m.box(px, ground, pz, 0.05, 0.62, 2.25, a, 0x6d7478);
        for (const h of [-0.27, 0.27]) {
          const [qx, qz] = at(k + h, side * (CORE[1] + 0.06));
          m.box(qx, ground + 0.02, qz, 0.03, 0.255, 2.1, a, 0xaab2b5);
        }
        const [lx, lz] = at(k, side * (CORE[1] + 0.05));
        m.box(lx, ground + 2.34, lz, 0.03, 0.2, 0.12, a, 0xffb347);
      }
      const [bx, bz] = at(0, side * (CORE[1] + 0.05));
      m.box(bx, ground + 1, bz, 0.03, 0.09, 0.3, a, 0x3b4347);
    }
    // letter boxes at one end, a notice board at the other
    const [ex, ez] = at(CORE[0] + 0.12, 0);
    m.box(ex, ground + 0.55, ez, 1.2, 0.12, 1.25, a, 0x8a969b);
    for (let i = 0; i < 6; i++) for (let j = 0; j < 4; j++) {
      const [sx, sz] = at(CORE[0] + 0.25, -0.95 + i * 0.38);
      m.box(sx, ground + 0.62 + j * 0.29, sz, 0.16, 0.012, 0.24, a, (i + j) % 7 === 3 ? 0xb4452f : 0xb8c0c2);
    }
    const [nx, nz] = at(-CORE[0] - 0.05, 0);
    m.box(nx, ground + 1, nz, 1.1, 0.04, 1.1, a, 0x2f6b52);
    for (let i = 0; i < 4; i++) {
      const [sx, sz] = at(-CORE[0] - 0.11, -0.8 + i * 0.5);
      m.box(sx, ground + 1.15 + (i % 2) * 0.12, sz, 0.17, 0.01, 0.48, a, [0xf3efe2, 0xf0c95a, 0xdfeaf0, 0xf2d3c4][i]!);
    }
    // a stone table with four seats
    if (n % 2 === 0) {
      const [tx, tz] = at(-CORE[0] - 5.2, 1.4);
      m.box(tx, ground, tz, 0.16, 0.16, 0.72, a, 0x9d978b);
      m.box(tx, ground + 0.72, tz, 0.5, 0.5, 0.07, a, 0xcdc6b6);
      for (const [p, q] of [[0.95, 0], [-0.95, 0], [0, 0.95], [0, -0.95]]) {
        const [sx, sz] = at(-CORE[0] - 5.2 + p!, 1.4 + q!);
        m.box(sx, ground, sz, 0.2, 0.2, 0.45, a, 0xbdb6a7);
      }
    }
  });
  for (let i = from; i < m.n; i++) m.extra![i * 4 + 2] = DECK_MARK;
}

/** Where a point of a slope lies: metres along the slope and metres down it, the mark of a roof, and what covers it (0 nothing, 1 tiles, 2 metal sheets). */
function rows(x: number, y: number, z: number, nx: number, nz: number, cover: number): [number, number, number, number] {
  const flat = Math.hypot(nx, nz);
  return cover && flat > 0.05 ? [(z * nx - x * nz) / flat, -y / flat, -1, cover] : [0, 0, -1, 0];
}

/** A piece of roof. Its corners are turned so that it is seen from the side its light comes from. */
function outward(m: Mesher, q: [number, number, number, number, number, number][], colour: number, cover = 0): void {
  const [a, b, c] = q;
  const [ux, uy, uz, vx, vy, vz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2], c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  const ok = (uy * vz - uz * vy) * a[3] + (uz * vx - ux * vz) * a[4] + (ux * vy - uy * vx) * a[5] > 0;
  const f = q.map((p) => m.vertex(p[0], p[1], p[2], p[3], p[4], p[5], colour, ...rows(p[0], p[1], p[2], p[3], p[5], cover)))[0];
  for (let i = 1; i + 1 < q.length; i++) ok ? m.triangle(f, f + i, f + i + 1) : m.triangle(f, f + i + 1, f + i);
}

/** Roofs by shape: 1 hip, 2 gable, 3 pyramid, 4 dome, 5 one slope, 6 barrel. `rise` 0 means: the usual height. */
function crowned(m: Mesher, r: Float64Array, top: number, shape: number, rise: number, turn: number | null, colour: number, wall: number, cover: number): boolean {
  if (shape <= 2) return pitched(m, r, top, shape === 1, colour, wall, rise, turn, cover) || inset(m, r, top, rise, colour, cover);
  const n = r.length / 3;
  let [cx, cz, x0, z0, x1, z1] = [0, 0, 1e9, 1e9, -1e9, -1e9];
  for (let i = 0; i < n; i++) {
    const [x, z] = [r[i * 3], r[i * 3 + 2]];
    [cx, cz] = [cx + x / n, cz + z / n];
    [x0, z0, x1, z1] = [Math.min(x0, x), Math.min(z0, z), Math.max(x1, x), Math.max(z1, z)];
  }
  const span = Math.min(x1 - x0, z1 - z0);
  if (shape === 3 || shape === 4) {
    const high = rise || (shape === 4 ? span / 2 : Math.min(6, span * 0.35));
    const steps = shape === 4 ? 7 : 1;
    const at = (k: number, i: number): [number, number, number, number, number, number] => {
      const a = (k / steps) * (Math.PI / 2);
      const [w, y] = shape === 4 ? [Math.cos(a), Math.sin(a)] : [1 - k / steps, k / steps];
      const [dx, dz] = [r[i * 3] - cx, r[i * 3 + 2] - cz];
      const l = Math.hypot(dx, dz) || 1;
      const [nx, ny] = shape === 4 ? [Math.cos(a) / l, Math.sin(a) + 0.05] : [high / l, l];
      const q = Math.hypot(nx * dx, ny, nx * dz) || 1;
      return [cx + dx * w, top + high * y, cz + dz * w, (nx * dx) / q, ny / q, (nx * dz) / q];
    };
    for (let k = 0; k < steps; k++) for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      outward(m, k < steps - 1 ? [at(k, i), at(k, j), at(k + 1, j), at(k + 1, i)] : [at(k, i), at(k, j), at(k + 1, j)], colour, shape === 3 ? cover : 0);
    }
    return true;
  }
  // the longest side gives the direction of a barrel, and of a slope without one
  let [long, ux, uz] = [0, 1, 0];
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const [dx, dz] = [r[j * 3] - r[i * 3], r[j * 3 + 2] - r[i * 3 + 2]];
    const l = Math.hypot(dx, dz);
    if (l > long) [long, ux, uz] = [l, dx / l, dz / l];
  }
  // a slope looks the way it falls: (vx, vz) points down it, or across the barrel
  const [vx, vz] = shape === 5 && turn !== null ? [Math.sin(turn), -Math.cos(turn)] : [-uz, ux];
  let [lo, hi] = [1e9, -1e9];
  for (let i = 0; i < n; i++) {
    const d = r[i * 3] * vx + r[i * 3 + 2] * vz;
    [lo, hi] = [Math.min(lo, d), Math.max(hi, d)];
  }
  const wide = hi - lo || 1;
  const high = rise || (shape === 5 ? Math.min(5, wide * 0.2) : Math.min(8, wide * 0.22));
  const up = (x: number, z: number): number => {
    const d = (x * vx + z * vz - lo) / wide;
    return shape === 5 ? high * (1 - d) : high * Math.sqrt(Math.max(0, 1 - (d * 2 - 1) ** 2));
  };
  // cut the outline into strips across, so that a barrel is round
  const strips = shape === 5 ? 1 : 10;
  const poly: [number, number][] = Array.from({ length: n }, (_, i) => [r[i * 3], r[i * 3 + 2]]);
  const clip = (p: [number, number][], at: number, keep: 1 | -1): [number, number][] => {
    const out: [number, number][] = [];
    p.forEach((a, i) => {
      const b = p[(i + 1) % p.length];
      const [da, db] = [(a[0] * vx + a[1] * vz - at) * keep, (b[0] * vx + b[1] * vz - at) * keep];
      if (da >= 0) out.push(a);
      if (da > 0 !== db > 0 && Math.abs(da - db) > 1e-9) out.push([a[0] + ((b[0] - a[0]) * da) / (da - db), a[1] + ((b[1] - a[1]) * da) / (da - db)]);
    });
    return out;
  };
  for (let k = 0; k < strips; k++) {
    const piece = strips === 1 ? poly : clip(clip(poly, lo + (wide * k) / strips, 1), lo + (wide * (k + 1)) / strips, -1);
    if (piece.length < 3) continue;
    const d = (k + 0.5) / strips;
    const slope = shape === 5 ? -high / wide : (high * (1 - 2 * d) * 2) / (Math.sqrt(Math.max(0.02, 1 - (d * 2 - 1) ** 2)) * wide);
    const l = Math.hypot(slope, 1);
    surface([Float64Array.from(piece.flatMap(([x, z]) => [x, top + up(x, z), z]))], (x, y, z) => m.vertex(x, y, z, (-slope * vx) / l, 1 / l, (-slope * vz) / l, colour, 0, 0, -1, 0), m);
    // the wall under the raised edge
    piece.forEach((a, i) => {
      const b = piece[(i + 1) % piece.length];
      const [ya, yb] = [up(a[0], a[1]), up(b[0], b[1])];
      if (ya + yb < 0.05 || (strips > 1 && Math.abs((b[0] - a[0]) * ux + (b[1] - a[1]) * uz) > 0.02 && Math.abs((b[0] - a[0]) * vx + (b[1] - a[1]) * vz) < 0.02 && k > 0 && k < strips - 1)) return;
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (len < 0.02) return;
      for (const s of [1, -1]) {
        const [nx, nz] = [(-(b[1] - a[1]) / len) * s, ((b[0] - a[0]) / len) * s];
        const from = m.n;
        m.wall(a[0], a[1], b[0], b[1], top - 0.02, top - 0.02, top + ya, top + yb, nx, nz, wall);
        for (let q = from; q < m.n; q++) m.extra![q * 4 + 2] = -1;
      }
    });
  }
  return true;
}

/** A hip roof on any outline: four slopes become as many as there are walls, up to a small flat top. */
function inset(m: Mesher, r: Float64Array, top: number, rise: number, colour: number, cover: number): boolean {
  const pts: [number, number][] = [];
  for (let i = 0; i < r.length; i += 3) {
    const l = pts[pts.length - 1];
    if (!l || Math.hypot(l[0] - r[i], l[1] - r[i + 2]) > 0.25) pts.push([r[i], r[i + 2]]);
  }
  const n = pts.length;
  if (n < 4 || n > 40) return false;
  const area = (p: [number, number][]) => p.reduce((s, a, i) => s + a[0] * p[(i + 1) % n][1] - p[(i + 1) % n][0] * a[1], 0) / 2;
  const whole = area(pts);
  const side = whole > 0 ? 1 : -1;
  if (Math.abs(whole) > 1200) return false;
  const move = (d: number): [number, number][] => pts.map((b, i) => {
    const [a, c] = [pts[(i + n - 1) % n], pts[(i + 1) % n]];
    const [l0, l1] = [Math.hypot(b[0] - a[0], b[1] - a[1]), Math.hypot(c[0] - b[0], c[1] - b[1])];
    const [n0, n1] = [[(-(b[1] - a[1]) / l0) * side, ((b[0] - a[0]) / l0) * side], [(-(c[1] - b[1]) / l1) * side, ((c[0] - b[0]) / l1) * side]];
    const k = 1 + n0[0] * n1[0] + n0[1] * n1[1];
    const w = d / Math.max(0.35, k);
    return [b[0] + (n0[0] + n1[0]) * w, b[1] + (n0[1] + n1[1]) * w];
  });
  let d = Math.min(4.5, Math.sqrt(Math.abs(whole)) * 0.3);
  let inner = move(d);
  const bad = () => {
    const left = area(inner) * side;
    if (left < Math.abs(whole) * 0.06) return true;
    return inner.some((a, i) => {
      const [b, p, q] = [inner[(i + 1) % n], pts[i], pts[(i + 1) % n]];
      return (b[0] - a[0]) * (q[0] - p[0]) + (b[1] - a[1]) * (q[1] - p[1]) < 0; // an edge has turned over
    });
  };
  for (let t = 0; t < 4 && bad(); t++) inner = move((d *= 0.6));
  if (bad() || d < 0.4) return false;
  const high = Math.min(rise || 9, d * 0.62);
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const [a, b, c, e] = [pts[i], pts[j], inner[j], inner[i]];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const [ox, oz] = [((b[1] - a[1]) / l) * side, (-(b[0] - a[0]) / l) * side];
    const k = Math.hypot(high, d);
    const [nx, ny, nz] = [(ox * high) / k, d / k, (oz * high) / k];
    outward(m, [[a[0], top, a[1], nx, ny, nz], [b[0], top, b[1], nx, ny, nz], [c[0], top + high, c[1], nx, ny, nz], [e[0], top + high, e[1], nx, ny, nz]], colour, cover);
  }
  surface([Float64Array.from(inner.flatMap(([x, z]) => [x, top + high, z]))], (x, y, z) => m.vertex(x, y, z, 0, 1, 0, shade(colour, 0.95), 0, 0, -1, 0), m);
  return true;
}

/** A sloping roof on a building that is close to a rectangle. Returns false for other shapes. */
function pitched(m: Mesher, r: Float64Array, top: number, hip: boolean, colour: number, wall: number, own = 0, turn: number | null = null, cover = 0): boolean {
  // drop corners that lie on a straight wall
  const pts: [number, number][] = [];
  const n = r.length / 3;
  for (let i = 0; i < n; i++) {
    const [a, b, c] = [(i + n - 1) % n, i, (i + 1) % n];
    const [ux, uz, vx, vz] = [r[b * 3]! - r[a * 3]!, r[b * 3 + 2]! - r[a * 3 + 2]!, r[c * 3]! - r[b * 3]!, r[c * 3 + 2]! - r[b * 3 + 2]!];
    if (Math.abs(ux * vz - uz * vx) > 0.12 * Math.hypot(ux, uz) * Math.hypot(vx, vz)) pts.push([r[b * 3]!, r[b * 3 + 2]!]);
  }
  if (pts.length !== 4) return false;
  const d = (a: number, b: number) => Math.hypot(pts[a]![0] - pts[b]![0], pts[a]![1] - pts[b]![1]);
  // the side along the ridge comes first: the long side, unless the direction of the slope is known
  const fall = (a: number, b: number) => Math.abs(((pts[b]![0] - pts[a]![0]) * Math.sin(turn!) - (pts[b]![1] - pts[a]![1]) * Math.cos(turn!)) / d(a, b));
  if (turn === null ? d(0, 1) < d(1, 2) : fall(0, 1) > fall(1, 2)) pts.push(pts.shift()!);
  const short = d(1, 2);
  const long = d(0, 1);
  if (Math.min(short, long) < 2.5 || Math.abs(d(0, 1) - d(2, 3)) > 0.35 * long || Math.abs(d(1, 2) - d(3, 0)) > 0.35 * short) return false;
  const rise = own || Math.min(3.2, short * 0.28);
  const pull = hip ? Math.min(short / 2, long / 2 - 0.05) / long : 0;
  const mid = (a: number, b: number): [number, number] => [(pts[a]![0] + pts[b]![0]) / 2, (pts[a]![1] + pts[b]![1]) / 2];
  const [e0, e1] = [mid(3, 0), mid(1, 2)];
  const ridge = (k: number): [number, number] => [e0[0] + (e1[0] - e0[0]) * k, e0[1] + (e1[1] - e0[1]) * k];
  const [g0, g1] = [ridge(pull), ridge(1 - pull)];
  const y = top + rise;
  const [A, B, C, D] = pts as [[number, number], [number, number], [number, number], [number, number]];
  const face = (c: number, ...q: [number, number, number][]): void => {
    const [a, b, e] = [q[0]!, q[1]!, q[2]!];
    let nx = (b[1] - a[1]) * (e[2] - a[2]) - (b[2] - a[2]) * (e[1] - a[1]);
    let ny = (b[2] - a[2]) * (e[0] - a[0]) - (b[0] - a[0]) * (e[2] - a[2]);
    let nz = (b[0] - a[0]) * (e[1] - a[1]) - (b[1] - a[1]) * (e[0] - a[0]);
    const cx = (A[0] + C[0]) / 2;
    const cz = (A[1] + C[1]) / 2;
    const out = ny > 1e-6 || (Math.abs(ny) <= 1e-6 && nx * (a[0] - cx) + nz * (a[2] - cz) > 0);
    const len = (Math.hypot(nx, ny, nz) || 1) * (out ? 1 : -1);
    nx /= len;
    ny /= len;
    nz /= len;
    const first = q.map((v) => m.vertex(v[0], v[1], v[2], nx, ny, nz, c, ...rows(v[0], v[1], v[2], nx, nz, c === colour && ny > 0.1 ? cover : 0)))[0]!;
    for (let i = 1; i + 1 < q.length; i++) {
      if (out) m.triangle(first, first + i, first + i + 1);
      else m.triangle(first, first + i + 1, first + i);
    }
  };
  const p = (v: [number, number], h: number): [number, number, number] => [v[0], h, v[1]];
  face(colour, p(A, top), p(B, top), p(g1, y), p(g0, y));
  face(colour, p(C, top), p(D, top), p(g0, y), p(g1, y));
  face(hip ? colour : wall, p(B, top), p(C, top), p(g1, y));
  face(hip ? colour : wall, p(D, top), p(A, top), p(g0, y));
  return true;
}
