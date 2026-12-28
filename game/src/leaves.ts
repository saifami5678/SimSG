/** Trees for the game. Near the eye they are grown from a trunk, limbs, twigs and sprays of leaves; further away the same tree is a picture of itself, taken by the graphics card when the game starts. */
import {
  BufferAttribute, type BufferGeometry, CanvasTexture, Color, DoubleSide, LinearFilter, LinearMipmapLinearFilter, Mesh, MeshLambertMaterial, OrthographicCamera, Scene, ShaderMaterial, SRGBColorSpace, type Texture, WebGLRenderTarget, type WebGLRenderer,
} from 'three';
import { mood, outdoor } from './materials';
import { Mesher } from './mesher';

const luck = (n: number): number => {
  const x = Math.sin(n * 127.1 + 11.7) * 43758.5453;
  return x - Math.floor(x);
};
type V3 = [number, number, number];
/** One tree is 10 m tall before it is scaled. */
interface Kind {
  /** Half the width of the crown, height of its middle, half its height. */
  r: number; y: number; h: number;
  /** Thickness of the trunk and where it splits. */
  trunk: number; fork: number;
  /** Main limbs, how steeply they rise (0 flat, 1 straight up), and which bark. */
  limbs: number; rise: number; bark: 0 | 1;
  /** Sprays of leaves, their size, and how flat they lie. */
  sprays: number; size: number; flat: number; look: number;
  /** Shape of the crown: 0 egg, 1 umbrella, 2 in layers, 3 cone. */
  crown: number;
}
const KINDS: Kind[] = [
  { r: 6.4, y: 7.9, h: 1.7, trunk: 0.38, fork: 3.4, limbs: 7, rise: 0.55, bark: 0, sprays: 128, size: 2.1, flat: 0.8, look: 0, crown: 1 }, // rain tree
  { r: 4.4, y: 6.9, h: 3, trunk: 0.3, fork: 3, limbs: 6, rise: 0.7, bark: 0, sprays: 118, size: 1.9, flat: 0.35, look: 1, crown: 0 }, // angsana
  { r: 3.8, y: 7, h: 2.8, trunk: 0.23, fork: 3.4, limbs: 6, rise: 0.7, bark: 0, sprays: 104, size: 1.75, flat: 0.45, look: 2, crown: 0 }, // yellow flame
  { r: 3, y: 8.4, h: 1, trunk: 0.17, fork: 8.4, limbs: 0, rise: 0, bark: 1, sprays: 0, size: 0, flat: 0, look: 3, crown: 0 }, // palm
  { r: 2.8, y: 6.2, h: 3.9, trunk: 0.24, fork: 2.4, limbs: 8, rise: 0.45, bark: 0, sprays: 104, size: 1.5, flat: 0.6, look: 1, crown: 2 }, // tembusu
  { r: 3.3, y: 7.4, h: 2.7, trunk: 0.2, fork: 5, limbs: 5, rise: 0.75, bark: 0, sprays: 86, size: 1.9, flat: 0.4, look: 0, crown: 0 }, // forest tree
  { r: 4.3, y: 3.9, h: 3.8, trunk: 0.12, fork: 0.4, limbs: 6, rise: 0.75, bark: 0, sprays: 92, size: 2.1, flat: 0.2, look: 1, crown: 0 }, // shrub
  { r: 3.9, y: 6, h: 3.4, trunk: 0.22, fork: 2, limbs: 6, rise: 0.65, bark: 0, sprays: 92, size: 2, flat: 0.35, look: 0, crown: 0 }, // mangrove
];
const GREEN = [
  ['#55763a', '#44632f', '#6d8f45', '#35502a', '#7f9c50'], ['#64893d', '#4f7232', '#7ea24a', '#3c5a2b', '#91b058'], ['#6f8a3a', '#587231', '#8b9f45', '#45602c', '#a3ab4c'], ['#66893f', '#507034', '#80a04c', '#3f5b2d', '#94aa5a'],
];

/** The picture for near trees: four sprays of leaves on top, a palm leaf and two kinds of bark below. 2048 x 1024 on fast computers, half that on slow ones. */
function picture(scale: number): CanvasTexture {
  const k = document.createElement('canvas');
  [k.width, k.height] = [2048 * scale, 1024 * scale];
  const g = k.getContext('2d', { willReadFrequently: true })!;
  g.scale(scale, scale);
  const leaf = (x: number, y: number, l: number, w: number, a: number, c: string, vein = false) => {
    g.save();
    g.translate(x, y);
    g.rotate(a);
    g.fillStyle = c;
    g.beginPath();
    g.moveTo(0, 0);
    g.bezierCurveTo(w, l * 0.25, w * 0.8, l * 0.75, 0, l);
    g.bezierCurveTo(-w * 0.8, l * 0.75, -w, l * 0.25, 0, 0);
    g.fill();
    if (vein) {
      // one half lies in the shade
      g.fillStyle = 'rgba(20,35,10,0.22)';
      g.beginPath();
      g.moveTo(0, 0);
      g.bezierCurveTo(w, l * 0.25, w * 0.8, l * 0.75, 0, l);
      g.fill();
    }
    g.restore();
  };
  // a spray: twigs that grow out of the middle, with leaves on both sides
  const spray = (cx: number, cy: number, look: number, seed: number) => {
    g.save();
    g.beginPath();
    g.rect(cx - 254, cy - 254, 508, 508);
    g.clip();
    const fine = look === 0;
    for (let layer = 0; layer < 3; layer++) {
      const twigs = fine ? 15 : 13;
      for (let t = 0; t < twigs; t++) {
        const n = seed + layer * 100 + t;
        const a = (t / twigs) * Math.PI * 2 + luck(n) * 0.9;
        const long = (150 + luck(n + 0.3) * 92) * (1 - layer * 0.17);
        const bend = (luck(n + 0.6) - 0.5) * 1.1;
        const steps = fine ? 15 : 9;
        let [x, y, dir] = [cx + (luck(n + 0.1) - 0.5) * 50, cy + (luck(n + 0.2) - 0.5) * 50, a];
        g.strokeStyle = '#5a5134';
        for (let s = 0; s < steps; s++) {
          const [x1, y1] = [x + Math.cos(dir) * (long / steps), y + Math.sin(dir) * (long / steps)];
          g.lineWidth = 3.4 - (s / steps) * 2.6;
          g.beginPath();
          g.moveTo(x, y);
          g.lineTo(x1, y1);
          g.stroke();
          const tone = GREEN[look]![Math.floor(luck(n * 3.1 + s) * (layer === 0 ? 2.4 : layer === 1 ? 4 : 5))]!;
          for (const side of [1, -1]) {
            const out = dir - Math.PI / 2 + side * (fine ? 1.15 : 0.85) + (luck(n + s * 1.7 + side) - 0.5) * 0.5;
            if (fine) {
              // a feather of small leaves
              const w = 34 * (1 - s / steps / 1.6);
              for (let q = 1; q < 6; q++) for (const z of [1, -1]) leaf(x1 - Math.sin(out) * (q / 6) * w, y1 + Math.cos(out) * (q / 6) * w, 12, 4.6, out + z * 1.05, tone);
            } else leaf(x1, y1, (look === 2 ? 30 : 38) * (0.75 + luck(n + s) * 0.5), look === 2 ? 11 : 15, out, tone, true);
          }
          [x, y] = [x1, y1];
          dir += bend / steps;
        }
        if (look === 2 && layer > 0 && t % 3 === 0) for (let q = 0; q < 26; q++) {
          // yellow flowers stand in upright bunches
          g.fillStyle = ['#e3bf2e', '#d6a81f', '#efd154'][q % 3]!;
          g.beginPath();
          g.arc(x + (luck(n + q) - 0.5) * 44, y + (luck(n + q + 0.4) - 0.5) * 44, 4.5, 0, 7);
          g.fill();
        }
      }
    }
    g.restore();
  };
  for (let i = 0; i < 4; i++) spray(256 + i * 512, 256, i, i * 1000);
  // a palm leaf, from its stem on the left to its tip
  g.strokeStyle = '#8a9150';
  g.lineWidth = 6;
  g.beginPath();
  g.moveTo(6, 640);
  g.lineTo(1016, 640);
  g.stroke();
  for (let i = 0; i < 92; i++) {
    const x = 26 + i * 10.7;
    const l = 118 * Math.sin(Math.min(1, (i + 9) / 34) * 1.57) * (1 - (i / 92) ** 3);
    for (const s of [1, -1]) leaf(x, 640, l, 8, s > 0 ? -0.62 - luck(i) * 0.1 : Math.PI + 0.62 + luck(i + 0.5) * 0.1, GREEN[3]![i % 4]!, true);
  }
  // bark: rough with long cracks, and the rings of a palm
  const bark = (x0: number, base: [number, number, number], palm: boolean) => {
    const d = g.getImageData(x0 * scale, 512 * scale, 512 * scale, 512 * scale);
    const [W, H] = [d.width, d.height];
    const wave = (u: number, v: number, n: number) => {
      const [a, b] = [Math.floor(u), Math.floor(v)];
      const [f, e] = [u - a, v - b];
      const q = (i: number, j: number) => luck(((a + i) % n) * 57.3 + (b + j) * 13.7);
      return (q(0, 0) * (1 - f) + q(1, 0) * f) * (1 - e) + (q(0, 1) * (1 - f) + q(1, 1) * f) * e;
    };
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const [u, v] = [x / W, y / H];
      let t = palm ? 0.84 + 0.2 * wave(u * 16, v * 24, 16) - 0.3 * Math.max(0, 1 - Math.abs(((v * 11) % 1) - 0.5) * 9)
        : 0.55 + 0.5 * wave(u * 22, v * 5, 22) + 0.28 * wave(u * 60, v * 26, 60) - 0.42 * Math.max(0, 0.42 - Math.abs(wave(u * 13, v * 3.1, 13) - 0.5) * 9);
      const moss = palm ? 0 : Math.max(0, wave(u * 5, v * 4, 5) - 0.62) * 1.3;
      t = Math.max(0.28, t);
      const o = (y * W + x) * 4;
      d.data[o] = base[0] * t * (1 - moss * 0.35);
      d.data[o + 1] = base[1] * t * (1 + moss * 0.12);
      d.data[o + 2] = base[2] * t * (1 - moss * 0.4);
      d.data[o + 3] = 255;
    }
    g.putImageData(d, x0 * scale, 512 * scale);
  };
  bark(1024, [126, 112, 95], false);
  bark(1536, [158, 146, 124], true);
  // clear pixels get a green colour too, so that far away edges do not turn dark
  const d = g.getImageData(0, 0, k.width, k.height);
  for (let i = 0; i < d.data.length; i += 4) if (d.data[i + 3]! < 8) d.data.set([82, 112, 56, 0], i);
  g.putImageData(d, 0, 0);
  const t = new CanvasTexture(k);
  t.colorSpace = SRGBColorSpace;
  t.minFilter = LinearMipmapLinearFilter;
  t.premultiplyAlpha = false;
  t.anisotropy = 4;
  return t;
}

/** Grow one tree. `rich`: 0 to 1, how many leaves. */
function grow(kind: number, rich: number): BufferGeometry {
  const q = KINDS[kind]!;
  const m = new Mesher();
  const uv: number[] = [];
  const L = (n: number) => luck(kind * 131 + n);
  const cross = (p: number[], w: number[]): V3 => [p[1]! * w[2]! - p[2]! * w[1]!, p[2]! * w[0]! - p[0]! * w[2]!, p[0]! * w[1]! - p[1]! * w[0]!];
  const unit = (p: number[]): V3 => {
    const l = Math.hypot(p[0]!, p[1]!, p[2]!) || 1;
    return [p[0]! / l, p[1]! / l, p[2]! / l];
  };
  const card = (p: number[][], n: number[], box: [number, number, number, number], colour: number) => {
    const v = p.map((c) => m.vertex(c[0]!, c[1]!, c[2]!, n[0]!, n[1]!, n[2]!, colour));
    const [u0, v0, u1, v1] = [box[0] / 2048, 1 - box[1] / 1024, box[2] / 2048, 1 - box[3] / 1024];
    uv.push(u0, v1, u1, v1, u1, v0, u0, v0);
    m.triangle(v[0]!, v[1]!, v[2]!);
    m.triangle(v[0]!, v[2]!, v[3]!);
  };
  /** A piece of wood along a line of points, thinner towards its end. */
  const wood = (p: V3[], r0: number, r1: number, sides: number) => {
    const u0 = (1024 + q.bark * 512 + 6) / 2048;
    const wide = 500 / 2048;
    let old = -1;
    let side: V3 = [1, 0, 0];
    for (let k = 0; k < p.length; k++) {
      const [a, b] = [p[Math.max(0, k - 1)]!, p[Math.min(p.length - 1, k + 1)]!];
      const d = unit([b[0] - a[0], b[1] - a[1], b[2] - a[2]]);
      const e = k ? unit(cross(cross(d, side), d)) : unit(cross(d, Math.abs(d[1]) > 0.9 ? [0, 0, 1] : [0, 1, 0]));
      side = e;
      const f = cross(e, d);
      const r = r0 + (r1 - r0) * (k / (p.length - 1));
      const first = m.n;
      for (let i = 0; i <= sides; i++) {
        const t = (i / sides) * Math.PI * 2;
        const n = [0, 1, 2].map((j) => e[j]! * Math.cos(t) + f[j]! * Math.sin(t));
        const low = Math.max(0.5, Math.min(1, 0.62 + p[k]![1] * 0.09));
        const c = Math.round(255 * low);
        m.vertex(p[k]![0] + n[0]! * r, p[k]![1] + n[1]! * r, p[k]![2] + n[2]! * r, n[0]!, n[1]!, n[2]!, (c << 16) | (c << 8) | c);
        uv.push(u0 + (i / sides) * wide, k % 2 ? 0.012 : 0.488);
      }
      if (old >= 0) for (let i = 0; i < sides; i++) {
        m.triangle(old + i, first + i, old + i + 1);
        m.triangle(old + i + 1, first + i, first + i + 1);
      }
      old = first;
    }
  };
  if (kind === 3) {
    // a palm: a smooth trunk with a small bend, a green neck and long hanging leaves
    const bend = (y: number): number => 0.42 * (y / 8.4) ** 2;
    wood(Array.from({ length: 8 }, (_, i): V3 => [bend(-0.5 + i * 1.27), -0.5 + i * 1.27, 0]), 0.26, 0.15, 8);
    const top = bend(8.4);
    const leaves = Math.round(15 + rich * 8);
    for (let i = 0; i < leaves; i++) {
      const a = i * 2.39996;
      const old = i / leaves; // 0: the youngest stands upright, 1: the oldest hangs down
      const rise = 1.55 - old * 1.9;
      const drop = 0.24 + old * 0.1;
      const [c, s] = [Math.cos(a), Math.sin(a)];
      const at = (d: number, w: number, fold: number): number[] => [top + c * d - s * w, 8.45 + rise * d * 0.6 - drop * d * d * 0.62 - Math.abs(w) * fold, s * d + c * w];
      const cut = [0, 0.75, 1.5, 2.25, 3, 3.7];
      const shade = Math.round(255 * (1 - old * 0.32));
      const colour = (shade << 16) | (shade << 8) | Math.round(shade * (1 - old * 0.18));
      for (let j = 0; j < cut.length - 1; j++) for (const side of [1, -1]) {
        // each leaf is folded along its middle
        const [d0, d1] = [cut[j]!, cut[j + 1]!];
        const [v0, v1] = side > 0 ? [640, 512] : [640, 768];
        card([at(d0, 0, 0), at(d1, 0, 0), at(d1, 0.52 * side, 0.55), at(d0, 0.52 * side, 0.55)], [c * 0.35 - s * side * 0.35, 0.8, s * 0.35 + c * side * 0.35], [4 + (d0 / 3.7) * 1010, v1, 4 + (d1 / 3.7) * 1010, v0], colour);
      }
    }
  } else {
    // where the crown ends in a direction
    const shell = (a: number, y: number): number => {
      const bump = 1 + 0.13 * Math.sin(a * 3 + kind * 2) + 0.09 * Math.sin(a * 5 + kind);
      const flat = q.crown === 1 ? Math.sqrt(Math.max(0, 1 - Math.max(0, y) ** 2)) * (y < 0 ? 1 - y * y * 0.55 : 1) : q.crown === 2 ? (1 - 0.72 * ((y + 1) / 2) ** 1.4) * (0.72 + 0.28 * Math.cos(y * 11)) : Math.sqrt(Math.max(0, 1 - y * y));
      return q.r * flat * bump;
    };
    const tips: { p: V3; d: V3 }[] = [];
    const fork: V3 = [(L(1) - 0.5) * 0.4, q.fork, (L(2) - 0.5) * 0.4];
    if (kind !== 6) {
      const base: V3[] = [[0, -0.7, 0], [0, 0.25, 0], [fork[0] * 0.4, q.fork * 0.55, fork[2] * 0.4], fork];
      wood(base, q.trunk * 1.28, q.trunk * 0.86, 9);
      // the foot widens into the roots
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * 6.283 + L(i + 3);
        wood([[Math.cos(a) * q.trunk * 2.7, -0.85, Math.sin(a) * q.trunk * 2.7], [Math.cos(a) * q.trunk * 1.45, -0.08, Math.sin(a) * q.trunk * 1.45], [Math.cos(a) * q.trunk * 0.72, 0.75, Math.sin(a) * q.trunk * 0.72]], q.trunk * 0.3, q.trunk * 0.36, 5);
      }
    }
    if (q.crown === 2) {
      // a straight stem that goes on to the top, with branches in layers
      wood([fork, [fork[0] + 0.1, q.y + q.h * 0.35, fork[2]], [fork[0], q.y + q.h * 0.92, fork[2] + 0.1]], q.trunk * 0.8, q.trunk * 0.12, 6);
    }
    for (let i = 0; i < q.limbs; i++) {
      const a = (i / q.limbs) * Math.PI * 2 + L(i + 20) * 0.7;
      const high = q.crown === 2 ? -0.8 + (i / q.limbs) * 1.5 : -0.2 + L(i + 30) * 0.7;
      const start: V3 = q.crown === 2 ? [fork[0], q.y + q.h * high - 0.9, fork[2]] : kind === 6 ? [(L(i) - 0.5) * 0.8, -0.3, (L(i + 1) - 0.5) * 0.8] : [fork[0], fork[1] - L(i + 40) * 0.5, fork[2]];
      const out = shell(a, high) * 0.74;
      const end: V3 = [Math.cos(a) * out, q.y + q.h * high, Math.sin(a) * out];
      // a limb first climbs, then spreads
      const mid = (t: number, lift: number): V3 => [start[0] + (end[0] - start[0]) * t + (L(i * 3 + t) - 0.5) * 0.4, start[1] + (end[1] - start[1]) * Math.min(1, t + lift), start[2] + (end[2] - start[2]) * t + (L(i * 5 + t) - 0.5) * 0.4];
      const way = [start, mid(0.28, q.rise * 0.28), mid(0.62, q.rise * 0.24), end];
      wood(way, q.trunk * (q.crown === 2 ? 0.3 : 0.52), q.trunk * 0.13, 6);
      tips.push({ p: end, d: unit([end[0], 0.4, end[2]]) });
      for (let j = 0; j < 3; j++) {
        const from = way[j === 0 ? 1 : 2]!;
        const b = a + (j - 1) * 0.75 + (L(i * 7 + j) - 0.5) * 0.5;
        const v = Math.min(0.85, high + 0.25 + L(i * 11 + j) * 0.5);
        const w = shell(b, v) * (0.62 + L(i * 13 + j) * 0.2);
        const to: V3 = [Math.cos(b) * w, q.y + q.h * v, Math.sin(b) * w];
        wood([from, [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2 + 0.25, (from[2] + to[2]) / 2], to], q.trunk * 0.22, q.trunk * 0.05, 4);
        tips.push({ p: to, d: unit([to[0], 0.6, to[2]]) });
      }
    }
    // sprays at the end of every twig, then more of them until the crown is full
    const many = Math.round(q.sprays * (0.55 + 0.75 * rich));
    for (let i = 0; i < many; i++) {
      let c: V3;
      let y: number;
      if (i < tips.length) {
        c = tips[i]!.p;
        y = (c[1] - q.y) / q.h;
      } else {
        const n = i - tips.length;
        y = 1 - ((n + 0.5) / (many - tips.length)) * (q.crown === 1 ? 1.35 : 1.8);
        const a = n * 2.39996 + L(n + 60) * 0.6;
        const deep = n % 6 === 0 ? 0.5 : 0.76 + L(n * 3) * 0.22;
        const w = shell(a, y) * deep;
        c = [Math.cos(a) * w, q.y + y * q.h * (0.86 + 0.14 * L(n + 9)), Math.sin(a) * w];
      }
      const round = unit([c[0] / q.r, (c[1] - q.y) / q.h + 0.12, c[2] / q.r]);
      const far = Math.min(1, Math.hypot(c[0] / q.r, (c[1] - q.y) / q.h, c[2] / q.r));
      const size = q.size * (0.72 + L(i * 7) * 0.56) * (rich > 0.6 ? 0.92 : 1.12) * 0.5;
      // dark inside and below, bright on top and outside
      const light = Math.min(1, Math.max(0.3, 0.36 + 0.42 * Math.max(0, (y + 1) / 2) + 0.36 * (far - 0.35)));
      const red = Math.round(255 * light * (0.94 + L(i * 5) * 0.12));
      const colour = (Math.min(255, red) << 16) | (Math.round(255 * light) << 8) | Math.round(255 * light * (0.88 + L(i * 9) * 0.12));
      const n: V3 = [round[0] * 0.8, round[1] * 0.75 + 0.32, round[2] * 0.8];
      const turns = rich > 0.6 ? 2 : i % 3 === 0 ? 2 : 1;
      for (let t = 0; t < turns; t++) {
        const lean = unit([round[0] * (1 - q.flat) + (L(i * 11 + t) - 0.5) * (0.8 + t), round[1] * 0.6 + q.flat + (L(i * 13 + t) - 0.5) * 0.5 - t * 0.5, round[2] * (1 - q.flat) + (L(i * 17 + t) - 0.5) * (0.8 + t)]);
        const r = unit(cross(Math.abs(lean[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0], lean));
        const v = cross(lean, r);
        const s = L(i * 19 + t) * 6.283;
        const [cs, sn] = [Math.cos(s) * size, Math.sin(s) * size];
        const p = ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const).map(([x, z]) => c.map((o, k) => o + r[k]! * (x * cs - z * sn) + v[k]! * (x * sn + z * cs)));
        card(p, n, [q.look * 512 + 4, 4, q.look * 512 + 508, 508], colour);
      }
    }
  }
  const g = m.geometry()!;
  g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  return g;
}

/** Two crossed pictures of the whole tree. */
function flat(kind: number): BufferGeometry {
  const m = new Mesher();
  const uv: number[] = [];
  const [u0, v0] = [(kind % 4) / 4, Math.floor(kind / 4) / 2];
  for (const a of [0, Math.PI / 2]) {
    const [c, s] = [Math.cos(a) * HALF, Math.sin(a) * HALF];
    const v = [[-c, FOOT, -s], [c, FOOT, s], [c, FOOT + 2 * HALF, s], [-c, FOOT + 2 * HALF, -s]].map((p, i) => m.vertex(p[0]!, p[1]!, p[2]!, -s / HALF / 4, i > 1 ? 0.95 : 0.55, c / HALF / 4, 0xffffff));
    uv.push(u0 + 0.002, v0 + 0.004, u0 + 0.248, v0 + 0.004, u0 + 0.248, v0 + 0.496, u0 + 0.002, v0 + 0.496);
    m.triangle(v[0]!, v[1]!, v[2]!);
    m.triangle(v[0]!, v[2]!, v[3]!);
  }
  const g = m.geometry()!;
  g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  return g;
}
const HALF = 7;
const FOOT = -0.4;

/** Take a picture of every tree, so that the far ones look like the near ones. */
function portraits(renderer: WebGLRenderer, shapes: BufferGeometry[], map: Texture, scale: number): Texture {
  const size = 512 * scale;
  const target = new WebGLRenderTarget(size * 4, size * 2, { colorSpace: SRGBColorSpace, minFilter: LinearFilter, magFilter: LinearFilter, generateMipmaps: false });
  const material = new ShaderMaterial({
    side: DoubleSide, uniforms: { uMap: { value: map } },
    vertexShader: 'varying vec2 vUv; varying vec3 vC; varying vec3 vN; attribute vec3 color; void main() { vUv = uv; vC = color; vN = normal; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'uniform sampler2D uMap; varying vec2 vUv; varying vec3 vC; varying vec3 vN; void main() { vec4 t = texture2D(uMap, vUv); if (t.a < 0.42) discard; gl_FragColor = vec4(t.rgb * vC * (0.86 + 0.2 * vN.x), 1.0); }',
  });
  const scene = new Scene();
  const cam = new OrthographicCamera(-HALF, HALF, FOOT + 2 * HALF, FOOT, 1, 60);
  cam.position.set(0, 0, 30);
  const [oldTarget, oldColour, oldAlpha, auto] = [renderer.getRenderTarget(), renderer.getClearColor(new Color()), renderer.getClearAlpha(), renderer.autoClear];
  renderer.setRenderTarget(target);
  renderer.setClearColor(new Color(0x4d6a35), 0);
  renderer.clear();
  renderer.autoClear = false;
  shapes.forEach((g, kind) => {
    const mesh = new Mesh(g, material);
    scene.add(mesh);
    target.viewport.set((kind % 4) * size, Math.floor(kind / 4) * size, size, size);
    target.scissor.copy(target.viewport);
    target.scissorTest = true;
    renderer.setRenderTarget(target);
    renderer.render(scene, cam);
    scene.remove(mesh);
  });
  // smaller copies for the distance
  const px = new Uint8Array(size * 4 * size * 2 * 4);
  renderer.readRenderTargetPixels(target, 0, 0, size * 4, size * 2, px);
  renderer.setRenderTarget(oldTarget);
  renderer.setClearColor(oldColour, oldAlpha);
  renderer.autoClear = auto;
  material.dispose();
  target.dispose();
  // where nothing was drawn, the colour of leaves without any cover
  for (let i = 0; i < px.length; i += 4) if (px[i + 3]! < 8) px.set([77, 106, 53, 0], i);
  const k = document.createElement('canvas');
  [k.width, k.height] = [size * 4, size * 2];
  const image = new ImageData(new Uint8ClampedArray(px.buffer as ArrayBuffer), size * 4, size * 2);
  k.getContext('2d')!.putImageData(image, 0, 0);
  const t = new CanvasTexture(k);
  t.flipY = false; // the picture was read from the bottom up
  t.colorSpace = SRGBColorSpace;
  t.minFilter = LinearMipmapLinearFilter;
  t.anisotropy = 2;
  return t;
}

export interface Leaves { near: BufferGeometry[]; far: BufferGeometry[]; nearMaterial: MeshLambertMaterial; farMaterial: MeshLambertMaterial }
/** All trees for the game. `rich` 0 to 1: how much detail the computer can draw. */
export function makeLeaves(renderer: WebGLRenderer, rich: number): Leaves {
  const scale = rich > 0.3 ? 1 : 0.5;
  const map = picture(scale);
  const near = KINDS.map((_, k) => grow(k, rich));
  const faces = portraits(renderer, near, map, scale);
  return { near, far: KINDS.map((_, k) => flat(k)), nearMaterial: leafMaterial(map, true, 2048 * scale), farMaterial: leafMaterial(faces, false, 2048 * scale) };
}

function leafMaterial(map: Texture, near: boolean, wide: number): MeshLambertMaterial {
  const m = new MeshLambertMaterial({ map, vertexColors: true, alphaTest: near ? 0.4 : 0.38, side: DoubleSide });
  m.onBeforeCompile = (s) => {
    for (const k of ['uTime', 'uWind', 'uSunC'] as const) s.uniforms[k] = mood[k];
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime; uniform float uWind;').replace('#include <begin_vertex>', `#include <begin_vertex>
{ vec3 base = instanceMatrix[3].xyz; float up = max(0.0, position.y - 2.5) * 0.012;
  float gust = sin(uTime * 1.3 + base.x * 0.05 + base.z * 0.04) + 0.5 * sin(uTime * 3.1 + position.x * 1.3 + base.x);
  transformed.x += gust * up * uWind; transformed.z += cos(uTime * 1.1 + base.z * 0.06 + position.z) * up * uWind;${near ? `
  float leaf = step(uv.y, 0.4999) < 0.5 ? 1.0 : 0.0;
  transformed.y += leaf * 0.03 * uWind * sin(uTime * 5.0 + position.x * 7.0 + position.z * 9.0 + base.x);` : ''} }`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uSunC;')
      // small far copies of the picture lose their leaves, so they count a little more
      .replace('#include <map_fragment>', `#include <map_fragment>
{ vec2 px = max(abs(dFdx(vMapUv)), abs(dFdy(vMapUv))) * ${wide.toFixed(1)}; diffuseColor.a *= 1.0 + 0.32 * max(0.0, log2(max(px.x, px.y))); }`)
      // both sides of a leaf get the light of the crown, not of the flat card
      .replace('#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;');
    outdoor(s);
    // against the sun, leaves glow
    s.fragmentShader = s.fragmentShader.replace('#include <lights_lambert_fragment>', `totalEmissiveRadiance += ${near ? 'step(0.4999, vMapUv.y) * ' : ''}diffuseColor.rgb * vec3(1.15, 1.1, 0.35) * uSunC * 0.5 * pow(max(dot(normalize(vOut - cameraPosition), uSunny), 0.0), 3.0);
#include <lights_lambert_fragment>`);
  };
  m.customProgramCacheKey = () => `leaf${near}${wide}`;
  return m;
}
