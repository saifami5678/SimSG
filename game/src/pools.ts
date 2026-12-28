/** Trees, lamp posts and other small things that appear many thousands of times. Each kind is one shared shape, drawn many times at once. */
import { type BufferGeometry, DynamicDrawUsage, Group, InstancedBufferAttribute, InstancedMesh, MeshLambertMaterial, type Vector3 } from 'three';
import { PAINT, STEEL, THINGS, thing } from './look';
import { Mesher } from './mesher';
import type { Leaves } from './leaves';
import { solid } from './materials';

/** x, y, z, turn, size, and a tint for each thing on a tile. */
export interface Batch {
  kind: number;
  data: Float32Array;
}
export const STEP = 6;

class Pool {
  readonly mesh: InstancedMesh;
  count = 0;

  constructor(shape: BufferGeometry, material: MeshLambertMaterial, private room: number, tinted: boolean) {
    this.mesh = new InstancedMesh(shape, material, room);
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    if (tinted) this.mesh.instanceColor = new InstancedBufferAttribute(new Float32Array(room * 3), 3);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
  }

  put(d: Float32Array, i: number, dx: number, dz: number): void {
    if (this.count >= this.room) return;
    const [s, c, k] = [Math.sin(-d[i + 3]!), Math.cos(-d[i + 3]!), d[i + 4]!];
    this.mesh.instanceMatrix.array.set([c * k, 0, -s * k, 0, 0, this.mesh.instanceColor ? k * (0.88 + ((d[i + 5]! * 7.31) % 1) * 0.24) : k, 0, 0, s * k, 0, c * k, 0, d[i]! + dx, d[i + 1]!, d[i + 2]! + dz, 1], this.count * 16);
    const t = this.mesh.instanceColor;
    if (t) {
      const v = d[i + 5]!;
      t.array[this.count * 3] = 0.86 + v * 0.3;
      t.array[this.count * 3 + 1] = 0.9 + v * 0.18;
      t.array[this.count * 3 + 2] = 0.84 + v * 0.2;
    }
    this.count++;
  }

  done(): void {
    this.mesh.count = this.count;
    this.mesh.visible = this.count > 0;
    this.mesh.instanceMatrix.clearUpdateRanges();
    this.mesh.instanceMatrix.addUpdateRange(0, this.count * 16);
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }
}

function blob(m: Mesher, x: number, y: number, z: number, rx: number, ry: number, sides: number, rows: number, top: number, bottom: number, twist = 0): void {
  const mix = (k: number) => {
    const f = (a: number, b: number) => Math.round(a + (b - a) * k);
    return (f(bottom >> 16, top >> 16) << 16) | (f((bottom >> 8) & 255, (top >> 8) & 255) << 8) | f(bottom & 255, top & 255);
  };
  const first = m.n;
  for (let r = 0; r <= rows; r++) {
    const a = (r / rows) * Math.PI;
    for (let s = 0; s < sides; s++) {
      const b = ((s + r * 0.5) / sides) * Math.PI * 2 + twist;
      const [nx, ny, nz] = [Math.sin(a) * Math.cos(b), Math.cos(a), Math.sin(a) * Math.sin(b)];
      m.vertex(x + nx * rx, y + ny * ry, z + nz * rx, nx, ny * 0.8 + 0.2, nz, mix(1 - r / rows));
    }
  }
  for (let r = 0; r < rows; r++)
    for (let s = 0; s < sides; s++) {
      const [a, b] = [first + r * sides + s, first + r * sides + ((s + 1) % sides)];
      if (r > 0) m.triangle(a, b, a + sides);
      if (r < rows - 1) m.triangle(b, b + sides, a + sides);
    }
}

/** Trees are drawn 10 m tall and scaled. */
function tree(kind: number, near: boolean): BufferGeometry {
  const m = new Mesher();
  const [sides, rows] = near ? [7, 4] : [5, 2];
  const trunk = (r: number, h: number, c = 0x7a6a58) => {
    if (near) for (let k = 0; k < 4; k++) {
      const [a, b] = [(k / 4) * Math.PI * 2, ((k + 1) / 4) * Math.PI * 2];
      m.wall(Math.cos(a) * r, Math.sin(a) * r, Math.cos(b) * r, Math.sin(b) * r, -0.5, -0.5, h, h, Math.cos((a + b) / 2), Math.sin((a + b) / 2), c);
    } else m.box(0, -0.5, 0, r, r, h + 0.5, 0.6, c);
  };
  if (kind === 0) { // rain tree: a wide umbrella
    trunk(0.36, 6);
    blob(m, 0, 7.6, 0, 6.2, 2.2, sides + 1, rows, 0x7f9c52, 0x3f5a32);
    if (near) blob(m, 2.6, 8.4, 1.6, 3.2, 1.5, 6, 3, 0x8aa75a, 0x4b6838, 1);
  } else if (kind === 3) { // palm
    trunk(0.17, 8, 0x9a8a72);
    const n = near ? 9 : 6;
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2;
      const [c, s] = [Math.cos(a), Math.sin(a)];
      const p = (d: number, y: number, w: number): number[] => [c * d - s * w, y, s * d + c * w];
      const [l0, r0, l1, r1, tip] = [p(0.1, 8.3, 0.25), p(0.1, 8.3, -0.25), p(1.7, 9, 0.42), p(1.7, 9, -0.42), p(3.3, 7.4, 0)];
      for (const up of [1, -1]) {
        const v = [l0, r0, l1, r1, tip].map((q) => m.vertex(q[0]!, q[1]!, q[2]!, 0, up, 0, up > 0 ? 0x7da04f : 0x4f6d36));
        const t = (x: number, y: number, z: number) => (up > 0 ? m.triangle(v[x]!, v[y]!, v[z]!) : m.triangle(v[x]!, v[z]!, v[y]!));
        t(0, 2, 1);
        t(1, 2, 3);
        t(2, 4, 3);
      }
    }
  } else if (kind === 5) { // forest tree: tall, with a round top
    trunk(0.2, 6.5, 0x6d6152);
    blob(m, 0, 7.2, 0, 3.4, 3, sides, rows, 0x6f8f4a, 0x2f4a2b);
  } else if (kind === 6) blob(m, 0, 3.6, 0, 4.6, 4, sides, rows, 0x86a055, 0x4c6637);
  else if (kind === 7) {
    trunk(0.25, 4, 0x776a58);
    blob(m, 0, 6, 0, 4, 3.8, sides, rows, 0x7c9a55, 0x3d5835);
  } else if (kind === 2) { // yellow flame
    trunk(0.24, 5);
    blob(m, 0, 6.9, 0, 3.7, 3, sides, rows, 0xb3ad4e, 0x51692f);
  } else if (kind === 4) { // tembusu: a narrow cone
    trunk(0.24, 4);
    blob(m, 0, 6.2, 0, 2.7, 4, sides, rows, 0x7b9b52, 0x3b5631);
  } else { // angsana
    trunk(0.3, 5);
    blob(m, 0, 6.9, 0, 4.4, 3.1, sides, rows, 0x86a653, 0x425f33);
    if (near) blob(m, -1.7, 7.9, 1.2, 2.5, 2, 6, 3, 0x91b05b, 0x567440, 2);
  }
  return m.geometry()!;
}

/** Lamp posts by part of town: the usual one, an old-fashioned lantern, and a slim dark one for shopping and office streets. The value is the height of the light. */
export const LAMP_OLD = 90, LAMP_CITY = 91;
export const LAMP_HIGH: Partial<Record<number, number>> = { 0: 9, [LAMP_OLD]: 4.5, [LAMP_CITY]: 8.6 };

/** A round post between two points, thinner at its end. */
function rod(m: Mesher, a: [number, number, number], b: [number, number, number], r0: number, r1: number, colour: number, sides = 6): void {
  const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const l = Math.hypot(d[0]!, d[1]!, d[2]!) || 1;
  const [x, y, z] = [d[0]! / l, d[1]! / l, d[2]! / l];
  const e = Math.abs(y) > 0.9 ? [1, 0, 0] : [z / Math.hypot(x, z), 0, -x / Math.hypot(x, z)];
  const f = [y * e[2]! - z * e[1]!, z * e[0]! - x * e[2]!, x * e[1]! - y * e[0]!];
  const first = m.n;
  for (let i = 0; i <= sides; i++) {
    const t = (i / sides) * Math.PI * 2;
    const n = [0, 1, 2].map((k) => e[k]! * Math.cos(t) + f[k]! * Math.sin(t));
    m.vertex(a[0] + n[0]! * r0, a[1] + n[1]! * r0, a[2] + n[2]! * r0, n[0]!, n[1]!, n[2]!, colour);
    m.vertex(b[0] + n[0]! * r1, b[1] + n[1]! * r1, b[2] + n[2]! * r1, n[0]!, n[1]!, n[2]!, colour);
  }
  for (let i = 0; i < sides; i++) {
    const k = first + i * 2;
    // both ways round: thin things are seen from every side
    m.triangle(k, k + 2, k + 1);
    m.triangle(k + 1, k + 2, k + 3);
    m.triangle(k, k + 1, k + 2);
    m.triangle(k + 1, k + 3, k + 2);
  }
}

function lampPost(kind: number): BufferGeometry {
  const m = new Mesher();
  if (kind === LAMP_OLD) {
    const iron = 0x23312c;
    m.box(0, -0.3, 0, 0.2, 0.2, 0.75, 0, iron);
    rod(m, [0, 0.4, 0], [0, 0.95, 0], 0.15, 0.08, iron, 8);
    rod(m, [0, 0.95, 0], [0, 3.75, 0], 0.065, 0.05, iron, 8);
    rod(m, [0, 3.72, 0], [0, 3.86, 0], 0.12, 0.17, iron, 8);
    // a glass lantern with a small roof
    rod(m, [0, 3.86, 0], [0, 4.42, 0], 0.15, 0.24, 0xf3ead0, 6);
    for (let k = 0; k < 6; k++) {
      const t = (k / 6) * Math.PI * 2;
      rod(m, [Math.cos(t) * 0.155, 3.86, Math.sin(t) * 0.155], [Math.cos(t) * 0.25, 4.42, Math.sin(t) * 0.25], 0.012, 0.012, iron, 3);
    }
    rod(m, [0, 4.42, 0], [0, 4.7, 0], 0.32, 0.05, iron, 6);
    rod(m, [0, 4.7, 0], [0, 4.86, 0], 0.03, 0.01, iron, 4);
    rod(m, [-0.42, 3.4, 0], [0.42, 3.4, 0], 0.018, 0.018, iron, 4);
  } else if (kind === LAMP_CITY) {
    const dark = 0x3b4246;
    m.box(0, -0.3, 0, 0.17, 0.17, 0.55, 0, dark);
    rod(m, [0, 0.2, 0], [0, 8.6, 0], 0.095, 0.055, dark, 8);
    m.box(0.95, 8.62, 0, 1.05, 0.055, 0.05, 0, dark, true);
    m.box(1.55, 8.53, 0, 0.5, 0.12, 0.08, 0, 0xe9e7d6, true);
    // a banner hangs beside the pavement
    rod(m, [-0.06, 5.2, 0], [-0.75, 5.2, 0], 0.016, 0.016, dark, 4);
    rod(m, [-0.06, 3.5, 0], [-0.75, 3.5, 0], 0.016, 0.016, dark, 4);
    m.box(-0.42, 3.53, 0, 0.29, 0.008, 1.64, 0, 0xb8453a, true);
    m.box(-0.42, 4.2, 0, 0.2, 0.012, 0.32, 0, 0xf1ece0, true);
  } else {
    // the usual grey post of Singapore's roads, with a flat LED head on a curved arm
    const grey = 0xa9b0b0;
    m.box(0, -0.4, 0, 0.16, 0.16, 0.5, 0, 0x8d9494);
    rod(m, [0, 0, 0], [0, 8.3, 0], 0.105, 0.065, grey, 8);
    rod(m, [0, 8.3, 0], [0.45, 8.92, 0], 0.065, 0.055, grey, 6);
    rod(m, [0.45, 8.92, 0], [1.55, 9.08, 0], 0.055, 0.045, grey, 6);
    m.box(1.85, 9.02, 0, 0.42, 0.15, 0.07, 0, 0x8d9494, true);
    m.box(1.88, 8.99, 0, 0.3, 0.11, 0.035, 0, 0xf4f2e6, true);
    m.box(0.02, 1.1, -0.11, 0.05, 0.02, 0.5, 0, 0xe9d23c); // its number
  }
  return m.geometry()!;
}

/** Shapes for street furniture. Turn 0 looks north (-z). */
function furniture(kind: number): BufferGeometry | null {
  const m = new Mesher();
  const name = THINGS[kind];
  const pole = (h: number, r = 0.05, c = STEEL, x = 0, z = 0) => m.box(x, -0.3, z, r, r, h + 0.3, 0, c);
  switch (name) {
    case 'lamp': return lampPost(0);
    case 'bollard': m.box(0, -0.2, 0, 0.07, 0.07, 1.05, 0.4, 0xc7a23c); break;
    case 'control box': m.box(0, -0.1, 0, 0.45, 0.22, 1.35, 0, 0x9fb0a6); break;
    case 'mirror': pole(2.4); m.box(0, 2.2, -0.08, 0.4, 0.05, 0.75, 0, 0xc96a2e); m.box(0, 2.26, -0.13, 0.34, 0.03, 0.63, 0, 0xcfdde2); break;
    case 'taxi stand': pole(2.6); m.box(0, 2.1, 0, 0.32, 0.04, 0.6, 0, 0x2f7a4d); break;
    case 'bench': m.box(0, 0.42, 0, 0.8, 0.22, 0.07, 0, 0x9a7651, true); m.box(-0.6, -0.1, 0, 0.05, 0.18, 0.52, 0, STEEL); m.box(0.6, -0.1, 0, 0.05, 0.18, 0.52, 0, STEEL); break;
    case 'bin': m.box(0, -0.05, 0, 0.26, 0.26, 1, 0, 0x3f7f57); break;
    case 'vending': m.box(0, 0, 0, 0.5, 0.42, 1.85, 0, 0xb5493d); m.box(0, 0.7, -0.44, 0.36, 0.02, 0.95, 0, 0x26343a); break;
    case 'post box': m.box(0, 0, 0, 0.26, 0.24, 1.3, 0, 0xe8e6df); m.box(0, 0.95, -0.25, 0.16, 0.02, 0.05, 0, 0x33383a); break;
    case 'hydrant': m.box(0, -0.1, 0, 0.13, 0.13, 0.85, 0.4, 0xc8432f); break;
    case 'bicycle rack': for (let k = 0; k < 5; k++) m.box(k * 0.6 - 1.2, -0.1, 0, 0.03, 0.4, 0.85, 0, STEEL); break;
    case 'flagpole': m.box(0, 0, 0, 0.05, 0.05, 9, 0, 0xd7dbdc); break;
    case 'water cooler': m.box(0, 0, 0, 0.2, 0.2, 1, 0, 0xb9c3c6); break;
    case 'picnic table': m.box(0, 0.7, 0, 0.8, 0.4, 0.06, 0, 0x9a7651, true); m.box(0, 0.4, 0.65, 0.8, 0.15, 0.05, 0, 0x9a7651, true); m.box(0, 0.4, -0.65, 0.8, 0.15, 0.05, 0, 0x9a7651, true); m.box(0, 0, 0, 0.1, 0.3, 0.7, 0, STEEL); break;
    case 'name sign': m.box(0, -0.3, 0, 0.035, 0.035, 3.1, 0, STEEL); break;
    case 'speed sign': case 'no entry': m.box(0, -0.3, 0, 0.035, 0.035, 2.75, 0, STEEL); break;
    case 'bus stop': // the road is on the right-hand side; the shelter is open towards it
      for (const z of [-2.6, 2.6]) { m.box(-0.75, -0.2, z, 0.06, 0.06, 2.75, 0, 0x5d7486); m.box(0.5, -0.2, z, 0.06, 0.06, 2.75, 0, 0x5d7486); }
      m.box(-0.1, 2.5, 0, 1.25, 3.1, 0.14, 0, 0xd5dcdd, true);
      m.box(-0.78, 0.35, 0, 0.03, 2.5, 1.7, 0, 0xa9c5cc);
      m.box(-0.45, 0.45, 0, 0.18, 2, 0.08, 0, 0x8f999c, true);
      m.box(0, -0.3, -3.4, 0.045, 0.045, 3.5, 0, 0x26415c);
      break;
    default: return null;
  }
  return m.geometry();
}

const LIGHTS = ['ground signal', 'overhead signal', 'walk signal', 'beacon', 'other signal'] as const;
/** LTA's names for signal heads, sorted into five shapes. */
export function lightShape(text: string): number {
  if (/^Pedestrian|Bicycle|Count Down/.test(text)) return 2;
  if (/Overhead|Ovelhead/.test(text)) return 1;
  if (/Beacon|Amber/.test(text)) return 3;
  if (/Ground|RAG|Filter|B-Signal/.test(text)) return 0;
  return 4;
}
function light(kind: number): BufferGeometry {
  const m = new Mesher();
  const head = (y: number, n: number) => {
    m.box(0, y, 0, 0.17, 0.12, 0.34 * n + 0.08, 0, 0x22282a);
    // the glass is dark: the lamp that is on now is drawn by the game
    const c = n === 3 ? [0x1d4a33, 0x5c4520, 0x5a221c] : [0x1d4a33, 0x5a221c];
    c.forEach((v, k) => {
      m.box(0, y + 0.07 + k * 0.34, -0.13, 0.1, 0.02, 0.24, 0, v);
      m.box(0, y + 0.31 + k * 0.34, -0.2, 0.13, 0.1, 0.02, 0, 0x181d1f);
    });
  };
  if (kind === 0) { m.box(0, -0.3, 0, 0.05, 0.05, 2.6, 0, 0x4b5558); head(2.2, 3); }
  else if (kind === 1) { m.box(0, 5.1, 0, 0.04, 0.04, 1.6, 0, 0x4b5558); head(5.2, 3); }
  else if (kind === 2) { m.box(0, -0.3, 0, 0.045, 0.045, 2.4, 0, 0x4b5558); head(2, 2); }
  else if (kind === 3) { for (let k = 0; k < 5; k++) m.box(0, k * 0.5, 0, 0.05, 0.05, 0.5, 0, k % 2 ? 0xf0f0ea : 0x2a2e30); blob(m, 0, 2.75, 0, 0.24, 0.24, 6, 4, 0xf0b63a, 0xd98f26); }
  else m.box(0, 2, 0, 0.2, 0.1, 0.4, 0, 0x33393b);
  return m.geometry()!;
}
export const LIGHT_KIND = 100;

export class Pools extends Group {
  private readonly nearTrees: Pool[];
  private readonly farTrees: Pool[];
  private readonly things = new Map<number, Pool>();
  private readonly at = { x: Infinity, z: Infinity, tiles: -1 };
  trees = true;
  furniture = true;
  drawnTrees = 0;

  constructor(private readonly quality: { near: number; far: number; room: number }, leaves: Leaves | null = null) {
    super();
    const bark = new MeshLambertMaterial({ vertexColors: true });
    this.nearTrees = Array.from({ length: 8 }, (_, k) => new Pool(leaves ? leaves.near[k]! : tree(k, true), leaves ? leaves.nearMaterial : bark, Math.ceil(quality.room / 3), true));
    this.farTrees = Array.from({ length: 8 }, (_, k) => new Pool(leaves ? leaves.far[k]! : tree(k, false), leaves ? leaves.farMaterial : bark, k === 5 ? quality.room * 2 : quality.room, true));
    for (const p of [...this.nearTrees, ...this.farTrees]) this.add(p.mesh);
    THINGS.forEach((_, k) => {
      const g = furniture(k);
      if (g) this.things.set(k, new Pool(g, solid, k === thing('bollard') ? 6000 : 3000, false));
    });
    for (const k of [LAMP_OLD, LAMP_CITY]) this.things.set(k, new Pool(lampPost(k), solid, 1500, false));
    LIGHTS.forEach((_, k) => this.things.set(LIGHT_KIND + k, new Pool(light(k), solid, 2500, false)));
    for (const p of this.things.values()) this.add(p.mesh);
  }

  /** Choose what is close enough. Only done again after moving, or when a tile came or went. */
  update(eye: Vector3, tiles: { x: number; z: number; full: boolean; batches: Batch[]; trees: Float32Array; cells: Float32Array }[], version: number): void {
    if (Math.hypot(eye.x - this.at.x, eye.z - this.at.z) < 25 && this.at.tiles === version) return;
    Object.assign(this.at, { x: eye.x, z: eye.z, tiles: version });
    const all = [...this.nearTrees, ...this.farTrees, ...this.things.values()];
    for (const p of all) p.count = 0;
    const [near, far] = [this.quality.near, this.quality.far];
    for (const t of tiles) {
      if (this.trees) {
        // trees come sorted in small squares: [first, last + 1, middle x, middle z]
        for (let c = 0; c < t.cells.length; c += 4) {
          const d = Math.hypot(t.x + t.cells[c + 2]! - eye.x, t.z + t.cells[c + 3]! - eye.z, eye.y * 0.6);
          if (d > far) continue;
          // thin out with distance, always the same trees
          const skip = d > far * 0.75 ? 3 : d > far * 0.5 ? 2 : 1;
          const pool = d < near ? this.nearTrees : this.farTrees;
          for (let i = t.cells[c]!; i < t.cells[c + 1]!; i += skip) {
            const k = i * (STEP + 1);
            pool[t.trees[k + 6]!]!.put(t.trees, k, t.x, t.z);
          }
        }
      }
      if (this.furniture && t.full) {
        for (const b of t.batches) {
          const pool = this.things.get(b.kind);
          if (!pool) continue;
          for (let i = 0; i < b.data.length; i += STEP) if (Math.hypot(t.x + b.data[i]! - eye.x, t.z + b.data[i + 2]! - eye.z, eye.y * 0.5) < near * 1.8) pool.put(b.data, i, t.x, t.z);
        }
      }
    }
    for (const p of all) p.done();
    this.drawnTrees = [...this.nearTrees, ...this.farTrees].reduce((n, p) => n + p.count, 0);
  }

  refresh(): void {
    this.at.tiles = -1;
  }
}

/** Arrows on the road, from LTA's list of arrow kinds. Drawn 4 m long. */
export function arrow(m: Mesher, kind: string, x: number, y: number, z: number, turn: number): void {
  const [fx, fz] = [Math.sin(turn), -Math.cos(turn)];
  const [rx, rz] = [-fz, fx];
  const tri = (...p: [number, number][]): void => {
    const v = p.map(([r, f]) => m.vertex(x + rx * r + fx * f, y + 0.045, z + rz * r + fz * f, 0, 1, 0, PAINT[/Yellow/.test(kind) ? 1 : 0]!, 0, 0, 0));
    for (let i = 1; i + 1 < v.length; i++) m.triangle(v[0]!, v[i]!, v[i + 1]!);
  };
  const has = (w: string) => kind.includes(w);
  const [left, right, straight] = [has('Lt'), has('Right') || has('Rt'), has('St')];
  const w = 0.08;
  tri([-w, -2], [w, -2], [w, straight ? 1 : 0.4], [-w, straight ? 1 : 0.4]);
  if (straight || !(left || right)) tri([-0.3, 0.9], [0.3, 0.9], [0, 2]);
  for (const s of [left ? -1 : 0, right ? 1 : 0]) {
    if (!s) continue;
    const y0 = straight ? -0.7 : 0.4;
    const box: [number, number][] = [[0, y0 - 0.2], [0.55 * s, y0 + 0.25], [0.55 * s, y0 + 0.5], [0, y0 + 0.1]];
    tri(...(s > 0 ? box : box.reverse()));
    const tip: [number, number][] = [[0.5 * s, y0 - 0.1], [1.05 * s, y0 + 0.42], [0.5 * s, y0 + 0.92]];
    tri(...(s > 0 ? tip : tip.reverse()));
  }
}

export function zebra(m: Mesher, x: number, y: number, z: number, turn: number, wide: number): void {
  const [fx, fz] = [Math.sin(turn), -Math.cos(turn)];
  const [rx, rz] = [-fz, fx];
  for (let r = -wide / 2 + 0.3; r < wide / 2 - 0.3; r += 1.2) {
    const v = ([[r, -1.5], [r + 0.6, -1.5], [r + 0.6, 1.5], [r, 1.5]] as const).map(([a, f]) => m.vertex(x + rx * a + fx * f, y + 0.04, z + rz * a + fz * f, 0, 1, 0, 0xf4f4ee, 0, 0, 0));
    m.triangle(v[0]!, v[1]!, v[2]!);
    m.triangle(v[0]!, v[2]!, v[3]!);
  }
}
