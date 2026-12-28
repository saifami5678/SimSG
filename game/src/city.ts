/** Loads the detailed tiles around the camera, builds them a little at a time, and throws them away when you fly on. */
import { BufferAttribute, BufferGeometry, ClampToEdgeWrapping, DataTexture, Group, LinearFilter, type Material, Mesh, NearestFilter, RedFormat, RGBAFormat, SRGBColorSpace, UnsignedByteType, type Vector3 } from 'three';
import { build, type Built, type MarkStyle, type Show, TILE } from './build';
import { ORIGIN_E, ORIGIN_N } from './geo';
import { COVER, dice, thing } from './look';
import * as mat from './materials';
import { fill, type Mesher } from './mesher';
import { arrow, type Batch, LIGHT_KIND, lightShape, STEP, zebra } from './pools';
import { signs } from './signs';
import { Packs, Tile, UNIT } from './tilefile';

export const GROUND_N = 51;
export const SEA_Y = -0.4;

export interface Loaded {
  key: string;
  tile: Tile;
  x: number;
  z: number;
  full: boolean;
  group: Group;
  under: Group;
  houses: Mesh | null;
  houseStart: number[];
  houseWalls: number[];
  heights: Float32Array;
  batches: Batch[];
  trees: Float32Array;
  cells: Float32Array;
  textures: { dispose(): void }[];
  /** Everything that can be stood on. */
  floors: Mesh[];
  ms: number;
}

/** Which tiles are drawn in detail right now, as a small picture: the simple far-away version is left out there. */
export class Mask {
  static readonly W = 128;
  static readonly H = 80;
  readonly data = new Uint8Array(Mask.W * Mask.H);
  readonly texture = new DataTexture(this.data, Mask.W, Mask.H, RedFormat, UnsignedByteType);

  constructor() {
    this.texture.minFilter = this.texture.magFilter = NearestFilter;
    this.texture.needsUpdate = true;
  }

  set(key: string, on: boolean): void {
    const [e, n] = key.split('_').map(Number) as [number, number];
    if (e < 0 || e >= Mask.W || n - 26 < 0 || n - 26 >= Mask.H) return;
    this.data[(n - 26) * Mask.W + e] = on ? 255 : 0;
    this.texture.needsUpdate = true;
  }
}
/** GLSL: is this place (world x, z) drawn in detail? */
export const MASK_GLSL = `uniform sampler2D uDetail;
bool detailed(vec2 p) { return texture2D(uDetail, vec2((p.x + ${ORIGIN_E}.0) / 500.0 / ${Mask.W}.0, ((${ORIGIN_N}.0 - p.y) / 500.0 - 26.0) / ${Mask.H}.0)).r > 0.5; }`;

const coverRgb = COVER.map(([, c]) => [c >> 16, (c >> 8) & 255, c & 255] as const);

export class City extends Group {
  readonly mask = new Mask();
  readonly underground = new Group();
  readonly tiles = new Map<string, Loaded>();
  /** Goes up whenever a tile comes or goes. */
  version = 0;
  readonly show: Show & { houses: boolean; below: boolean } = { houses: true, below: false, roads: true, paths: true, tracks: true, lanes: false };
  loading = 0;
  buildMs: number[] = [];
  private readonly asked = new Set<string>();
  private readonly ready: { key: string; tile: Tile }[] = [];
  private readonly empty = new Set<string>();

  constructor(private readonly packs: Packs, private readonly known: Set<string>, private readonly marks: MarkStyle[], public reach: { full: number; simple: number }, private readonly onReady: () => void) {
    super();
  }

  get missing(): boolean {
    return this.packs.missing > 0 && this.packs.loaded === 0;
  }

  /** Call every frame. Returns true when something changed. */
  update(eye: Vector3, budget = 14): boolean {
    let changed = false;
    const high = eye.y;
    const want = new Map<string, boolean>();
    const { full, simple } = this.reach;
    if (high < simple * 1.6) {
      const n = Math.ceil(simple / TILE);
      const [ce, cn] = [Math.floor((eye.x + ORIGIN_E) / TILE), Math.floor((ORIGIN_N - eye.z) / TILE)];
      for (let i = -n; i <= n; i++)
        for (let j = -n; j <= n; j++) {
          const key = `${ce + i}_${cn + j}`;
          if (!this.known.has(key) || this.empty.has(key)) continue;
          const [x0, z1] = [(ce + i) * TILE - ORIGIN_E, ORIGIN_N - (cn + j) * TILE];
          const d = Math.hypot(Math.max(x0 - eye.x, 0, eye.x - x0 - TILE), Math.max(z1 - TILE - eye.z, 0, eye.z - z1));
          const is = this.tiles.get(key);
          const slack = is ? 120 : 0;
          if (d < simple + slack) want.set(key, Math.hypot(d, high * 0.7) < full + (is?.full ? 90 : 0));
        }
    }
    for (const [key, t] of this.tiles) {
      if (!want.has(key)) {
        this.drop(t);
        changed = true;
      }
    }
    // nearest first
    const [x, z] = [eye.x, eye.z];
    const far = (key: string) => {
      const [e, n] = key.split('_').map(Number) as [number, number];
      return Math.hypot((e + 0.5) * TILE - ORIGIN_E - x, ORIGIN_N - (n + 0.5) * TILE - z);
    };
    for (const key of [...want.keys()].filter((k) => !this.tiles.has(k) && !this.asked.has(k)).sort((a, b) => far(a) - far(b))) {
      if (this.loading >= 6) break;
      this.asked.add(key);
      this.loading++;
      void this.packs.tile(key).then((tile) => {
        this.loading--;
        this.asked.delete(key);
        if (tile) this.ready.push({ key, tile });
        else this.empty.add(key);
        this.onReady();
      });
    }
    // build within the time we have in this frame
    const start = performance.now();
    this.ready.sort((a, b) => far(b.key) - far(a.key));
    while (this.ready.length && performance.now() - start < budget) {
      const r = this.ready.pop()!;
      if (want.has(r.key) && !this.tiles.has(r.key)) this.add_(r.key, r.tile, want.get(r.key)!);
      changed = true;
    }
    for (const [key, is] of want) {
      if (performance.now() - start >= budget) break;
      const t = this.tiles.get(key);
      if (t && t.full !== is) {
        this.drop(t);
        this.add_(key, t.tile, is);
        changed = true;
      }
    }
    if (changed) this.version++;
    return changed || this.ready.length > 0;
  }

  /** Height of the ground, or null where no detailed tile is loaded. */
  height(x: number, z: number): number | null {
    const t = this.tiles.get(`${Math.floor((x + ORIGIN_E) / TILE)}_${Math.floor((ORIGIN_N - z) / TILE)}`);
    if (!t) return null;
    const [u, v] = [(x - t.x) / 10, (t.z - z) / 10];
    const [i, j] = [Math.min(49, Math.floor(v)), Math.min(49, Math.floor(u))];
    const [a, b] = [v - i, u - j];
    const h = (r: number, c: number) => t.heights[r * GROUND_N + c]!;
    return h(i, j) * (1 - a) * (1 - b) + h(i + 1, j) * a * (1 - b) + h(i, j + 1) * (1 - a) * b + h(i + 1, j + 1) * a * b;
  }

  /** Build every loaded tile again, after a layer was switched on or off. */
  rebuild(): void {
    for (const t of [...this.tiles.values()]) {
      this.drop(t);
      this.ready.push({ key: t.key, tile: t.tile });
    }
    this.version++;
  }

  apply(): void {
    this.visible = !this.show.below;
    for (const t of this.tiles.values()) {
      if (t.houses) t.houses.visible = this.show.houses;
    }
  }

  private add_(key: string, tile: Tile, full: boolean): void {
    const start = performance.now();
    const made = build(tile, full, this.marks, this.show);
    const t: Loaded = {
      key, tile, x: tile.x, z: tile.z, full, group: new Group(), under: new Group(), houses: null, houseStart: made.houseStart, houseWalls: made.houseWalls, heights: new Float32Array(GROUND_N * GROUND_N), batches: [], trees: new Float32Array(0), cells: new Float32Array(0), textures: [], floors: [], ms: 0,
    };
    const put = (m: Mesher, material: Material, to: Group, order = 0): Mesh | null => {
      const g = m.geometry();
      if (!g) return null;
      const mesh = new Mesh(g, material);
      mesh.renderOrder = order;
      mesh.matrixAutoUpdate = false;
      mesh.receiveShadow = true;
      mesh.castShadow = order === 0 && to === t.group;
      to.add(mesh);
      return mesh;
    };
    const floor = (m: Mesh | null) => m && t.floors.push(m);
    this.ground(t, made);
    this.cap(t, made.under);
    this.plant(t);
    if (full) this.things(t, made);
    floor(put(made.solid, mat.solid, t.group));
    put(made.water, mat.waterMaterial, t.group);
    put(made.paint, mat.paint, t.group, 2);
    const rails = put(made.rails, mat.rails, t.group);
    if (rails) rails.castShadow = false;
    if (full || this.show.below) floor(put(made.under, mat.under, t.under)); // seen from above, only at tunnel mouths
    t.houses = put(made.houses, mat.houses, t.group);
    if (t.houses) t.houses.visible = this.show.houses;
    if (full) {
      const s = signs(tile);
      if (s) {
        s.renderOrder = 3;
        t.group.add(s);
        const m = s.material as Material & { map: { dispose(): void } };
        t.textures.push(m, m.map);
      }
    }
    for (const g of [t.group, t.under]) g.position.set(t.x, 0, t.z);
    this.add(t.group);
    this.underground.add(t.under);
    this.tiles.set(key, t);
    this.mask.set(key, true);
    t.ms = performance.now() - start;
    this.buildMs.push(t.ms);
  }

  private drop(t: Loaded): void {
    for (const g of [t.group, t.under]) {
      g.removeFromParent();
      for (const m of g.children as Mesh[]) m.geometry.dispose();
    }
    for (const x of t.textures) x.dispose();
    this.tiles.delete(t.key);
    this.mask.set(t.key, false);
  }

  /** The land: a 10 m grid with the holes cut out, coloured by what grows or stands there. */
  private ground(t: Loaded, made: Built): void {
    const [z, cover, none] = [t.tile.get('ground'), t.tile.get('cover'), t.tile.get('noCell')];
    if (!z.length) return;
    const N = GROUND_N;
    for (let i = 0; i < N * N; i++) t.heights[i] = z[i]! * UNIT;
    this.sink(t, made);
    const pos: number[] = [];
    const uv: number[] = [];
    const index: number[] = [];
    const nor: number[] = [];
    const h = t.heights;
    for (let i = 0; i < N; i++)
      for (let j = 0; j < N; j++) {
        pos.push(j * 10, h[i * N + j]!, -i * 10);
        uv.push((j * 2 + 0.5) / 101, (i * 2 + 0.5) / 101);
        const dx = (h[i * N + Math.min(N - 1, j + 1)]! - h[i * N + Math.max(0, j - 1)]!) / 20;
        const dn = (h[Math.min(N - 1, i + 1) * N + j]! - h[Math.max(0, i - 1) * N + j]!) / 20;
        const len = Math.hypot(dx, 1, dn);
        nor.push(-dx / len, 1 / len, dn / len);
      }
    for (let i = 0; i < 50; i++)
      for (let j = 0; j < 50; j++) {
        const c = i * 50 + j;
        if (none.length && none[c >> 3]! & (128 >> (c & 7))) continue;
        const a = i * N + j;
        index.push(a, a + 1, a + N + 1, a, a + N + 1, a + N);
      }
    this.sea(t, made);
    // the pieces around holes
    const [patch, ring] = [t.tile.get('patch'), t.tile.get('patchRing')];
    for (let r = 0, at = 0; r < ring.length; at += ring[r++]!) {
      const n = ring[r]!;
      const flat: number[] = [];
      const first = pos.length / 3;
      for (let k = 0; k < n; k++) {
        const [x, y, up] = [patch[(at + k) * 3]! * UNIT, patch[(at + k) * 3 + 1]! * UNIT, patch[(at + k) * 3 + 2]! * UNIT];
        pos.push(x, up, -y);
        uv.push((x / 5 + 0.5) / 101, (y / 5 + 0.5) / 101);
        nor.push(0, 1, 0);
        flat.push(x, y);
      }
      if (n === 4) {
        const ccw = (flat[2]! - flat[0]!) * (flat[5]! - flat[1]!) - (flat[4]! - flat[0]!) * (flat[3]! - flat[1]!) > 0;
        for (const k of ccw ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]) index.push(first + k);
      } else {
        const f = fillFlat(flat);
        for (const k of f) index.push(first + k);
      }
    }
    if (index.length) {
      const g = new BufferGeometry();
      g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
      g.setAttribute('normal', new BufferAttribute(new Float32Array(nor), 3));
      g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
      g.setIndex(new BufferAttribute(new Uint16Array(index), 1));
      const rgba = new Uint8Array(101 * 101 * 4);
      const seed = Math.round(t.x + t.z * 3);
      for (let i = 0; i < 101 * 101; i++) {
        const c = coverRgb[cover[i] || 1]!;
        const k = 0.93 + 0.12 * dice(seed + i);
        rgba[i * 4] = c[0] * k;
        rgba[i * 4 + 1] = c[1] * k;
        rgba[i * 4 + 2] = c[2] * k;
        rgba[i * 4 + 3] = 255;
      }
      const map = new DataTexture(rgba, 101, 101, RGBAFormat);
      map.colorSpace = SRGBColorSpace;
      map.minFilter = map.magFilter = LinearFilter;
      map.wrapS = map.wrapT = ClampToEdgeWrapping;
      map.needsUpdate = true;
      const m = mat.ground(map);
      t.textures.push(map, m);
      const mesh = new Mesh(g, m);
      mesh.matrixAutoUpdate = false;
      mesh.receiveShadow = true;
      t.floors.push(mesh);
      t.group.add(mesh);
    }
  }

  /** Tunnels and subways that lie just under the ground must not stick out of it. */
  private cap(t: Loaded, m: Mesher): void {
    const [N, h] = [GROUND_N, t.heights];
    if (!t.tile.get('ground').length) return;
    for (let k = 0; k < m.n * 3; k += 3) {
      const [x, y] = [Math.min(49.999, Math.max(0, m.pos[k] / 10)), Math.min(49.999, Math.max(0, -m.pos[k + 2] / 10))];
      const [j, i] = [Math.floor(x), Math.floor(y)];
      const [fx, fy] = [x - j, y - i];
      const e = fx > fy ? i * N + j + 1 : (i + 1) * N + j;
      const land = fx > fy ? h[i * N + j] * (1 - fx) + h[e] * (fx - fy) + h[(i + 1) * N + j + 1] * fy : h[i * N + j] * (1 - fy) + h[e] * (fy - fx) + h[(i + 1) * N + j + 1] * fx;
      if (m.pos[k + 1] > land - 0.06) m.pos[k + 1] = land - 0.06;
    }
  }

  /** The land grid is coarse. Where a corner of it would stick out above a road or a path, press it down a little. */
  private sink(t: Loaded, made: Built): void {
    const [N, h, m] = [GROUND_N, t.heights, made.solid];
    const at: number[] = [];
    for (let r = 0; r < made.walked.length; r += 2) for (let i = made.walked[r]; i < made.walked[r + 1]; i += 3) {
      const [a, b, c] = [m.index[i] * 3, m.index[i + 1] * 3, m.index[i + 2] * 3];
      if (m.nor[a + 1] < 100) continue;
      const long = Math.max(Math.hypot(m.pos[a] - m.pos[b], m.pos[a + 2] - m.pos[b + 2]), Math.hypot(m.pos[a] - m.pos[c], m.pos[a + 2] - m.pos[c + 2]), Math.hypot(m.pos[c] - m.pos[b], m.pos[c + 2] - m.pos[b + 2]));
      const n = Math.min(8, Math.ceil(long / 5));
      for (let u = 0; u <= n; u++) for (let v = 0; v <= n - u; v++) {
        const [p, q] = [u / n, v / n];
        const w = 1 - p - q;
        at.push(m.pos[a] * w + m.pos[b] * p + m.pos[c] * q, m.pos[a + 1] * w + m.pos[b + 1] * p + m.pos[c + 1] * q, m.pos[a + 2] * w + m.pos[b + 2] * p + m.pos[c + 2] * q);
      }
    }
    for (let round = 0; round < 3; round++) for (let k = 0; k < at.length; k += 3) {
      const [x, y] = [at[k] / 10, -at[k + 2] / 10];
      const [j, i] = [Math.floor(x), Math.floor(y)];
      if (j < 0 || i < 0 || j >= N - 1 || i >= N - 1) continue;
      const [fx, fy] = [x - j, y - i];
      // the same two triangles as the picture
      const [a, d] = [i * N + j, (i + 1) * N + j + 1];
      const e = fx > fy ? i * N + j + 1 : (i + 1) * N + j;
      const [wa, we, wd] = fx > fy ? [1 - fx, fx - fy, fy] : [1 - fy, fy - fx, fx];
      const over = h[a] * wa + h[e] * we + h[d] * wd - at[k + 1] + 0.07;
      if (over <= 0 || over > 1.8) continue;
      const s = over / (wa * wa + we * we + wd * wd);
      for (const [q, w] of [[a, wa], [e, we], [d, wd]]) {
        const [row, col] = [Math.floor(q / N), q % N];
        if (row && col && row < N - 1 && col < N - 1) h[q] -= s * w; // the border is shared with the next tile
      }
    }
  }

  /** Sea in the squares that reach down to it. The big sea outside stops at the detailed tiles, so it never floods a tunnel. */
  private sea(t: Loaded, made: Built): void {
    const h = t.heights;
    const N = GROUND_N;
    const wet = (i: number, j: number) => j < 50 && Math.min(h[i * N + j]!, h[i * N + j + 1]!, h[(i + 1) * N + j]!, h[(i + 1) * N + j + 1]!) < 0.1;
    for (let i = 0; i < 50; i++)
      for (let j = 0; j < 50; j++) {
        if (!wet(i, j)) continue;
        const from = j;
        while (wet(i, j + 1)) j++;
        made.water.quad([from * 10, SEA_Y, -i * 10, (j + 1) * 10, SEA_Y, -i * 10, (j + 1) * 10, SEA_Y, -(i + 1) * 10, from * 10, SEA_Y, -(i + 1) * 10], 0, 1, 0, 0);
      }
  }

  private plant(t: Loaded): void {
    const [p, info] = [t.tile.get('tree'), t.tile.get('treeInfo')];
    const n = p.length / 2;
    const out = new Float32Array(n * (STEP + 1));
    const cells: number[] = [];
    let last = -1;
    for (let i = 0; i < n; i++) {
      const [x, y] = [p[i * 2]! * UNIT, p[i * 2 + 1]! * UNIT];
      const k = i * (STEP + 1);
      const luck = dice(i * 7 + Math.round(t.x));
      const [r, c] = [Math.min(49, Math.floor(y / 10)), Math.min(49, Math.floor(x / 10))];
      out[k] = x;
      out[k + 1] = Math.min(t.heights[r * GROUND_N + c]!, t.heights[(r + 1) * GROUND_N + c + 1]!, t.heights[r * GROUND_N + c + 1]!, t.heights[(r + 1) * GROUND_N + c]!);
      out[k + 2] = -y;
      out[k + 3] = luck * 6.283;
      out[k + 4] = info[i * 2 + 1]! / 50;
      out[k + 5] = luck;
      out[k + 6] = info[i * 2]!;
      const cell = Math.floor(y / 25) * 100 + Math.floor(x / 25);
      if (cell !== last) {
        if (cells.length) cells[cells.length - 3] = i;
        cells.push(i, n, (Math.floor(x / 25) + 0.5) * 25, -(Math.floor(y / 25) + 0.5) * 25);
        last = cell;
      }
    }
    t.trees = out;
    t.cells = new Float32Array(cells);
  }

  private things(t: Loaded, made: Built): void {
    const [p, kind, turn, text] = [t.tile.get('thing'), t.tile.get('thingKind'), t.tile.get('thingTurn'), t.tile.get('thingText')];
    const lists = new Map<number, number[]>();
    const [ARROW, WORD, ZEBRA, SIGNAL] = [thing('arrow'), thing('word'), thing('zebra'), thing('signal')];
    for (let i = 0; i < kind.length; i++) {
      const [x, y, z] = [p[i * 3]! * UNIT, p[i * 3 + 2]! * UNIT, -p[i * 3 + 1]! * UNIT];
      const a = (turn[i]! / 128) * Math.PI;
      let k = kind[i]!;
      if (k === ARROW) arrow(made.paint, t.tile.text(text[i]!), x, y, z, a);
      else if (k === ZEBRA) zebra(made.paint, x, y, z, a, Number(t.tile.text(text[i]!)) || 6);
      if (k === ARROW || k === WORD || k === ZEBRA) continue;
      if (k === SIGNAL) k = LIGHT_KIND + lightShape(t.tile.text(text[i]!));
      let list = lists.get(k);
      if (!list) lists.set(k, (list = []));
      list.push(x, y, z, a, 1, 0);
    }
    t.batches = [...lists].map(([k, d]) => ({ kind: k, data: new Float32Array(d) }));
  }
}

function fillFlat(flat: number[]): number[] {
  const t = fill(flat, []);
  // point every triangle up
  for (let i = 0; i < t.length; i += 3) {
    const [a, b, c] = [t[i]! * 2, t[i + 1]! * 2, t[i + 2]! * 2];
    if ((flat[b]! - flat[a]!) * (flat[c + 1]! - flat[a + 1]!) - (flat[c]! - flat[a]!) * (flat[b + 1]! - flat[a + 1]!) < 0) [t[i + 1], t[i + 2]] = [t[i + 2]!, t[i + 1]!];
  }
  return t;
}

