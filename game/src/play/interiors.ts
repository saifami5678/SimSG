/** Opens the buildings around the player. Near you a building is no longer an empty shell: its walls get real windows and a real door, and behind them are floors, rooms, stairs, lifts and furniture.
 *  plan.ts decides where everything is, furnish.ts puts the furniture in. Only the storeys next to the player are built, so that it stays fast. */
import { type BufferAttribute, DataTexture, DoubleSide, Group, LinearFilter, Mesh, MeshLambertMaterial, RedFormat, type WebGLProgramParametersWithUniforms } from 'three';
import type { City, Loaded } from '../city';
import { ORIGIN_E, ORIGIN_N } from '../geo';
import { HOUSES, mapped } from '../look';
import { houses as shellLook, mood, pane, real } from '../materials';
import { fill, Mesher } from '../mesher';
import { UNIT } from '../tilefile';
import { Furnisher, type Sitter } from './furnish';
import { type Box, canOpen, type Inner, Plan, type Storey } from './plan';

const WALL = 0.14;
/** Walls inside: colour by kind of building. */
const INNER = [0xf0eadd, 0xf0eadd, 0xf2eee6, 0xf1ebdf, 0xeee6d6, 0xeceff0, 0xf4f2ec, 0xdfe2e0, 0xf0ead8, 0xf3efe6, 0xeceae2, 0xefe8da, 0xd4d5d0, 0xffffff, 0xe6e9e7, 0xeceae2];
const FLOOR = [0xb9ab92, 0xb9ab92, 0xc9bfae, 0xb99f7c, 0xa98a66, 0x8d979c, 0xdedad0, 0xa7a9a5, 0xc4bca9, 0xb5a88f, 0xb7b9b4, 0xb8a78f, 0x8f9290, 0xffffff, 0xc4c5c0, 0xb5b0a2];
const LAMP = 0xffffff;

/** Everything inside: like the other materials, but lamps make it bright at night, and white things are lamps. */
export const indoor = real(new MeshLambertMaterial({ vertexColors: true, side: DoubleSide }));
const plain = indoor.onBeforeCompile;
indoor.onBeforeCompile = (s: WebGLProgramParametersWithUniforms, r) => {
  plain(s, r);
  s.uniforms.uRoom = mood.uRoom;
  s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 extra; varying vec4 vSkin;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvSkin = extra;');
  s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uRoom; varying vec4 vSkin;').replace('if (uGrain > 0.0) {', `{
  // what covers floors, walls and ceilings
  float k = floor(vSkin.x + 0.5), px = length(fwidth(vSkin.zw));
  vec2 q = vSkin.zw;
  float close = 1.0 - smoothstep(0.01, 0.06, px);
  if (k == 1.0) { // boards
    float row = floor(q.y / 0.14), at = q.x / 1.9 + chance(vec2(row, 3.0));
    float tone = chance(vec2(row, floor(at)));
    float gap = max(smoothstep(0.44, 0.5, abs(fract(q.y / 0.14) - 0.5)), smoothstep(0.4965, 0.5, abs(fract(at) - 0.5)));
    diffuseColor.rgb *= 0.88 + 0.2 * tone + 0.05 * (soft(q * vec2(3.0, 40.0)) - 0.5) * close - 0.22 * gap * close;
  } else if (k == 2.0 || k == 6.0) { // tiles, also of a ceiling
    float s = 0.6;
    vec2 f = abs(fract(q / s) - 0.5);
    diffuseColor.rgb *= 0.97 + 0.04 * chance(floor(q / s)) - (k == 2.0 ? 0.16 : 0.1) * smoothstep(0.488, 0.496, max(f.x, f.y)) * close;
  } else if (k == 3.0) diffuseColor.rgb *= 0.92 + 0.14 * mix(0.5, chance(floor(q * 90.0)), 1.0 - smoothstep(0.004, 0.02, px)) + 0.03 * step(0.5, fract((floor(q.x / 0.5) + floor(q.y / 0.5)) * 0.5)); // carpet squares
  else if (k == 4.0) diffuseColor.rgb *= 0.9 + 0.2 * soft(q * 0.7) - 0.1 * smoothstep(0.494, 0.499, max(abs(fract(q.x / 5.0) - 0.5), abs(fract(q.y / 5.0) - 0.5))); // concrete
  else if (k == 5.0) { // a wall: a skirting board, and a soft shadow at its foot and top
    float h = vSkin.y, up = vSkin.w - h;
    diffuseColor.rgb *= 1.0 - 0.2 * exp(-h * 3.2) - 0.14 * exp(-max(up, 0.0) * 4.0);
    if (h < 0.09) diffuseColor.rgb *= 0.74;
  }
}
if (false) {`)
    .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += diffuseColor.rgb * mix(uRoom, 0.9, step(0.985, min(vColor.r, min(vColor.g, vColor.b)))) * vec3(1.0, 0.95, 0.86) + diffuseColor.rgb * (vSkin.x > 5.5 ? 0.16 : 0.0);');
};
const panes = [0.16, 0.34].map((opacity, i) => pane(new MeshLambertMaterial({ color: i ? 0x9cc0cf : 0xbfd6de, transparent: true, opacity, depthWrite: false, side: DoubleSide }), i ? 0.34 : 0.07));

interface Seg { x0: number; z0: number; x1: number; z1: number; low: number; high: number }
interface Part { group: Group; walls: Seg[]; people: Sitter[]; uses: Spot[]; storey: Storey; furnished: boolean; /** Where the player was when it was furnished. */ at: { u: number; v: number } }
export interface Spot { x: number; y: number; z: number; label: string; act: string }
interface Open {
  key: string; t: Loaded; b: number; plan: Plan; group: Group; parts: Map<number, Part>;
  /** Which storeys have real windows now. */
  cut: string; shell: Group | null; saved: Uint16Array | Uint32Array | null; range: [number, number]; walls: Seg[]; /** The lift on the open ground floor. */ foot: Seg[]; seen: number;
}
/** Outline boxes of all buildings of a tile: x0, z0, x1, z1 for each. */
const boxes = new WeakMap<Loaded, Float32Array>();

export class Interiors extends Group {
  readonly open = new Map<string, Open>();
  /** How many buildings stay open at once, and from how far away. */
  constructor(private readonly city: City, private most: number, private reach: number, /** How far furniture is drawn. */ private readonly view: number, private readonly surface: { land(x: number, z: number): number; outside(x: number, y: number, z: number): number | null }, private readonly door: (x0: number, z0: number, x1: number, z1: number) => { x: number; z: number }[]) {
    super();
    mood.uPit.value = this.pit;
  }
  private readonly pit = new DataTexture(new Uint8Array(512 * 512), 512, 512, RedFormat);
  private dirty = false;
  private last = 0;

  private static outline(t: Loaded): Float32Array {
    let o = boxes.get(t);
    if (o) return o;
    const [p, size, of] = [t.tile.get('house'), t.tile.get('houseRing'), t.tile.get('houseRingOf')];
    o = new Float32Array((of.length ? of[of.length - 1]! + 1 : 0) * 4).fill(Infinity);
    for (let i = 2; i < o.length; i += 4) o[i] = o[i + 1] = -Infinity;
    for (let r = 0, k = 0; r < size.length; k += size[r++]!) for (let i = 0; i < size[r]!; i++) {
      const [x, z, b] = [p[(k + i) * 2]! * UNIT, -p[(k + i) * 2 + 1]! * UNIT, of[r]! * 4];
      [o[b], o[b + 1], o[b + 2], o[b + 3]] = [Math.min(o[b]!, x), Math.min(o[b + 1]!, z), Math.max(o[b + 2]!, x), Math.max(o[b + 3]!, z)];
    }
    boxes.set(t, o);
    return o;
  }

  isOpen(t: Loaded, b: number): boolean {
    const o = this.open.get(`${t.key}/${b}`);
    return !!o && o.t === t && !!o.shell;
  }

  /** Call often. `still`: the player is on foot, so it is worth opening buildings. */
  update(me: { x: number; y: number; z: number }, still: boolean, now: number, force = false): void {
    if (!force && now - this.last < 180) {
      if (this.dirty) this.dig();
      return;
    }
    this.last = now;
    for (const [key, o] of this.open) if (this.city.tiles.get(o.t.key) !== o.t || this.away(o.t, o.b, me) > this.reach * 1.5) this.close(key, o);
    if (still) {
      const list: { d: number; t: Loaded; b: number }[] = [];
      const [e, n] = [Math.floor((me.x + ORIGIN_E) / 500), Math.floor((ORIGIN_N - me.z) / 500)];
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
        const t = this.city.tiles.get(`${e + i}_${n + j}`);
        if (!t?.full || !t.houses) continue;
        const o = Interiors.outline(t);
        const style = t.tile.get('houseStyle');
        const low = t.tile.get('houseLow');
        const [x, z] = [me.x - t.x, me.z - t.z];
        for (let b = 0; b * 4 < o.length; b++) {
          if (!canOpen(style[b]!) || low[b] || Math.max(o[b * 4]! - x, x - o[b * 4 + 2]!, o[b * 4 + 1]! - z, z - o[b * 4 + 3]!) > this.reach) continue;
          const d = this.away(t, b, me);
          if (d < this.reach) list.push({ d, t, b });
        }
      }
      list.sort((p, q) => p.d - q.d);
      let made = 0;
      for (const { t, b } of list.slice(0, this.most)) {
        const key = `${t.key}/${b}`;
        const o = this.open.get(key);
        if (o) o.seen = now;
        else if (made < (force ? 2 : 1)) {
          made++;
          const plan = this.plan(t, b);
          if (plan) {
            const fresh: Open = { key, t, b, plan, group: new Group(), parts: new Map(), cut: '', shell: null, saved: null, range: [t.houseWalls[b * 2]!, t.houseWalls[b * 2 + 1]!], walls: [], foot: [], seen: now };
            fresh.group.position.set(t.x, 0, t.z);
            if (plan.lonely) this.groundLift(fresh);
            this.add(fresh.group);
            this.open.set(key, fresh);
          } else this.failed.add(`${key}/${t.ms}`);
        }
      }
      for (const [key, o] of this.open) if (o.seen < now - 1500 && this.open.size > this.most) this.close(key, o);
    }
    for (const o of this.open.values()) this.fit(o, me, now);
    if (this.dirty) this.dig();
  }
  readonly failed = new Set<string>();

  /** Distance from the player to the outline. 0 inside. */
  private away(t: Loaded, b: number, me: { x: number; z: number }): number {
    const o = Interiors.outline(t);
    const [x, z] = [me.x - t.x, me.z - t.z];
    const d = Math.max(o[b * 4]! - x, x - o[b * 4 + 2]!, o[b * 4 + 1]! - z, z - o[b * 4 + 3]!, 0);
    if (d > this.reach * 1.6) return d;
    let [best, odd] = [Infinity, false];
    for (const r of this.rings(t, b)) for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
      const [x0, z0, dx, dz] = [r[j]!, r[j + 1]!, r[i]! - r[j]!, r[i + 1]! - r[j + 1]!];
      const s = Math.max(0, Math.min(1, ((x - x0) * dx + (z - z0) * dz) / (dx * dx + dz * dz || 1)));
      best = Math.min(best, Math.hypot(x - x0 - dx * s, z - z0 - dz * s));
      if (r[i + 1]! > z !== r[j + 1]! > z && x < ((r[j]! - r[i]!) * (z - r[i + 1]!)) / (r[j + 1]! - r[i + 1]!) + r[i]!) odd = !odd;
    }
    return odd ? 0 : best;
  }
  private readonly known = new WeakMap<Loaded, Map<number, Float64Array[]>>();
  private rings(t: Loaded, b: number): Float64Array[] {
    let m = this.known.get(t);
    if (!m) {
      this.known.set(t, (m = new Map()));
      const [p, size, of] = [t.tile.get('house'), t.tile.get('houseRing'), t.tile.get('houseRingOf')];
      for (let r = 0, k = 0; r < size.length; k += size[r++]!) {
        const at = k;
        const ring = Float64Array.from({ length: size[r]! * 2 }, (_, i) => p[at * 2 + i]! * (i % 2 ? -UNIT : UNIT));
        const l = m.get(of[r]!);
        if (l) l.push(ring);
        else m.set(of[r]!, [ring]);
      }
    }
    return m.get(b) ?? [];
  }
  /** Is this place inside any building of the loaded city that is higher than `y`? Used to leave out windows in party walls. */
  private built(x: number, y: number, z: number, not: Loaded, but: number): boolean {
    const [e, n] = [Math.floor((x + ORIGIN_E) / 500), Math.floor((ORIGIN_N - z) / 500)];
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      const t = this.city.tiles.get(`${e + i}_${n + j}`);
      if (!t) continue;
      const o = Interiors.outline(t);
      const [u, v] = [x - t.x, z - t.z];
      const [base, high, low] = [t.tile.get('houseBase'), t.tile.get('houseHigh'), t.tile.get('houseLow')];
      for (let b = 0; b * 4 < o.length; b++) {
        if ((t === not && b === but) || u < o[b * 4]! || u > o[b * 4 + 2]! || v < o[b * 4 + 1]! || v > o[b * 4 + 3]!) continue;
        if (base[b]! * UNIT + high[b]! / 10 < y || base[b]! * UNIT + low[b]! / 10 > y) continue;
        let odd = false;
        for (const r of this.rings(t, b)) for (let q = 0, p = r.length - 2; q < r.length; p = q, q += 2)
          if (r[q + 1]! > v !== r[p + 1]! > v && u < ((r[p]! - r[q]!) * (v - r[q + 1]!)) / (r[p + 1]! - r[q + 1]!) + r[q]!) odd = !odd;
        if (odd) return true;
      }
    }
    return false;
  }

  /** Buildings that stand inside the outline of this one, such as a tower on its podium: they are left out of its rooms. */
  private within(t: Loaded, b: number, rings: Float64Array[], ground: number): Float64Array[] {
    const o = Interiors.outline(t);
    const [x0, z0, x1, z1] = [o[b * 4]!, o[b * 4 + 1]!, o[b * 4 + 2]!, o[b * 4 + 3]!];
    const out: Float64Array[] = [];
    const inside = (x: number, z: number): boolean => {
      let odd = false;
      for (const r of rings) for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) if (r[i + 1]! > z !== r[j + 1]! > z && x < ((r[j]! - r[i]!) * (z - r[i + 1]!)) / (r[j + 1]! - r[i + 1]!) + r[i]!) odd = !odd;
      return odd;
    };
    const [style, low, base] = [t.tile.get('houseStyle'), t.tile.get('houseLow'), t.tile.get('houseBase')];
    for (let q = 0; q * 4 < o.length; q++) {
      if (q === b || low[q] || style[q] === 13 || o[q * 4]! < x0 - 0.1 || o[q * 4 + 1]! < z0 - 0.1 || o[q * 4 + 2]! > x1 + 0.1 || o[q * 4 + 3]! > z1 + 0.1 || base[q]! * UNIT > ground + 4) continue;
      const r = this.rings(t, q)[0]!;
      let all = true;
      for (let i = 0; i < r.length && all; i += 2) all = inside(r[i]!, r[i + 1]!);
      if (all) out.push(r);
    }
    return out;
  }

  /** Work out the inside of one building. */
  plan(t: Loaded, b: number): Plan | null {
    const get = (k: string) => t.tile.get(k)[b] ?? 0;
    const rings = this.rings(t, b);
    const o = Interiors.outline(t);
    if (!rings.length || this.failed.has(`${t.key}/${b}/${t.ms}`)) return null;
    const ground = get('houseBase') * UNIT;
    const p = new Plan({ rings, cut: this.within(t, b, rings, ground), style: get('houseStyle'), ground, tall: get('houseHigh') / 10, floors: t.tile.get('houseInfo')[b * 3 + 2] || 0, full: t.full, seed: (get('houseLuck') + 1) * 1009 + b });
    if (p.area < 8 || p.area > 60000 || get('houseHigh') < 24 || (p.area < 36 && p.count > 5)) return null; // slivers are shafts, not rooms
    const near = p.onColumns ? [] : this.door(t.x + o[b * 4]! - 1, t.z + o[b * 4 + 1]! - 1, t.x + o[b * 4 + 2]! + 1, t.z + o[b * 4 + 3]! + 1).map((d) => ({ x: d.x - t.x, z: d.z - t.z }));
    let best: { x: number; z: number } | null = null;
    let least = 1.2;
    for (const d of near) for (const s of p.shells) {
      const k = Math.max(0, Math.min(1, ((d.x - s.x0) * (s.x1 - s.x0) + (d.z - s.z0) * (s.z1 - s.z0)) / (s.len * s.len)));
      const away = Math.hypot(s.x0 + (s.x1 - s.x0) * k - d.x, s.z0 + (s.z1 - s.z0) * k - d.z);
      if (away < least) [best, least] = [d, away];
    }
    const outside = (x: number, z: number) => this.surface.outside(t.x + x, ground + 1.2, t.z + z);
    const ok = p.enterBy(best, (x, z) => {
      const h = outside(x, z);
      return h === null || this.built(t.x + x, Math.max(h, ground) + 1, t.z + z, t, b) ? null : h;
    })
      || p.enterBy(best, outside); // a tower in the middle of its podium has its door inside
    return ok ? p : null;
  }

  /** Build the storeys that can be seen now, and throw the others away. */
  private fit(o: Open, me: { x: number; y: number; z: number }, now: number): void {
    const p = o.plan;
    const inside = this.away(o.t, o.b, me) === 0;
    const own = p.storeyAt(me.y + 0.3);
    const aloft = p.onColumns && me.y < p.floorY[0]! - 0.8;
    const want = new Set<number>();
    if (!aloft) {
      if (inside) for (const k of [own - 1, own, own + 1]) want.add(k);
      else for (const k of [p.door?.storey ?? own, own, own + 1]) want.add(k);
    }
    for (const k of want) if (k < 0 || k >= p.count) want.delete(k);
    for (const [k, part] of o.parts) if (!want.has(k)) {
      drop(part.group);
      o.parts.delete(k);
    }
    const key = [...want].sort((a, b) => a - b).join(',');
    if (key !== o.cut) {
      o.cut = key;
      this.reshell(o, want);
    }
    const start = performance.now();
    for (const k of [...want].sort((a, b) => Math.abs(a - own) - Math.abs(b - own))) {
      const part = o.parts.get(k);
      const full = k === own || (!inside && k === (p.door?.storey ?? own));
      const here = { u: p.toU(me.x - o.t.x, me.z - o.t.z), v: p.toV(me.x - o.t.x, me.z - o.t.z) };
      const moved = part?.furnished && p.area > this.view * this.view * 0.8 && Math.hypot(here.u - part.at.u, here.v - part.at.v) > this.view * 0.45;
      if (part && !moved && (part.furnished || !full)) continue;
      if (part) drop(part.group);
      o.parts.set(k, this.make(o, k, full, part?.storey ?? null, here));
      if (performance.now() - start > 12 && k !== own) break; // the rest next time
    }
    void now;
  }

  /** The foot of a lift on the open ground floor, where the city itself draws none. */
  private groundLift(o: Open): void {
    const [p, c, l] = [o.plan, o.plan.cores[0]!, o.plan.lifts[0]!];
    const m = new Mesher(true);
    const [y, u, v] = [p.facts.ground, (c.u0 + c.u1) / 2, (c.v0 + c.v1) / 2];
    m.box(p.toX(u, v), y, p.toZ(u, v), (c.u1 - c.u0) / 2, (c.v1 - c.v0) / 2, p.floorY[0]! - y, Math.atan2(p.uz, p.ux), 0xd4d2ca);
    liftDoor(m, p, l.fu - l.du * 0.8, l.fv - l.dv * 0.8, l.du, l.dv, y + 0.06);
    o.group.add(new Mesh(m.geometry()!, indoor));
    const q = [[c.u0, c.v0], [c.u1, c.v0], [c.u1, c.v1], [c.u0, c.v1]].map(([a, b]) => [p.toX(a!, b!), p.toZ(a!, b!)]);
    q.forEach((a, i) => o.foot.push({ x0: a[0]!, z0: a[1]!, x1: q[(i + 1) % 4]![0]!, z1: q[(i + 1) % 4]![1]!, low: y - 0.1, high: p.floorY[0]! }));
  }

  /** The outer walls: painted windows far up, real holes where the storeys are open. The building's own flat walls are hidden meanwhile. */
  private reshell(o: Open, cut: Set<number>): void {
    if (o.shell) drop(o.shell);
    o.shell = null;
    const index = o.t.houses!.geometry.getIndex()!;
    const [from, to] = o.range;
    const refresh = () => {
      index.addUpdateRange(from, to - from);
      index.needsUpdate = true;
    };
    this.dirty = true;
    if (!cut.size) {
      if (o.saved) {
        (index.array as Uint16Array).set(o.saved, from);
        refresh();
      }
      o.saved = null;
      o.walls = [];
      return;
    }
    if (!o.saved) {
      o.saved = (index.array as Uint16Array).slice(from, to);
      (index.array as Uint16Array).fill(index.array[from]!, from, to);
      refresh();
    }
    const { plan: p, t, b } = o;
    const { style, ground, tall } = p.facts;
    const look = HOUSES[style]!;
    const luck = (t.tile.get('houseLuck')[b] ?? 0) / 256;
    const wall = mapped(t.tile.get('housePaint')[b * 2]) ?? look.walls[Math.floor(luck * look.walls.length)]!;
    const tag = style + luck * 0.98;
    const [m, inn, glass] = [new Mesher(true), new Mesher(true), new Mesher()];
    const top = ground + tall;
    const bottom = p.onColumns ? ground + look.open : ground - 2.5;
    const inner = INNER[style] ?? 0xf0eadd;
    o.walls = [];
    p.shells.forEach((s, i) => {
      const [ux, uz] = [(s.x1 - s.x0) / s.len, (s.z1 - s.z0) / s.len];
      const flip = ux * s.nz - uz * s.nx > 0;
      const at = (a: number, d = 0): [number, number] => [s.x0 + ux * a + s.nx * d, s.z0 + uz * a + s.nz * d];
      /** A piece of the outside. */
      const outer = (a: number, e: number, y0: number, y1: number) => {
        if (e - a < 0.005 || y1 - y0 < 0.005) return;
        const [[x0, z0], [x1, z1]] = [at(a), at(e)];
        const [v0, v1, vt] = [(y0 - ground) * p.fit, (y1 - ground) * p.fit, tall * p.fit];
        const n = m.vertex(x0, y0, z0, s.nx, 0, s.nz, wall, s.run + a, v0, tag, vt);
        m.vertex(x1, y0, z1, s.nx, 0, s.nz, wall, s.run + e, v0, tag, vt);
        m.vertex(x1, y1, z1, s.nx, 0, s.nz, wall, s.run + e, v1, tag, vt);
        m.vertex(x0, y1, z0, s.nx, 0, s.nz, wall, s.run + a, v1, tag, vt);
        if (flip) (m.triangle(n, n + 1, n + 2), m.triangle(n, n + 2, n + 3));
        else (m.triangle(n, n + 2, n + 1), m.triangle(n, n + 3, n + 2));
      };
      const lining = (a: number, e: number, y0: number, y1: number) => {
        if (e - a < 0.005 || y1 - y0 < 0.005) return;
        const [[x0, z0], [x1, z1]] = [at(a, -WALL), at(e, -WALL)];
        const n = inn.n;
        inn.wall(x0, z0, x1, z1, y0, y0, y1, y1, -s.nx, -s.nz, inner);
        skin(inn, n, f0, c0);
      };
      let [f0, c0] = [0, 0];
      const d = p.door && p.door.shell === i ? p.door : null;
      let since = bottom;
      for (let k = 0; k < p.count; k++) {
        if (!cut.has(k)) continue;
        // storeys are cut at the rows of windows, the floors may lie a little higher
        const [y0, y1] = [k ? ground + (p.onColumns ? look.open : 0) + k * p.H : bottom, k + 1 < p.count ? ground + (p.onColumns ? look.open : 0) + (k + 1) * p.H : top];
        if (y0 > since) outer(0, s.len, since, y0);
        since = y1;
        const [f, c] = [p.floorY[k]!, k + 1 < p.count ? p.floorY[k + 1]! - 0.16 : top - 0.1];
        [f0, c0] = [f, c];
        const holes: [number, number, number, number, boolean][] = [];
        const door = d && d.storey === k ? ([d.a, d.b, d.sill, d.sill + d.high, true] as [number, number, number, number, boolean]) : null;
        for (const w of p.windows(s, k)) {
          if (door && w[0] < door[1] + 0.02 && w[1] > door[0] - 0.02) continue;
          if (w[2] < f + 0.05 || w[3] > c) continue;
          const [x, z] = at((w[0] + w[1]) / 2, 0.45);
          const low = Math.max(w[2], this.surface.land(t.x + x, t.z + z) + 0.1); // the land may cover the foot of a window
          if (w[3] - low < 0.45 || this.built(t.x + x, (w[2] + w[3]) / 2, t.z + z, t, b)) continue;
          holes.push([w[0], w[1], low, w[3], false]);
        }
        if (door) holes.push(door);
        holes.sort((q, r) => q[0] - r[0]);
        let a = 0;
        for (const [h0, h1, lo, hi, isDoor] of holes) {
          outer(a, h0, y0, y1);
          lining(a, h0, f, c);
          outer(h0, h1, y0, lo);
          lining(h0, h1, f, lo);
          outer(h0, h1, hi, y1);
          lining(h0, h1, hi, c);
          a = h1;
          // the sides of the opening
          const [[p0, q0], [p1, q1]] = [at(h0), at(h1)];
          const [[r0, s0], [r1, s1]] = [at(h0, -WALL), at(h1, -WALL)];
          inn.quad([p0, lo, q0, r0, lo, s0, r0, hi, s0, p0, hi, q0], ux, 0, uz, wall);
          inn.quad([p1, lo, q1, r1, lo, s1, r1, hi, s1, p1, hi, q1], -ux, 0, -uz, wall);
          inn.quad([p0, lo, q0, p1, lo, q1, r1, lo, s1, r0, lo, s0], 0, 1, 0, isDoor ? 0x8f8b82 : wall);
          inn.quad([p0, hi, q0, p1, hi, q1, r1, hi, s1, r0, hi, s0], 0, -1, 0, wall);
          if (isDoor) this.leaves(inn, glass, o, at, [ux, uz], [s.nx, s.nz], h0, h1, lo, hi);
          else if (style !== 12) {
            const [[g0, k0], [g1, k1]] = [at(h0, -0.05), at(h1, -0.05)];
            glass.quad([g0, lo, k0, g1, lo, k1, g1, hi, k1, g0, hi, k0], s.nx, 0, s.nz, 0xffffff);
            const n = Math.max(1, Math.round((h1 - h0) / 0.9));
            for (let q = 1; q < n; q++) {
              const mid = h0 + ((h1 - h0) * q) / n;
              const [[b0, c0], [b1, c1]] = [at(mid - 0.025, -0.045), at(mid + 0.025, -0.045)];
              inn.quad([b0, lo, c0, b1, lo, c1, b1, hi, c1, b0, hi, c0], s.nx, 0, s.nz, 0xb9bebd);
            }
          }
        }
        outer(a, s.len, y0, y1);
        lining(a, s.len, f, c);
        // where two walls meet in an inner corner, their linings leave a gap: the back of the wall itself closes it
        for (const [e0, e1] of [[0, Math.min(0.3, s.len)], [Math.max(0, s.len - 0.3), s.len]] as const) {
          if (holes.some((h) => h[0] < e1 && h[1] > e0)) continue;
          const [[x0, z0], [x1, z1]] = [at(e0, -0.004), at(e1, -0.004)];
          inn.wall(x0, z0, x1, z1, f, f, c, c, -s.nx, -s.nz, inner);
        }
      }
      if (since < top) outer(0, s.len, since, top);
      // what one bumps into: the whole wall but the door
      const seg = (a: number, e: number, low: number, high: number) => {
        if (e - a < 0.02 || high - low < 0.02) return;
        const [[x0, z0], [x1, z1]] = [at(a), at(e)];
        o.walls.push({ x0, z0, x1, z1, low, high });
      };
      if (d) {
        seg(0, d.a, bottom, top);
        seg(d.b, s.len, bottom, top);
        seg(d.a, d.b, bottom, d.sill - 0.7);
        seg(d.a, d.b, d.sill + d.high, top);
      } else seg(0, s.len, bottom, top);
    });
    const g = new Group();
    for (const [mesher, material, shadow] of [[m, shellLook, true], [inn, indoor, false], [glass, panes[look.glass > 0.25 ? 1 : 0]!, false]] as const) {
      const geometry = mesher.geometry();
      if (!geometry) continue;
      const mesh = new Mesh(geometry, material);
      mesh.castShadow = shadow;
      mesh.receiveShadow = true;
      if (material === panes[0] || material === panes[1]) mesh.renderOrder = 18;
      g.add(mesh);
    }
    o.shell = g;
    o.group.add(g);
  }

  /** The front door stands open: one leaf of wood for a house, two of glass for other buildings. Steps outside when the floor is higher than the street. */
  private leaves(m: Mesher, glass: Mesher, o: Open, at: (a: number, d?: number) => [number, number], [ux, uz]: [number, number], [nx, nz]: [number, number], a: number, b: number, lo: number, hi: number): void {
    const { style } = o.plan.facts;
    const turn = Math.atan2(uz, ux); // wide along the wall
    const home = style === 3 || style === 4 || style === 15;
    if (style === 7 || style === 12) { // a shutter that is rolled up
      const [x, z] = at((a + b) / 2, -0.25);
      m.box(x, hi - 0.02, z, (b - a) / 2 + 0.1, 0.16, 0.3, turn, 0x9aa3a8, true);
    } else if (home) {
      const w = b - a - 0.06;
      const [x, z] = at(a + 0.05, -WALL - w / 2);
      m.box(x, lo + 0.02, z, 0.022, w / 2, hi - lo - 0.05, turn, [0x7a4a30, 0x3f5a4a, 0x8a6a4a, 0x5a3a2a][o.b % 4]!, true);
      const [hx, hz] = at(a + 0.09, -WALL - w + 0.08);
      m.box(hx, lo + 1, hz, 0.03, 0.05, 0.03, turn, 0xcfd6d6, true);
    } else for (const side of [0, 1]) {
      const w = (b - a) / 2 - 0.04;
      const [x, z] = at(side ? b - 0.04 : a + 0.04, -WALL - w / 2);
      glass.box(x, lo + 0.1, z, 0.012, w / 2, hi - lo - 0.18, turn, 0xffffff);
      for (const y of [lo + 0.02, hi - 0.1]) m.box(x, y, z, 0.022, w / 2, 0.08, turn, 0x8f999c, true);
      const [hx, hz] = at(side ? b - 0.09 : a + 0.09, -WALL - w + 0.1);
      m.box(hx, lo + 0.8, hz, 0.015, 0.015, 0.5, turn, 0xcfd6d6, true);
    }
    const up = lo - o.plan.door!.land;
    const [mx, mz] = at((a + b) / 2, 0.45);
    if (up > 0.12) {
      const n = Math.max(1, Math.round(up / 0.18));
      const deep = o.plan.porch ? o.plan.porch / n : 0.3;
      for (let i = 0; i < n; i++) m.box(mx + nx * (i * deep + deep / 2 - 0.45), lo - up - 0.4, mz + nz * (i * deep + deep / 2 - 0.45), (b - a) / 2 + 0.25, deep / 2 + 0.01, 0.4 + (up * (n - i)) / n - 0.01, turn, i % 2 ? 0xb5b1a6 : 0xbdb9ae);
    }
    m.box(mx - nx * 0.15, lo + 0.005, mz - nz * 0.15, Math.min(0.6, (b - a) / 2), 0.28, 0.012, turn, 0x5b5046); // the mat
    if (home) { const [lx, lz] = at(b + 0.25, 0.06); m.box(lx, hi - 0.15, lz, 0.07, 0.07, 0.2, turn, LAMP, true); }
  }

  /** One storey: floor, ceiling, walls, stairs, lifts and furniture. */
  private make(o: Open, k: number, full: boolean, old: Storey | null, here: { u: number; v: number }): Part {
    const p = o.plan;
    const { style, tall, ground } = p.facts;
    const st = old ?? p.storey(k);
    const m = new Mesher(true);
    const glass = new Mesher();
    const part: Part = { group: new Group(), walls: [], people: [], uses: [], storey: st, furnished: full, at: here };
    const y = p.floorY[k]!;
    const last = k + 1 === p.count;
    const top = last ? ground + tall - 0.1 : p.floorY[k + 1]! - 0.16;
    const turn = Math.atan2(p.uz, p.ux);
    const inner = INNER[style] ?? 0xf0eadd;
    const X = (u: number, v: number) => p.toX(u, v);
    const Z = (u: number, v: number) => p.toZ(u, v);
    const box = (u0: number, u1: number, v0: number, v1: number, y0: number, y1: number, c: number, under = true) => m.box(X((u0 + u1) / 2, (v0 + v1) / 2), y0, Z((u0 + u1) / 2, (v0 + v1) / 2), (u1 - u0) / 2, (v1 - v0) / 2, y1 - y0, turn, c, under);
    const seg = (u0: number, v0: number, u1: number, v1: number, low: number, high: number) => part.walls.push({ x0: X(u0, v0), z0: Z(u0, v0), x1: X(u1, v1), z1: Z(u1, v1), low, high });
    const block = (q: Box, low: number, high: number) => {
      seg(q.u0, q.v0, q.u1, q.v0, low, high);
      seg(q.u1, q.v0, q.u1, q.v1, low, high);
      seg(q.u1, q.v1, q.u0, q.v1, low, high);
      seg(q.u0, q.v1, q.u0, q.v0, low, high);
    };
    // ---- floor and ceiling, with a hole for the stairs
    const well = p.well();
    const slab = (at: number, hole: boolean, colour: number, up: boolean, cover: number) => {
      const rings = [...[...p.facts.rings, ...(p.facts.cut ?? [])].map((r) => Array.from(r as ArrayLike<number>)), ...(hole && well ? [[X(well.u0, well.v0), Z(well.u0, well.v0), X(well.u1, well.v0), Z(well.u1, well.v0), X(well.u1, well.v1), Z(well.u1, well.v1), X(well.u0, well.v1), Z(well.u0, well.v1)]] : [])];
      const flat = rings.flat();
      const holes: number[] = [];
      let n = 0;
      for (const r of rings.slice(0, -1)) holes.push((n += r.length / 2));
      const first = m.n;
      for (let i = 0; i < flat.length; i += 2) m.vertex(flat[i]!, at, flat[i + 1]!, 0, up ? 1 : -1, 0, colour, cover, 0, p.toU(flat[i]!, flat[i + 1]!), p.toV(flat[i]!, flat[i + 1]!));
      const t = fill(flat, holes);
      for (let i = 0; i < t.length; i += 3) {
        const [a, b, c] = [t[i]!, t[i + 1]!, t[i + 2]!];
        const ccw = (flat[b * 2]! - flat[a * 2]!) * (flat[c * 2 + 1]! - flat[a * 2 + 1]!) - (flat[c * 2]! - flat[a * 2]!) * (flat[b * 2 + 1]! - flat[a * 2 + 1]!) < 0;
        if (ccw === up) m.triangle(first + a, first + b, first + c);
        else m.triangle(first + a, first + c, first + b);
      }
    };
    slab(y, k > 0, FLOOR[style] ?? 0xb5b0a2, true, [2, 2, 2, 1, 1, 3, 2, 4, 2, 2, 2, 3, 4, 0, 2, 2][style] ?? 2);
    slab(top, !last, style === 7 || style === 12 ? 0xc3c4c0 : 0xf4f3ee, false, style === 5 || style === 6 || style === 10 || style === 8 ? 6 : 7);
    // floors of single rooms
    const tiles: Partial<Record<string, number>> = { bath: 0xd3dcdc, kitchen: 0xd9d3c6, hall: 0xc6c1b4, living: 0xbfa98a, bed: 0xb58f68, guest: 0x8d7f77, meeting: 0x7f8b92, aisle: 0xe6e2d8, shop: 0xd5cfc2, class: 0xbdb7a8 };
    for (const r of st.rooms) {
      const c = tiles[r.kind];
      const q = { u0: Math.max(r.u0, p.bounds.u0 + WALL), u1: Math.min(r.u1, p.bounds.u1 - WALL), v0: Math.max(r.v0, p.bounds.v0 + WALL), v1: Math.min(r.v1, p.bounds.v1 - WALL) };
      if (!c || !p.fits(q, -0.1) || (k && well && q.u0 < well.u1 && q.u1 > well.u0 && q.v0 < well.v1 && q.v1 > well.v0)) continue;
      const n = m.n;
      m.quad([X(q.u0, q.v0), y + 0.012, Z(q.u0, q.v0), X(q.u0, q.v1), y + 0.012, Z(q.u0, q.v1), X(q.u1, q.v1), y + 0.012, Z(q.u1, q.v1), X(q.u1, q.v0), y + 0.012, Z(q.u1, q.v0)], 0, 1, 0, c);
      const cover = r.kind === 'living' || r.kind === 'bed' ? 1 : r.kind === 'guest' || r.kind === 'meeting' ? 3 : 2;
      [[q.u0, q.v0], [q.u0, q.v1], [q.u1, q.v1], [q.u1, q.v0]].forEach(([u, v], i) => m.extra!.set([cover, 0, u!, v!], (n + i) * 4));
    }
    // lamps
    for (const r of st.rooms) {
      const [nu, nv] = [Math.max(1, Math.min(14, Math.round((r.u1 - r.u0) / 4.5))), Math.max(1, Math.min(14, Math.round((r.v1 - r.v0) / 4.5)))];
      for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
        const [u, v] = [r.u0 + ((i + 0.5) * (r.u1 - r.u0)) / nu, r.v0 + ((j + 0.5) * (r.v1 - r.v0)) / nv];
        if (!p.fits({ u0: u - 0.5, u1: u + 0.5, v0: v - 0.5, v1: v + 0.5 }, 0) || (p.stairs && p.onStairs(u, v))) continue;
        box(u - (style > 4 ? 0.6 : 0.16), u + (style > 4 ? 0.6 : 0.16), v - (style > 4 ? 0.09 : 0.16), v + (style > 4 ? 0.09 : 0.16), top - 0.05, top - 0.005, LAMP);
      }
    }
    // ---- walls inside
    const walled = m.n;
    for (const w of st.walls) this.inner(w, y, top, inner, box, glass, p, seg);
    skin(m, walled, y, top);
    // ---- stairs
    const s = p.stairs;
    if (s) {
      const W = s.wide * 2 + 0.1;
      const end = 1 + s.run + s.rest;
      const put = (s0: number, s1: number, t0: number, t1: number, y0: number, y1: number, c: number) => {
        const [a, b] = [p.stairAt(s0, t0), p.stairAt(s1, t1)];
        box(Math.min(a[0], b[0]), Math.max(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[1], b[1]), y0, y1, c);
      };
      const line = (s0: number, t0: number, s1: number, t1: number, low: number, high: number) => {
        const [a, b] = [p.stairAt(s0, t0), p.stairAt(s1, t1)];
        seg(a[0], a[1], b[0], b[1], low, high);
      };
      const ceil = last ? top : p.floorY[k + 1]!;
      for (const [s0, t0, s1, t1] of [[0, 0, end, 0], [0, W, end, W], [end, 0, end, W]] as const) {
        put(Math.min(s0, s1) - (s0 === s1 ? 0 : 0), Math.max(s0, s1) + (s0 === s1 ? 0.08 : 0), Math.min(t0, t1) - (t0 === t1 && t0 === 0 ? 0.08 : 0), Math.max(t0, t1) + (t0 === t1 && t0 > 0 ? 0.08 : 0), y, ceil, inner);
        line(s0, t0, s1, t1, y - 0.1, ceil + 0.05);
      }
      const spine = [s.wide + 0.01, s.wide + 0.09] as const;
      if (!last) {
        const [a, b] = [y, p.floorY[k + 1]!];
        const half = (a + b) / 2;
        const n = Math.max(3, Math.round((half - a) / 0.18));
        const [h, r] = [(half - a) / n, s.run / n];
        for (let i = 0; i < n; i++) {
          put(1 + i * r, 1 + (i + 1) * r + 0.02, 0, s.wide, Math.max(a, a + i * h - 0.12), a + (i + 1) * h, i % 2 ? 0xc4beb0 : 0xbab4a6);
          put(1 + s.run - (i + 1) * r - 0.02, 1 + s.run - i * r, s.wide + 0.1, W, half + i * h - 0.12, half + (i + 1) * h, i % 2 ? 0xc4beb0 : 0xbab4a6);
        }
        put(1 + s.run, end, 0, W, half - 0.14, half, 0xc4beb0);
        put(1, 1 + s.run, spine[0], spine[1], a, b, 0xe4e0d6);
        line(1, s.wide + 0.05, 1 + s.run, s.wide + 0.05, a - 0.1, b + 0.05);
        if (!k) {
          // nobody walks into the low space under the stairs
          put(1, 1.06, s.wide + 0.1, W, a, b - 0.2, inner);
          line(1, s.wide + 0.1, 1, W, a - 0.1, b - 0.5);
        }
      }
      if (last && k) {
        put(1, 1.05, 0, s.wide + 0.1, y, y + 1.05, 0x8f999c);
        line(1, 0, 1, s.wide + 0.05, y - 0.1, y + 1.05);
        put(1, 1 + s.run, spine[0], spine[1], y, y + 1.05, 0x8f999c);
      }
    }
    // ---- lifts
    for (const l of s ? p.lifts : []) {
      box(l.u0, l.u1, l.v0, l.v1, y, top, 0xd4d2ca, false);
      block(l, y - 0.1, top);
      liftDoor(m, p, l.fu - l.du * 0.8, l.fv - l.dv * 0.8, l.du, l.dv, y);
    }
    for (const c of p.cores) {
      box(c.u0, c.u1, c.v0, c.v1, y, top, 0xdedacf, false);
      block(c, y - 0.1, top);
    }
    if (p.cores.length) for (const l of p.lifts) for (const e of [0, 2.2]) liftDoor(m, p, l.fu - l.du * 0.8 + (l.dv ? e : 0), l.fv - l.dv * 0.8 + (l.du ? e : 0), l.du, l.dv, y);
    // ---- furniture
    if (full) {
      const f = new Furnisher(p, st, { m, people: part.people, use: (u, v, label, act) => part.uses.push({ x: X(u, v), y, z: Z(u, v), label, act }), solid: (u0, u1, v0, v1, at, high) => block({ u0, u1, v0, v1 }, at - 0.05, at + high) });
      f.high = top - y;
      f.view = { ...here, far: this.view };
      for (const r of st.rooms) f.room({ ...r, u0: Math.max(r.u0, p.bounds.u0 + WALL), u1: Math.min(r.u1, p.bounds.u1 - WALL), v0: Math.max(r.v0, p.bounds.v0 + WALL), v1: Math.min(r.v1, p.bounds.v1 - WALL) });
    }
    if (p.ramp && p.door!.storey === k) {
      const r = p.ramp;
      const n = Math.max(2, Math.round(r.high / 0.18));
      const w = (r.dv ? r.u1 - r.u0 : r.v1 - r.v0) / 2 - 0.05;
      for (let i = 0; i < n; i++) {
        const d = 0.5 + ((i + 0.5) * r.high) / 0.6 / n;
        const [u, v] = [p.door!.u + r.du * (i ? d : d / 2), p.door!.v + r.dv * (i ? d : d / 2)];
        const deep = i ? r.high / 0.6 / n / 2 + 0.02 : d / 2 + 0.1;
        box(u - (r.dv ? w : deep), u + (r.dv ? w : deep), v - (r.dv ? deep : w), v + (r.dv ? deep : w), y, y + (r.high * (n - i)) / n, 0xc4beb0, false);
      }
    }
    for (const [mesher, material] of [[m, indoor], [glass, panes[0]!]] as const) {
      const g = mesher.geometry();
      if (!g) continue;
      const mesh = new Mesh(g, material);
      mesh.receiveShadow = true;
      if (material !== indoor) mesh.renderOrder = 19;
      part.group.add(mesh);
    }
    o.group.add(part.group);
    return part;
  }

  /** A wall between two rooms, with its doors. */
  private inner(w: Inner, y: number, top: number, colour: number, box: (u0: number, u1: number, v0: number, v1: number, y0: number, y1: number, c: number, under?: boolean) => void, glass: Mesher, p: Plan, seg: (u0: number, v0: number, u1: number, v1: number, low: number, high: number) => void): void {
    const T = 0.05;
    const piece = (a: number, b: number, y0: number, y1: number, c: number, t = T) => (w.on === 'u' ? box(w.at - t, w.at + t, a, b, y0, y1, c) : box(a, b, w.at - t, w.at + t, y0, y1, c));
    const hit = (a: number, b: number) => (w.on === 'u' ? seg(w.at, a, w.at, b, y - 0.1, top) : seg(a, w.at, b, w.at, y - 0.1, top));
    const solid = (a: number, b: number) => {
      if (b - a < 0.02) return;
      hit(a, b);
      if (!w.glass || b - a < 0.3) return piece(a, b, y, top, colour);
      // a glass wall in a thin frame
      piece(a, b, y, y + 0.08, 0x5d6669, 0.03);
      piece(a, b, Math.min(top, y + 2.6), top, colour);
      for (let s = a; s < b; s += 1.5) piece(s, Math.min(b, s + 0.05), y, Math.min(top, y + 2.6), 0x5d6669, 0.03);
      const [u0, v0, u1, v1] = w.on === 'u' ? [w.at, a, w.at, b] : [a, w.at, b, w.at];
      const high = Math.min(top, y + 2.6);
      glass.quad([p.toX(u0, v0), y + 0.08, p.toZ(u0, v0), p.toX(u1, v1), y + 0.08, p.toZ(u1, v1), p.toX(u1, v1), high, p.toZ(u1, v1), p.toX(u0, v0), high, p.toZ(u0, v0)], w.on === 'u' ? p.ux : -p.uz, 0, w.on === 'u' ? p.uz : p.ux, 0xffffff);
    };
    let a = w.a;
    for (const d of [...w.doors].sort((q, r) => q.at - r.at)) {
      const [d0, d1] = [Math.max(a, d.at - d.w / 2), Math.min(w.b, d.at + d.w / 2)];
      if (d1 - d0 < 0.3) continue;
      solid(a, d0);
      const high = Math.min(top - 0.05, y + (d.open && d.w > 1.6 ? 2.6 : 2.08));
      piece(d0, d1, high, top, colour);
      for (const e of [d0, d1 - 0.04]) piece(e, e + 0.04, y, high, 0xd9d2c0, 0.065);
      if (!d.open) {
        // the leaf stands open against the wall behind it
        const wide = d1 - d0 - 0.1;
        const [q0, q1] = [w.at + 0.05, w.at + 0.05 + wide];
        if (w.on === 'u') box(q0, q1, d0 + 0.045, d0 + 0.08, y + 0.01, high - 0.02, 0xb89a74);
        else box(d0 + 0.045, d0 + 0.08, q0, q1, y + 0.01, high - 0.02, 0xb89a74);
      }
      a = d1;
    }
    solid(a, w.b);
  }

  /** Close a building: its flat walls come back. */
  private close(key: string, o: Open): void {
    if (o.saved && this.city.tiles.get(o.t.key) === o.t) {
      const index = o.t.houses!.geometry.getIndex() as BufferAttribute;
      (index.array as Uint16Array).set(o.saved, o.range[0]);
      index.addUpdateRange(o.range[0], o.range[1] - o.range[0]);
      index.needsUpdate = true;
    }
    drop(o.group);
    this.open.delete(key);
    this.dirty = true;
  }
  closeAll(): void {
    for (const [key, o] of this.open) this.close(key, o);
    this.dig();
  }

  /** Cut the land out of the open buildings: on a slope it would stand in the rooms. */
  private dig(): void {
    this.dirty = false;
    const list = [...this.open.values()].filter((o) => o.shell && !o.plan.onColumns);
    const at = mood.uPitAt.value;
    if (!list.length) return void at.set(0, 0, 1, 0);
    let [x0, z0, x1, z1] = [Infinity, Infinity, -Infinity, -Infinity];
    for (const o of list) {
      const b = Interiors.outline(o.t);
      [x0, z0, x1, z1] = [Math.min(x0, o.t.x + b[o.b * 4]!), Math.min(z0, o.t.z + b[o.b * 4 + 1]!), Math.max(x1, o.t.x + b[o.b * 4 + 2]!), Math.max(z1, o.t.z + b[o.b * 4 + 3]!)];
    }
    const size = Math.max(x1 - x0, z1 - z0, 20) + 2;
    [x0, z0] = [x0 - 1, z0 - 1];
    const n = 512;
    const cell = size / n;
    const data = this.pit.image.data as Uint8Array;
    data.fill(0);
    const hits: number[] = [];
    for (const o of list) {
      const rings = this.rings(o.t, o.b);
      const [ox, oz] = [o.t.x - x0, o.t.z - z0];
      const b = Interiors.outline(o.t);
      for (let j = Math.max(0, Math.floor((b[o.b * 4 + 1]! + oz) / cell)); j < n && j * cell < b[o.b * 4 + 3]! + oz; j++) {
        const z = (j + 0.5) * cell - oz;
        hits.length = 0;
        for (const r of rings) for (let i = 0, q = r.length - 2; i < r.length; q = i, i += 2) if (r[q + 1]! > z !== r[i + 1]! > z) hits.push(r[q]! + ((r[i]! - r[q]!) * (z - r[q + 1]!)) / (r[i + 1]! - r[q + 1]!) + ox);
        hits.sort((p, q) => p - q);
        for (let h = 0; h + 1 < hits.length; h += 2) for (let i = Math.max(0, Math.ceil(hits[h]! / cell - 0.5)); i < n && (i + 0.5) * cell < hits[h + 1]!; i++) data[j * n + i] = 255;
      }
    }
    this.pit.minFilter = this.pit.magFilter = LinearFilter;
    this.pit.needsUpdate = true;
    at.set(x0, z0, size, 1);
  }

  // ---- what a person stands on and bumps into
  private at(x: number, z: number): [Open, number, number] | null {
    for (const o of this.open.values()) {
      if (!o.shell) continue;
      const [q, w] = [x - o.t.x, z - o.t.z];
      const b = Interiors.outline(o.t);
      if (q < b[o.b * 4]! || q > b[o.b * 4 + 2]! || w < b[o.b * 4 + 1]! || w > b[o.b * 4 + 3]!) continue;
      const [u, v] = [o.plan.toU(q, w), o.plan.toV(q, w)];
      if (o.plan.has(u, v)) return [o, u, v];
    }
    return null;
  }
  /** Height of the floor inside an open building. undefined: not inside one. */
  floor(x: number, y: number, z: number, step: number): number | null | undefined {
    const f = this.at(x, z);
    if (!f) return this.steps(x, y, z, step);
    const [o, u, v] = f;
    const p = o.plan;
    if (y + step < p.floorY[0]! - (p.onColumns ? 0 : 1.5) || y > p.facts.ground + p.facts.tall + 0.5) return undefined;
    return p.floorAt(u, v, y + step) ?? p.floorY[0]!;
  }
  /** The steps in front of a door. */
  private steps(x: number, y: number, z: number, step: number): number | undefined {
    for (const o of this.open.values()) {
      const p = o.plan;
      const d = p.door;
      if (!p.porch || !d || !o.shell) continue;
      const s = p.shells[d.shell]!;
      const [dx, dz] = [x - o.t.x - d.x, z - o.t.z - d.z];
      const [out, side] = [dx * s.nx + dz * s.nz, Math.abs(dx * s.nz - dz * s.nx)];
      if (out < -0.1 || out > p.porch || side > (d.b - d.a) / 2 + 0.25) continue;
      const h = d.sill - (d.sill - d.land) * Math.max(0, out - 0.2) / (p.porch - 0.2);
      if (h <= y + step) return h;
    }
    return undefined;
  }
  /** Height of the ceiling over somebody inside, or null outdoors. */
  ceiling(x: number, y: number, z: number): number | null {
    const f = this.at(x, z);
    if (!f) return null;
    const p = f[0].plan;
    if (y < p.floorY[0]! - 0.8 || y > p.facts.ground + p.facts.tall) return null;
    const on = p.onStairs(f[1], f[2]);
    const k = p.storeyAt(y);
    if (on && on[0] > 0.9) return y + 2;
    return k + 1 < p.count ? p.floorY[k + 1]! - 0.16 : p.facts.ground + p.facts.tall - 0.1;
  }
  walls(x: number, z: number, r: number, test: (x0: number, z0: number, x1: number, z1: number, low: number, high: number) => void): void {
    for (const o of this.open.values()) {
      if (!o.shell && !o.foot.length) continue;
      const [q, w] = [x - o.t.x, z - o.t.z];
      const b = Interiors.outline(o.t);
      if (q < b[o.b * 4]! - r || q > b[o.b * 4 + 2]! + r || w < b[o.b * 4 + 1]! - r || w > b[o.b * 4 + 3]! + r) continue;
      const run = (list: Seg[]) => {
        for (const s of list) {
          if (Math.min(s.x0, s.x1) - r > q || Math.max(s.x0, s.x1) + r < q || Math.min(s.z0, s.z1) - r > w || Math.max(s.z0, s.z1) + r < w) continue;
          test(o.t.x + s.x0, o.t.z + s.z0, o.t.x + s.x1, o.t.z + s.z1, s.low, s.high);
        }
      };
      run(o.walls);
      run(o.foot);
      for (const part of o.parts.values()) run(part.walls);
    }
  }
  /** The open building the player is in. */
  where(me: { x: number; y: number; z: number }): { open: Open; storey: number } | null {
    const f = this.at(me.x, me.z);
    if (!f) return null;
    const p = f[0].plan;
    if (me.y < p.floorY[0]! - 1 || me.y > p.facts.ground + p.facts.tall) return null;
    return { open: f[0], storey: p.storeyAt(me.y) };
  }
  /** Everybody indoors near a place. */
  *people(me: { x: number; y: number; z: number }, far: number): Generator<Sitter> {
    for (const o of this.open.values()) for (const part of o.parts.values()) for (const q of part.people) {
      const [x, z] = [o.t.x + q.x, o.t.z + q.z];
      if (Math.abs(q.y - me.y) < 3.5 && Math.hypot(x - me.x, z - me.z) < far) yield { ...q, x, z };
    }
  }
  /** What one can do here: lifts, and stairs where they are only a door, and counters. */
  *uses(me: { x: number; y: number; z: number }): Generator<{ x: number; z: number; label: string; act: string; open: Open; storey: number }> {
    for (const o of this.open.values()) {
      const p = o.plan;
      const low = p.onColumns && me.y < p.floorY[0]! - 0.8;
      const k = low ? -1 : p.storeyAt(me.y);
      for (const l of p.lifts) yield { x: o.t.x + p.toX(l.fu, l.fv), z: o.t.z + p.toZ(l.fu, l.fv), label: 'Lift', act: 'lift', open: o, storey: k };
      if (!p.stairs && !p.lifts.length && p.count > 1 && p.door) yield { x: o.t.x + p.door.x - p.shells[p.door.shell]!.nx * 1.3, z: o.t.z + p.door.z - p.shells[p.door.shell]!.nz * 1.3, label: 'Stairs', act: 'lift', open: o, storey: k };
      for (const part of o.parts.values()) for (const u of part.uses) if (Math.abs(u.y - me.y) < 1.5) yield { x: o.t.x + u.x, z: o.t.z + u.z, label: u.label, act: u.act, open: o, storey: k };
    }
  }
  /** From a room to the street: the way to the front door and the place outside it. On other storeys: the way to the stairs or the lift, and no place outside. */
  wayOut(me: { x: number; y: number; z: number }): { p: number[]; outside: { x: number; y: number; z: number } | null } | null {
    const w = this.where(me);
    if (!w) return null;
    const { t, plan: p, parts } = w.open;
    const k = w.storey;
    const st = parts.get(k)?.storey ?? p.storey(k);
    const out = p.door?.storey === k;
    const goal = out ? p.arrive(k) : p.stairs ? { u: p.stairAt(-0.6, p.stairs.wide * 1.5)[0], v: p.stairAt(-0.6, p.stairs.wide * 1.5)[1] } : p.lifts[0] ? { u: p.lifts[0].fu, v: p.lifts[0].fv } : null;
    if (!goal) return null;
    const way = p.way(st, p.toU(me.x - t.x, me.z - t.z), p.toV(me.x - t.x, me.z - t.z), goal.u, goal.v) ?? [[goal.u, goal.v]];
    const list = [me.x, me.y, me.z];
    for (const [u, v] of way) list.push(t.x + p.toX(u!, v!), p.floorY[k]!, t.z + p.toZ(u!, v!));
    if (!out) return { p: list, outside: null };
    const d = p.door!;
    const s = p.shells[d.shell]!;
    const far = Math.max(1.4, p.porch + 0.5);
    const at = { x: t.x + d.x + s.nx * far, y: d.land, z: t.z + d.z + s.nz * far };
    list.push(t.x + d.x, d.sill, t.z + d.z, at.x, at.y, at.z);
    return { p: list, outside: at };
  }
  /** The open building that a place belongs to, for example a front door on its wall. */
  openAt(q: { x: number; z: number }): Open | null {
    for (const o of this.open.values()) if (this.away(o.t, o.b, q) < 1.6) return o;
    return null;
  }
  level(p: Plan, k: number): string {
    return `Level ${k + (p.onColumns ? 2 : 1)}`;
  }
  /** For example "Blk 123, level 4". */
  title(w: { open: Open; storey: number }): string {
    const { t, b, plan } = w.open;
    const text = t.tile.get('houseText');
    const [block, name] = [t.tile.text(text[b * 2]!), t.tile.text(text[b * 2 + 1]!)];
    return `${name || (block ? `Block ${block}` : HOUSES[plan.facts.style]!.name)}, ${this.level(plan, w.storey).toLowerCase()}`;
  }
  /** Where somebody steps out of the lift on a storey. -1 is the open ground floor of an HDB block. */
  landing(o: Open, k: number, near: { x: number; z: number }): { x: number; y: number; z: number; h: number } {
    const p = o.plan;
    const [x, z] = [near.x - o.t.x, near.z - o.t.z];
    const l = [...p.lifts].sort((a, b) => Math.hypot(p.toX(a.fu, a.fv) - x, p.toZ(a.fu, a.fv) - z) - Math.hypot(p.toX(b.fu, b.fv) - x, p.toZ(b.fu, b.fv) - z))[0];
    const at = l ? { u: l.fu, v: l.fv, du: l.du, dv: l.dv } : { ...(p.arrive(p.door?.storey ?? 0) ?? { u: 0, v: 0 }), du: 0, dv: 1 };
    const [dx, dz] = [at.du * p.ux - at.dv * p.uz, at.du * p.uz + at.dv * p.ux];
    return { x: o.t.x + p.toX(at.u, at.v), y: k < 0 ? p.facts.ground + 0.1 : p.floorY[k]! + 0.05, z: o.t.z + p.toZ(at.u, at.v), h: Math.atan2(dx, -dz) };
  }
}

/** Two steel leaves with a lamp above, and a button beside them. */
function liftDoor(m: Mesher, p: Plan, u: number, v: number, du: number, dv: number, y: number): void {
  const turn = Math.atan2(p.uz, p.ux);
  const at = (across: number, out: number, wide: number, thick: number, y0: number, high: number, c: number) => {
    const [a, b] = [u + du * out + (dv ? across : 0), v + dv * out + (du ? across : 0)];
    m.box(p.toX(a, b), y0, p.toZ(a, b), dv ? wide : thick, dv ? thick : wide, high, turn, c, true);
  };
  at(0, 0.015, 0.62, 0.02, y, 2.25, 0x6d7478);
  for (const s of [-0.27, 0.27]) at(s, 0.045, 0.255, 0.012, y + 0.02, 2.1, 0xaab2b5);
  at(0, 0.03, 0.2, 0.02, y + 2.32, 0.12, 0xffb347);
  at(0.8, 0.02, 0.06, 0.02, y + 1.05, 0.2, 0x3b4347);
}
/** Mark the upright faces built since `from` as walls, from the floor to the ceiling. */
function skin(m: Mesher, from: number, floor: number, top: number): void {
  for (let i = from; i < m.n; i++) if (!m.nor[i * 3 + 1]) m.extra!.set([5, m.pos[i * 3 + 1]! - floor, 0, top - floor], i * 4);
}
function drop(g: Group): void {
  g.removeFromParent();
  g.traverse((m) => (m as Mesh).geometry?.dispose());
}
