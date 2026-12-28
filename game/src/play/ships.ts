/** Boats and ships: bumboats and ferries that sail and can be boarded, container ships and tankers at the quays and at anchor, and the cranes of the port. */
import { BufferAttribute, BufferGeometry, DynamicDrawUsage, Euler, Group, InstancedMesh, Matrix4, MeshLambertMaterial, Quaternion, Vector3 } from 'three';
import { SEA_Y } from '../city';
import { outdoor } from '../materials';
import { Mesher } from '../mesher';
import { type BoatPose, type Harbour, type Hull, type Sailing } from '../sim/boats';
import { luck, pick } from '../sim/core';

const paint = new MeshLambertMaterial({ vertexColors: true });
paint.onBeforeCompile = (s) => outdoor(s);
const foam = new MeshLambertMaterial({ color: 0xf2f7f8, transparent: true, opacity: 0.55, depthWrite: false });

export interface Place { x: number; y: number; z: number; turn: number; stand: boolean }
export interface BoatKind { long: number; wide: number; seats: Place[]; you: Place }

/** A hull: pointed in front, square behind. `deck` and `keel` are heights above the water; the front rises by `sheer`. */
function hull(m: Mesher, L: number, B: number, deck: number, keel: number, sheer: number, colour: number, below: number, floor: number, x0 = 0, bow = 0.34, rail = 0): void {
  const N = 14;
  const at = (i: number): { z: number; b: number; y: number } => {
    const t = i / N; // 0 at the bow
    const k = Math.min(1, t / bow);
    return { z: (t - 0.5) * L, b: (B / 2) * Math.max(0.02, 1 - (1 - k) ** 2.2) * (t > 0.85 ? 1 - (t - 0.85) * 0.5 : 1), y: deck + sheer * (1 - k) ** 2 };
  };
  for (let i = 0; i < N; i++) {
    const [a, b] = [at(i), at(i + 1)];
    for (const s of [-1, 1]) {
      const n = new Vector3(s * (b.z - a.z), 0, -(b.b - a.b)).normalize();
      const put = (y0: number, y1: number, z1: number, k0: number, k1: number, c: number) => {
        const p = [x0 + s * a.b * k0, y0, a.z, x0 + s * b.b * k0, y0, b.z, x0 + s * b.b * k1, z1, b.z, x0 + s * a.b * k1, y1, a.z];
        m.quad(s > 0 ? [...p.slice(3, 6), ...p.slice(0, 3), ...p.slice(9, 12), ...p.slice(6, 9)] : p, n.x, 0.1, n.z, c);
      };
      put(keel, 0.25, 0.25, 0.72, 0.92, below);
      put(0.25, a.y + rail, b.y + rail, 0.92, 1, colour);
      if (rail) {
        const p = [x0 + s * a.b * 0.97, a.y, a.z, x0 + s * b.b * 0.97, b.y, b.z, x0 + s * b.b, b.y + rail, b.z, x0 + s * a.b, a.y + rail, a.z];
        m.quad(s > 0 ? p : [...p.slice(3, 6), ...p.slice(0, 3), ...p.slice(9, 12), ...p.slice(6, 9)], -n.x, 0.2, -n.z, colour);
      }
    }
    m.quad([x0 - b.b, b.y, b.z, x0 + b.b, b.y, b.z, x0 + a.b, a.y, a.z, x0 - a.b, a.y, a.z], 0, 1, 0, floor);
  }
  const e = at(N);
  m.quad([x0 - e.b, keel, e.z, x0 + e.b, keel, e.z, x0 + e.b, e.y + rail, e.z, x0 - e.b, e.y + rail, e.z], 0, 0, 1, colour);
  if (rail) m.quad([x0 + e.b, e.y, e.z - 0.02, x0 - e.b, e.y, e.z - 0.02, x0 - e.b, e.y + rail, e.z - 0.02, x0 + e.b, e.y + rail, e.z - 0.02], 0, 0, -1, colour);
}
const sit = (x: number, y: number, z: number, turn: number): Place => ({ x, y, z, turn, stand: false });

/** A wooden boat for twelve, with a roof, benches along the sides, old tyres and a painted bow. */
function bumboat(m: Mesher): BoatKind {
  const [L, B] = [11.5, 3.5];
  hull(m, L, B, 0.62, -0.5, 0.75, 0x7a4a2c, 0x3f5f4a, 0xa98458, 0, 0.4, 0.42);
  for (const s of [-1, 1]) {
    m.box(s * 1.28, 0.62, 0.7, 0.24, 2.7, 0.42, 0, 0xb98a5a);
    for (let k = 0; k < 4; k++) m.box(s * 1.5, 0.95, -1.9 + k * 1.75, 0.045, 0.045, 1.62, 0, 0xe4dfd2);
    for (let k = 0; k < 3; k++) m.box(s * 1.79, 0.45, -1.2 + k * 1.8, 0.07, 0.3, 0.55, 0, 0x202325);
    m.box(s * 1.55, 1.75, 0.7, 0.03, 2.75, 0.05, 0, 0x2a6fb8);
  }
  m.box(0, 2.55, 0.75, 1.75, 2.9, 0.08, 0, 0xe9e6dc, true);
  m.box(0, 2.5, -2.1, 1.75, 0.05, 0.2, 0, 0xc8432f);
  // the place of the boatman, behind
  m.box(0.55, 0.62, 4.3, 0.42, 0.3, 0.85, 0, 0x2f7a52, true);
  m.box(-0.4, 0.62, 4.6, 0.5, 0.45, 0.5, 0, 0x8d969b, true);
  for (const s of [-1, 1]) m.quad([s * 0.95, 0.95, -4.55, s * 0.6, 0.98, -5.05, s * 0.6, 1.35, -5.05, s * 0.95, 1.32, -4.55], s * 0.85, 0, -0.5, 0xf4f4f0);
  const seats: Place[] = [];
  for (let k = 0; k < 6; k++) for (const s of [-1, 1]) seats.push(sit(s * 1.24, 0.66, -1.6 + k * 0.86, -s * Math.PI / 2));
  return { long: L, wide: B, seats, you: seats[1]! };
}
/** A ferry for the islands: a closed cabin below, benches in the open above. */
function ferry(m: Mesher): BoatKind {
  const [L, B] = [24, 6.4];
  hull(m, L, B, 1.35, -0.9, 0.9, 0xf2f3f1, 0x1c3f78, 0x8f9da3, 0, 0.36, 0.25);
  m.box(0, 1.35, 0.8, 2.75, 8.2, 2.25, 0, 0xf4f5f3, false);
  for (const s of [-1, 1]) m.box(s * 2.76, 2.15, 0.6, 0.02, 7.4, 0.85, 0, 0x33464f);
  m.box(0, 2.15, -7.42, 2.3, 0.02, 0.85, 0, 0x33464f);
  m.box(0, 3.6, 1.6, 2.85, 7.6, 0.1, 0, 0x7f8b8a, true);
  m.box(0, 1.6, 0.8, 2.78, 8.22, 0.18, 0, 0xe0a83a);
  const seats: Place[] = [];
  for (let r = 0; r < 8; r++) for (const s of [-1, 1]) {
    m.box(s * 1.45, 4.05, -2.8 + r * 1.15, 1.05, 0.22, 0.06, 0, 0x2a6fb8, true);
    m.box(s * 1.45, 4.1, -2.58 + r * 1.15, 1.05, 0.03, 0.42, 0, 0x2a6fb8, true);
    for (const x of [-0.95, 0.95]) m.box(s * 1.45 + x, 3.7, -2.8 + r * 1.15, 0.03, 0.2, 0.35, 0, 0x8d969b);
    for (const x of [-0.7, 0, 0.7]) seats.push(sit(s * 1.45 + x, 3.73, -2.8 + r * 1.15, 0));
  }
  // rails, the roof over the back half, and the bridge
  for (const s of [-1, 1]) for (const y of [4.1, 4.55]) m.box(s * 2.78, y, 1.6, 0.025, 7.5, 0.04, 0, 0xdfe3e4);
  for (const s of [-1, 1]) for (let k = 0; k < 8; k++) m.box(s * 2.78, 3.7, -5.6 + k * 2.1, 0.03, 0.03, 0.9, 0, 0xdfe3e4);
  for (const s of [-1, 1]) for (const z of [2, 5, 8.6]) m.box(s * 2.6, 3.7, z, 0.05, 0.05, 2.15, 0, 0xdfe3e4);
  m.box(0, 5.85, 5.2, 2.85, 3.9, 0.1, 0, 0xf2f3f1, true);
  m.box(0, 3.7, -4.9, 1.7, 1.1, 1.9, 0, 0xf4f5f3);
  m.box(0, 4.5, -6.02, 1.5, 0.02, 0.8, 0, 0x26363e);
  for (const s of [-1, 1]) m.box(s * 1.71, 4.5, -4.95, 0.02, 0.85, 0.8, 0, 0x26363e);
  m.box(0, 5.6, -4.6, 0.05, 0.05, 2, 0, 0xc9cfd0);
  return { long: L, wide: B, seats, you: seats[20]! };
}
/** A fast ferry with two hulls. */
function fast(m: Mesher): BoatKind {
  const [L, B] = [36, 9.4];
  for (const s of [-1, 1]) hull(m, L, 2.7, 1.9, -1, 0.7, 0xf2f3f1, 0xa3221e, 0x8f9da3, s * 3.2, 0.42);
  m.box(0, 1.5, 1.4, 4.2, 15.2, 0.5, 0, 0xe4e7e7, true);
  m.box(0, 2, 1.8, 4.3, 13.6, 2.4, 0, 0xf4f5f3);
  for (const s of [-1, 1]) m.box(s * 4.31, 2.8, 1.6, 0.02, 12.6, 0.95, 0, 0x28373f);
  m.quad([-3.9, 2.4, -11.85, 3.9, 2.4, -11.85, 3.6, 4.3, -10.4, -3.6, 4.3, -10.4], 0, 0.5, -0.86, 0x28373f);
  m.quad([3.9, 2.4, -11.85, -3.9, 2.4, -11.85, -3.6, 4.3, -10.4, 3.6, 4.3, -10.4], 0, 0.5, -0.86, 0x28373f);
  m.box(0, 4.4, 3.4, 4.4, 11.8, 0.1, 0, 0x7f8b8a, true);
  m.box(0, 2.35, 1.8, 4.33, 13.62, 0.22, 0, 0xc8432f);
  m.box(0, 4.5, -5.4, 2.4, 2.1, 1.9, 0, 0xf4f5f3);
  m.box(0, 5.2, -7.52, 2.2, 0.02, 0.9, 0, 0x26363e);
  const seats: Place[] = [];
  for (let r = 0; r < 9; r++) for (const s of [-1, 1]) {
    m.box(s * 2.2, 4.85, -1.4 + r * 1.2, 1.5, 0.22, 0.06, 0, 0x3d5a6a, true);
    m.box(s * 2.2, 4.9, -1.18 + r * 1.2, 1.5, 0.03, 0.42, 0, 0x3d5a6a, true);
    for (const x of [-1.1, -0.4, 0.4, 1.1]) seats.push(sit(s * 2.2 + x, 4.53, -1.4 + r * 1.2, 0));
  }
  for (const s of [-1, 1]) for (const y of [5, 5.45]) m.box(s * 4.3, y, 3.4, 0.025, 11.6, 0.04, 0, 0xdfe3e4);
  for (const s of [-1, 1]) for (let k = 0; k < 11; k++) m.box(s * 4.3, 4.5, -7.9 + k * 2.3, 0.03, 0.03, 1, 0, 0xdfe3e4);
  return { long: L, wide: B, seats, you: seats[16]! };
}

const BOXES = [0xb5402f, 0x2a5f9a, 0x2f7a52, 0xd9a13a, 0x8d969b, 0xc8653a, 0x4a4f8a, 0xe4e2da, 0x6a3a2a];
/** Big ships: 0 and 1 carry containers, 2 is a tanker, 3 carries loose goods. */
function ship(kind: number, fine: boolean): BufferGeometry {
  const m = new Mesher();
  if (kind < 2) {
    const L = kind ? 190 : 290;
    const B = kind ? 30 : 42;
    hull(m, L, B, 12, -4, 6, [0x1c3f78, 0x7a2f2a][kind]!, 0x7a2a24, 0x6f7a7f, 0, 0.2, 1.2);
    const bays = Math.floor((L - 62) / 14);
    const across = fine ? Math.floor(B / 5) : 1;
    for (let b = 0; b < bays; b++) {
      const z = -L / 2 + 34 + b * 14 + (b > bays * 0.68 ? 20 : 0);
      if (z > L / 2 - 14) break;
      for (let c = 0; c < across; c++) {
        const tiers = 3 + Math.floor(luck(kind, b, fine ? c : 1) * 4);
        const x = fine ? -B / 2 + 2.6 + c * 5 : 0;
        const step = fine ? 1 : tiers;
        for (let t = 0; t < tiers; t += step) m.box(x, 12.4 + t * 2.7, z, fine ? 2.42 : B / 2 - 0.8, 6.1, 2.6 * step, 0, pick(BOXES, luck(kind, b, c, t)));
      }
    }
    const z = -L / 2 + 34 + Math.ceil(bays * 0.68) * 14 + 2;
    m.box(0, 12, z, B / 2 - 1, 6, 30, 0, 0xf0efe9);
    m.box(0, 38, z - 5, B / 2 + 2, 3, 3, 0, 0xf4f4f0, true);
    m.box(0, 39, z - 8.05, B / 2, 0.05, 1.4, 0, 0x26363e);
    m.box(0, 41, z + 4, 4, 4, 9, 0, kind ? 0xc8432f : 0x2a6fb8);
  } else {
    const [L, B] = kind === 2 ? [240, 40] : [175, 28];
    hull(m, L, B, 7, -5, 5, kind === 2 ? 0x2a2f31 : 0x2f5a45, 0x8a2f28, kind === 2 ? 0x8a3a30 : 0x6a7a70, 0, 0.18, 1);
    m.box(0, 7, L / 2 - 26, B / 2 - 2, 11, 19, 0, 0xf0efe9);
    m.box(0, 25, L / 2 - 36, B / 2 + 1, 2.5, 3, 0, 0xf4f4f0, true);
    m.box(0, 26, L / 2 - 39.05, B / 2 - 1, 0.05, 1.3, 0, 0x26363e);
    m.box(0, 20, L / 2 - 11, 3, 4, 14, 0, 0xc8653a);
    if (kind === 2) {
      m.box(0, 7, -14, 0.9, L * 0.34, 1.6, 0, 0xb9bfc1);
      for (const s of [-1, 1]) m.box(s * 5, 7, -10, 0.5, L * 0.32, 1.1, 0, 0x9aa3a8);
      m.box(0, 7, -8, B / 2 - 5, 1, 2.6, 0, 0xb9bfc1);
    } else for (let k = 0; k < 5; k++) {
      m.box(0, 7, -L / 2 + 34 + k * 22, B / 2 - 6, 7.5, 2.4, 0, 0x7d8f86);
      if (k < 4) { m.box(0, 7, -L / 2 + 45 + k * 22, 1.2, 1.2, 14, 0, 0xe0a83a); m.box(5, 19, -L / 2 + 45 + k * 22, 7, 0.6, 1, 0, 0xe0a83a, true); }
    }
  }
  return m.geometry()!;
}
/** A block of containers in the yard: six rows, three long, up to five high. */
function stack(kind: number, fine: boolean): BufferGeometry {
  const m = new Mesher();
  for (let r = 0; r < 6; r++) for (let c = 0; c < 3; c++) {
    const tiers = 1 + Math.floor(luck(kind, r, c) * 4.6);
    const [x, z] = [(r - 2.5) * 2.62, (c - 1) * 12.4];
    if (fine) for (let t = 0; t < tiers; t++) m.box(x, t * 2.6, z, 1.22, 6.05, 2.55, 0, pick(BOXES, luck(kind, r, c, t)));
    else if (r % 2 === 0) m.box(x + 1.3, 0, z, 2.55, 6.1, tiers * 2.6, 0, pick(BOXES, luck(kind, r, c)));
  }
  return m.geometry()!;
}
/** A crane that lifts containers over the edge of the quay. Its arm points to the front. */
function crane(): BufferGeometry {
  const m = new Mesher();
  const c = 0x2a6fb8;
  for (const x of [-9, 9]) for (const z of [-13, 13]) {
    m.box(x, 0, z, 1.1, 1.1, 40, 0, c);
    m.box(x, 0, z, 1.6, 2.4, 2.2, 0, 0x3a4144);
  }
  for (const z of [-13, 13]) for (const y of [13, 38]) m.box(0, y, z, 10, 0.9, 1.9, 0, c, true);
  for (const x of [-9, 9]) for (const y of [13, 38]) m.box(x, y, 0, 0.8, 14, 1.7, 0, c, true);
  for (const x of [-3, 3]) m.box(x, 41, -16, 0.7, 52, 2.2, 0, c, true);
  for (let z = -64; z < 34; z += 9) m.box(0, 41.4, z, 3.4, 0.4, 0.9, 0, c, true);
  m.box(0, 40, -13, 4, 1, 30, 0, c, true);
  m.box(0, 43.5, 22, 4.5, 8, 5, 0, 0xe4e7e7, true);
  // ties from the top to the arm
  for (const x of [-3, 3]) for (const [z, y] of [[-58, 43], [-34, 43], [28, 44]] as const) {
    const n = 9;
    for (let k = 0; k < n; k++) m.box(x, 70 + (y - 70) * ((k + 0.5) / n) - 0.6, -13 + (z + 13) * ((k + 0.5) / n), 0.3, Math.abs(z + 13) / n / 2 + 0.2, 1.4, 0, c, true);
  }
  m.box(0, 38, -30, 2.4, 2.4, 3, 0, 0xf0efe9, true);
  m.box(0, 25, -30, 1.3, 6.1, 2.6, 0, 0xc8653a, true);
  for (const s of [-1, 1]) m.box(s, 27.6, -30, 0.08, 0.08, 11, 0, 0x22282b);
  return m.geometry()!;
}

const turn = new Euler(0, 0, 0, 'YXZ');
const spin = new Quaternion();
const ONE = new Vector3(1, 1, 1);

export class Ships extends Group {
  readonly kinds: Record<Hull, BoatKind>;
  private readonly boats = new Map<Hull, InstancedMesh>();
  private readonly wakes: InstancedMesh;
  private readonly big: InstancedMesh[] = [];
  private readonly far: InstancedMesh[] = [];
  private readonly cranes: InstancedMesh;
  private readonly yard: InstancedMesh[] = [];
  private readonly at = new Vector3(1e9, 0, 0);
  /** Boats near the player, with their places. */
  near: { sailing: Sailing; pose: BoatPose; m: Matrix4 }[] = [];

  constructor(readonly harbour: Harbour, private readonly port: { cranes: [number, number, number][]; ships: [number, number, number, number][]; stacks: Float32Array }, private readonly land: (x: number, z: number) => number) {
    super();
    const kinds = {} as Record<Hull, BoatKind>;
    for (const [k, make, room] of [['bumboat', bumboat, 12], ['ferry', ferry, 8], ['fast', fast, 8]] as const) {
      const m = new Mesher();
      kinds[k] = make(m);
      const i = this.pool(new InstancedMesh(m.geometry()!, paint, room));
      i.castShadow = true;
      this.boats.set(k, i);
    }
    this.kinds = kinds;
    const count = [0, 1, 2, 3].map((k) => Math.max(1, port.ships.filter((s) => s[3] === k).length));
    for (let k = 0; k < 4; k++) {
      this.big.push(this.pool(new InstancedMesh(ship(k, true), paint, 14)));
      this.far.push(this.pool(new InstancedMesh(ship(k, false), paint, count[k]!)));
    }
    this.cranes = this.pool(new InstancedMesh(crane(), paint, Math.max(1, port.cranes.length)));
    const many = [0, 1, 2, 3].map((k) => { let n = 1; for (let i = 3; i < port.stacks.length; i += 4) if (port.stacks[i] === k) n++; return n; });
    if (port.stacks.length) for (let k = 0; k < 8; k++) this.yard.push(this.pool(new InstancedMesh(stack(k % 4, k < 4), paint, k < 4 ? 160 : many[k - 4]!)));
    const g = new BufferGeometry();
    // two arms of white water behind the boat, and foam at its back
    g.setAttribute('position', new BufferAttribute(new Float32Array([-0.42, 0, 0.4, -0.2, 0, 0.45, -1.15, 0, 2.6, 0.2, 0, 0.45, 0.42, 0, 0.4, 1.15, 0, 2.6, -0.3, 0, 0.48, 0.3, 0, 0.48, 0.24, 0, 2.2, -0.3, 0, 0.48, 0.24, 0, 2.2, -0.24, 0, 2.2]), 3));
    g.setAttribute('normal', new BufferAttribute(new Float32Array(36).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    this.wakes = this.pool(new InstancedMesh(g, foam, 28));
    foam.side = 2;
  }
  private pool(i: InstancedMesh): InstancedMesh {
    i.frustumCulled = false;
    i.count = 0;
    i.instanceMatrix.setUsage(DynamicDrawUsage);
    this.add(i);
    return i;
  }
  /** Position on the waves. */
  afloat(p: BoatPose, t: number, size: number, out: Matrix4): Matrix4 {
    const k = 12 / Math.max(12, size);
    const [a, b] = [Math.sin(t * 0.9 + p.x * 0.05), Math.sin(t * 1.27 + p.z * 0.04)];
    turn.set(0.022 * k * a + Math.min(0.05, p.v * 0.006) * k, -p.h, 0.035 * k * b);
    spin.setFromEuler(turn);
    return out.compose(new Vector3(p.x, SEA_Y + 0.05 + 0.07 * k * Math.sin(t * 1.1 + p.x * 0.1), p.z), spin, ONE);
  }

  update(eye: Vector3, t: number): void {
    for (const b of this.boats.values()) b.count = 0;
    this.wakes.count = 0;
    this.near = [];
    for (const s of this.harbour.active(t)) {
      const p = this.harbour.pose(s, t, { x: 0, y: 0, z: 0, h: 0, v: 0 });
      const away = Math.hypot(p.x - eye.x, p.z - eye.z);
      if (away > 6000) continue;
      const pool = this.boats.get(s.route.hull)!;
      if (pool.count >= pool.instanceMatrix.count) continue;
      const k = this.kinds[s.route.hull];
      const m = this.afloat(p, t, k.long, new Matrix4());
      pool.setMatrixAt(pool.count++, m);
      if (away < 400) this.near.push({ sailing: s, pose: p, m });
      if (p.v > 0.8 && this.wakes.count < 28) {
        const w = Math.min(1, p.v / 8);
        turn.set(0, -p.h, 0);
        this.wakes.setMatrixAt(this.wakes.count++, new Matrix4().compose(new Vector3(p.x, SEA_Y + 0.06, p.z), spin.setFromEuler(turn), new Vector3(k.wide * (0.9 + w), 1, k.long * (0.6 + 0.7 * w))));
      }
    }
    for (const b of [...this.boats.values(), this.wakes]) {
      b.visible = b.count > 0;
      b.instanceMatrix.needsUpdate = true;
    }
    if (this.at.distanceTo(eye) < 250) return;
    this.at.copy(eye);
    for (const i of [...this.big, ...this.far]) i.count = 0;
    this.port.ships.map((s) => [Math.hypot(s[0] - eye.x, s[1] - eye.z), s] as const).sort((a, b) => a[0] - b[0]).forEach(([d, s]) => {
      if (d > 14000) return;
      const i = d < 1600 && this.big[s[3]]!.count < 14 ? this.big[s[3]]! : this.far[s[3]]!;
      turn.set(0, (-s[2] * Math.PI) / 180, 0);
      i.setMatrixAt(i.count++, new Matrix4().compose(new Vector3(s[0], SEA_Y, s[1]), spin.setFromEuler(turn), ONE));
    });
    this.cranes.count = 0;
    for (const [x, z, h] of this.port.cranes) {
      if (Math.hypot(x - eye.x, z - eye.z) > 9000) continue;
      turn.set(0, (-h * Math.PI) / 180, 0);
      this.cranes.setMatrixAt(this.cranes.count++, new Matrix4().compose(new Vector3(x, Math.max(1, this.land(x, z)), z), spin.setFromEuler(turn), ONE));
    }
    for (const i of this.yard) i.count = 0;
    const s = this.port.stacks;
    for (let i = 0; i < s.length; i += 4) {
      const d = Math.hypot(s[i]! - eye.x, s[i + 1]! - eye.z);
      if (d > 6500) continue;
      const k = s[i + 3]!;
      const pool = d < 700 && this.yard[k]!.count < 160 ? this.yard[k]! : this.yard[k + 4]!;
      if (pool.count >= pool.instanceMatrix.count) continue;
      turn.set(0, -s[i + 2]!, 0);
      pool.setMatrixAt(pool.count++, new Matrix4().compose(new Vector3(s[i], Math.max(0.6, this.land(s[i]!, s[i + 1]!)) + 0.02, s[i + 1]), spin.setFromEuler(turn), ONE));
    }
    for (const i of [...this.big, ...this.far, this.cranes, ...this.yard]) {
      i.visible = i.count > 0;
      i.instanceMatrix.needsUpdate = true;
    }
  }
}
