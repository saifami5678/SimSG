/** Tall things that are not buildings: cranes, chimneys, masts, cable car towers, the big wheel and the steel trees. The list comes from pipeline/structures.py. */
import { BoxGeometry, BufferAttribute, BufferGeometry, Color, CylinderGeometry, Group, InstancedMesh, Matrix4, Mesh, MeshLambertMaterial, Quaternion, TorusGeometry, Vector3 } from 'three';
import type { MapFile } from './network';

const KINDS = ['crane', 'chimney', 'mast', 'cable car tower', 'big wheel', 'light mast', 'supertree', 'lotus', 'tower crane'] as const;
type Part = [colour: number, geometry: BufferGeometry];

/** Many simple shapes as one, each with its own colour. */
function join(parts: Part[]): BufferGeometry {
  const [pos, nor, col]: number[][] = [[], [], []];
  const c = new Color();
  for (const [colour, g] of parts) {
    const flat = g.index ? g.toNonIndexed() : g;
    pos!.push(...flat.getAttribute('position').array);
    nor!.push(...flat.getAttribute('normal').array);
    c.setHex(colour);
    for (let i = flat.getAttribute('position').count; i--; ) col!.push(c.r, c.g, c.b);
  }
  const out = new BufferGeometry();
  [['position', pos], ['normal', nor], ['color', col]].forEach(([name, list]) => out.setAttribute(name as string, new BufferAttribute(new Float32Array(list as number[]), 3)));
  return out;
}

/** A straight beam from a to b. */
export function beam(a: [number, number, number], b: [number, number, number], thick: number, deep = thick): BufferGeometry {
  const [p, q] = [new Vector3(...a), new Vector3(...b)];
  const d = q.clone().sub(p);
  return new BoxGeometry(thick, d.length(), deep).applyMatrix4(new Matrix4().compose(p.add(q).multiplyScalar(0.5), new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), d.normalize()), new Vector3(1, 1, 1)));
}

/** A smooth skin over rings of points. */
function loft(rings: Vector3[][]): BufferGeometry {
  const n = rings[0]!.length;
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(rings.flat().flatMap((v) => [v.x, v.y, v.z])), 3));
  const index: number[] = [];
  for (let i = 0; i + 1 < rings.length; i++) for (let k = 0; k < n; k++) {
    const [a, b] = [i * n + k, i * n + ((k + 1) % n)];
    index.push(a, a + n, b, b, a + n, b + n);
  }
  for (let k = 1; k + 1 < n; k++) index.push((rings.length - 1) * n, (rings.length - 1) * n + k + 1, (rings.length - 1) * n + k);
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

/** Every shape is drawn in metres and `metres` high, and then stretched to the height of the real one: x is across, z is along. */
const SHAPES: Partial<Record<(typeof KINDS)[number], () => { parts: Part[]; metres: number; radius?: number }>> = {
  // a harbour crane on four legs with a long arm
  crane: () => {
    const parts: Part[] = [];
    const [blue, grey] = [0x3f6f9f, 0xb9bfc1];
    for (const x of [-8, 8]) for (const z of [-9, 9]) parts.push([blue, beam([x, 0, z], [x * 0.85, 30, z], 1.2)]);
    for (const x of [-8, 8]) parts.push([blue, beam([x * 0.93, 13, -9], [x * 0.93, 13, 9], 1.1)], [blue, beam([x * 0.85, 30, -9], [x * 0.85, 30, 9], 1.3)]);
    for (const z of [-9, 9]) parts.push([blue, beam([-6.8, 30, z], [6.8, 30, z], 1.2)], [blue, beam([-6.8, 30, z], [0, 42, 0], 0.7)], [blue, beam([6.8, 30, z], [0, 42, 0], 0.7)]);
    parts.push([grey, beam([0, 31.5, -20], [0, 31.5, 44], 1.6, 2.6)], [grey, beam([0, 42, 0], [0, 32, 40], 0.3)], [grey, beam([0, 42, 0], [0, 32, -18], 0.3)], [0xe8e6df, new BoxGeometry(5, 4, 8).translate(0, 34, -13)], [0x46525a, new BoxGeometry(2.4, 2.6, 2.4).translate(0, 28.6, 14)]);
    return { parts, metres: 42 };
  },
  // the yellow crane on a building site: a square mast, a long arm with a hook, a short arm with a weight
  'tower crane': () => {
    const parts: Part[] = [];
    const [yellow, grey] = [0xd9a52b, 0x8d9294];
    for (let y = 0; y < 44; y += 4) {
      for (const [x, z] of [[-0.9, -0.9], [0.9, -0.9], [0.9, 0.9], [-0.9, 0.9]] as const) parts.push([yellow, beam([x, y, z], [x, y + 4, z], 0.2)]);
      const s = (y / 4) % 2 ? 1 : -1;
      for (const q of [-0.9, 0.9]) parts.push([yellow, beam([-0.9 * s, y, q], [0.9 * s, y + 4, q], 0.11)], [yellow, beam([q, y, -0.9 * s], [q, y + 4, 0.9 * s], 0.11)]);
    }
    for (const x of [-0.7, 0.7]) parts.push([yellow, beam([x, 44, -14], [x, 44, 46], 0.2)]);
    parts.push([yellow, beam([0, 45.5, -2], [0, 45.5, 44], 0.2)]);
    for (let z = -2; z < 44; z += 4) for (const x of [-0.7, 0.7]) parts.push([yellow, beam([x, 44, z], [0, 45.5, z + 2], 0.1)], [yellow, beam([0, 45.5, z + 2], [x, 44, z + 4], 0.1)]);
    parts.push([yellow, beam([0, 44, 0], [0, 50, 0], 0.7)], [grey, beam([0, 50, 0], [0, 45.5, 30], 0.12)], [grey, beam([0, 50, 0], [0, 44, -13], 0.12)], [0xa9a8a2, new BoxGeometry(1.8, 2.6, 2.4).translate(0, 42.9, -12.6)]);
    parts.push([0xe8e6df, new BoxGeometry(1.4, 2, 1.8).translate(1.7, 43, 1.4)], [grey, beam([0, 43.9, 27], [0, 31, 27], 0.08)], [0xc2503f, new BoxGeometry(0.7, 0.9, 0.7).translate(0, 30.6, 27)]);
    return { parts, metres: 50 };
  },
  chimney: () => ({
    parts: [[0xd4d1ca, new CylinderGeometry(1.5, 2.2, 40, 14).translate(0, 20, 0)], ...[37.5, 33.5].map((y): Part => [0xb5463a, new CylinderGeometry(1.62, 1.64, 1.8, 14).translate(0, y, 0)])], metres: 40,
  }),
  mast: () => {
    const parts: Part[] = [];
    for (let k = 0; k < 8; k++) for (const [a, b] of [[0, 1], [1, 2], [2, 0]] as const) {
      const at = (i: number, y: number): [number, number, number] => [Math.cos(i * 2.094) * (1.5 - y / 32), y, Math.sin(i * 2.094) * (1.5 - y / 32)];
      const colour = k % 2 ? 0xe9e7e2 : 0xc2503f;
      parts.push([colour, beam(at(a, k * 4.6), at(a, k * 4.6 + 4.6), 0.18)], [colour, beam(at(a, k * 4.6), at(b, k * 4.6 + 4.6), 0.09)]);
    }
    parts.push([0xe9e7e2, new CylinderGeometry(0.06, 0.1, 4, 6).translate(0, 38, 0)]);
    for (const [y, a] of [[33, 0.4], [30, 2.4], [27, 4.3]] as const) parts.push([0xf1f0ec, new CylinderGeometry(0.75, 0.75, 0.4, 12).rotateX(Math.PI / 2).rotateY(a).translate(Math.sin(a) * 0.9, y, Math.cos(a) * 0.9)]);
    return { parts, metres: 40 };
  },
  'cable car tower': () => {
    const parts: Part[] = [];
    for (const x of [-1, 1]) for (const z of [-1, 1]) parts.push([0xd9dcdb, beam([x * 2.6, 0, z * 2.6], [x * 1.1, 45, z * 1.1], 0.5)]);
    for (let y = 6; y < 45; y += 6.5) {
      const w = 2.6 - (y / 45) * 1.5;
      for (const s of [1, -1]) parts.push([0xc3c8c7, beam([-w, y, w * s], [w, y, w * s], 0.22)], [0xc3c8c7, beam([w * s, y, -w], [w * s, y, w], 0.22)]);
    }
    parts.push([0xd9dcdb, new BoxGeometry(8.6, 0.8, 1.6).translate(0, 45.2, 0)]);
    return { parts, metres: 45 };
  },
  // 150 m across, on a building of three floors; 165 m to the top, with 28 cabins
  'big wheel': () => {
    const parts: Part[] = [];
    const [r, hub] = [72.5, 90];
    const at = (a: number, d: number, x: number): [number, number, number] => [x, hub + Math.cos(a) * d, Math.sin(a) * d];
    for (const x of [-1.6, 1.6]) parts.push([0xe8ebec, new TorusGeometry(r, 0.42, 6, 112).rotateY(Math.PI / 2).translate(x, hub, 0)]);
    parts.push([0xdfe3e4, new TorusGeometry(r - 2.4, 0.3, 6, 112).rotateY(Math.PI / 2).translate(0, hub, 0)]);
    for (let k = 0; k < 112; k++) {
      const [a, b] = [(k / 112) * Math.PI * 2, ((k + 1) / 112) * Math.PI * 2];
      parts.push([0xdfe3e4, beam(at(a, r, -1.6), at(b, r, 1.6), 0.16)], [0xdfe3e4, beam(at(a, r, k % 2 ? 1.6 : -1.6), at(b, r - 2.4, 0), 0.16)]);
      if (k % 2 === 0) parts.push([0xc8cdce, beam(at(a, r - 2.4, 0), at(a + 0.12, 2, k % 4 ? 3 : -3), 0.09)]);
    }
    for (let k = 0; k < 28; k++) {
      const p = at((k / 28) * Math.PI * 2, r + 1.2, 4.2);
      parts.push([0x6f8b98, new CylinderGeometry(1.95, 1.95, 7, 12).rotateZ(Math.PI / 2).translate(...p)], [0xe8ebec, new CylinderGeometry(2.05, 2.05, 0.5, 12).rotateZ(Math.PI / 2).translate(p[0] - 1.9, p[1], p[2])], [0xe8ebec, new CylinderGeometry(2.05, 2.05, 0.5, 12).rotateZ(Math.PI / 2).translate(p[0] + 1.9, p[1], p[2])]);
    }
    parts.push([0xe8ebec, new CylinderGeometry(2.1, 2.1, 22, 16).rotateZ(Math.PI / 2).translate(0, hub, 0)]);
    for (const x of [-9.5, 9.5]) for (const z of [-22, 22]) parts.push([0xe8ebec, beam([x, 14, z], [x, hub, 0], 2.2)]);
    for (const x of [-46, 46]) parts.push([0xc8cdce, beam([x, 6, 0], [Math.sign(x) * 11, hub, 0], 0.3)]);
    return { parts, metres: 165 };
  },
  'light mast': () => {
    const parts: Part[] = [[0xb9bfc1, new CylinderGeometry(0.16, 0.42, 29, 8).translate(0, 14.5, 0)], [0x8d9496, new CylinderGeometry(1.5, 1.5, 0.3, 12).translate(0, 29, 0)]];
    for (let k = 0; k < 6; k++) parts.push([0xf4f1e2, new BoxGeometry(0.7, 0.6, 0.3).translate(0, 0, 1.5).rotateX(0.25).rotateY((k / 6) * Math.PI * 2).translate(0, 28.7, 0)]);
    return { parts, metres: 30 };
  },
};

// a steel tree: a trunk with plants on it, and ribs that open into a crown
SHAPES.supertree = () => {
  const [R, H] = [13, 50];
  const parts: Part[] = [];
  const bark = (y: number): number => 2.55 + 1.5 * Math.exp(-y / 5) + (y > 28 ? (y - 28) * 0.03 : 0);
  for (let k = 0; k < 12; k++) for (let q = 0; q < 4; q++) {
    const [y0, y1] = [q * 9, q * 9 + 9];
    const g = new CylinderGeometry(bark(y1), bark(y0), y1 - y0, 2, 2, true, (k / 12) * Math.PI * 2, Math.PI / 6).translate(0, (y0 + y1) / 2, 0);
    parts.push([[0x6f9c4c, 0x8db15a, 0x5c8f50, 0xa27f94, 0x7fa862, 0xb07a8c][(k * 5 + q * 7) % 6]!, g]);
  }
  const ribs = 26;
  const at = (k: number, t: number): [number, number, number] => {
    const a = (k / ribs) * Math.PI * 2;
    const r = 2.9 + (R - 2.9) * t ** 2.1;
    return [Math.cos(a) * r, 22 + (H - 22) * (1 - (1 - t) ** 1.35), Math.sin(a) * r];
  };
  for (let k = 0; k < ribs; k++) {
    for (let q = 0; q < 6; q++) parts.push([0xb07f9d, beam(at(k, q / 6), at(k, (q + 1) / 6), 0.2)]);
    for (const t of [0.55, 0.78, 1]) parts.push([0xc295b1, beam(at(k, t), at(k + 1, t), 0.12)]);
    parts.push([0xc295b1, beam(at(k, 0.78), at(k + 0.5, 1), 0.1)], [0xc295b1, beam(at(k + 1, 0.78), at(k + 0.5, 1), 0.1)]);
  }
  return { parts, metres: H, radius: R };
};
// ten fingers that open like a flower, each with another height
SHAPES.lotus = () => {
  const parts: Part[] = [];
  const tall = [60, 52, 43, 36, 31, 28, 30, 35, 42, 51];
  tall.forEach((h, k) => {
    const a = (k / 10) * Math.PI * 2;
    const reach = 25 + h * 0.2;
    const rings: Vector3[][] = [];
    for (let i = 0; i <= 10; i++) {
      const t = i / 10;
      const [r, y] = [5 + (reach - 5) * Math.sin((t * Math.PI) / 2) ** 0.9, 5 + (h - 5) * (1 - Math.cos((t * Math.PI) / 2)) ** 0.95];
      const wide = 3.2 + 6.2 * Math.sin(Math.min(1, t * 1.15) * 1.9) * (0.75 + h / 240);
      const deep = 2.2 + 3.6 * Math.sin(t * 2.4);
      const lean = Math.atan2((h - 5) * Math.sin((t * Math.PI) / 2), (reach - 5) * Math.cos((t * Math.PI) / 2) + 1);
      rings.push(Array.from({ length: 14 }, (_, q) => {
        const b = (q / 14) * Math.PI * 2;
        const [side, out] = [Math.cos(b) * wide, Math.sin(b) * deep * (Math.sin(b) < 0 ? 1.15 : 0.5)];
        const rr = r - Math.sin(lean) * -out * -1;
        const yy = y + Math.cos(lean) * out;
        return new Vector3(Math.cos(a) * rr - Math.sin(a) * side, yy, Math.sin(a) * rr + Math.cos(a) * side);
      }));
    }
    const g = loft(rings);
    parts.push([0xf0eee8, g]);
    // the glass at the tip
    const last = rings[10]!;
    const mid = last.reduce((s, v) => s.add(v), new Vector3()).multiplyScalar(1 / 14);
    const cap = last.map((v) => v.clone().lerp(mid, 0.14).add(new Vector3(Math.cos(a) * 0.12, 0.12, Math.sin(a) * 0.12)));
    const tip = new BufferGeometry();
    tip.setAttribute('position', new BufferAttribute(new Float32Array(Array.from({ length: 12 }, (_, q) => [cap[0]!, cap[q + 2]!, cap[q + 1]!]).flat().flatMap((v) => [v.x, v.y, v.z])), 3));
    tip.computeVertexNormals();
    parts.push([0x55707c, tip]);
  });
  parts.push([0xe2dfd8, new CylinderGeometry(11, 8, 9, 30).translate(0, 5.5, 0)], [0x9db4bd, new CylinderGeometry(9, 9, 4, 30).translate(0, 2, 0)], [0x4d7f86, new CylinderGeometry(24, 24, 0.5, 40).translate(0, 0.35, 0)]);
  return { parts, metres: 60 };
};

export class Structures extends Group {
  readonly count: number;

  constructor(file: MapFile) {
    super();
    const a = file.part('thing');
    this.count = a.length / 6;
    const material = new MeshLambertMaterial({ vertexColors: true });
    const m = new Matrix4();
    const [up, one] = [new Vector3(0, 1, 0), new Vector3()];
    KINDS.forEach((kind, k) => {
      const mine = Array.from({ length: this.count }, (_, i) => i).filter((i) => a[i * 6 + 5] === k);
      if (!mine.length) return;
      const { parts, metres, radius } = SHAPES[kind]!();
      const g = join(parts);
      const place = (i: number) => {
        // where a shape is round, its radius is kept instead of a direction
        const [turn, wide] = radius ? [i, a[i * 6 + 4]! / 10 / radius] : [(-a[i * 6 + 4]! / 10 / 180) * Math.PI, kind === 'mast' ? Math.max(1, a[i * 6 + 3]! / 10 / metres) ** 1.2 : 1];
        return m.compose(new Vector3(a[i * 6]!, a[i * 6 + 2]! / 10, a[i * 6 + 1]!), new Quaternion().setFromAxisAngle(up, turn), one.set(wide, a[i * 6 + 3]! / 10 / metres, wide));
      };
      // things that stand together are drawn together, so that what is behind you costs nothing
      const groups = new Map<string, number[]>();
      for (const i of mine) {
        const key = `${Math.round(a[i * 6]! / 5000)}_${Math.round(a[i * 6 + 1]! / 5000)}`;
        groups.set(key, [...(groups.get(key) ?? []), i]);
      }
      for (const list of groups.values()) {
        const mesh = list.length > 1 ? new InstancedMesh(g, material, list.length) : new Mesh(g, material);
        if (mesh instanceof InstancedMesh) {
          list.forEach((i, n) => mesh.setMatrixAt(n, place(i)));
          mesh.computeBoundingSphere();
        } else mesh.applyMatrix4(place(list[0]!));
        this.add(mesh);
      }
    });
  }
}
