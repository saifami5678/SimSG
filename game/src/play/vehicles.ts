/** Cars, buses and trains, made from simple parts. The shapes are this project's own and follow no real model. Which makes are common comes from makes.ts, and is only told in words. */
import { outdoor } from '../materials';
import { BufferAttribute, BufferGeometry, Color, DoubleSide, DynamicDrawUsage, Group, InstancedBufferAttribute, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, MeshLambertMaterial, MeshPhongMaterial, Vector3 } from 'three';
import { Mesher } from '../mesher';
import { LINE_COLOUR } from '../sim/transit';

export type CarKind = 'saloon' | 'hatch' | 'suv' | 'mpv' | 'ev' | 'taxi' | 'van' | 'lorry' | 'minibus' | 'bike' | 'police' | 'ambulance';
export const CARS: Record<CarKind, { long: number; wide: number; tall: number }> = {
  saloon: { long: 4.5, wide: 1.8, tall: 1.45 }, hatch: { long: 3.9, wide: 1.72, tall: 1.5 }, suv: { long: 4.6, wide: 1.88, tall: 1.7 }, mpv: { long: 4.7, wide: 1.8, tall: 1.78 }, ev: { long: 4.45, wide: 1.87, tall: 1.6 }, minibus: { long: 6.4, wide: 2.05, tall: 2.6 }, taxi: { long: 4.6, wide: 1.8, tall: 1.48 }, van: { long: 4.9, wide: 1.85, tall: 1.98 }, lorry: { long: 7, wide: 2.2, tall: 3 }, bike: { long: 2, wide: 0.75, tall: 1.1 },
  police: { long: 4.6, wide: 1.8, tall: 1.5 }, ambulance: { long: 5.6, wide: 2, tall: 2.6 },
};
const GLASS = 0x1c2a33;
const TYRE = 0x1a1c1d;
/** White is painted over with the colour of each car. */
const BODY = 0xffffff;

/** A body that runs along z (front at -z), given as a row of outlines: z, half width, bottom, top. */
function hull(m: Mesher, rows: [number, number, number, number, number?][], colour: number): void {
  for (let i = 0; i + 1 < rows.length; i++) {
    const [z0, w0, b0, t0, n0 = w0] = rows[i];
    const [z1, w1, b1, t1, n1 = w1] = rows[i + 1];
    for (const s of [-1, 1]) {
      const q = [s * w0, b0, z0, s * w1, b1, z1, s * n1, t1, z1, s * n0, t0, z0];
      face(m, s < 0 ? q : [...q.slice(3, 6), ...q.slice(0, 3), ...q.slice(9, 12), ...q.slice(6, 9)], colour);
    }
    face(m, [-n0, t0, z0, n0, t0, z0, n1, t1, z1, -n1, t1, z1].slice(), colour, 1);
  }
  const [z0, w0, b0, t0, n0 = w0] = rows[0];
  const [z1, w1, b1, t1, n1 = w1] = rows[rows.length - 1];
  face(m, [w0, b0, z0, -w0, b0, z0, -n0, t0, z0, n0, t0, z0], colour);
  face(m, [-w1, b1, z1, w1, b1, z1, n1, t1, z1, -n1, t1, z1], colour);
}
/** A four-sided face, lit by its own direction. `up` turns it so that it looks up (1) or down (-1). */
function face(m: Mesher, q: number[], colour: number, up = 0): void {
  const [ax, ay, az] = [q[3] - q[0], q[4] - q[1], q[5] - q[2]];
  const [bx, by, bz] = [q[6] - q[0], q[7] - q[1], q[8] - q[2]];
  let [nx, ny, nz] = [ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx];
  const l = Math.hypot(nx, ny, nz) || 1;
  if (up && Math.sign(ny) !== up) {
    q = [...q.slice(9, 12), ...q.slice(6, 9), ...q.slice(3, 6), ...q.slice(0, 3)];
    [nx, ny, nz] = [-nx, -ny, -nz];
  }
  m.quad(q as [number, number, number, number, number, number, number, number, number, number, number, number], nx / l, ny / l, nz / l, colour);
}
function wheel(m: Mesher, x: number, z: number, r: number, w: number): void {
  const n = 10;
  for (let i = 0; i < n; i++) {
    const [a, b] = [(i / n) * Math.PI * 2, ((i + 1) / n) * Math.PI * 2];
    const [y0, z0, y1, z1] = [r + Math.cos(a) * r, z + Math.sin(a) * r, r + Math.cos(b) * r, z + Math.sin(b) * r];
    face(m, [x - w, y0, z0, x + w, y0, z0, x + w, y1, z1, x - w, y1, z1], TYRE);
    face(m, [x + w, y0, z0, x - w, y0, z0, x - w, y1, z1, x + w, y1, z1], TYRE);
    for (const s of [-1, 1]) {
      const c = i % 2 ? 0x9aa3a8 : 0x70797e;
      const v = [m.vertex(x + s * w, r, z, s, 0, 0, c), m.vertex(x + s * w, r + Math.cos(a) * r * 0.68, z + Math.sin(a) * r * 0.68, s, 0, 0, c), m.vertex(x + s * w, r + Math.cos(b) * r * 0.68, z + Math.sin(b) * r * 0.68, s, 0, 0, c)];
      if (s > 0) m.triangle(v[0], v[1], v[2]);
      else m.triangle(v[0], v[2], v[1]);
    }
  }
}

function car(kind: CarKind): BufferGeometry {
  const m = new Mesher();
  const { long, wide, tall } = CARS[kind];
  const [L, W] = [long / 2, wide / 2];
  if (kind === 'bike') {
    wheel(m, 0, -0.65, 0.3, 0.06);
    wheel(m, 0, 0.65, 0.3, 0.07);
    hull(m, [[-0.55, 0.1, 0.45, 0.85], [-0.1, 0.17, 0.35, 0.95], [0.3, 0.16, 0.45, 0.82], [0.85, 0.1, 0.6, 0.8]], BODY);
    m.box(0, 0.95, -0.5, 0.34, 0.03, 0.05, 0, 0x2a2d2f, true);
    m.box(0, 0.8, 0.95, 0.2, 0.18, 0.3, 0, 0x3a4144, true);
    return m.geometry()!;
  }
  // the underside, so that the car also throws a whole shadow
  m.quad([-W * 0.9, 0.3, L - 0.1, -W * 0.9, 0.3, -L + 0.15, W * 0.9, 0.3, -L + 0.15, W * 0.9, 0.3, L - 0.1], 0, -1, 0, 0x15181a);
  if (kind === 'lorry' || kind === 'ambulance') {
    const cab = kind === 'lorry' ? 1.7 : 1.8;
    hull(m, [[-L, W * 0.9, 0.45, 1.25], [-L + 0.25, W * 0.93, 0.4, tall * 0.72], [-L + cab, W * 0.93, 0.4, tall * 0.78]], BODY);
    face(m, [W * 0.8, 1.25, -L - 0.01, -W * 0.8, 1.25, -L - 0.01, -W * 0.76, tall * 0.68, -L + 0.2, W * 0.76, tall * 0.68, -L + 0.2], GLASS);
    hull(m, [[-L + cab + 0.08, W, 0.62, tall], [L, W, 0.62, tall]], kind === 'lorry' ? 0xdfe3e2 : 0xf4f4f0);
    if (kind === 'ambulance') for (const s of [-1, 1]) m.box(s * (W + 0.005), 1.1, 0.7, 0.01, 1.9, 0.3, 0, 0xc8432f, true);
    m.box(0, tall, -0.4, 0.6, 0.12, kind === 'ambulance' ? 0.14 : 0.01, 0, 0xc8432f, true);
    for (const z of [-L + 0.85, L - 1.1]) for (const s of [-1, 1]) wheel(m, s * (W - 0.14), z, 0.42, 0.13);
  } else if (kind === 'minibus') {
    hull(m, [[-L, W * 0.92, 0.4, 1.15], [-L + 0.12, W * 0.97, 0.3, 1.2], [L - 0.05, W * 0.97, 0.3, 1.2], [L, W * 0.93, 0.4, 1.15]], BODY);
    hull(m, [[-L + 0.06, W * 0.93, 1.15, 1.2, W * 0.9], [-L + 0.55, W * 0.95, 1.15, tall - 0.3, W * 0.86], [L - 0.12, W * 0.95, 1.15, tall - 0.3, W * 0.86], [L - 0.04, W * 0.93, 1.15, 1.2, W * 0.9]], GLASS);
    hull(m, [[-L + 0.5, W * 0.87, tall - 0.32, tall - 0.06], [0, W * 0.88, tall - 0.32, tall], [L - 0.08, W * 0.87, tall - 0.32, tall - 0.06]], BODY);
    for (const s of [-1, 1]) {
      for (let z = -L + 1.5; z < L; z += 1.15) m.box(s * W * 0.93, 1.15, z, 0.03, 0.05, tall - 1.45, 0, BODY);
      m.box(s * (W + 0.1), 1.25, -L + 0.25, 0.1, 0.05, 0.28, 0, 0x2a2f31, true);
      m.box(s * W * 0.975, 0.72, 0.1, 0.008, L - 0.4, 0.1, 0, 0x3f6f8f, true);
    }
    for (const z of [-L + 1.05, L - 1.5]) for (const s of [-1, 1]) wheel(m, s * (W - 0.12), z, 0.36, 0.12);
  } else {
    const smooth = kind === 'ev'; // no grille, no gaps
    const belt = kind === 'van' ? 1.12 : kind === 'suv' ? 1.02 : kind === 'mpv' ? 1 : kind === 'ev' ? 0.96 : 0.9;
    const nose = kind === 'van' ? 0.95 : kind === 'mpv' ? 0.84 : 0.74;
    const rear = kind === 'saloon' || kind === 'taxi' || kind === 'police' ? belt - 0.02 : belt + 0.02;
    hull(m, [[-L, W * 0.78, 0.35, 0.56], [-L + 0.18, W * 0.95, 0.22, nose], [-L + 0.95, W, 0.2, nose + 0.1], [-L + 1.25, W, 0.2, belt], [L - 0.5, W, 0.2, rear], [L - 0.1, W * 0.93, 0.25, rear - 0.06], [L, W * 0.86, 0.4, rear - 0.2]], BODY);
    const [a, b, c, d] = kind === 'van' ? [-L + 0.75, -L + 1.35, L - 0.25, L - 0.08] : kind === 'hatch' ? [-L + 1.1, -L + 1.75, L - 0.7, L - 0.15] : kind === 'suv' ? [-L + 1.2, -L + 1.85, L - 0.55, L - 0.12] : kind === 'mpv' ? [-L + 0.85, -L + 1.65, L - 0.4, L - 0.1] : kind === 'ev' ? [-L + 1.0, -L + 1.95, L - 1.0, L - 0.2] : [-L + 1.2, -L + 1.95, L - 1.35, L - 0.62];
    const [lo, hi] = [W * 0.93, W * 0.74];
    // the cabin: glass all round, then a roof
    hull(m, [[a, lo, belt - 0.06, belt], [b, lo, belt - 0.05, tall - 0.03, hi], [c, lo, belt - 0.05, tall - 0.04, hi], [d, lo, rear - 0.05, rear + 0.02]], GLASS);
    hull(m, [[b - 0.05, hi + 0.01, tall - 0.07, tall - 0.01], [(b + c) / 2, hi + 0.015, tall - 0.07, tall + 0.02], [c + 0.05, hi + 0.01, tall - 0.08, tall - 0.02]], BODY);
    // pillars
    for (const s of [-1, 1]) for (const z of [b + 0.05, (b + c) / 2, c - 0.05]) face(m, s > 0 ? [lo + 0.012, belt, z + 0.05, lo + 0.012, belt, z - 0.05, hi + 0.012, tall - 0.05, z - 0.05, hi + 0.012, tall - 0.05, z + 0.05] : [-lo - 0.012, belt, z - 0.05, -lo - 0.012, belt, z + 0.05, -hi - 0.012, tall - 0.05, z + 0.05, -hi - 0.012, tall - 0.05, z - 0.05], BODY);
    for (const s of [-1, 1]) {
      m.box(s * (W + 0.07), belt - 0.02, a + 0.5, 0.09, 0.05, 0.13, 0, BODY, true);
      m.box(s * W * 1.002, 0.62, 0.2, 0.012, 0.09, 0.03, 0, 0x8f9aa0, true);
    }
    if (kind === 'taxi') m.box(0, tall, -0.1, 0.22, 0.09, 0.14, 0, 0xf4f0d8, true);
    if (kind === 'police') { m.box(0, tall, -0.1, 0.55, 0.1, 0.1, 0, 0x2a57c0, true); for (const s of [-1, 1]) m.box(s * (W + 0.004), 0.55, 0.2, 0.01, 1.3, 0.16, 0, 0x2a57c0, true); }
    // front: a grille, or on an electric car a closed nose with a strip of light
    if (smooth) {
      m.box(0, 0.655, -L + 0.045, W * 0.66, 0.03, 0.022, 0, 0xf2f6f8, true);
      m.box(0, 0.28, -L - 0.005, W * 0.55, 0.02, 0.07, 0, 0x23282b, true);
      m.box(0, 0.8, L - 0.035, W * 0.8, 0.03, 0.03, 0, 0xb3261d, true);
    } else {
      m.box(0, 0.3, -L - 0.005, W * 0.5, 0.02, 0.1, 0, 0x23282b, true);
      m.box(0, 0.54, -L + 0.012, W * 0.44, 0.03, 0.12, 0, 0x2b3134, true);
      for (const h of [0.57, 0.605]) m.box(0, h, -L - 0.006, W * 0.42, 0.015, 0.01, 0, 0x9aa3a8, true);
    }
    // sills, door gaps, wipers and the aerial
    for (const s of [-1, 1]) {
      m.box(s * W * 0.985, 0.2, 0.05, 0.02, L - 1.25, 0.07, 0, 0x24292b, true);
      for (const z of kind === 'van' ? [b + 0.6] : [b + 0.05, (b + c) / 2, c - 0.05]) m.box(s * (W + 0.001), 0.32, z, 0.003, 0.008, belt - 0.36, 0, 0x30363a);
      m.box(s * W * 0.32, belt + 0.02, a + 0.06, 0.24, 0.012, 0.012, 0, 0x15181a, true);
    }
    if (kind === 'suv' || kind === 'mpv') for (const s of [-1, 1]) m.box(s * hi * 0.9, tall, (b + c) / 2, 0.02, (c - b) / 2 - 0.1, 0.05, 0, 0x8d969b, true);
    else m.box(0, tall + 0.005, c - 0.1, 0.02, 0.07, 0.05, 0, 0x24292b, true);
    // the road-toll unit behind the windscreen, which every car here must have
    m.box(-W * 0.3, belt + 0.06, a + 0.24, 0.07, 0.03, 0.05, 0, 0x0f1214, true);
    for (const z of [-L + 0.82, L - 0.8]) for (const s of [-1, 1]) wheel(m, s * (W - 0.1), z, 0.32, 0.11);
  }
  // number plates, lamps
  const back = kind === 'lorry' || kind === 'ambulance' ? 0.75 : 0.6;
  for (const [z, y] of [[-L - 0.02, 0.4], [L + 0.01, 0.5]]) {
    // black plates with white signs, as most cars here have
    m.box(0, y, z, 0.26, 0.01, 0.11, 0, 0x15181a, true);
    for (let i = 0; i < 7; i++) if (i !== 3) m.box(-0.2 + i * 0.066, y + 0.026, z + Math.sign(z) * 0.011, 0.02, 0.002, 0.058, 0, 0xe9ebea);
  }
  for (const s of [-1, 1]) {
    m.box(s * W * 0.68, kind === 'lorry' || kind === 'ambulance' ? 0.75 : 0.56, -L + 0.02, 0.19, 0.05, 0.13, 0, 0xf6f4e6);
    m.box(s * W * 0.74, back, L - 0.03, 0.14, 0.05, 0.12, 0, 0xb3261d);
  }
  return m.geometry()!;
}

const PAINTS = [0xf2f2f0, 0xd7dadb, 0x9ca3a7, 0x3b4043, 0x17191b, 0xa3221e, 0x23406b, 0x3f6f8f, 0x5c3a2a, 0xc9bda5, 0x2f5a45];
export const paintOf = (n: number, kind: CarKind, k = n < 1 ? n : (n * 0.137) % 1): number => (kind === 'taxi' ? [0x2a6fb8, 0xe0b52a, 0xe8e8e4, 0xb5402f][Math.floor(k * 4)] : kind === 'van' || kind === 'lorry' || kind === 'minibus' ? [0xf2f2f0, 0xe4e6e4, 0x7d8f9a, 0xd9c79a][Math.floor(k * 4)] : kind === 'police' || kind === 'ambulance' ? 0xf4f4f0 : PAINTS[Math.floor(k * PAINTS.length)]);

/** Only the bodywork takes the colour of the car. Tyres, glass and lamps keep their own. */
const carPaint = new MeshPhongMaterial({ vertexColors: true, specular: 0x46505a, shininess: 46 });
carPaint.onBeforeCompile = (s) => {
  s.vertexShader = s.vertexShader.replace('#include <color_vertex>', `vColor = vec4(color.rgb, 1.0);
#ifdef USE_INSTANCING_COLOR
if (min(color.r, min(color.g, color.b)) > 0.985) vColor.rgb *= instanceColor.rgb;
#endif`);
  outdoor(s);
};

/** Draws all cars of one kind together. */
export class Fleet extends Group {
  private readonly pools = new Map<CarKind, InstancedMesh>();
  private readonly glow: InstancedMesh;
  private readonly beam: InstancedMesh;
  private lamps = 0;
  private beams = 0;
  private readonly m = new Matrix4();
  private readonly tint = new Color();

  constructor(room: number, spot: MeshBasicMaterial, beam: MeshBasicMaterial) {
    super();
    const paint = carPaint;
    for (const k of Object.keys(CARS) as CarKind[]) {
      const g = car(k);
      const mesh = new InstancedMesh(g, paint, k === 'saloon' || k === 'hatch' || k === 'suv' || k === 'mpv' || k === 'ev' ? room : 24);
      mesh.instanceColor = new InstancedBufferAttribute(new Float32Array(mesh.count * 3), 3);
      mesh.instanceMatrix.setUsage(DynamicDrawUsage);
      mesh.frustumCulled = false;
      mesh.castShadow = true;
      mesh.count = 0;
      this.pools.set(k, mesh);
      this.add(mesh);
    }
    const q = new BufferGeometry();
    q.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
    q.setAttribute('uv', new BufferAttribute(new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]), 2));
    q.setIndex([0, 1, 2, 0, 2, 3]);
    this.glow = new InstancedMesh(q, spot, room * 6);
    this.glow.instanceColor = new InstancedBufferAttribute(new Float32Array(room * 18), 3);
    this.beam = new InstancedMesh(q, beam, room * 2);
    for (const g of [this.glow, this.beam]) {
      g.frustumCulled = false;
      g.renderOrder = 26;
      g.count = 0;
      this.add(g);
    }
    this.beam.renderOrder = 5;
  }
  begin(x: number, z: number): void {
    this.position.set(Math.round(x), 0, Math.round(z));
    for (const p of this.pools.values()) p.count = 0;
    this.lamps = this.beams = 0;
  }
  /** Turn 0 looks north. `night` switches the lamps on; `brake` makes the rear lights bright; `blink` -1 left, 1 right. */
  put(kind: CarKind, x: number, y: number, z: number, turn: number, tilt: number, colour: number, night: number, brake: boolean, blink: number, away: number, eye: Vector3): void {
    const p = this.pools.get(kind)!;
    if (p.count >= p.instanceMatrix.count) return;
    const [s, c, ct, st] = [Math.sin(turn), Math.cos(turn), Math.cos(tilt), Math.sin(tilt)];
    [x, z] = [x - this.position.x, z - this.position.z];
    // columns: right, up, back
    this.m.set(c, -s * -st * -1, -s * ct, x, 0, ct, -st, y, s, c * -st * -1, c * ct, z, 0, 0, 0, 1);
    p.setMatrixAt(p.count, this.m);
    p.setColorAt(p.count, this.tint.setHex(colour));
    p.count++;
    const { long, wide } = CARS[kind];
    const [ex, ez] = [eye.x - this.position.x, eye.z - this.position.z];
    const lamp = (side: number, end: number, h: number, size: number, col: number, bright: number) => {
      if (this.lamps >= this.glow.instanceMatrix.count) return;
      const [px, pz] = [x + c * side + s * end, z + s * side - c * end];
      const a = Math.atan2(ex - px, ez - pz);
      const [sa, ca] = [Math.sin(a) * size, Math.cos(a) * size];
      this.m.set(ca, 0, Math.sin(a), px + Math.sin(a) * 0.12, 0, size, 0, y + h, -sa, 0, Math.cos(a), pz + Math.cos(a) * 0.12, 0, 0, 0, 1);
      this.glow.setMatrixAt(this.lamps, this.m);
      this.glow.setColorAt(this.lamps++, this.tint.setHex(col).multiplyScalar(bright));
    };
    // is the eye in front of the car or behind it?
    const ahead = (ex - x) * s - (ez - z) * c > 0;
    if (night > 0.15 && away < 350) {
      for (const q of kind === 'bike' ? [0] : [-1, 1]) lamp(q * wide * 0.34, ahead ? long / 2 : -long / 2, 0.62, ahead ? 0.55 + away * 0.004 : 0.32 + away * 0.002, ahead ? 0xfff2d6 : 0xff3a22, night * (ahead ? 0.95 : brake ? 0.95 : 0.5));
      if (away < 120 && this.beams < this.beam.instanceMatrix.count) {
        const [f, w] = [5.5, 2.6];
        const [px, pz] = [x + s * (long / 2 + f), z - c * (long / 2 + f)];
        this.m.set(c * w, -s * -f, 0, px, 0, 0, 1, y + 0.1, s * w, c * -f, 0, pz, 0, 0, 0, 1);
        this.beam.setMatrixAt(this.beams++, this.m);
      }
    } else if (brake && !ahead && away < 90) for (const q of [-1, 1]) lamp(q * wide * 0.36, -long / 2, 0.62, 0.22, 0xff3a22, 0.7);
    if (blink && away < 120) lamp(blink * wide * 0.46, ahead ? long / 2 : -long / 2, 0.62, 0.24, 0xffa51f, 0.9);
    if ((kind === 'police' || kind === 'ambulance') && brake === false && away < 200) lamp(Math.floor(performance.now() / 180) % 2 ? 0.4 : -0.4, 0.2, CARS[kind].tall + 0.1, 0.5, kind === 'police' ? 0x4a7dff : 0xff3322, 0.8);
  }
  end(): void {
    for (const p of [...this.pools.values()]) {
      p.visible = p.count > 0;
      p.instanceMatrix.needsUpdate = true;
      p.instanceColor!.needsUpdate = true;
    }
    this.glow.count = this.lamps;
    this.beam.count = this.beams;
    this.glow.instanceMatrix.needsUpdate = this.glow.instanceColor!.needsUpdate = this.beam.instanceMatrix.needsUpdate = true;
    this.glow.visible = this.lamps > 0;
    this.beam.visible = this.beams > 0;
  }
}

export interface Seat { x: number; y: number; z: number; turn: number; first?: boolean }
/** One car of a train, or a bus: shape, seats, standing places and doors. Front at -z, floor at y = 0. */
export interface Coach { body: BufferGeometry; glass: BufferGeometry; leaf: BufferGeometry; seats: Seat[]; stand: Seat[]; doors: { x: number; z: number; w: number; y: number }[]; half: number; long: number; floor: number; decks: number[] }

const FLOOR = 0x6f7678;
const WALL = 0xe6e8e4;
function pane(m: Mesher, x: number, y0: number, y1: number, z0: number, z1: number): void {
  const s = Math.sign(x);
  face(m, s > 0 ? [x, y0, z1, x, y0, z0, x, y1, z0, x, y1, z1] : [x, y0, z0, x, y0, z1, x, y1, z1, x, y1, z0], 0xffffff);
}
/** A wall with openings along z. Outside and inside faces. */
function side(m: Mesher, x: number, y0: number, y1: number, z0: number, z1: number, out: number, inn: number): void {
  if (z1 - z0 < 0.01 || y1 - y0 < 0.01) return;
  const s = Math.sign(x);
  const q = (at: number, n: number) => (n > 0 ? [at, y0, z1, at, y0, z0, at, y1, z0, at, y1, z1] : [at, y0, z0, at, y0, z1, at, y1, z1, at, y1, z0]);
  face(m, q(x, s), out);
  face(m, q(x - s * 0.07, -s), inn);
}

export function trainCar(line: string, first: boolean, last: boolean): Coach {
  const m = new Mesher();
  const g = new Mesher();
  const small = /LRT|SENTOSA|SKYTRAIN/.test(line);
  const [L, H, W] = small ? [11.8, 2.35, 1.38] : [22.6, 2.3, 1.52];
  const h = L / 2;
  const accent = parseInt(LINE_COLOUR[line].slice(1), 16);
  const shell = 0xd9dddd;
  const n = small ? 2 : 4;
  const doorW = 1.4;
  const doorZ = Array.from({ length: n }, (_, i) => -h + (L * (i + 0.5)) / n);
  // floor, ceiling, roof, underframe
  face(m, [-W, 0, -h, W, 0, -h, W, 0, h, -W, 0, h], FLOOR, 1);
  face(m, [-W, H, -h, W, H, -h, W, H, h, -W, H, h], 0xf0f1ee, -1);
  hull(m, [[-h, W, H - 0.02, H + 0.32, W * 0.72], [h, W, H - 0.02, H + 0.32, W * 0.72]], 0xaeb4b4);
  hull(m, [[-h + 0.6, W * 0.8, -0.72, -0.08], [h - 0.6, W * 0.8, -0.72, -0.08]], 0x33383a);
  for (const z of [-h + 2.4, h - 2.4]) m.box(0, -1.02, z, 1.0, 1.25, 0.5, 0, 0x26292b, true);
  for (const s of [-1, 1]) {
    const x = s * W;
    let from = -h;
    for (const z of [...doorZ, null]) {
      const to = z === null ? h : z - doorW / 2;
      side(m, x, -0.25, 0.82, from, to, shell, WALL);
      side(m, x, 0.34, 0.46, from, to, accent, WALL);
      m.box(x + s * 0.004, 0.3, (from + to) / 2, 0.006, (to - from) / 2, 0.16, 0, accent, true);
      side(m, x, 1.95, H, from, to, shell, WALL);
      side(m, x, 0.82, 1.95, from, Math.min(to, from + 0.28), shell, WALL);
      side(m, x, 0.82, 1.95, Math.max(from, to - 0.28), to, shell, WALL);
      if (to - from > 0.7) pane(g, x - s * 0.03, 0.82, 1.95, from + 0.28, to - 0.28);
      if (z !== null) {
        side(m, x, 2.0, H, z - doorW / 2, z + doorW / 2, shell, 0x2a3033);
        side(m, x, -0.25, 0, z - doorW / 2, z + doorW / 2, shell, 0x444a4d);
        from = z + doorW / 2;
      }
    }
    // hand rails
    m.box(s * (W - 0.42), 1.9, 0, 0.02, h - 0.4, 0.04, 0, 0xc9cfd0, true);
  }
  // seats along the walls, a pole by every door
  const seats: Seat[] = [];
  const stand: Seat[] = [];
  for (const s of [-1, 1]) {
    let from = -h + 0.35;
    for (const z of [...doorZ, null]) {
      const to = z === null ? h - 0.35 : z - doorW / 2 - 0.25;
      const k = Math.floor((to - from) / 0.46);
      if (k > 0) {
        const c = (from + to) / 2;
        m.box(s * (W - 0.32), 0.36, c, 0.22, (k * 0.46) / 2, 0.08, 0, from < -h + 1 ? 0x9a3b34 : 0x3e6a78, true);
        m.box(s * (W - 0.12), 0.44, c, 0.05, (k * 0.46) / 2, 0.42, 0, from < -h + 1 ? 0xa8463e : 0x4a7a88, true);
        m.box(s * (W - 0.3), 0, c, 0.18, (k * 0.46) / 2 - 0.05, 0.36, 0, 0x545b5e);
        for (let i = 0; i < k; i++) seats.push({ x: s * (W - 0.36), y: 0, z: c + (i - (k - 1) / 2) * 0.46, turn: s > 0 ? -Math.PI / 2 : Math.PI / 2, first: from < -h + 1 });
        for (const e of [-1, 1]) m.box(s * (W - 0.32), 0.3, c + e * ((k * 0.46) / 2 + 0.05), 0.24, 0.02, 0.9, 0, 0xb9c6c8, true);
      }
      if (z !== null) from = z + doorW / 2 + 0.25;
    }
  }
  for (const z of doorZ) {
    m.box(0, 0, z, 0.022, 0.022, H, 0, 0xd8b53a);
    for (const [x, d, t] of [[-0.55, -0.35, 1.2], [0.55, 0.3, -1.4], [-0.35, 0.55, 2.6], [0.35, -0.6, 0.4], [0.05, 0.45, 3.0], [-0.75, 0.05, 1.6], [0.78, -0.05, -1.7]]) stand.push({ x, y: 0, z: z + d, turn: t });
    for (const s of [-1, 1]) { m.box(s * (W - 0.09), 2.02, z, 0.02, 0.62, 0.2, 0, 0xf4f4ef, true); m.box(s * (W - 0.115), 2.1, z, 0.008, 0.5, 0.03, 0, accent, true); }
  }
  for (let z = -h + 1.6; z < h - 1; z += 2.9) for (const x of [-0.4, 0.4]) { stand.push({ x, y: 0, z, turn: x < 0 ? 1.4 : -1.6 }); m.box(x * 1.1, 1.72, z, 0.05, 0.02, 0.1, 0, 0xe9e2c8, true); }
  for (const z of [-0.6, 0.6]) m.box(z, H - 0.03, 0, 0.09, h - 0.5, 0.03, 0, 0xffffff, true);
  // ends: a cab window at the front and back of the train, an open walkway between cars
  for (const [e, end] of [[-1, first], [1, last]] as [number, boolean][]) {
    const z = e * h;
    const wall = (x0: number, x1: number, y0: number, y1: number, col: number, inn: number) => {
      face(m, e < 0 ? [x1, y0, z, x0, y0, z, x0, y1, z, x1, y1, z] : [x0, y0, z, x1, y0, z, x1, y1, z, x0, y1, z], col);
      face(m, e < 0 ? [x0, y0, z + 0.06, x1, y0, z + 0.06, x1, y1, z + 0.06, x0, y1, z + 0.06] : [x1, y0, z - 0.06, x0, y0, z - 0.06, x0, y1, z - 0.06, x1, y1, z - 0.06], inn);
    };
    if (end) {
      wall(-W, W, -0.25, 0.85, accent, WALL);
      wall(-W, W, 2, H + 0.2, shell, WALL);
      wall(-W, -W + 0.18, 0.85, 2, shell, WALL);
      wall(W - 0.18, W, 0.85, 2, shell, WALL);
      face(g, [-W + 0.18, 0.85, z, W - 0.18, 0.85, z, W - 0.18, 2, z, -W + 0.18, 2, z], 0xffffff);
      for (const s of [-1, 1]) m.box(s * W * 0.72, 0.3, z + e * 0.02, 0.17, 0.03, 0.14, 0, e < 0 ? 0xfdf8e4 : 0xc22d22, true);
    } else {
      for (const s of [-1, 1]) wall(Math.min(s * 0.75, s * W), Math.max(s * 0.75, s * W), -0.25, H, 0x8b9294, 0xb9bfbf);
      wall(-0.75, 0.75, 2.05, H, 0x8b9294, 0xb9bfbf);
      m.box(0, -0.06, z + e * 0.25, 0.75, 0.3, 0.06, 0, 0x4d5356);
      for (const s of [-1, 1]) m.box(s * 0.78, 0, z + e * 0.25, 0.04, 0.3, 2.05, 0, 0x3a4043);
      m.box(0, 2.05, z + e * 0.25, 0.8, 0.3, 0.05, 0, 0x3a4043, true);
    }
  }
  return { body: m.geometry()!, glass: g.geometry()!, leaf: leaf(doorW / 2, 2, accent), seats, stand, doors: [-1, 1].flatMap((s) => doorZ.map((z) => ({ x: s * W, z, w: doorW, y: 0 }))), half: W, long: L, floor: 0, decks: [0] };
}
/** One sliding door leaf, with a window. */
function leaf(w: number, h: number, accent: number): BufferGeometry {
  const m = new Mesher();
  for (const s of [-1, 1]) {
    side(m, s * 0.03, 0, 0.85, -w / 2, w / 2, 0xccd2d2, 0xccd2d2);
    side(m, s * 0.03, 0.85, h - 0.15, -w / 2, -w / 2 + 0.1, 0xccd2d2, 0xccd2d2);
    side(m, s * 0.03, 0.85, h - 0.15, w / 2 - 0.1, w / 2, 0xccd2d2, 0xccd2d2);
    side(m, s * 0.03, h - 0.15, h, -w / 2, w / 2, accent, accent);
  }
  return m.geometry()!;
}

export const BUS_LONG = 12;
export function busCoach(double: boolean, electric = false): Coach {
  const m = new Mesher();
  const g = new Mesher();
  const [L, W] = [BUS_LONG, 1.25];
  const h = L / 2;
  // public buses are green all over, as passengers voted for in 2016; the shade and the shape are this project's own
  const body = 0x358652;
  const trim = 0x4a9c62;
  const top = double ? 4.05 : 2.75;
  const deck2 = 2.18;
  // seats on the left (-x is the kerb side: people drive on the left, looking to -z)
  const doors = [{ x: -W, z: -h + 1.0, w: 1.15, y: 0 }, { x: -W, z: 0.6, w: 1.25, y: 0 }];
  face(m, [-W, 0, -h, W, 0, -h, W, 0, h, -W, 0, h], 0x5d6466, 1);
  hull(m, [[-h, W, -0.32, -0.02], [h, W, -0.32, -0.02]], 0x2b2f31);
  const levels: [number, number][] = double ? [[0, deck2], [deck2, top]] : [[0, top]];
  levels.forEach(([y0, y1], k) => {
    for (const s of [-1, 1]) {
      const holes = s < 0 && k === 0 ? doors : [];
      let from = -h;
      for (const d of [...holes, null]) {
        const to = d ? d.z - d.w / 2 : h;
        side(m, s * W, y0 - (k ? 0 : 0.3), y0 + 0.78, from, to, k ? trim : body, 0xd9ddd6);
        side(m, s * W, y1 - 0.38, y1, from, to, k ? body : trim, 0xe6e8e2);
        const n = Math.max(1, Math.round((to - from) / 1.7));
        for (let i = 0; i < n; i++) {
          const [a, b] = [from + ((to - from) * i) / n, from + ((to - from) * (i + 1)) / n];
          side(m, s * W, y0 + 0.78, y1 - 0.38, a, Math.min(b, a + 0.07), 0x23292b, 0x9aa19d);
          pane(g, s * (W - 0.02), y0 + 0.78, y1 - 0.38, a + 0.07, b);
        }
        if (d) {
          side(m, s * W, 2.02, y1, d.z - d.w / 2, d.z + d.w / 2, trim, 0xd9ddd6);
          from = d.z + d.w / 2;
        }
      }
    }
    if (k) {
      face(m, [-W, y0, -h, W, y0, -h, W, y0, h - 2.4, -W, y0, h - 2.4], 0x5d6466, 1);
      face(m, [-W, y0 - 0.06, -h, W, y0 - 0.06, -h, W, y0 - 0.06, h - 2.4, -W, y0 - 0.06, h - 2.4], 0xe9ebe6, -1);
      face(m, [-0.1, y0, h - 2.4, W, y0, h - 2.4, W, y0, h, -0.1, y0, h], 0x5d6466, 1);
    }
  });
  hull(m, [[-h, W, top, top + 0.12, W * 0.94], [h, W, top, top + 0.12, W * 0.94]], 0xe6ebe4);
  if (electric) {
    // batteries under a long cover on the roof, and a lid for the charging plug
    hull(m, [[-h + 1.4, W * 0.72, top + 0.1, top + 0.2, W * 0.6], [-h + 1.8, W * 0.78, top + 0.1, top + 0.38, W * 0.7], [h - 2.4, W * 0.78, top + 0.1, top + 0.38, W * 0.7], [h - 2, W * 0.72, top + 0.1, top + 0.2, W * 0.6]], 0xdfe5df);
    m.box(W + 0.006, 0.32, -h + 1.7, 0.012, 0.24, 0.3, 0, 0x9ed08a, true);
  } else {
    m.box(0, top + 0.1, -h + 3.4, W * 0.62, 1.1, 0.16, 0, 0xd4d9d3);
    m.box(0, top + 0.1, h - 2.2, W * 0.62, 0.9, 0.16, 0, 0xd4d9d3);
    for (let i = 0; i < 5; i++) m.box(0, 0.1 + i * 0.13, h + 0.012, W * 0.55, 0.012, 0.05, 0, 0x23302b, true); // slits for the engine
  }
  // mirrors, wipers, a dark band round the front window, door edges
  for (const s of [-1, 1]) {
    m.box(s * (W + 0.17), 1.45, -h - 0.12, 0.09, 0.05, 0.42, 0, 0x1f2527, true);
    m.box(s * (W + 0.06), 1.86, -h - 0.08, 0.13, 0.03, 0.04, 0, 0x1f2527, true);
    m.box(s * W * 0.4, 0.72, -h - 0.02, 0.34, 0.012, 0.025, 0, 0x14181a, true);
    m.box(s * (W - 0.05), 0.7, -h - 0.015, 0.055, 0.014, 1.46, 0, 0x1c2224, true);
  }
  // the sign at the back: the number in amber lights, and on the new electric buses a wide colour screen
  m.box(0, 1.98, h + 0.02, electric ? W * 0.72 : W * 0.4, 0.02, 0.28, 0, 0x15191b, true);
  if (double) {
    // little lamps at the stairs tell whether there are seats upstairs
    m.box(0.3, 1.62, h - 2.42, 0.06, 0.03, 0.12, 0, 0x15191b, true);
  }
  face(m, [-W, top, -h, W, top, -h, W, top, h, -W, top, h], 0xeceee9, -1);
  // front and back
  for (const e of [-1, 1]) {
    const z = e * h;
    const q = (y0: number, y1: number, col: number) => { face(m, e < 0 ? [W, y0, z, -W, y0, z, -W, y1, z, W, y1, z] : [-W, y0, z, W, y0, z, W, y1, z, -W, y1, z], col); face(m, e < 0 ? [-W, y0, z + 0.05, W, y0, z + 0.05, W, y1, z + 0.05, -W, y1, z + 0.05] : [W, y0, z - 0.05, -W, y0, z - 0.05, -W, y1, z - 0.05, W, y1, z - 0.05], 0xcdd1cc); };
    q(-0.3, e < 0 ? 0.7 : 1.1, body);
    q(e < 0 ? 2.15 : 1.9, double ? deck2 + 0.7 : top, trim);
    face(g, [-W + 0.08, e < 0 ? 0.7 : 1.1, z, W - 0.08, e < 0 ? 0.7 : 1.1, z, W - 0.08, e < 0 ? 2.15 : 1.9, z, -W + 0.08, e < 0 ? 2.15 : 1.9, z], 0xffffff);
    if (double) { q(top - 0.35, top, trim); face(g, [-W + 0.08, deck2 + 0.7, z, W - 0.08, deck2 + 0.7, z, W - 0.08, top - 0.35, z, -W + 0.08, top - 0.35, z], 0xffffff); }
    for (const s of [-1, 1]) m.box(s * W * 0.76, 0.18, z + e * 0.02, 0.18, 0.03, 0.16, 0, e < 0 ? 0xfdf8e4 : 0xb3261d, true);
  }
  m.box(0, 2.22, -h - 0.03, W * 0.8, 0.02, 0.28, 0, 0x15191b, true); // the sign with the number
  for (const z of [-h + 2.6, h - 3]) for (const s of [-1, 1]) wheel2(m, s * (W - 0.12), -0.35, z);
  // driver's place, card readers, poles, bells
  m.box(0.62, 0, -h + 1.35, 0.5, 0.04, 1.1, 0, 0x9aa19d);
  m.box(0.62, 0.35, -h + 0.95, 0.25, 0.25, 0.12, 0, 0x33393b, true);
  m.box(-0.35, 0, -h + 1.25, 0.03, 0.03, 1.3, 0, 0xd8b53a);
  m.box(-0.35, 1.0, -h + 1.2, 0.09, 0.05, 0.24, 0, 0x2a6fb8, true);
  const seats: Seat[] = [];
  const stand: Seat[] = [];
  levels.forEach((_, k) => {
    const y = k ? deck2 : 0;
    for (let z = k ? -h + 0.9 : -h + 3.1; z < h - (k ? 2.8 : 0.7); z += 0.86)
      for (const x of [-0.98, -0.55, 0.55, 0.98]) {
        if (!k && x < 0 && (z < -h + 1.9 || Math.abs(z - 0.6) < 1.15)) continue;
        if (double && !k && x > 0 && z > h - 2.6) continue;
        m.box(x, y + 0.36, z, 0.2, 0.2, 0.09, 0, k ? 0x7a4a58 : 0x3e6a78, true);
        m.box(x, y + 0.45, z + 0.2, 0.2, 0.05, 0.55, 0, k ? 0x8a5866 : 0x4a7a88, true);
        m.box(x, y, z, 0.05, 0.12, 0.36, 0, 0x6b7376);
        seats.push({ x, y, z: z - 0.02, turn: 0, first: !k && z < -h + 4.2 });
      }
    for (let z = -h + 2.2; z < h - 2.4; z += 1.72) for (const s of [-1, 1]) {
      m.box(s * 0.33, y, z, 0.018, 0.018, k ? 1.0 : 2.1, 0, 0xd8b53a);
      m.box(s * 0.33, y + 1.15, z, 0.04, 0.03, 0.07, 0, 0xc22d22, true);
    }
    if (!k) for (let z = -h + 2.4; z < h - 1.5; z += 0.62) stand.push({ x: z % 1.24 > 0.6 ? 0.1 : -0.1, y, z, turn: z % 1.24 > 0.6 ? 1.3 : -1.5 });
  });
  if (double) for (let i = 0; i < 9; i++) m.box(0.72, (i * deck2) / 9, h - 2.35 + i * 0.22, 0.42, 0.13, 0.05, 0, 0x767d7f, true);
  return { body: m.geometry()!, glass: g.geometry()!, leaf: leaf(0.58, 2, body), seats, stand, doors, half: W, long: L, floor: 0.33, decks: double ? [0, deck2] : [0] };
}
function wheel2(m: Mesher, x: number, y: number, z: number): void {
  const w = new Mesher();
  wheel(w, x, z, 0.46, 0.13);
  const g = w.geometry()!;
  const [p, n, c] = ['position', 'normal', 'color'].map((k) => g.getAttribute(k));
  const first = m.n;
  for (let i = 0; i < p.count; i++) m.vertex(p.getX(i), p.getY(i) + y, p.getZ(i), n.getX(i), n.getY(i), n.getZ(i), c ? new Color(c.getX(i), c.getY(i), c.getZ(i)).getHex() : TYRE);
  const ix = g.getIndex()!;
  for (let i = 0; i < ix.count; i += 3) m.triangle(first + ix.getX(i), first + ix.getX(i + 1), first + ix.getX(i + 2));
}

export const glassLook = new MeshLambertMaterial({ color: 0xa9c4cc, transparent: true, opacity: 0.2, depthWrite: false, side: DoubleSide });
export const cabinLook = new MeshLambertMaterial({ vertexColors: true, side: DoubleSide });

/** A whole train or bus that can be seen inside and out. */
export class Vehicle extends Group {
  readonly cars: Group[] = [];
  readonly coaches: Coach[] = [];
  private readonly leaves: { mesh: Mesh; z: number; dir: number; side: number }[] = [];
  constructor(readonly kind: 'train' | 'bus', coaches: Coach[]) {
    super();
    for (const c of coaches) {
      const g = new Group();
      const body = new Mesh(c.body, cabinLook);
      body.castShadow = body.receiveShadow = true;
      const glass = new Mesh(c.glass, glassLook);
      glass.renderOrder = 20;
      g.add(body, glass);
      for (const d of c.doors) for (const dir of [-1, 1]) {
        const mesh = new Mesh(c.leaf, cabinLook);
        const z = d.z + (dir * d.w) / 4;
        mesh.position.set(d.x, d.y, z);
        g.add(mesh);
        this.leaves.push({ mesh, z, dir: (dir * d.w) / 2, side: Math.sign(d.x) });
      }
      this.cars.push(g);
      this.coaches.push(c);
      this.add(g);
    }
  }
  /** Slide the doors on one side: -1 left, 1 right. */
  doors(open: number, side: number): void {
    for (const l of this.leaves) l.mesh.position.z = l.z + (l.side === side ? open * l.dir * 0.96 : 0);
  }
}
