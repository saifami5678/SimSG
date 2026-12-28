/** Aircraft: shapes of our own in two sizes, painted for invented airlines. Also the cabin that the player sits in, and the bridges to the gates. */
import { AdditiveBlending, BufferAttribute, BufferGeometry, CanvasTexture, Color, DoubleSide, DynamicDrawUsage, Euler, Group, InstancedMesh, Matrix4, Mesh, MeshLambertMaterial, MeshPhongMaterial, Points, Quaternion, ShaderMaterial, SRGBColorSpace, Vector3 } from 'three';
import { mood, outdoor } from '../materials';
import { Mesher } from '../mesher';
import { AIRLINES, type Airline, Airport, LONG, type Pose, type Turn } from '../sim/flights';
import { cabinLook } from './vehicles';

/** Radius of the body, height of its middle above the ground, half the span, and height of the cabin floor above the middle. */
export const BODY = [
  { r: 1.98, y: 4.0, span: 17.6, floor: -0.62, chord: 6.4, engines: [5.9], er: 1.12, el: 4.2 },
  { r: 2.95, y: 5.7, span: 30.5, floor: -0.72, chord: 11.6, engines: [9.8], er: 1.75, el: 6.8 },
] as const;
const DARK = 0x1d2429;

const paint = new MeshPhongMaterial({ vertexColors: true, specular: 0x4a545c, shininess: 40 });
paint.onBeforeCompile = (s) => outdoor(s);
const lettering = new Map<string, MeshLambertMaterial>();

/** Outline of the body at a place along it, from 0 at the nose to 1 at the tail: radius, and how far the middle moves up. */
function shape(t: number, r: number): [number, number] {
  if (t < 0.13) {
    const k = t / 0.13;
    const f = Math.sqrt(1 - (1 - k) ** 2.1);
    return [r * Math.max(0.02, f), -r * 0.28 * (1 - k) ** 2];
  }
  if (t > 0.66) {
    const k = (t - 0.66) / 0.34;
    const f = 1 - 0.93 * k ** 1.55;
    return [r * f, r * (1 - f) * 0.74];
  }
  return [r, 0];
}

/** A wing or a fin. The root and the tip are given by the place of the front edge, the length and the thickness. */
function wing(m: Mesher, a: [number, number, number], la: number, ta: number, b: [number, number, number], lb: number, tb: number, colour: number, up: Vector3, steps = 1): void {
  const F: [number, number][] = [[0, 0], [0.07, 0.5], [0.3, 1], [0.62, 0.72], [1, 0.05], [0.62, -0.5], [0.3, -0.72], [0.07, -0.42]];
  const at = (k: number, f: [number, number]): Vector3 => {
    const l = la + (lb - la) * k;
    const t = ta + (tb - ta) * k;
    return new Vector3(a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k + f[0] * l).addScaledVector(up, f[1] * t);
  };
  for (let s = 0; s < steps; s++) for (let i = 0; i < F.length; i++) {
    const [p, q] = [F[i]!, F[(i + 1) % F.length]!];
    const c = [at(s / steps, p), at(s / steps, q), at((s + 1) / steps, q), at((s + 1) / steps, p)] as const;
    const n = c[1].clone().sub(c[0]).cross(c[3].clone().sub(c[0])).normalize();
    // outwards is away from the middle of the wing
    const mid = at((s + 0.5) / steps, [0.4, 0.1]);
    const out = c[0].clone().add(c[2]).multiplyScalar(0.5).sub(mid);
    const flip = n.dot(out) < 0;
    if (flip) n.negate();
    const list = flip ? [c[0], c[3], c[2], c[1]] : c;
    m.quad(list.flatMap((v) => [v.x, v.y, v.z]), n.x, n.y, n.z, colour);
  }
  // the end of the tip
  const tip = F.map((f) => at(1, f));
  const n = new Vector3(b[0] - a[0], b[1] - a[1], 0).normalize();
  const first = m.n;
  tip.forEach((v) => m.vertex(v.x, v.y, v.z, n.x, n.y, n.z, colour));
  for (let i = 1; i + 1 < tip.length; i++) {
    m.triangle(first, first + i, first + i + 1);
    m.triangle(first, first + i + 1, first + i);
  }
}
/** A tube along the length of the plane, open or closed at the front. */
function tube(m: Mesher, x: number, y: number, rings: [number, number, number][], sides: number): void {
  for (let i = 0; i + 1 < rings.length; i++) for (let k = 0; k < sides; k++) {
    const [z0, r0, c0] = rings[i]!;
    const [z1, r1] = rings[i + 1]!;
    const [a, b] = [(k / sides) * Math.PI * 2, ((k + 1) / sides) * Math.PI * 2];
    const slope = (r0 - r1) / (Math.hypot(z1 - z0, r0 - r1) || 1);
    const flat = Math.sqrt(1 - slope * slope);
    const v = (z: number, r: number, g: number) => m.vertex(x + Math.cos(g) * r, y + Math.sin(g) * r, z, Math.cos(g) * flat, Math.sin(g) * flat, slope, c0);
    const [p, q, s, t] = [v(z0, r0, a), v(z1, r1, a), v(z1, r1, b), v(z0, r0, b)];
    m.triangle(p, t, s);
    m.triangle(p, s, q);
  }
}
function wheel(m: Mesher, x: number, z: number, r: number, wide: number): void {
  for (let k = 0; k < 10; k++) {
    const [a, b] = [(k / 10) * Math.PI * 2, ((k + 1) / 10) * Math.PI * 2];
    const p = (g: number, s: number) => [x + s * wide, r + Math.sin(g) * r, z + Math.cos(g) * r];
    const mid = (a + b) / 2;
    m.quad([...p(a, -1), ...p(b, -1), ...p(b, 1), ...p(a, 1)], 0, Math.sin(mid), Math.cos(mid), 0x17191a);
    m.quad([...p(b, -1), ...p(a, -1), ...p(a, 1), ...p(b, 1)], 0, Math.sin(mid), Math.cos(mid), 0x17191a);
    for (const s of [-1, 1]) {
      const c = m.vertex(x + s * wide, r, z, s, 0, 0, 0x8a9296);
      m.vertex(...(p(a, s) as [number, number, number]), s, 0, 0, 0x24282a);
      m.vertex(...(p(b, s) as [number, number, number]), s, 0, 0, 0x24282a);
      m.triangle(c, c + 1, c + 2);
      m.triangle(c, c + 2, c + 1);
    }
  }
}

/** The body alone, or everything that sticks out of it: from inside only the second is seen. */
function plane(size: 0 | 1, look: Airline, fine: boolean, part: 'body' | 'rest'): BufferGeometry {
  const B = BODY[size];
  const L = LONG[size];
  const m = new Mesher();
  const z = (t: number) => (t - 0.5) * L;
  if (part === 'body') {
    const sides = fine ? 24 : 10;
    const stops = fine ? [0, 0.006, 0.02, 0.045, 0.08, 0.13, 0.25, 0.4, 0.55, 0.66, 0.72, 0.78, 0.84, 0.9, 0.95, 1] : [0, 0.03, 0.13, 0.66, 0.8, 1];
    const corner = (i: number, k: number): number => {
      const t = stops[i]!;
      const [r, up] = shape(t, B.r);
      const a = (k / sides) * Math.PI * 2;
      const [c, s] = [Math.cos(a), Math.sin(a)];
      // white above, light grey below, and the tail in the colour of the airline
      const y = s * B.r;
      const colour = t > 0.835 && y > -B.r * 0.4 ? look.tail : t > 0.8 && y > -B.r * 0.55 ? look.stripe : y < -B.r * 0.52 ? 0xaeb4b8 : look.body;
      const slope = t < 0.13 ? -(1 - t / 0.13) * 0.9 : t > 0.66 ? 0.28 : 0;
      const f = Math.sqrt(1 - Math.min(0.96, slope * slope));
      return m.vertex(c * r, B.y + up + s * r, z(t), c * f, s * f, slope, colour);
    };
    for (let i = 0; i + 1 < stops.length; i++) {
      for (let k = 0; k < sides; k++) {
        const [a, b, c, d] = [corner(i, k), corner(i + 1, k), corner(i + 1, k + 1), corner(i, k + 1)];
        m.triangle(a, d, c);
        m.triangle(a, c, b);
      }
    }
    const row = B.floor + 1.12;
    const side = Math.sqrt(B.r ** 2 - row ** 2);
    const lie = Math.atan2(row, side);
    const spot = (t0: number, t1: number, y0: number, y1: number, colour: number) => {
      for (const s of [-1, 1]) {
        const p = (t: number, y: number) => {
          const [r, up] = shape(t, B.r + 0.012);
          const yy = Math.min(y, r * 0.98);
          return [s * Math.sqrt(Math.max(0, r * r - yy * yy)), B.y + up + yy, z(t)];
        };
        const q = s > 0 ? [...p(t1, y0), ...p(t0, y0), ...p(t0, y1), ...p(t1, y1)] : [...p(t0, y0), ...p(t1, y0), ...p(t1, y1), ...p(t0, y1)];
        m.quad(q, s * Math.cos(lie), Math.sin(lie), 0, colour);
      }
    };
    if (fine) {
      for (let q = 0.17; q < 0.76; q += 0.8 / L) spot(q, q + 0.27 / L, row - 0.17, row + 0.19, DARK);
      for (const t of size ? [0.12, 0.33, 0.56, 0.74] : [0.125, 0.76]) for (const [a, b, c, d] of [[t, t + 0.9 / L, -0.75, -0.72], [t, t + 0.9 / L, 1.17, 1.2], [t, t + 0.04 / L, -0.75, 1.2], [t + 0.86 / L, t + 0.9 / L, -0.75, 1.2]] as const) spot(a, b, c, d, 0x8d969b);
    } else spot(0.17, 0.76, row - 0.13, row + 0.13, 0x59636a);
    // the windows of the pilots
    const [c0, c1] = size ? [0.03, 0.052] : [0.034, 0.062];
    for (let k = 0; k < 6; k++) {
      const a = (k: number) => Math.PI / 2 + ((k - 3) / 3) * 0.98;
      const p = (t: number, g: number) => {
        const [r, up] = shape(t, B.r + 0.015);
        return [Math.cos(g) * (r + 0.01), B.y + up + Math.sin(g) * (r + 0.01), z(t)];
      };
      const [g0, g1] = [a(k) + 0.03, a(k + 1) - 0.03];
      m.quad([...p(c1, g0), ...p(c1, g1), ...p(c0, g1), ...p(c0, g0)], Math.cos((g0 + g1) / 2) * 0.7, 0.5, -0.5, DARK);
      m.quad([...p(c0, g0), ...p(c0, g1), ...p(c1, g1), ...p(c1, g0)], Math.cos((g0 + g1) / 2) * 0.7, 0.5, -0.5, DARK);
    }
    return m.geometry()!;
  }
  const grey = 0xb9c0c4;
  const root = -B.r * 0.55;
  const front = z(0.36);
  for (const s of [-1, 1]) {
    const up = new Vector3(0, 1, 0);
    const back = B.span * 0.5;
    wing(m, [s * B.r * 0.4, B.y + root, front], B.chord, B.chord * 0.075, [s * B.span * 0.36, B.y + root + B.span * 0.035, front + back * 0.37], B.chord * 0.58, B.chord * 0.035, grey, up);
    wing(m, [s * B.span * 0.36, B.y + root + B.span * 0.035, front + back * 0.37], B.chord * 0.58, B.chord * 0.035, [s * B.span * 0.96, B.y + root + B.span * 0.1, front + back], B.chord * 0.24, B.chord * 0.012, grey, up);
    // the tip turns up
    wing(m, [s * B.span * 0.96, B.y + root + B.span * 0.1, front + back], B.chord * 0.24, 0.1, [s * B.span, B.y + root + B.span * 0.1 + B.chord * 0.34, front + back + B.chord * 0.2], B.chord * 0.1, 0.05, look.tail, new Vector3(-s, 0.25, 0).normalize());
    // tailplane
    wing(m, [s * B.r * 0.25, B.y + B.r * 0.55, z(0.89)], B.chord * 0.62, 0.3, [s * B.span * 0.37, B.y + B.r * 0.55 + B.span * 0.03, z(0.89) + B.span * 0.2], B.chord * 0.26, 0.1, grey, up);
    for (const e of B.engines) {
      const [x, y, fz] = [s * e, B.y + root + (e / B.span) * B.span * 0.075 - B.er * 1.08, front + (e / B.span) * back * 0.9 - B.el * 0.72];
      const n = fine ? 16 : 8;
      tube(m, x, y, [[fz, B.er * 0.9, 0xc9cfd2], [fz + 0.12 * B.el, B.er * 1.02, look.body], [fz + 0.55 * B.el, B.er, look.body], [fz + 0.8 * B.el, B.er * 0.78, 0x8d969b], [fz + B.el, B.er * 0.5, 0x5f686d]], n);
      const c = m.vertex(x, y, fz + 0.3, 0, 0, -1, 0x9aa3a8);
      for (let k = 0; k <= n; k++) m.vertex(x + Math.cos((k / n) * Math.PI * 2) * B.er * 0.88, y + Math.sin((k / n) * Math.PI * 2) * B.er * 0.88, fz + 0.12, 0, 0, -1, k % 2 ? 0x2a3135 : 0x3c464b);
      for (let k = 0; k < n; k++) m.triangle(c, c + 2 + k, c + 1 + k);
      m.box(x, y + B.er * 0.9, fz + B.el * 0.62, 0.12, B.el * 0.36, B.er * 0.5, 0, grey, true);
    }
    if (fine) {
      // wheels under the wing
      const [wx, wz, r] = size ? [4.6, z(0.545), 0.62] : [2.9, z(0.535), 0.5];
      m.box(s * wx, r, wz, 0.12, 0.12, B.y + root - r + 0.3, 0, 0x9aa3a8);
      for (const dz of size ? [-0.85, 0.85] : [0]) for (const dx of [-0.32, 0.32]) wheel(m, s * wx + dx, wz + dz, r, 0.17);
      m.box(s * (wx + 0.4), r + 0.5, wz, 0.03, 0.7, B.y + root - r - 0.5, 0, look.body);
    } else m.box(s * (size ? 4.6 : 2.9), 0, z(0.54), 0.4, size ? 1.4 : 0.6, B.y + root, 0, 0x2a2f31);
  }
  // fin
  wing(m, [0, B.y + B.r * 0.7, z(0.8)], B.chord * 0.98, 0.28, [0, B.y + B.r + B.span * 0.42, z(0.8) + B.span * 0.33], B.chord * 0.36, 0.1, look.tail, new Vector3(1, 0, 0));
  wing(m, [0, B.y + B.r * 0.9, z(0.725)], B.chord * 0.7, 0.12, [0, B.y + B.r * 1.35, z(0.815)], B.chord * 0.3, 0.1, look.tail, new Vector3(1, 0, 0));
  const nr = size ? 0.5 : 0.38;
  m.box(0, nr, z(0.115), 0.08, 0.08, B.y - B.r - nr + 0.3, 0, 0x9aa3a8);
  if (fine) for (const dx of [-0.2, 0.2]) wheel(m, dx, z(0.115), nr, 0.11);
  return m.geometry()!;
}

/** The name of the airline along the body, on both sides. */
function letters(size: 0 | 1): BufferGeometry {
  const B = BODY[size];
  const L = LONG[size];
  const g = new BufferGeometry();
  const [y0, y1] = [B.floor + 1.45, B.r * 0.93];
  const x = (y: number) => Math.sqrt(Math.max(0, (B.r + 0.03) ** 2 - y * y));
  const wide = (y1 - y0) * 1.18 * 8;
  const [z0, z1] = [-0.35 * L, -0.35 * L + wide];
  const p: number[] = [];
  const uv: number[] = [];
  const n: number[] = [];
  for (const s of [-1, 1]) for (let k = 0; k < 3; k++) {
    const [a, b] = [y0 + ((y1 - y0) * k) / 3, y0 + ((y1 - y0) * (k + 1)) / 3];
    // on the left side of the plane the text begins at the nose, on the right side at the tail
    const [l, r] = s < 0 ? [z0, z1] : [z1, z0];
    const c = [[l, a, 0, k / 3], [r, a, 1, k / 3], [r, b, 1, (k + 1) / 3], [l, a, 0, k / 3], [r, b, 1, (k + 1) / 3], [l, b, 0, (k + 1) / 3]];
    for (const [zz, y, u, v] of c as [number, number, number, number][]) {
      p.push(s * x(y), B.y + y, zz);
      uv.push(u, v);
      n.push(s * 0.8, 0.6, 0);
    }
  }
  g.setAttribute('position', new BufferAttribute(new Float32Array(p), 3));
  g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  g.setAttribute('normal', new BufferAttribute(new Float32Array(n), 3));
  return g;
}
function lettersLook(line: string): MeshLambertMaterial {
  let m = lettering.get(line);
  if (!m) {
    const k = document.createElement('canvas');
    [k.width, k.height] = [512, 64];
    const c = k.getContext('2d')!;
    c.font = '700 54px "Segoe UI", "Noto Sans", system-ui, sans-serif';
    c.textBaseline = 'middle';
    c.fillStyle = `#${new Color(AIRLINES[line]!.tail).getHexString()}`;
    c.fillText(AIRLINES[line]!.name, 6, 34, 500);
    const t = new CanvasTexture(k);
    t.colorSpace = SRGBColorSpace;
    t.anisotropy = 4;
    lettering.set(line, (m = new MeshLambertMaterial({ map: t, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, side: DoubleSide })));
    m.onBeforeCompile = (s) => outdoor(s);
  }
  return m;
}

const turnTo = new Euler(0, 0, 0, 'YXZ');
const spin = new Quaternion();
/** Place and attitude of a plane as a matrix. The wheels touch the ground at `y`. */
export function matrixOf(p: Pose, y: number, out = new Matrix4()): Matrix4 {
  turnTo.set(p.pitch, -p.h, -p.bank);
  spin.setFromEuler(turnTo);
  return out.compose(new Vector3(p.x, p.y + y, p.z), spin, new Vector3(1, 1, 1));
}

const FAR = 9000;
const NEAR = 700;
/** Draws all planes in sight. */
export class Planes extends Group {
  private readonly pools = new Map<string, InstancedMesh>();
  private readonly lamps: Points;
  private readonly m = new Matrix4();
  private readonly pose: Pose = { x: 0, y: 0, z: 0, h: 0, pitch: 0, bank: 0, v: 0 };
  /** Planes near the player: they are heard, and they are in the way. */
  loud: { x: number; y: number; z: number; v: number }[] = [];
  private bridges: Mesh | null = null;

  constructor(readonly port: Airport, private readonly land: (x: number, z: number) => number, private readonly rich: boolean) {
    super();
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(700 * 3), 3).setUsage(DynamicDrawUsage));
    g.setAttribute('tone', new BufferAttribute(new Float32Array(700 * 4), 4).setUsage(DynamicDrawUsage));
    this.lamps = new Points(g, new ShaderMaterial({
      transparent: true, depthWrite: false, blending: AdditiveBlending,
      uniforms: { uNight: mood.uNight },
      vertexShader: 'attribute vec4 tone; varying vec3 vC; uniform float uNight; void main() { vec4 p = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * p; gl_PointSize = clamp(tone.w * 900.0 / max(1.0, -p.z), 2.6, 40.0); vC = tone.rgb * mix(0.4, 1.4, uNight) * (tone.w > 0.4 ? 1.0 : clamp(900.0 / max(1.0, -p.z), 0.12, 1.0)); }',
      fragmentShader: 'varying vec3 vC; void main() { float d = length(gl_PointCoord - 0.5); gl_FragColor = vec4(vC, smoothstep(0.5, 0.05, d)); }',
    }));
    this.lamps.frustumCulled = false;
    this.add(this.lamps);
  }

  private pool(key: string, make: () => InstancedMesh): InstancedMesh {
    let p = this.pools.get(key);
    if (!p) {
      p = make();
      p.frustumCulled = false;
      p.count = 0;
      p.instanceMatrix.setUsage(DynamicDrawUsage);
      this.pools.set(key, p);
      this.add(p);
    }
    return p;
  }
  private put(key: string, make: () => InstancedMesh, m: Matrix4): void {
    const p = this.pool(key, make);
    if (p.count < p.instanceMatrix.count) p.setMatrixAt(p.count++, m);
  }

  /** `mine`: the plane the player sits in. From inside its body is not drawn. */
  update(eye: Vector3, t: number, mine: Turn | null, inside: boolean): void {
    for (const p of this.pools.values()) p.count = 0;
    this.loud = [];
    const at = this.lamps.geometry.getAttribute('position') as BufferAttribute;
    const tone = this.lamps.geometry.getAttribute('tone') as BufferAttribute;
    let n = 0;
    const lamp = (x: number, y: number, z: number, r: number, g: number, b: number, size: number) => {
      if (n >= 700) return;
      const v = new Vector3(x, y, z).applyMatrix4(this.m);
      at.setXYZ(n, v.x, v.y, v.z);
      tone.setXYZW(n++, r, g, b, size);
    };
    if (Math.abs(eye.x - 15400) < 16000 && Math.abs(eye.z + 7200) < 16000) for (const q of this.port.active(t)) {
      const p = this.port.pose(q, t, this.pose);
      const away = Math.hypot(p.x - eye.x, p.y - eye.y, p.z - eye.z);
      const own = mine?.id === q.id;
      if (away > (p.y > 40 ? 15000 : FAR) && !own) continue;
      const ground = p.y < 60 ? Math.max(0, this.land(p.x, p.z)) : 5;
      matrixOf(p, ground, this.m);
      const size = +q.wide as 0 | 1;
      const look = AIRLINES[q.line]!;
      const near = away < NEAR || own;
      const mesh = (part: 'body' | 'rest', fine: boolean) => () => {
        const i = new InstancedMesh(plane(size, look, fine, part), paint, fine ? 24 : 60);
        i.castShadow = fine;
        return i;
      };
      if (!(own && inside)) this.put(`${size}${q.line}${near ? 'f' : ''}b`, mesh('body', near), this.m);
      this.put(`${size}${q.line}${near ? 'f' : ''}r`, mesh('rest', near), this.m);
      if (near && this.rich && !(own && inside)) this.put(`${size}${q.line}t`, () => new InstancedMesh(letters(size), lettersLook(q.line), 24), this.m);
      if (away < 700 && Math.abs(p.v) > 3) this.loud.push({ x: p.x, y: p.y + ground, z: p.z, v: p.v });
      // position lamps, the red flash, and the big lamps in front when it lands or takes off
      const going = t < q.on + 40 || t > q.off - 60;
      const B = BODY[size];
      const L = LONG[size];
      if (going && !(own && inside)) {
        const [ty, tz] = [B.y - B.r * 0.55 + B.span * 0.1 + 0.25, -0.14 * L + B.span * 0.5 + B.chord * 0.05];
        lamp(-B.span * 0.98, ty, tz, 1, 0.12, 0.08, 0.5);
        lamp(B.span * 0.98, ty, tz, 0.1, 1, 0.35, 0.5);
        if ((t + q.stand * 0.37) % 1.2 < 0.12) lamp(0, B.y + B.r + 0.2, 0, 1, 0.1, 0.06, 0.9);
        if (p.y > 0.5 && (t + q.stand * 0.21) % 1.3 < 0.08) for (const s of [-1, 1]) lamp(s * B.span * 0.98, ty, tz + B.chord * 0.2, 1, 1, 1, 1);
        if (Math.abs(p.v) > 20 && p.y < 2600) for (const s of [-1, 1]) lamp(s * B.r * 1.4, B.y - B.r * 0.5, -L * 0.18, 1, 0.97, 0.88, 1.5);
      }
    }
    for (const p of this.pools.values()) {
      p.visible = p.count > 0;
      p.instanceMatrix.needsUpdate = true;
    }
    this.lamps.geometry.setDrawRange(0, n);
    at.needsUpdate = tone.needsUpdate = true;
    this.walkways(eye);
    this.guides(eye);
  }

  private field: Points | null = null;
  private fieldAt = 0;
  /** Lamps along the runways and taxiways: white, green where a runway begins, red where it ends, blue beside the taxiways. */
  private guides(eye: Vector3): void {
    const near = Math.abs(eye.x - 15400) < 12000 && Math.abs(eye.z + 7200) < 12000 && mood.uNight.value > 0.15;
    if (this.field) this.field.visible = near;
    if (!near) return;
    const now = performance.now();
    if (this.field && now < this.fieldAt) return;
    this.fieldAt = now + 6000; // the land is known better once its tiles are here
    const [p, c]: [number[], number[]] = [[], []];
    const put = (x: number, z: number, r: number, g: number, b: number, size: number) => {
      p.push(x, Math.max(0, this.land(x, z)) + 0.45, z);
      c.push(r, g, b, size);
    };
    const { air } = this.port;
    for (const r of air.runways) {
      const long = Math.hypot(r.x1 - r.x0, r.z1 - r.z0);
      const [ux, uz] = [(r.x1 - r.x0) / long, (r.z1 - r.z0) / long];
      const at = (m: number, w: number): [number, number] => [r.x0 + ux * m - uz * w, r.z0 + uz * m + ux * w];
      for (let m = 0; m <= long; m += 60) for (const w of [-31, 31]) put(...at(m, w), 1, 0.93, 0.75, 0.34);
      for (let m = 15; m < long; m += 30) put(...at(m, 0), 1, 0.95, m > long - 900 ? 0.3 : 0.82, 0.24);
      for (let w = -30; w <= 30; w += 3) {
        put(...at(-3, w), 0.1, 1, 0.4, 0.3);
        put(...at(long + 3, w), 1, 0.12, 0.08, 0.3);
      }
      for (let m = 30; m <= 840; m += 30) for (const w of m === 300 ? [-12, -8, -4, 0, 4, 8, 12] : [-1.5, 0, 1.5]) put(...at(-m, w), 1, 0.95, 0.85, 0.42);
    }
    for (let i = 0; i < air.kinds.length; i++) {
      if (air.kinds[i] !== 0) continue;
      const [a, b] = [air.ways[i * 2]!, air.ways[i * 2 + 1]!];
      const [x0, z0, x1, z1] = [air.at[a * 2]! / 2, air.at[a * 2 + 1]! / 2, air.at[b * 2]! / 2, air.at[b * 2 + 1]! / 2];
      const d = Math.hypot(x1 - x0, z1 - z0);
      if (d < 1) continue;
      for (let s = (i * 17) % 34; s < d; s += 34) for (const w of [-13, 13]) put(x0 + ((x1 - x0) * s) / d - ((z1 - z0) / d) * w, z0 + ((z1 - z0) * s) / d + ((x1 - x0) / d) * w, 0.12, 0.3, 1, 0.2);
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(p), 3));
    g.setAttribute('tone', new BufferAttribute(new Float32Array(c), 4));
    if (this.field) {
      this.field.geometry.dispose();
      this.field.geometry = g;
      return;
    }
    this.field = new Points(g, this.lamps.material);
    this.field.frustumCulled = false;
    this.add(this.field);
  }

  /** The bridges between the building and the planes. */
  private walkways(eye: Vector3): void {
    const near = Math.abs(eye.x - 15400) < 3500 && Math.abs(eye.z + 7200) < 4200;
    if (this.bridges) this.bridges.visible = near;
    if (!near || this.bridges) return;
    const m = new Mesher();
    for (const line of this.port.air.bridges) for (let i = 0; i + 1 < line.length; i++) {
      const [a, b] = [line[i]!, line[i + 1]!];
      const d = Math.hypot(b.x - a.x, b.z - a.z);
      if (d < 0.5) continue;
      const [x, z] = [(a.x + b.x) / 2, (a.z + b.z) / 2];
      const h = Math.atan2(b.x - a.x, -(b.z - a.z));
      const y = Math.max(0, this.land(x, z));
      m.box(x, y + 3.6, z, 1.5, d / 2 + 0.2, 0.25, h, 0x8d969b, true);
      m.box(x, y + 3.85, z, 1.45, d / 2 + 0.2, 0.75, h, 0xd3d8da);
      m.box(x, y + 4.6, z, 1.42, d / 2 + 0.2, 1.05, h, 0x50606a);
      m.box(x, y + 5.65, z, 1.55, d / 2 + 0.3, 0.4, h, 0xe3e6e6, true);
      if (i % 2 === 0) m.box(x, y - 0.3, z, 0.35, 0.35, 4, h, 0x9aa3a8);
    }
    const g = m.geometry();
    if (!g) return;
    this.bridges = new Mesh(g, paint);
    this.bridges.castShadow = true;
    this.add(this.bridges);
  }
}

export interface Seat { x: number; y: number; z: number; row: number }
/** The cabin: rows of seats, windows in the walls, lockers above. Its middle and direction are those of the plane. */
export class Cabin {
  readonly group = new Group();
  readonly seats: Seat[] = [];
  /** Seats at the windows, that the player can have. */
  readonly best: number[] = [];
  readonly floor: number;
  readonly from: number;
  readonly to: number;
  readonly half: number;

  constructor(readonly wide: boolean) {
    const B = BODY[+wide]!;
    const L = LONG[+wide]!;
    const r = B.r - 0.1;
    const m = new Mesher();
    const pitch = 0.8;
    const W = 0.19; // half the width of a window
    const rows = wide ? 44 : 28;
    const from = -L * 0.33;
    const to = from + rows * pitch + 0.6;
    this.floor = B.y + B.floor;
    [this.from, this.to] = [from, to];
    const y = (v: number) => B.y + v;
    const edge = (v: number) => Math.sqrt(Math.max(0.01, r * r - v * v));
    this.half = edge(B.floor);
    const f = B.floor;
    const [low, high] = [f + 0.84, f + 1.33];
    const top = wide ? f + 2.35 : f + 2.12;
    // carpet
    m.quad([-this.half, y(f), to, this.half, y(f), to, this.half, y(f), from, -this.half, y(f), from], 0, 1, 0, 0x3d4a57);
    for (const s of [-1, 1]) {
      const strip = (z0: number, z1: number, a: number, b: number, c: number) => {
        const [xa, xb] = [edge(a) * s, edge(b) * s];
        m.quad([xa, y(a), z0, xa, y(a), z1, xb, y(b), z1, xb, y(b), z0], -s, 0, 0, c);
      };
      for (const [a, b, c] of [[f, f + 0.35, 0xc9c8c2], [f + 0.35, low, 0xe7e6e0], [high, top - 0.42, 0xefeeea]] as const) for (let k = 0; k < 2; k++) strip(from, to, a + ((b - a) * k) / 2, a + ((b - a) * (k + 1)) / 2, c);
      // a window beside every row
      for (let i = 0; i <= rows; i++) {
        const z = from + 0.17 + i * pitch; // beside the head of the person who sits there
        strip(i ? z - pitch + W : from, i === rows ? to : z - W, low, high, 0xe7e6e0);
        if (i === rows) break;
        // rounded frame, set back a little
        for (const [z0, z1, a, b] of [[z - W - 0.015, z - W + 0.01, low, high], [z + W - 0.01, z + W + 0.015, low, high]] as const) {
          const [xa, xb] = [edge(a) * s, edge(b) * s];
          m.quad([xa - s * 0.015, y(a), z0, xa - s * 0.015, y(a), z1, xb - s * 0.015, y(b), z1, xb - s * 0.015, y(b), z0], -s, 0, 0, 0xc4c6c4);
          const at = z0 < z ? z - W : z + W;
          m.quad([xa, y(a), at, xa + s * 0.09, y(a), at, xb + s * 0.09, y(b), at, xb, y(b), at], 0, 0, z0 < z ? 1 : -1, 0xb4b6b4);
        }
        for (const [v, up] of [[low, 1], [high, -1]] as const) m.quad([edge(v) * s, y(v), z - W, edge(v) * s, y(v), z + W, (edge(v) + 0.09) * s, y(v), z + W, (edge(v) + 0.09) * s, y(v), z - W], 0, up, 0, 0xb4b6b4);
      }
      // lockers and the ceiling
      const [bx, by] = [edge(top - 0.42), top - 0.42];
      const inner = wide ? bx - 0.78 : bx - 0.62;
      m.quad([bx * s, y(by), from, bx * s, y(by), to, inner * s, y(by - 0.02), to, inner * s, y(by - 0.02), from], 0, -1, 0, 0xd6d6d1);
      m.quad([inner * s, y(by - 0.02), from, inner * s, y(by - 0.02), to, (inner - 0.08) * s, y(top - 0.04), to, (inner - 0.08) * s, y(top - 0.04), from], -s, 0, 0, 0xf4f4f1);
      for (let z = from + 1.2; z < to; z += 1.6) m.quad([(inner - 0.001) * s - s * 0.012, y(by), z, (inner - 0.001) * s - s * 0.012, y(by), z + 0.02, (inner - 0.085) * s - s * 0.012, y(top - 0.05), z + 0.02, (inner - 0.085) * s - s * 0.012, y(top - 0.05), z], -s, 0, 0, 0x9a9d9c);
      // the lamps above each row
      m.quad([(inner + 0.32) * s, y(by - 0.025), from, (inner + 0.32) * s, y(by - 0.025), to, (inner + 0.24) * s, y(by - 0.025), to, (inner + 0.24) * s, y(by - 0.025), from], 0, -1, 0, 0xffffff);
    }
    const inner = edge(top - 0.42) - (wide ? 0.86 : 0.7);
    m.quad([-inner, y(top - 0.04), from, inner, y(top - 0.04), from, inner, y(top - 0.04), to, -inner, y(top - 0.04), to], 0, -1, 0, 0xf6f6f3);
    if (wide) for (const s of [-1, 1]) {
      // the lockers in the middle
      m.quad([s * 0.72, y(top - 0.05), from, s * 0.72, y(top - 0.05), to, s * 0.62, y(top - 0.45), to, s * 0.62, y(top - 0.45), from], s, 0, 0, 0xf1f1ee);
      m.quad([0, y(top - 0.45), from, s * 0.62, y(top - 0.45), from, s * 0.62, y(top - 0.45), to, 0, y(top - 0.45), to], 0, -1, 0, 0xd6d6d1);
    }
    // walls in front and behind
    for (const [z, n] of [[from, 1], [to, -1]] as const) {
      const k = 14;
      const c = m.vertex(0, y(f + 0.9), z, 0, 0, n, 0xdcdbd4);
      const ring = Array.from({ length: k + 1 }, (_, i) => -0.42 + (i / k) * (Math.PI + 0.84));
      ring.forEach((a) => m.vertex(Math.cos(a) * r, Math.max(y(f), B.y + Math.sin(a) * r), z, 0, 0, n, 0xdcdbd4));
      for (let i = 0; i < k; i++) m.triangle(c, c + 1 + i, c + 2 + i);
      m.triangle(c, c + 1 + k, c + 1);
      m.box(0, y(f), z + n * 0.02, 0.36, 0.015, 1.9, 0, 0xb9b8b1);
      m.box(0, y(f + 1.95), z + n * 0.03, 0.3, 0.012, 0.14, 0, 0x2f6b4f);
    }
    const xs = wide ? [-2.45, -1.95, -1.45, -0.5, 0, 0.5, 1.45, 1.95, 2.45] : [-1.5, -1.02, -0.54, 0.54, 1.02, 1.5];
    for (let i = 0; i < rows; i++) {
      const z = from + 0.36 + i * pitch;
      const cloth = wide ? (i % 2 ? 0x5a4060 : 0x644869) : i % 2 ? 0x2f5a6a : 0x346274;
      xs.forEach((x, k) => {
        const sx = Math.sign(x || 1);
        m.box(x, y(f + 0.32), z, 0.215, 0.23, 0.13, 0, cloth, true);
        m.box(x, y(f + 0.42), z + 0.27, 0.215, 0.05, 0.68, 0, cloth, true);
        m.box(x, y(f + 0.92), z + 0.215, 0.13, 0.012, 0.19, 0, 0xdedcd3, true);
        if (Math.abs(x) < 1.4 || k % 3 === 1) m.box(x - sx * 0.24, y(f + 0.6), z + 0.02, 0.022, 0.2, 0.04, 0, 0x33393d, true);
        // table, pocket and a small screen in the back of the seat
        m.box(x, y(f + 0.66), z + 0.33, 0.17, 0.014, 0.17, 0, 0x8d9294, true);
        if (wide) m.box(x, y(f + 0.88), z + 0.335, 0.13, 0.01, 0.15, 0, 0x101820, true);
        m.box(x, y(f), z + 0.05, 0.03, 0.2, 0.32, 0, 0x6d7579);
        const id = this.seats.push({ x, y: this.floor + 0.02, z: z + 0.03, row: i }) - 1;
        if (k === 0 || k === xs.length - 1) this.best.push(id);
      });
    }
    const mesh = new Mesh(m.geometry()!, cabinLook);
    this.group.add(mesh);
    this.group.matrixAutoUpdate = false;
  }
  dispose(): void {
    this.group.removeFromParent();
    this.group.traverse((q) => (q as Mesh).geometry?.dispose?.());
  }
  /** Where a place in the cabin is in the world now. */
  world(x: number, y: number, z: number): Vector3 {
    return new Vector3(x, y, z).applyMatrix4(this.group.matrix);
  }
}
