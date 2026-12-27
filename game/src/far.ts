/** The whole island as seen from far away: rolling ground coloured by land use, and simple boxes for the bigger buildings. */
import {
  BoxGeometry, BufferAttribute, BufferGeometry, Color, DataTexture, Group, InstancedBufferAttribute, InstancedBufferGeometry, LinearFilter, LinearMipmapLinearFilter, Mesh, MeshLambertMaterial, RGBAFormat, ShaderMaterial,
  Sphere, SRGBColorSpace, type Texture, Vector3, type WebGLProgramParametersWithUniforms,
} from 'three';
import { MASK_GLSL } from './city';
import { ORIGIN_E, ORIGIN_N } from './geo';
import { COVER, HOUSES } from './look';
import { mood } from './materials';
import type { MapFile } from './network';
import { undelta } from './tilefile';

/** The island is cut into squares, so that what lies behind the camera is not drawn. */
const SQUARE_M = 2500;

export class Far extends Group {
  readonly houses: Group | null = null;
  private readonly z: Float32Array;
  private readonly grid;
  private readonly squares: { mesh: Mesh; ball: Sphere; high: ArrayLike<number> | null }[] = [];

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
  }

  /** Draw only the squares in view, and in each one only buildings of at least the height that `metres` gives for its distance. They are stored from tall to low. */
  update(eye: Vector3, visible: (s: Sphere) => boolean, metres: (away: number) => number): void {
    for (const { mesh, ball, high } of this.squares) {
      mesh.visible = visible(ball);
      if (!high || !mesh.visible) continue;
      const least = metres(Math.max(0, Math.hypot(ball.center.x - eye.x, ball.center.z - eye.z) - ball.radius)) * 10;
      let [a, b] = [0, high.length];
      while (a < b) {
        const m = (a + b) >> 1;
        if (high[m]! >= least) a = m + 1;
        else b = m;
      }
      (mesh.geometry as InstancedBufferGeometry).instanceCount = a;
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

  private land(file: MapFile, detail: Texture): Group {
    const g = this.grid!;
    const at = (r: number, c: number) => this.z[Math.max(0, Math.min(g.rows - 1, r)) * g.cols + Math.max(0, Math.min(g.cols - 1, c))]!;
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
      uv!.push(c / (g.cols - 1), r / (g.rows - 1));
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
    }
    return all;
  }

  private boxes(file: MapFile, detail: Texture): Group | null {
    const [at, size, high, style] = [file.part('houseAt'), file.part('houseSize'), file.part('houseHigh'), file.part('houseStyle')];
    if (!style.length) return null;
    const box = new BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
    // no floor: nobody sees it
    const faces = [...(box.getIndex()!.array as Uint16Array)];
    const sides = new BufferAttribute(new Uint16Array([...faces.slice(0, 18), ...faces.slice(24)]), 1);
    const n = style.length;
    const tint = new Uint8Array(n * 4);
    const c = new Color();
    for (let i = 0; i < n; i++) {
      const look = HOUSES[style[i]!]!;
      c.setHex(look.walls[i % look.walls.length]!).multiplyScalar(0.92);
      tint.set([c.r * 255, c.g * 255, c.b * 255, Math.min(255, look.window[2] * look.window[3] * 255)], i * 4);
    }
    const squares = new Map<string, number[]>();
    for (let i = 0; i < n; i++) {
      const key = `${Math.floor(at[i * 3]! / SQUARE_M)}_${Math.floor(at[i * 3 + 1]! / SQUARE_M)}`;
      if (!squares.has(key)) squares.set(key, []);
      squares.get(key)!.push(i);
    }
    const m = new ShaderMaterial({
      uniforms: { uDetail: { value: detail }, uSun: mood.uSunAt, uSunC: mood.uSunC, uSkyC: mood.uSkyC, uHaze: mood.uAir, uFog: mood.uFogM, uNight: mood.uNight, uHour: mood.uHour },
      vertexShader: /* glsl */ `
attribute vec3 at; attribute vec3 size; attribute float high; attribute vec4 tint;
uniform vec3 uSun; uniform vec3 uSunC; uniform vec3 uSkyC;
varying vec3 vColour; varying vec2 vPlace; varying float vFar; varying vec3 vWall;
void main() {
  float a = size.z / 256.0 * 3.14159265;
  float s = sin(a), c = cos(a);
  vec3 p = position * vec3(size.x * 0.5, high * 0.1 + 1.0, size.y * 0.5);
  p.xz = vec2(p.x * c - p.z * s, p.x * s + p.z * c);
  vec3 n = vec3(normal.x * c - normal.z * s, normal.y, normal.x * s + normal.z * c);
  vec3 w = vec3(at.x + p.x, at.z * 0.1 - 1.0 + p.y, at.y + p.z);
  vPlace = at.xy;
  vec3 light = uSkyC * (0.86 + 0.14 * n.y) + uSunC * max(dot(n, uSun), 0.0);
  vColour = mix(tint.rgb, vec3(0.13, 0.17, 0.19), normal.y > 0.5 ? 0.12 : tint.a * 0.8) * light;
  vWall = vec3(abs(normal.x) > 0.5 ? position.z * size.y : position.x * size.x, position.y * high * 0.1, normal.y > 0.5 ? 0.0 : 1.0 + fract(at.x * 0.013));
  vec4 v = viewMatrix * vec4(w, 1.0);
  vFar = -v.z;
  gl_Position = projectionMatrix * v;
}`,
      fragmentShader: /* glsl */ `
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
}`,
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
      g.setIndex(sides);
      const tall = part(high, 1);
      g.setAttribute('at', new InstancedBufferAttribute(part(at, 3), 3));
      g.setAttribute('size', new InstancedBufferAttribute(part(size, 3), 3));
      g.setAttribute('high', new InstancedBufferAttribute(tall, 1));
      g.setAttribute('tint', new InstancedBufferAttribute(part(tint, 4), 4, true));
      g.instanceCount = list.length;
      const mesh = new Mesh(g, m);
      mesh.frustumCulled = false; // done in update()
      mesh.renderOrder = 2;
      const [i, j] = key.split('_').map(Number) as [number, number];
      this.squares.push({ mesh, ball: new Sphere(new Vector3((i + 0.5) * SQUARE_M, 0, (j + 0.5) * SQUARE_M), SQUARE_M * Math.SQRT1_2 + 300), high: tall });
      all.add(mesh);
    }
    return all;
  }
}
