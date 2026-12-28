/** The whole island as seen from far away: rolling ground coloured by land use, and simple boxes for the bigger buildings. */
import {
  BufferAttribute, BufferGeometry, Color, DataTexture, Group, InstancedBufferAttribute, InstancedBufferGeometry, LinearFilter, LinearMipmapLinearFilter, Mesh, MeshLambertMaterial, RedFormat, RGBAFormat, ShaderMaterial,
  ShapeUtils, Sphere, SRGBColorSpace, type Texture, Vector2, Vector3, type WebGLProgramParametersWithUniforms,
} from 'three';
import { MASK_GLSL } from './city';
import { ORIGIN_E, ORIGIN_N } from './geo';
import { COVER, HOUSES, mapped, roofTint } from './look';
import { mood } from './materials';
import type { MapFile } from './network';
import { Structures } from './structures';
import { undelta } from './tilefile';

/** The island is cut into squares, so that what lies behind the camera is not drawn. */
const SQUARE_M = 2500;
/** The many low houses are kept in smaller squares, because they only matter when they are near. */
const HOUSE_M = 1250;

/** Walls seen from far away: rows of windows that melt into one colour with distance, and light up at night. */
const WALL_GLSL = /* glsl */ `
${MASK_GLSL}
uniform vec3 uHaze; uniform float uFog; uniform float uNight; uniform float uHour;
varying vec3 vColour; varying vec2 vPlace; varying float vFar; varying vec3 vWall;
float dice(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main() {
  if (detailed(vPlace)) discard;
  vec3 c = vColour;
  if (vWall.z > 0.5) {
    vec2 cell = vec2(vWall.x / 3.4, vWall.y / 3.5);
    vec2 f = abs(fract(cell) - 0.5);
    float clear = 1.0 - smoothstep(900.0, 2600.0, vFar);
    float pane = (1.0 - smoothstep(0.26, 0.36, f.x)) * (1.0 - smoothstep(0.2, 0.32, f.y));
    c *= mix(1.0, 1.16 - pane * 0.42, clear);
    if (uNight > 0.0) {
      float share = uHour > 17.0 ? 1.0 - smoothstep(21.0, 24.0, uHour) * 0.8 : uHour < 5.5 ? 0.1 : 0.4;
      float lit = step(1.0 - share * 0.42, dice(floor(cell) + floor(vWall.z * 900.0)));
      c += uNight * mix(vec3(1.0, 0.76, 0.45), vec3(0.85, 0.92, 1.0), step(0.6, dice(floor(cell * 0.3)))) * mix(share * 0.055, pane * lit * 0.62, clear);
    }
  }
  gl_FragColor = vec4(mix(c, uHaze, smoothstep(uFog * 0.2, uFog, vFar) * 0.85), 1.0);
  #include <colorspace_fragment>
}`;

/** The roof of a forest: crowns that melt into soft patches with distance. `crown` gives the height (x) and the slope (yz) of the leaves at a place. */
const CROWN_GLSL = /* glsl */ `
uniform sampler2D uWood; uniform float uFrom;
varying vec3 vSpot; varying vec2 vWood;
float dice(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
float cloud(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(dice(i), dice(i + vec2(1, 0)), f.x), mix(dice(i + vec2(0, 1)), dice(i + 1.0), f.x), f.y); }
vec4 crown(vec2 p) {
  vec2 q = p / 10.5, i = floor(q), f = fract(q);
  vec4 best = vec4(-1.0);
  vec2 s = step(0.5, f) * 2.0 - 1.0;
  for (int a = 0; a < 2; a++) for (int b = 0; b < 2; b++) {
    vec2 c = i + vec2(a, b) * s;
    float w = dice(c);
    vec2 d = f - (c - i) - 0.5 - (vec2(w, dice(c + 7.7)) - 0.5) * 0.5;
    float h = 0.55 + 0.45 * dice(c + 3.1) - dot(d, d) * 1.5;
    if (h > best.x) best = vec4(h, d, w);
  }
  return best;
}`;

/** Four walls and four slopes. The shader gives the slopes their height. No floor: nobody sees it. */
function hipped(): BufferGeometry {
  const [pos, nor, index]: number[][] = [[], [], []];
  const face = (n: [number, number, number], ...q: [number, number, number][]): void => {
    const from = pos!.length / 3;
    for (const v of q) {
      pos!.push(...v);
      nor!.push(...n);
    }
    for (let i = 1; i + 1 < q.length; i++) index!.push(from, from + i, from + i + 1);
  };
  const h = 0.5;
  face([0, 0, 1], [-h, 0, h], [h, 0, h], [h, 1, h], [-h, 1, h]);
  face([1, 0, 0], [h, 0, h], [h, 0, -h], [h, 1, -h], [h, 1, h]);
  face([0, 0, -1], [h, 0, -h], [-h, 0, -h], [-h, 1, -h], [h, 1, -h]);
  face([-1, 0, 0], [-h, 0, -h], [-h, 0, h], [-h, 1, h], [-h, 1, -h]);
  face([1, 1, 0], [h, 1, h], [h, 1, -h], [0, 2, -h], [0, 2, h]);
  face([-1, 1, 0], [-h, 1, -h], [-h, 1, h], [0, 2, h], [0, 2, -h]);
  face([0, 1, 1], [-h, 1, h], [h, 1, h], [0, 2, h]);
  face([0, 1, -1], [h, 1, -h], [-h, 1, -h], [0, 2, -h]);
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos!), 3));
  g.setAttribute('normal', new BufferAttribute(new Float32Array(nor!), 3));
  g.setIndex(index!);
  return g;
}

export class Far extends Group {
  readonly houses: Group | null = null;
  readonly things: Structures;
  /** More than 1: leave out far towers sooner, for slow computers. */
  thrift = 1;
  /** Single trees are drawn up to about this far. Beyond, forests get a roof of leaves. */
  readonly leavesFrom = { value: 500 };
  private readonly z: Float32Array;
  private kinds: { e: number; n: number; cell: number; rows: number; cols: number; list: ArrayLike<number> } | null = null;
  private readonly grid;
  /** `ends`: where the triangles of each building end, for buildings that are not simple boxes. */
  private readonly squares: { mesh: Mesh; ball: Sphere; high: ArrayLike<number> | null; ends?: number[] }[] = [];

  constructor(file: MapFile, detail: Texture) {
    super();
    const g = (this.grid = file.header.ground);
    const raw = file.part('ground');
    this.z = new Float32Array(raw.length);
    if (g) {
      for (let r = 0; r < g.rows; r++) {
        const row = undelta(raw.slice(r * g.cols, (r + 1) * g.cols), 1);
        for (let c = 0; c < g.cols; c++) this.z[r * g.cols + c] = row[c]! / 5;
      }
      this.add(this.land(file, detail));
    }
    const h = this.boxes(file, detail);
    if (h) this.add((this.houses = h));
    const t = this.towers(file, detail);
    if (t) h ? h.add(t) : this.add((this.houses = t));
    this.add((this.things = new Structures(file)));
  }

  /** Draw only the squares in view, and in each one only buildings of at least the height that `metres` gives for its distance. They are stored from tall to low. */
  update(eye: Vector3, visible: (s: Sphere) => boolean, metres: (away: number) => number): void {
    for (const { mesh, ball, high, ends } of this.squares) {
      mesh.visible = visible(ball);
      if (!high || !mesh.visible) continue;
      const least = metres(Math.max(0, Math.hypot(ball.center.x - eye.x, ball.center.z - eye.z) - ball.radius)) * (ends ? this.thrift : 1) * 10;
      let [a, b] = [0, high.length];
      while (a < b) {
        const m = (a + b) >> 1;
        if (high[m]! >= least) a = m + 1;
        else b = m;
      }
      if (ends) mesh.geometry.setDrawRange(0, a ? ends[a - 1]! : 0);
      else (mesh.geometry as InstancedBufferGeometry).instanceCount = a;
      mesh.visible = a > 0;
    }
  }

  /** Height of the land, between the points of the coarse grid. */
  height(x: number, z: number): number {
    const g = this.grid;
    if (!g) return 0;
    const [u, v] = [(x + ORIGIN_E - g.e) / g.cell, (ORIGIN_N - z - g.n) / g.cell];
    if (u < 0 || v < 0 || u >= g.cols - 1 || v >= g.rows - 1) return 0;
    const [i, j] = [Math.floor(v), Math.floor(u)];
    const [a, b] = [v - i, u - j];
    const at = (r: number, c: number) => this.z[r * g.cols + c]!;
    return Math.max(0, at(i, j) * (1 - a) * (1 - b) + at(i + 1, j) * a * (1 - b) + at(i, j + 1) * (1 - a) * b + at(i + 1, j + 1) * a * b);
  }

  /** What covers the ground here: a number of COVER in look.ts. 0 is water. */
  cover(x: number, z: number): number {
    const c = this.kinds;
    if (!c) return 0;
    const [i, j] = [Math.floor((ORIGIN_N - z - c.n) / c.cell), Math.floor((x + ORIGIN_E - c.e) / c.cell)];
    return i < 0 || j < 0 || i >= c.rows || j >= c.cols ? 0 : c.list[i * c.cols + j]!;
  }

  private land(file: MapFile, detail: Texture): Group {
    const g = this.grid!;
    const at = (r: number, c: number) => this.z[Math.max(0, Math.min(g.rows - 1, r)) * g.cols + Math.max(0, Math.min(g.cols - 1, c))]!;
    const cv = file.header.cover!;
    const number = new Int32Array(g.rows * g.cols).fill(-1);
    const [pos, nor, uv]: number[][] = [[], [], []];
    const index = new Map<number, number[]>(); // one list of triangles for each square
    const step = Math.max(1, Math.round(SQUARE_M / g.cell));
    const point = (r: number, c: number): number => {
      const k = r * g.cols + c;
      if (number[k]! >= 0) return number[k]!;
      const y = at(r, c);
      pos!.push(g.e + c * g.cell - ORIGIN_E, y < 0.5 ? y : y - 0.9, ORIGIN_N - g.n - r * g.cell);
      const [dx, dn] = [(at(r, c + 1) - at(r, c - 1)) / (2 * g.cell), (at(r + 1, c) - at(r - 1, c)) / (2 * g.cell)];
      const len = Math.hypot(dx, 1, dn);
      nor!.push(-dx / len, 1 / len, dn / len);
      uv!.push((c * g.cell) / (cv.cols * cv.cell), (r * g.cell) / (cv.rows * cv.cell));
      return (number[k] = pos!.length / 3 - 1);
    };
    for (let r = 0; r + 1 < g.rows; r++)
      for (let c = 0; c + 1 < g.cols; c++) {
        if (Math.max(at(r, c), at(r + 1, c), at(r, c + 1), at(r + 1, c + 1)) < -0.5) continue;
        const [a, b, d, e] = [point(r, c), point(r, c + 1), point(r + 1, c + 1), point(r + 1, c)];
        const s = Math.floor(r / step) * 1000 + Math.floor(c / step);
        if (!index.has(s)) index.set(s, []);
        index.get(s)!.push(a, b, d, a, d, e);
      }
    const position = new BufferAttribute(new Float32Array(pos!), 3);
    const normal = new BufferAttribute(new Float32Array(nor!), 3);
    const place = new BufferAttribute(new Float32Array(uv!), 2);

    const c = file.header.cover!;
    const kind = file.part('cover');
    this.kinds = { ...c, list: kind };
    const rgba = new Uint8Array(c.rows * c.cols * 4);
    const sea = COVER[0]![1];
    for (let i = 0; i < kind.length; i++) {
      const v = COVER[kind[i]!]?.[1] ?? sea;
      rgba[i * 4] = v >> 16;
      rgba[i * 4 + 1] = (v >> 8) & 255;
      rgba[i * 4 + 2] = v & 255;
      rgba[i * 4 + 3] = kind[i] ? 255 : 0;
    }
    const map = new DataTexture(rgba, c.cols, c.rows, RGBAFormat);
    map.colorSpace = SRGBColorSpace;
    map.minFilter = LinearMipmapLinearFilter;
    map.magFilter = LinearFilter;
    map.generateMipmaps = true;
    map.anisotropy = 8;
    map.needsUpdate = true;
    const m = new MeshLambertMaterial({ map });
    m.onBeforeCompile = (s: WebGLProgramParametersWithUniforms) => {
      s.uniforms.uDetail = { value: detail };
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vPlace;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvPlace = position.xz;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec2 vPlace;\n${MASK_GLSL}`)
        .replace('#include <map_fragment>', '#include <map_fragment>\nif (detailed(vPlace) || diffuseColor.a < 0.25) discard;\ndiffuseColor.rgb /= max(diffuseColor.a, 0.01);\ndiffuseColor.a = 1.0;');
    };
    const all = new Group();
    const leaves = this.leaves(file, position);
    for (const [s, list] of index) {
      const geometry = new BufferGeometry();
      geometry.setAttribute('position', position);
      geometry.setAttribute('normal', normal);
      geometry.setAttribute('uv', place);
      geometry.setIndex(new BufferAttribute(new Uint32Array(list), 1));
      const mesh = new Mesh(geometry, m);
      mesh.frustumCulled = false; // done in update()
      mesh.renderOrder = 1;
      const half = (step * g.cell) / 2;
      const centre = new Vector3(g.e + (s % 1000) * step * g.cell + half - ORIGIN_E, 0, ORIGIN_N - g.n - Math.floor(s / 1000) * step * g.cell - half);
      this.squares.push({ mesh, ball: new Sphere(centre, half * Math.SQRT2 + 200), high: null });
      all.add(mesh);
      const roof = leaves?.(list);
      if (!roof) continue;
      const top = new BufferGeometry();
      top.setAttribute('position', position).setAttribute('normal', normal).setIndex(new BufferAttribute(new Uint32Array(roof), 1));
      const crowns = new Mesh(top, leaves!.material);
      crowns.frustumCulled = false;
      this.squares.push({ mesh: crowns, ball: new Sphere(centre, half * Math.SQRT2 + 200), high: null });
      all.add(crowns);
    }
    return all;
  }

  /** Seen from far away a forest is not flat grass: a roof of leaves about 14 m above the ground. Gives the triangles of a list that have forest under them. */
  private leaves(file: MapFile, position: BufferAttribute): (((list: number[]) => number[] | null) & { material: MeshLambertMaterial }) | null {
    const w = file.header.wood;
    if (!w) return null;
    const bits = file.part('wood');
    const wood = new Uint8Array(w.rows * w.cols);
    for (let i = 0; i < wood.length; i++) wood[i] = (bits[i >> 3]! >> (7 - (i & 7))) & 1 ? 255 : 0;
    const map = new DataTexture(wood, w.cols, w.rows, RedFormat);
    map.minFilter = LinearMipmapLinearFilter;
    map.magFilter = LinearFilter;
    map.generateMipmaps = true;
    map.unpackAlignment = 1;
    map.needsUpdate = true;
    const material = new MeshLambertMaterial({ color: 0x63794a });
    material.onBeforeCompile = (s: WebGLProgramParametersWithUniforms) => {
      s.uniforms.uWood = { value: map };
      s.uniforms.uFrom = this.leavesFrom;
      const place = `vec2((position.x + ${ORIGIN_E - w.e}.0) / ${w.cols * w.cell}.0, (${ORIGIN_N - w.n}.0 - position.z) / ${w.rows * w.cell}.0)`;
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform sampler2D uWood; uniform float uFrom; varying vec3 vSpot; varying vec2 vWood;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          vWood = ${place};
          float dense = 0.0;
          for (int a = -1; a < 2; a++) for (int b = -1; b < 2; b++) dense += texture2D(uWood, vWood + vec2(a, b) * vec2(${20 / (w.cols * w.cell)}, ${20 / (w.rows * w.cell)})).r / 9.0;
          float away = length(vec3(position.x - cameraPosition.x, cameraPosition.y * 0.6, position.z - cameraPosition.z));
          transformed.y += mix(6.0, 14.0, smoothstep(uFrom, uFrom * 1.7, away)) * smoothstep(0.1, 0.8, dense) * (0.8 + 0.5 * fract(sin(dot(position.xz, vec2(12.9898, 78.233))) * 43758.5453)) + 0.5;
          vSpot = transformed;`);
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\n${CROWN_GLSL}`)
        .replace('#include <map_fragment>', `
          float away = length(vec3(vSpot.x - cameraPosition.x, cameraPosition.y * 0.6, vSpot.z - cameraPosition.z));
          float ragged = dice(floor(vSpot.xz / 3.0));
          if (texture2D(uWood, vWood).r < 0.35 + ragged * 0.3 || away < uFrom * (0.9 + 0.25 * ragged)) discard;
          float dot_ = length(fwidth(vSpot.xz));
          float near = 1.0 - smoothstep(3.0, 12.0, dot_);
          vec4 leaf = near > 0.0 ? crown(vSpot.xz) : vec4(0.6, 0.0, 0.0, 0.5);
          float patchy = cloud(vSpot.xz / 34.0) * 0.45 + cloud(vSpot.xz / 95.0) * 0.3 + cloud(vSpot.xz / 310.0) * 0.25;
          diffuseColor.rgb *= mix(vec3(0.62, 0.7, 0.6), vec3(1.34, 1.26, 1.2), smoothstep(0.2, 0.8, patchy));
          vec2 bump = vec2(cloud(vSpot.xz / 34.0 + vec2(0.35, 0.0)) - cloud(vSpot.xz / 34.0 - vec2(0.35, 0.0)), cloud(vSpot.xz / 34.0 + vec2(0.0, 0.35)) - cloud(vSpot.xz / 34.0 - vec2(0.0, 0.35)));
          diffuseColor.rgb *= mix(vec3(1.0), (0.35 + 0.95 * leaf.x) * mix(vec3(0.9, 0.95, 0.85), vec3(1.15, 1.08, 0.95), leaf.w), near);`)
        .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = normalize(normal + (viewMatrix * vec4(leaf.y * near - bump.x * 0.45, 0.0, leaf.z * near - bump.y * 0.45, 0.0)).xyz);');
    };
    const [p, n] = [position.array, w.cell];
    const near = (k: number) => {
      const [i, j] = [Math.round((ORIGIN_N - w.n - p[k * 3 + 2]!) / n), Math.round((p[k * 3]! + ORIGIN_E - w.e) / n)];
      for (let a = -3; a <= 3; a++) for (let b = -3; b <= 3; b++) if (i + a >= 0 && j + b >= 0 && i + a < w.rows && j + b < w.cols && wood[(i + a) * w.cols + j + b]) return true;
      return false;
    };
    const known = new Map<number, boolean>();
    const leafy = (k: number) => known.get(k) ?? (known.set(k, near(k)), known.get(k)!);
    const pick = (list: number[]) => {
      const out: number[] = [];
      for (let i = 0; i < list.length; i += 6) if (leafy(list[i]!) || leafy(list[i + 2]!)) out.push(...list.slice(i, i + 6));
      return out.length ? out : null;
    };
    return Object.assign(pick, { material });
  }

  private boxes(file: MapFile, detail: Texture): Group | null {
    const [at, size, high, style, coat, top] = [file.part('houseAt'), file.part('houseSize').slice(), file.part('houseHigh'), file.part('houseStyle'), file.part('houseCoat'), file.part('houseTop')];
    if (!style.length) return null;
    const box = hipped();
    const n = style.length;
    const tint = new Uint8Array(n * 4);
    const cap = new Uint8Array(n * 4);
    const c = new Color();
    for (let i = 0; i < n; i++) {
      const kind = style[i]!;
      const look = HOUSES[kind]!;
      const luck = (top[i * 2 + 1] ?? 0) / 256;
      const sloped = !!top[i * 2];
      if (size[i * 3]! > size[i * 3 + 1]!) { // the ridge runs along the longer side
        [size[i * 3], size[i * 3 + 1]] = [size[i * 3 + 1]!, size[i * 3]!];
        size[i * 3 + 2] = (size[i * 3 + 2]! + 128) % 256;
      }
      c.setHex(mapped(coat[i * 2]) ?? look.walls[Math.floor(luck * look.walls.length)]!).multiplyScalar(0.94);
      tint.set([c.r * 255, c.g * 255, c.b * 255, Math.min(255, look.window[2] * look.window[3] * 255)], i * 4);
      c.setHex(roofTint(kind, mapped(coat[i * 2 + 1]), luck, sloped));
      cap.set([c.r * 255, c.g * 255, c.b * 255, top[i * 2] ?? 0], i * 4);
    }
    const squares = new Map<string, number[]>();
    for (let i = 0; i < n; i++) {
      const key = `${Math.floor(at[i * 3]! / HOUSE_M)}_${Math.floor(at[i * 3 + 1]! / HOUSE_M)}`;
      if (!squares.has(key)) squares.set(key, []);
      squares.get(key)!.push(i);
    }
    const m = new ShaderMaterial({
      uniforms: { uDetail: { value: detail }, uSun: mood.uSunAt, uSunC: mood.uSunC, uSkyC: mood.uSkyC, uHaze: mood.uAir, uFog: mood.uFogM, uNight: mood.uNight, uHour: mood.uHour },
      vertexShader: /* glsl */ `
attribute vec3 at; attribute vec3 size; attribute float high; attribute vec4 tint; attribute vec4 cap;
uniform vec3 uSun; uniform vec3 uSunC; uniform vec3 uSkyC;
varying vec3 vColour; varying vec2 vPlace; varying float vFar; varying vec3 vWall;
void main() {
  float a = size.z / 256.0 * 3.14159265;
  float s = sin(a), c = cos(a);
  vec2 wide = size.xy * 0.5;
  float rise = cap.a * 25.5;
  vec3 p = position * vec3(wide.x, high * 0.1 + 1.0, wide.y);
  vec3 n = normal;
  if (n.y > 0.1) {
    // the roof: four slopes up to a ridge, or flat. x and z of the normal say which way the slope looks
    if (position.y > 1.5) p = vec3(0.0, high * 0.1 + 1.0 + rise, sign(position.z) * (wide.y - wide.x) * 0.5);
    n = normalize(vec3(n.x * rise, wide.x * 0.5 * n.y, n.z * rise));
  }
  p.xz = vec2(p.x * c - p.z * s, p.x * s + p.z * c);
  n = vec3(n.x * c - n.z * s, n.y, n.x * s + n.z * c);
  vec3 w = vec3(at.x + p.x, at.z * 0.1 - 1.0 + p.y, at.y + p.z);
  vPlace = at.xy;
  vec3 light = uSkyC * (0.86 + 0.14 * n.y) + uSunC * max(dot(n, uSun), 0.0);
  vColour = (normal.y > 0.1 ? cap.rgb : mix(tint.rgb, vec3(0.13, 0.17, 0.19), tint.a * 0.8)) * light;
  vWall = vec3(abs(normal.x) > 0.5 ? position.z * size.y : position.x * size.x, position.y * high * 0.1, normal.y > 0.1 ? 0.0 : 1.0 + fract(at.x * 0.013));
  vec4 v = viewMatrix * vec4(w, 1.0);
  vFar = -v.z;
  gl_Position = projectionMatrix * v;
}`,
      fragmentShader: WALL_GLSL,
    });
    const all = new Group();
    for (const [key, list] of squares) {
      const part = <T extends Float32Array | Int16Array | Uint16Array | Int8Array | Uint8Array | Int32Array | Uint32Array>(from: T, wide: number): T => {
        const into = new (from.constructor as new (n: number) => T)(list.length * wide);
        list.forEach((i, k) => into.set(from.subarray(i * wide, i * wide + wide), k * wide));
        return into;
      };
      const g = new InstancedBufferGeometry();
      g.setAttribute('position', box.getAttribute('position'));
      g.setAttribute('normal', box.getAttribute('normal'));
      g.setIndex(box.getIndex());
      const tall = part(high, 1);
      g.setAttribute('at', new InstancedBufferAttribute(part(at, 3), 3));
      g.setAttribute('size', new InstancedBufferAttribute(part(size, 3), 3));
      g.setAttribute('high', new InstancedBufferAttribute(tall, 1));
      g.setAttribute('tint', new InstancedBufferAttribute(part(tint, 4), 4, true));
      g.setAttribute('cap', new InstancedBufferAttribute(part(cap, 4), 4, true));
      g.instanceCount = list.length;
      const mesh = new Mesh(g, m);
      mesh.frustumCulled = false; // done in update()
      mesh.renderOrder = 2;
      const [i, j] = key.split('_').map(Number) as [number, number];
      this.squares.push({ mesh, ball: new Sphere(new Vector3((i + 0.5) * HOUSE_M, 0, (j + 0.5) * HOUSE_M), HOUSE_M * Math.SQRT1_2 + 200), high: tall });
      all.add(mesh);
    }
    return all;
  }
  /** High buildings with their real outline and height, so that the skyline has the right shapes. */
  private towers(file: MapFile, detail: Texture): Group | null {
    const [at, high, look, size, ring] = [file.part('towerAt'), file.part('towerHigh'), file.part('towerLook'), file.part('towerSize'), file.part('tower')];
    const n = size.length;
    if (!n) return null;
    const squares = new Map<string, number[]>();
    const first = new Uint32Array(n + 1);
    for (let i = 0; i < n; i++) {
      first[i + 1] = first[i]! + size[i]!;
      const key = `${Math.floor(at[i * 2]! / SQUARE_M)}_${Math.floor(at[i * 2 + 1]! / SQUARE_M)}`;
      if (!squares.has(key)) squares.set(key, []);
      squares.get(key)!.push(i);
    }
    const m = new ShaderMaterial({
      uniforms: { uDetail: { value: detail }, uSun: mood.uSunAt, uSunC: mood.uSunC, uSkyC: mood.uSkyC, uHaze: mood.uAir, uFog: mood.uFogM, uNight: mood.uNight, uHour: mood.uHour },
      vertexShader: /* glsl */ `
attribute vec2 place; attribute vec4 tint; attribute vec3 wall;
uniform vec3 uSun; uniform vec3 uSunC; uniform vec3 uSkyC;
varying vec3 vColour; varying vec2 vPlace; varying float vFar; varying vec3 vWall;
void main() {
  vPlace = place;
  vec3 light = uSkyC * (0.86 + 0.14 * normal.y) + uSunC * max(dot(normal, uSun), 0.0);
  vColour = mix(tint.rgb, vec3(0.13, 0.17, 0.19), normal.y > 0.5 ? 0.12 : tint.a * 0.8) * light;
  vWall = wall * vec3(0.1, 0.1, 0.001);
  vec4 v = viewMatrix * vec4(position, 1.0);
  vFar = -v.z;
  gl_Position = projectionMatrix * v;
}`,
      fragmentShader: WALL_GLSL,
    });
    const all = new Group();
    const c = new Color();
    for (const [key, list] of squares) {
      const corners = list.reduce((s, i) => s + size[i]!, 0);
      const count = corners * 5; // four for each wall and one for the roof
      const [pos, nor, tint, wall, place] = [new Float32Array(count * 3), new Int8Array(count * 3), new Uint8Array(count * 4), new Int16Array(count * 3), new Float32Array(count * 2)];
      const index: number[] = [];
      const ends: number[] = [];
      let v = 0;
      for (const i of list) {
        const [x, z, base, low, top] = [at[i * 2]!, at[i * 2 + 1]!, high[i * 3]! / 10, high[i * 3 + 1]! / 10, high[i * 3 + 2]! / 10];
        const kind = HOUSES[look[i * 3]!]!;
        c.setHex(mapped(look[i * 3 + 1]) ?? kind.walls[Math.floor((look[i * 3 + 2]! / 256) * kind.walls.length)]!).multiplyScalar(0.94);
        const paint = [c.r * 255, c.g * 255, c.b * 255, Math.min(255, kind.window[2] * kind.window[3] * 255)];
        const luck = 1000 + ((i * 377) % 990);
        const [from, k] = [first[i]!, size[i]!];
        const [y0, y1] = [base + (low || -1), base + top];
        const add = (px: number, py: number, pz: number, nx: number, ny: number, nz: number, a: number, b: number, d: number): number => {
          pos.set([px, py, pz], v * 3);
          nor.set([nx * 127, ny * 127, nz * 127], v * 3);
          tint.set(paint, v * 4);
          wall.set([a, b, d], v * 3);
          place.set([x, z], v * 2);
          return v++;
        };
        let run = 0;
        for (let q = 0; q < k; q++) {
          const [a, b] = [(from + q) * 2, (from + ((q + 1) % k)) * 2];
          const [x0, z0, x1, z1] = [x + ring[a]! / 10, z + ring[a + 1]! / 10, x + ring[b]! / 10, z + ring[b + 1]! / 10];
          const l = Math.hypot(x1 - x0, z1 - z0) || 1;
          // the outline runs anticlockwise on a map, so the outside is on its right
          const [nx, nz] = [-(z1 - z0) / l, (x1 - x0) / l];
          const [r0, r1] = [run * 10, (run + l) * 10];
          const w = add(x0, y0, z0, nx, 0, nz, r0, (y0 - base) * 10, luck);
          add(x1, y0, z1, nx, 0, nz, r1, (y0 - base) * 10, luck);
          add(x1, y1, z1, nx, 0, nz, r1, (y1 - base) * 10, luck);
          add(x0, y1, z0, nx, 0, nz, r0, (y1 - base) * 10, luck);
          index.push(w, w + 1, w + 2, w, w + 2, w + 3);
          run = (run + l) % 3000;
        }
        const flat = Array.from({ length: k }, (_, q) => new Vector2(ring[(from + q) * 2]! / 10, -ring[(from + q) * 2 + 1]! / 10));
        const w = v;
        for (const p of flat) add(x + p.x, y1, z - p.y, 0, 1, 0, 0, 0, 0);
        for (const t of ShapeUtils.triangulateShape(flat, [])) index.push(w + t[0]!, w + t[1]!, w + t[2]!);
        ends.push(index.length);
      }
      const g = new BufferGeometry();
      g.setAttribute('position', new BufferAttribute(pos, 3));
      g.setAttribute('normal', new BufferAttribute(nor, 3, true));
      g.setAttribute('tint', new BufferAttribute(tint, 4, true));
      g.setAttribute('wall', new BufferAttribute(wall, 3));
      g.setAttribute('place', new BufferAttribute(place, 2));
      g.setIndex(new BufferAttribute(new Uint32Array(index), 1));
      const mesh = new Mesh(g, m);
      mesh.frustumCulled = false; // done in update()
      mesh.renderOrder = 2;
      const [i, j] = key.split('_').map(Number) as [number, number];
      this.squares.push({ mesh, ball: new Sphere(new Vector3((i + 0.5) * SQUARE_M, 0, (j + 0.5) * SQUARE_M), SQUARE_M * Math.SQRT1_2 + 300), high: list.map((i) => high[i * 3 + 2]!), ends });
      all.add(mesh);
    }
    return all;
  }
}
