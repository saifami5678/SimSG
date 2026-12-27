/** The animals of Singapore's parks and estates: mynahs, pigeons, cats, monitor lizards, otters and egrets. They live near the player only, and keep out of the way. */
import { BufferAttribute, BufferGeometry, Color, Euler, Group, InstancedMesh, Matrix4, MeshLambertMaterial, Quaternion, SphereGeometry, Vector3 } from 'three';
import { beam } from '../structures';

export type Animal = 'mynah' | 'pigeon' | 'cat' | 'lizard' | 'otter' | 'egret';
type XYZ = [number, number, number];
interface One { kind: Animal; x: number; y: number; z: number; h: number; mood: 'rest' | 'peck' | 'walk' | 'run' | 'fly'; until: number; v: number; up: number; size: number; coat: number; phase: number; family: number }
interface Habit { group: [number, number]; shy: number; walk: number; run: number; most: number }

const HABIT: Record<Animal, Habit> = {
  mynah: { group: [1, 4], shy: 3.2, walk: 0.7, run: 7, most: 14 },
  pigeon: { group: [3, 8], shy: 2.6, walk: 0.5, run: 7.5, most: 14 },
  cat: { group: [1, 2], shy: 1.6, walk: 0.7, run: 4.2, most: 4 },
  lizard: { group: [1, 1], shy: 4, walk: 0.45, run: 2.6, most: 3 },
  otter: { group: [4, 7], shy: 5, walk: 0.9, run: 3.2, most: 7 },
  egret: { group: [1, 2], shy: 8, walk: 0.35, run: 6, most: 3 },
};
const COATS: Record<Animal, number[]> = { mynah: [0xffffff], pigeon: [0xffffff, 0xd8d4d0, 0xb9b4b4], cat: [0xd99a55, 0x4a4644, 0xe9e4da, 0x9b8a72, 0xb9b2a6], lizard: [0xffffff], otter: [0xffffff], egret: [0xffffff] };

function shape(parts: [number, BufferGeometry][]): BufferGeometry {
  const [pos, nor, col]: number[][] = [[], [], []];
  const c = new Color();
  for (const [colour, g] of parts) {
    const f = g.index ? g.toNonIndexed() : g;
    pos.push(...f.getAttribute('position').array);
    nor.push(...f.getAttribute('normal').array);
    c.setHex(colour);
    for (let i = f.getAttribute('position').count; i--; ) col.push(c.r, c.g, c.b);
  }
  const out = new BufferGeometry();
  for (const [name, list] of [['position', pos], ['normal', nor], ['color', col]] as const) out.setAttribute(name, new BufferAttribute(new Float32Array(list), 3));
  return out;
}
/** An egg shape: its middle, half its size, and how far it leans forward. The animals look along -z. */
const egg = (at: XYZ, half: XYZ, lean = 0, fine = 8): BufferGeometry => new SphereGeometry(1, fine, Math.max(5, fine - 2)).scale(...half).rotateX(lean).translate(...at);
const legs = (x: number, z: number[], high: number, thick: number, colour: number): [number, BufferGeometry][] => z.flatMap((q) => [-x, x].map((p): [number, BufferGeometry] => [colour, beam([p, 0, q], [p, high, q], thick)]));

const BODY: Record<Animal, () => BufferGeometry> = {
  // black with a yellow beak, legs and vent
  mynah: () => shape([[0x2b2a2c, egg([0, 0.12, 0.01], [0.042, 0.046, 0.085], -0.35)], [0x1e1d1f, egg([0, 0.185, -0.07], [0.027, 0.028, 0.032])], [0xe9b52c, beam([0, 0.185, -0.095], [0, 0.178, -0.13], 0.011)], [0x232224, beam([0, 0.1, 0.07], [0, 0.07, 0.16], 0.035, 0.012)], [0xf0efe9, egg([0, 0.08, 0.075], [0.02, 0.014, 0.03])], ...legs(0.018, [0], 0.08, 0.008, 0xe9b52c)]),
  pigeon: () => shape([[0x878b94, egg([0, 0.13, 0.01], [0.062, 0.066, 0.115], -0.25)], [0x6d8a80, egg([0, 0.2, -0.08], [0.036, 0.055, 0.04], 0.3)], [0x6d717b, egg([0, 0.255, -0.1], [0.027, 0.028, 0.034])], [0x4b4a4c, beam([0, 0.252, -0.125], [0, 0.244, -0.152], 0.01)], [0x5a5e68, beam([0, 0.12, 0.1], [0, 0.1, 0.2], 0.06, 0.014)], [0x3f424a, egg([0, 0.15, 0.06], [0.066, 0.02, 0.07])], ...legs(0.024, [0], 0.07, 0.01, 0xb0563f)]),
  egret: () => shape([[0xf4f3ee, egg([0, 0.46, 0.03], [0.07, 0.085, 0.17], -0.3)], [0xf4f3ee, beam([0, 0.5, -0.1], [0, 0.66, -0.2], 0.035)], [0xf4f3ee, beam([0, 0.66, -0.2], [0, 0.82, -0.15], 0.028)], [0xf4f3ee, egg([0, 0.84, -0.17], [0.024, 0.026, 0.045])], [0x2f2d2b, beam([0, 0.84, -0.2], [0, 0.825, -0.31], 0.012)], ...legs(0.03, [0.02], 0.4, 0.012, 0x2f2d2b)]),
  cat: () => shape([[0xf2f0ec, egg([0, 0.21, 0.03], [0.075, 0.085, 0.2])], [0xf2f0ec, egg([0, 0.3, -0.2], [0.058, 0.055, 0.06])], [0xf2f0ec, beam([-0.035, 0.33, -0.2], [-0.045, 0.385, -0.2], 0.03, 0.014)], [0xf2f0ec, beam([0.035, 0.33, -0.2], [0.045, 0.385, -0.2], 0.03, 0.014)], [0x3a3532, egg([0, 0.285, -0.258], [0.012, 0.01, 0.008], 0, 5)], [0xe6e2da, beam([0, 0.25, 0.2], [0.03, 0.42, 0.3], 0.028)], ...legs(0.045, [-0.12, 0.15], 0.17, 0.034, 0xf2f0ec)]),
  // a metre and a half from nose to tail
  lizard: () => shape([[0x6a6a58, egg([0, 0.12, 0], [0.1, 0.075, 0.34])], [0x74745f, egg([0, 0.15, -0.42], [0.045, 0.04, 0.16], 0.1)], [0x7b7b66, egg([0, 0.165, -0.6], [0.04, 0.032, 0.085])], [0x62624f, egg([0, 0.08, 0.6], [0.045, 0.045, 0.42])], [0x62624f, egg([0, 0.05, 1.02], [0.018, 0.02, 0.3])], [0x9c9a7a, egg([0, 0.165, 0], [0.07, 0.036, 0.26])], ...[-0.22, 0.24].flatMap((z) => [-1, 1].map((s): [number, BufferGeometry] => [0x6a6a58, beam([s * 0.08, 0.11, z], [s * 0.22, 0.01, z - 0.06], 0.04)]))]),
  otter: () => shape([[0x8a7a69, egg([0, 0.17, 0.02], [0.09, 0.09, 0.27])], [0x8a7a69, egg([0, 0.22, -0.28], [0.06, 0.055, 0.085])], [0xc9bba6, egg([0, 0.195, -0.31], [0.045, 0.035, 0.06])], [0x2a2422, egg([0, 0.22, -0.372], [0.014, 0.011, 0.01], 0, 5)], [0x7a6a5a, egg([0, 0.11, 0.42], [0.034, 0.03, 0.24], -0.2)], ...legs(0.06, [-0.15, 0.17], 0.12, 0.045, 0x7a6a5a)]),
};
const WING: Partial<Record<Animal, () => BufferGeometry>> = {
  mynah: () => shape([[0x2b2a2c, egg([0.09, 0, 0.01], [0.09, 0.006, 0.045])], [0xf0efe9, egg([0.11, 0.004, 0.02], [0.03, 0.005, 0.028])]]),
  pigeon: () => shape([[0x9196a0, egg([0.14, 0, 0.01], [0.14, 0.008, 0.065])]]),
  egret: () => shape([[0xf4f3ee, egg([0.24, 0, 0.02], [0.24, 0.01, 0.1])]]),
};
const WING_Y: Partial<Record<Animal, number>> = { mynah: 0.14, pigeon: 0.16, egret: 0.5 };

export class Animals {
  readonly group = new Group();
  readonly list: One[] = [];
  private readonly bodies = new Map<Animal, InstancedMesh>();
  private readonly wings = new Map<Animal, InstancedMesh>();
  private wait = 0;
  private n = 0;

  /** `cover`: what the ground is (numbers of COVER in look.ts). `floor`: height of the ground at a place near a height, or null. `free`: no wall or roof there. */
  constructor(private readonly cover: (x: number, z: number) => number, private readonly floor: (x: number, y: number, z: number) => number | null, private readonly free: (x: number, y: number, z: number) => boolean) {
    const material = new MeshLambertMaterial({ vertexColors: true });
    for (const kind of Object.keys(BODY) as Animal[]) {
      const add = (g: BufferGeometry, room: number, into: Map<Animal, InstancedMesh>) => {
        const m = new InstancedMesh(g, material, room);
        m.setColorAt(0, new Color(1, 1, 1));
        m.count = 0;
        m.frustumCulled = false;
        m.castShadow = true;
        into.set(kind, m);
        this.group.add(m);
      };
      add(BODY[kind](), HABIT[kind].most, this.bodies);
      if (WING[kind]) add(WING[kind]!(), HABIT[kind].most * 2, this.wings);
    }
  }

  /** What would live here at this hour. */
  private who(x: number, z: number, hour: number, dice: number): Animal | null {
    const c = this.cover(x, z);
    const wet = [0, 1, 2, 3, 4, 5].some((k) => this.cover(x + Math.cos(k * 1.047) * 45, z + Math.sin(k * 1.047) * 45) === 0);
    const day = hour > 6.6 && hour < 19.2;
    const green = [1, 2, 3, 6, 11].includes(c);
    if (green && wet && day) return dice < 0.3 ? 'otter' : dice < 0.55 ? 'lizard' : dice < 0.75 ? 'egret' : 'mynah';
    if (green) return day ? (dice < 0.75 ? 'mynah' : dice < 0.86 ? 'pigeon' : 'lizard') : dice < 0.2 ? 'cat' : null;
    if (c === 19 || c === 17) return dice < 0.28 ? 'cat' : day ? (dice < 0.65 ? 'mynah' : 'pigeon') : null;
    if (c === 5 || c === 15) return day ? (dice < 0.6 ? 'pigeon' : 'mynah') : null;
    return null;
  }

  step(dt: number, hour: number, me: { x: number; y: number; z: number; v: number }, rain: number): void {
    this.wait -= dt;
    if (this.wait <= 0) {
      this.wait = 0.7;
      for (let i = this.list.length; i--; ) if (Math.hypot(this.list[i].x - me.x, this.list[i].z - me.z) > 95) this.list.splice(i, 1);
      const a = Math.random() * Math.PI * 2;
      const d = 16 + Math.random() * 48;
      this.settle(me.x + Math.cos(a) * d, me.y, me.z + Math.sin(a) * d, hour, rain);
    }
    for (const o of this.list) this.live(o, dt, me);
    for (let i = this.list.length; i--; ) if (this.list[i].up > 26) this.list.splice(i, 1); // flown away
  }

  /** A new animal, or a family, at this place. */
  settle(x: number, y: number, z: number, hour: number, rain: number, kind = this.who(x, z, hour, Math.random())): number {
    if (!kind || rain > 0.35) return 0;
    const habit = HABIT[kind];
    const room = habit.most - this.list.filter((o) => o.kind === kind).length;
    const many = Math.min(room, habit.group[0] + Math.floor(Math.random() * (habit.group[1] - habit.group[0] + 1)));
    let n = 0;
    this.n++;
    for (let i = 0; i < many; i++) {
      const [px, pz] = [x + (Math.random() - 0.5) * many * 0.9, z + (Math.random() - 0.5) * many * 0.9];
      const f = this.floor(px, y + 3, pz);
      if (f === null || Math.abs(f - y) > 6 || this.cover(px, pz) === 0 || (kind !== 'cat' && !this.free(px, f, pz))) continue;
      const coats = COATS[kind];
      this.list.push({ kind, x: px, y: f, z: pz, h: Math.random() * 6.28, mood: 'rest', until: Math.random() * 3, v: 0, up: 0, size: 0.88 + Math.random() * 0.24, coat: coats[Math.floor(Math.random() * coats.length)], phase: Math.random() * 9, family: this.n });
      n++;
    }
    return n;
  }

  private live(o: One, dt: number, me: { x: number; y: number; z: number; v: number }): void {
    const habit = HABIT[o.kind];
    const wings = o.kind in WING;
    const [dx, dz] = [o.x - me.x, o.z - me.z];
    const away = Math.hypot(dx, dz);
    o.until -= dt;
    o.phase += dt;
    const near = away < habit.shy * (me.v > 2.5 ? 2.2 : me.v < 0.2 ? 0.45 : 1);
    if (near && o.mood !== 'fly' && o.mood !== 'run') {
      // one bird that flies up takes its friends along
      for (const f of this.list) if (f.family === o.family && Math.hypot(f.x - o.x, f.z - o.z) < 9) {
        f.mood = wings ? 'fly' : 'run';
        f.until = wings ? 2.2 + Math.random() * 2.5 : 1.5 + Math.random() * 1.5;
        f.h = Math.atan2(f.x - me.x, -(f.z - me.z)) + (Math.random() - 0.5) * 0.9;
      }
    } else if (o.until <= 0 && o.up <= 0) {
      const r = Math.random();
      o.mood = r < 0.35 ? 'rest' : r < 0.7 && wings ? 'peck' : 'walk';
      o.until = o.mood === 'walk' ? 0.8 + Math.random() * 3 : o.kind === 'cat' || o.kind === 'lizard' ? 4 + Math.random() * 12 : 1 + Math.random() * 3;
      if (o.mood === 'walk') {
        const friend = this.list.find((f) => f !== o && f.family === o.family);
        o.h = friend && Math.hypot(friend.x - o.x, friend.z - o.z) > 4 ? Math.atan2(friend.x - o.x, -(friend.z - o.z)) : o.h + (Math.random() - 0.5) * 2.4;
      }
    }
    const want = o.mood === 'walk' ? habit.walk : o.mood === 'run' || o.mood === 'fly' ? habit.run : 0;
    o.v += (want - o.v) * Math.min(1, dt * 5);
    if (o.mood === 'fly') o.up = o.until > 0 ? Math.min(7, o.up + dt * 3.2) : Math.max(0, o.up - dt * 3);
    if (o.v > 0.02) {
      const [nx, nz] = [o.x + Math.sin(o.h) * o.v * dt, o.z - Math.cos(o.h) * o.v * dt];
      const f = this.floor(nx, o.y + 0.5, nz);
      const swims = o.kind === 'otter' || o.kind === 'lizard';
      if (o.up > 0.4 || (f !== null && Math.abs(f - o.y) < 0.6 && (swims || this.cover(nx, nz) !== 0))) {
        [o.x, o.z] = [nx, nz];
        if (f !== null && (o.up <= 0.4 || Math.abs(f - o.y) < 3)) o.y = f;
      } else o.h += 2.2; // something is in the way
    }
    if (o.mood === 'fly' && o.up <= 0 && o.until <= 0) {
      const f = this.floor(o.x, o.y + 2.5, o.z);
      if (f === null || this.cover(o.x, o.z) === 0) {
        o.up = 0.5;
        o.until = 1.5;
      } else [o.y, o.mood, o.until] = [f, 'rest', 1];
    }
  }

  draw(): void {
    const [m, w, q, p, one] = [new Matrix4(), new Matrix4(), new Quaternion(), new Vector3(), new Vector3()];
    const turn = new Euler(0, 0, 0, 'YXZ');
    const c = new Color();
    for (const mesh of [...this.bodies.values(), ...this.wings.values()]) mesh.count = 0;
    for (const o of this.list) {
      const b = this.bodies.get(o.kind)!;
      if (b.count >= HABIT[o.kind].most) continue;
      const fly = o.up > 0.05;
      const step = o.v > 0.05 && !fly;
      const dip = o.mood === 'peck' ? -Math.max(0, Math.sin(o.phase * 7)) * 0.75 : 0;
      const hop = step && (o.kind === 'mynah') ? Math.abs(Math.sin(o.phase * 9)) * 0.05 : step && o.mood === 'run' && !(o.kind in WING) ? Math.abs(Math.sin(o.phase * 11)) * 0.07 : 0;
      const sway = step && (o.kind === 'lizard' || o.kind === 'otter') ? Math.sin(o.phase * 6) * 0.13 : 0;
      q.setFromEuler(turn.set(dip + (fly ? 0.1 : 0), -o.h + sway, 0));
      m.compose(p.set(o.x, o.y + o.up + hop, o.z), q, one.setScalar(o.size * (o.kind === 'mynah' || o.kind === 'pigeon' ? 1.12 : 1)));
      b.setMatrixAt(b.count, m);
      b.setColorAt(b.count++, c.setHex(o.coat));
      const g = this.wings.get(o.kind);
      if (g && fly) for (const s of [1, -1]) {
        w.makeRotationZ(Math.sin(o.phase * (o.kind === 'egret' ? 9 : 26)) * 0.8 * s + (s < 0 ? Math.PI : 0)).setPosition(0, WING_Y[o.kind]!, 0).premultiply(m);
        g.setMatrixAt(g.count, w);
        g.setColorAt(g.count++, c);
      }
    }
    for (const mesh of [...this.bodies.values(), ...this.wings.values()]) {
      mesh.visible = mesh.count > 0;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  }
}
