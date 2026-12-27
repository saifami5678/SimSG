/** Trees with real leaves, for the game: branches, clumps of leaves near the eye, and flat pictures of whole trees further away. */
import { BufferAttribute, type BufferGeometry, CanvasTexture, DoubleSide, LinearMipmapLinearFilter, MeshLambertMaterial, SRGBColorSpace } from 'three';
import { mood } from './materials';
import { Mesher } from './mesher';

const luck = (n: number): number => {
  const x = Math.sin(n * 127.1 + 11.7) * 43758.5453;
  return x - Math.floor(x);
};
/** One tree is 10 m tall before it is scaled: canopy width, height of its middle, its half height, trunk, leaf colours, clumps. */
interface Kind { r: number; y: number; h: number; trunk: number; bark: number; clumps: number; size: number; flat: number; look: number }
const KINDS: Kind[] = [
  { r: 6.2, y: 7.8, h: 1.9, trunk: 0.36, bark: 0x6d5f50, clumps: 62, size: 2.7, flat: 0.75, look: 0 }, { r: 4.3, y: 7, h: 3, trunk: 0.3, bark: 0x75685a, clumps: 56, size: 2.4, flat: 0.35, look: 1 }, { r: 3.7, y: 7, h: 2.9, trunk: 0.24, bark: 0x7a6a56, clumps: 48, size: 2.2, flat: 0.3, look: 2 },
  { r: 3, y: 8.4, h: 1, trunk: 0.17, bark: 0x9a8a72, clumps: 0, size: 0, flat: 0, look: 3 }, { r: 2.6, y: 6.4, h: 4, trunk: 0.24, bark: 0x5f5548, clumps: 46, size: 2, flat: 0.2, look: 1 }, { r: 3.3, y: 7.3, h: 2.9, trunk: 0.2, bark: 0x6d6152, clumps: 40, size: 2.3, flat: 0.3, look: 0 },
  { r: 4.4, y: 3.8, h: 3.8, trunk: 0, bark: 0, clumps: 46, size: 2.8, flat: 0.2, look: 1 }, { r: 3.9, y: 6, h: 3.6, trunk: 0.25, bark: 0x776a58, clumps: 44, size: 2.4, flat: 0.3, look: 0 },
];
const GREEN = [['#5d7f3a', '#48692f', '#77994a', '#38552a'], ['#6f9440', '#567a35', '#8bab52', '#41602c'], ['#90963a', '#6d8234', '#c9b13a', '#54692d'], ['#6d9143', '#557636', '#88a952', '#435f2d']];

/** The leaf picture: a white corner for bark, four clumps, one palm leaf, and eight whole trees. 1024 x 1024. */
function picture(): CanvasTexture {
  const k = document.createElement('canvas');
  k.width = k.height = 1024;
  const g = k.getContext('2d')!;
  const leaf = (x: number, y: number, l: number, w: number, a: number, c: string) => {
    g.save();
    g.translate(x, y);
    g.rotate(a);
    g.fillStyle = c;
    g.beginPath();
    g.moveTo(0, 0);
    g.quadraticCurveTo(w, l * 0.45, 0, l);
    g.quadraticCurveTo(-w, l * 0.45, 0, 0);
    g.fill();
    g.restore();
  };
  const clump = (cx: number, cy: number, r: number, look: number, n: number, seed: number, size: number) => {
    g.save();
    g.beginPath();
    g.rect(cx - r, cy - r, r * 2, r * 2);
    g.clip();
    for (let i = 0; i < n; i++) {
      const a = luck(seed + i) * Math.PI * 2;
      const d = Math.sqrt(luck(seed + i + 0.31)) * r * 0.8;
      const up = Math.sin(a) * d;
      const c = GREEN[look][luck(seed + i * 1.7) < 0.42 + up / r * 0.3 ? (luck(seed + i * 2.3) < 0.5 ? 1 : 3) : luck(seed + i * 3.1) < 0.6 ? 0 : 2];
      leaf(cx + Math.cos(a) * d, cy + up, size * (0.8 + luck(seed + i * 5) * 0.7), size * 0.4, luck(seed + i * 7) * 7, c);
    }
    g.restore();
  };
  for (let i = 0; i < 4; i++) clump(128 + i * 256, 128, 124, i, 330, i * 1000, i === 2 ? 17 : 21);
  // a palm leaf, from its stem on the left to its tip
  g.strokeStyle = '#7d8a45';
  g.lineWidth = 4;
  g.beginPath();
  g.moveTo(4, 320);
  g.lineTo(508, 320);
  g.stroke();
  for (let i = 0; i < 62; i++) {
    const x = 14 + i * 7.9;
    const l = 62 * Math.sin(Math.min(1, (i + 7) / 24) * 1.57) * (1 - (i / 62) ** 3);
    for (const s of [1, -1]) leaf(x, 320, l, 5.5, s > 0 ? -0.62 : Math.PI + 0.62, GREEN[3][i % 3]);
  }
  // whole trees, each in a square of 256
  KINDS.forEach((q, i) => {
    const [x0, y0] = [(i % 4) * 256, 512 + Math.floor(i / 4) * 256];
    const s = 256 / 13;
    const X = (x: number) => x0 + 128 + x * s;
    const Y = (y: number) => y0 + 250 - y * s;
    if (q.trunk) {
      g.fillStyle = '#6f6252';
      g.fillRect(X(-q.trunk), Y(q.y), q.trunk * 2 * s, q.y * s + 4);
    }
    if (i === 3) {
      for (let p = 0; p < 13; p++) {
        const a = -0.6 + (p / 12) * (Math.PI + 1.2);
        for (let j = 0; j < 26; j++) {
          const d = (j / 26) * 3.2;
          leaf(X(Math.cos(a) * d), Y(8.3 + Math.sin(a) * d * 0.55 - d * d * 0.1), 14, 3, a + (j % 2 ? 1 : 4), GREEN[3][(j + p) % 4]);
        }
      }
      return;
    }
    const n = 420;
    for (let j = 0; j < n; j++) {
      const a = luck(i * 77 + j) * Math.PI * 2;
      const d = Math.sqrt(luck(i * 77 + j + 0.5));
      const [x, y] = [Math.cos(a) * d * q.r * (0.82 + 0.22 * Math.sin(a * 5 + i)), q.y + Math.sin(a) * d * q.h * (0.86 + 0.2 * Math.sin(a * 7 + i * 2))];
      const high = (y - q.y) / q.h + luck(j) * 0.7 - 0.3;
      leaf(X(x), Y(y), 13, 6.5, luck(j * 3.3) * 7, GREEN[q.look][high > 0.45 ? 2 : high > 0 ? 0 : high > -0.45 ? 1 : 3]);
    }
  });
  g.fillStyle = '#ffffff';
  g.fillRect(516, 260, 500, 240); // plain white, for the bark
  // clear pixels get a green colour too, so that far away edges do not turn dark
  const d = g.getImageData(0, 0, 1024, 1024);
  for (let i = 0; i < d.data.length; i += 4) if (d.data[i + 3] < 8) d.data.set([86, 116, 58, 0], i);
  g.putImageData(d, 0, 0);
  const t = new CanvasTexture(k);
  t.colorSpace = SRGBColorSpace;
  t.minFilter = LinearMipmapLinearFilter;
  t.premultiplyAlpha = false;
  t.anisotropy = 2;
  return t;
}
const WHITE: [number, number] = [0.75, 1 - 380 / 1024];

export function treeShape(kind: number, near: boolean): BufferGeometry {
  const q = KINDS[kind];
  const m = new Mesher();
  const uv: number[] = [];
  const plain = () => { while (uv.length < m.n * 2) uv.push(...WHITE); };
  const card = (p: number[][], n: number[], box: [number, number, number, number], colour: number) => {
    const [u0, v0, u1, v1] = [box[0] / 1024, 1 - box[1] / 1024, box[2] / 1024, 1 - box[3] / 1024];
    const v = p.map((c) => m.vertex(c[0], c[1], c[2], n[0], n[1], n[2], colour));
    uv.push(u0, v1, u1, v1, u1, v0, u0, v0);
    m.triangle(v[0], v[1], v[2]);
    m.triangle(v[0], v[2], v[3]);
  };
  if (!near) {
    // two crossed pictures of the whole tree
    const [x0, y0] = [(kind % 4) * 256, 512 + Math.floor(kind / 4) * 256];
    for (const a of [0.3, 0.3 + Math.PI / 2]) {
      const [c, s] = [Math.cos(a) * 6.5, Math.sin(a) * 6.5];
      card([[-c, -0.3, -s], [c, -0.3, s], [c, 12.7, s], [-c, 12.7, -s]], [-s / 9, 0.8, c / 9], [x0 + 1, y0 + 1, x0 + 255, y0 + 255], 0xffffff);
    }
  } else {
    const stick = (a: number[], b: number[], r0: number, r1: number, c: number, sides = 5) => {
      const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
      const l = Math.hypot(...d) || 1;
      const u = Math.abs(d[1] / l) > 0.95 ? [1, 0, 0] : [0, 1, 0];
      const cross = (p: number[], w: number[]) => [p[1] * w[2] - p[2] * w[1], p[2] * w[0] - p[0] * w[2], p[0] * w[1] - p[1] * w[0]];
      const s = cross(d, u);
      const sl = Math.hypot(...s);
      const e = s.map((x) => x / sl);
      const f = cross(e, d.map((x) => x / l));
      const first = m.n;
      for (let i = 0; i < sides; i++) {
        const t = (i / sides) * Math.PI * 2;
        const n = e.map((x, k) => x * Math.cos(t) + f[k] * Math.sin(t));
        for (const [p, r] of [[a, r0], [b, r1]] as const) m.vertex(p[0] + n[0] * r, p[1] + n[1] * r, p[2] + n[2] * r, n[0], n[1], n[2], c);
      }
      for (let i = 0; i < sides; i++) {
        const [p, r] = [first + i * 2, first + ((i + 1) % sides) * 2];
        m.triangle(p, r, p + 1);
        m.triangle(r, r + 1, p + 1);
      }
    };
    if (q.trunk) {
      const fork = kind === 3 ? 8.4 : q.y - q.h * (kind === 0 ? 1.7 : 1);
      stick([0, -0.6, 0], [kind === 3 ? 0.25 : 0, fork, 0], q.trunk * 1.25, q.trunk * 0.8, q.bark, 7);
      if (kind !== 3) for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2 + luck(kind * 9 + i);
        const d = q.r * (0.45 + luck(kind * 5 + i) * 0.25);
        stick([0, fork - 0.4, 0], [Math.cos(a) * d, q.y + q.h * (0.1 + luck(i + kind) * 0.3), Math.sin(a) * d], q.trunk * 0.5, q.trunk * 0.14, q.bark, 4);
      }
    }
    plain();
    if (kind === 3) {
      for (let i = 0; i < 15; i++) {
        const a = (i / 15) * Math.PI * 2 + luck(i) * 0.3;
        const rise = 0.75 - (i % 3) * 0.42;
        const [c, s] = [Math.cos(a), Math.sin(a)];
        const at = (d: number, w: number): number[] => [0.25 + c * d - s * w, 8.4 + rise * d - 0.2 * d * d, s * d + c * w];
        const cut = [0, 1.15, 2.3, 3.5];
        for (let j = 0; j < 3; j++) card([at(cut[j], -0.44), at(cut[j + 1], -0.44), at(cut[j + 1], 0.44), at(cut[j], 0.44)], [c * 0.3, 0.9, s * 0.3], [4 + (j / 3) * 504, 256, 4 + ((j + 1) / 3) * 504, 384], j ? 0xffffff : 0xd9e0c8);
      }
    } else for (let i = 0; i < q.clumps; i++) {
      // clumps lie on an egg-shaped shell, a few inside
      const y = 1 - ((i + 0.5) / q.clumps) * 1.75;
      const a = i * 2.39996 + luck(i + kind) * 0.5;
      const w = Math.sqrt(Math.max(0, 1 - y * y));
      const inside = i % 7 === 0 ? 0.45 : 0.78 + luck(i * 3 + kind) * 0.2;
      const n = [Math.cos(a) * w, y, Math.sin(a) * w];
      const c = [n[0] * q.r * inside, q.y + y * q.h * inside, n[2] * q.r * inside];
      const size = q.size * (0.75 + luck(i * 7 + kind) * 0.5) * 0.5;
      // the card leans outwards, turned a little at random
      const lean = [n[0] * (1 - q.flat) + (luck(i * 11) - 0.5) * 0.9, n[1] + q.flat + (luck(i * 13) - 0.5) * 0.5, n[2] * (1 - q.flat) + (luck(i * 17) - 0.5) * 0.9];
      const ll = Math.hypot(...lean) || 1;
      const f = lean.map((x) => x / ll);
      const u = Math.abs(f[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
      let r = [u[1] * f[2] - u[2] * f[1], u[2] * f[0] - u[0] * f[2], u[0] * f[1] - u[1] * f[0]];
      const rl = Math.hypot(...r);
      r = r.map((x) => x / rl);
      const v = [f[1] * r[2] - f[2] * r[1], f[2] * r[0] - f[0] * r[2], f[0] * r[1] - f[1] * r[0]];
      const t = luck(i * 19) * 6.28;
      const [ct, st] = [Math.cos(t) * size, Math.sin(t) * size];
      const p = ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const).map(([x, z]) => c.map((o, k) => o + r[k] * (x * ct - z * st) + v[k] * (x * st + z * ct)));
      const shade = Math.round(150 + 105 * Math.min(1, Math.max(0, (y + 0.9) / 1.6)) * (inside < 0.5 ? 0.7 : 1));
      card(p, [n[0] * 0.75, n[1] * 0.75 + 0.35, n[2] * 0.75], [q.look * 256 + 4, 4, q.look * 256 + 252, 252], (shade << 16) | (shade << 8) | shade);
    }
  }
  plain();
  const g = m.geometry()!;
  g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  return g;
}

export function leafMaterial(near: boolean): MeshLambertMaterial {
  const map = (shared ??= picture());
  const m = new MeshLambertMaterial({ map, vertexColors: true, alphaTest: near ? 0.42 : 0.35, side: DoubleSide });
  m.onBeforeCompile = (s) => {
    s.uniforms.uTime = mood.uTime;
    s.uniforms.uWind = mood.uWind;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime; uniform float uWind;').replace('#include <begin_vertex>', `#include <begin_vertex>
{ vec3 base = instanceMatrix[3].xyz; float up = max(0.0, position.y - 2.5) * 0.012;
  float gust = sin(uTime * 1.3 + base.x * 0.05 + base.z * 0.04) + 0.5 * sin(uTime * 3.1 + position.x * 1.3 + base.x);
  transformed.x += gust * up * uWind; transformed.z += cos(uTime * 1.1 + base.z * 0.06 + position.z) * up * uWind; }`);
    // both sides of a leaf get the light of the crown, not of the flat card
    s.fragmentShader = s.fragmentShader.replace('#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;');
  };
  return m;
}
let shared: CanvasTexture | null = null;
