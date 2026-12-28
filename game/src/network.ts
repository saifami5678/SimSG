/** Reads map.bin (made by pipeline/viewer_pack.py) and draws roads, paths and tracks. */
import { DoubleSide, InstancedBufferAttribute, InstancedBufferGeometry, BufferAttribute, Color, Group, Mesh, type Object3D, ShaderMaterial, Sphere, type Texture, Vector2, Vector3 } from 'three';
import { ORIGIN_E, ORIGIN_N } from './geo';
import { MASK_GLSL } from './city';
import { ASPHALT, PATH_COLOUR } from './look';
import { mood } from './materials';

export interface Header {
  unit: number;
  block: number;
  names: string[];
  /** block x, block y, group, first byte, bytes, number of lines */
  blocks: [number, number, number, number, number, number][];
  /** name, x, z, metres across, length in km */
  streets: [string, number, number, number, number][];
  coast: number[][][];
  water: number[][][];
  /** code, kind, name, x, z, open (1) or not yet (0) */
  stations: [string, string, string, number, number, number][];
  /** The other arrays in the file: name, type, first byte, count. */
  parts: [string, string, number, number][];
  /** Tiles that exist in full detail. */
  tiles?: string[];
  /** What each kind of road marking looks like. */
  marks?: [number, number, number, number, number, string][];
  /** Building and block names, one per line. Their positions are in the part "placeAt". */
  places?: string;
  ground?: Grid;
  cover?: Grid;
  /** Where trees stand close together. */
  wood?: Grid;
  rides?: Ride[];
  /** service, direction, length in km, breaks */
  buses?: [string, number, number, number][];
  counts: { roads: number; paths: number; tracks: number; roadKm: number; trackKm: number; buildings?: number; trees?: number; furniture?: number };
}

export interface Grid {
  e: number;
  n: number;
  cell: number;
  rows: number;
  cols: number;
}
export interface Ride {
  line: string;
  name: string;
  from: string | null;
  to: string | null;
  km: number;
}

export const FAR = 0;
export const MIDDLE = 1;
export const NEAR = 2;
/** Service roads and car park lanes. */
export const SMALL = 3;
const CELL_M = 1000;
export const TUNNEL = 1;
export const BRIDGE = 2;
export const FUTURE = 4;
export const SIDING = 8;
/** Listed by LTA but not in OpenStreetMap: it may be new, or gone. */
export const CHECK = 16;

interface Style {
  label: string;
  colour: number;
  /** Usual half width in metres. The real width is used in the detailed tiles. */
  half: number;
  /** Never thinner than this many pixels on each side. */
  px: number;
  /** Drawn later = on top. */
  rank: number;
}
const S = (label: string, colour: number, half: number, px: number, rank: number): Style => ({ label, colour, half, px, rank });
export const STYLES: Record<number, Style> = {
  0: S('Expressway', 0x3c4a51, 9, 1.3, 15),
  1: S('Expressway ramp', 0x3c4a51, 4, 0.7, 14),
  2: S('Main road', 0x566166, 7, 0.9, 13),
  3: S('Main road ramp', 0x566166, 4, 0.55, 12),
  4: S('Main road', 0x71797b, 5.5, 0.7, 11),
  5: S('Connecting road', 0x878e8e, 4.5, 0.6, 10),
  6: S('Street', 0x9ba09e, 3.5, 0.55, 9),
  7: S('Service road', 0xb0b4b0, 2.2, 0.45, 8),
  8: S('Footpath', 0xc9a271, 1, 0.4, 4),
  9: S('Cycling path', 0x7c9c57, 1.3, 0.45, 5),
  10: S('Track', 0xa88a63, 1.5, 0.45, 3),
  11: S('Steps', 0xb07a45, 1.2, 0.5, 6),
  20: S('North South Line', 0xd42e12, 3.2, 1.2, 25),
  21: S('East West Line', 0x00853e, 3.2, 1.2, 24),
  22: S('North East Line', 0x8f1fa3, 3.2, 1.2, 23),
  23: S('Circle Line', 0xe88f00, 3.2, 1.2, 22),
  24: S('Downtown Line', 0x0a58b8, 3.2, 1.2, 21),
  25: S('Thomson-East Coast Line', 0x8a5024, 3.2, 1.2, 20),
  26: S('LRT', 0x5f706a, 2.4, 0.9, 19),
  27: S('Monorail or people mover', 0x2f8f8a, 2.2, 0.9, 18),
  28: S('Line being built', 0x7d7d88, 3, 0.9, 17),
  29: S('Other railway track', 0x55606a, 2, 0.6, 16),
  30: S('Cable car', 0x3f7fae, 1.2, 0.6, 26),
};

export interface Block {
  bx: number;
  by: number;
  group: number;
  /** World x and z of the block's south-west corner. */
  x: number;
  z: number;
  /** ax, ay, bx, by for each straight part, in units from the corner (y grows north). */
  seg: Int16Array;
  /** Height at both ends of each part, in the same units. */
  up: Int16Array;
  /** style, flags for each part. */
  kind: Uint8Array;
  /** Half the real width in 0.1 m. 0: the usual one. */
  wide: Uint8Array;
  /** Name number for each part (0 = no name). */
  name: Uint32Array;
}

export class MapFile {
  readonly header: Header;
  private readonly body: Uint8Array;

  constructor(bytes: Uint8Array) {
    if (String.fromCharCode(...bytes.subarray(0, 4)) !== 'SGM3') throw new Error('This is not an SG Sim map file.');
    const n = new DataView(bytes.buffer, bytes.byteOffset).getUint32(4, true);
    this.header = JSON.parse(new TextDecoder().decode(bytes.subarray(8, 8 + n))) as Header;
    this.body = bytes.subarray(8 + n);
  }

  /** One of the extra arrays, such as the far-away houses. Empty when the file has none. */
  part(name: string): Int16Array | Uint16Array | Uint8Array | Int32Array | Uint32Array {
    const p = this.header.parts.find((q) => q[0] === name);
    if (!p) return new Uint8Array(0);
    const Type = { i2: Int16Array, u2: Uint16Array, u1: Uint8Array, i4: Int32Array, u4: Uint32Array }[p[1] as 'i2' | 'u2' | 'u1' | 'i4' | 'u4'];
    const from = this.body.byteOffset + p[2];
    return new Type(this.body.buffer.slice(from, from + p[3] * Type.BYTES_PER_ELEMENT) as ArrayBuffer);
  }

  /** Lines stored one after the other as differences: returns each as x, y, z, x, y, z in metres. */
  lines(name: string, unit: number): Float32Array[] {
    const [d, size] = [this.part(name), this.part(`${name}Size`)];
    const out: Float32Array[] = [];
    for (let i = 0, at = 0; i < size.length; at += size[i++]! * 3) {
      const line = new Float32Array(size[i]! * 3);
      const sum = [0, 0, 0];
      for (let k = 0; k < line.length; k++) line[k] = (sum[k % 3]! += d[at + k]!) * unit;
      out.push(line);
    }
    return out;
  }

  read(index: number): Block {
    const { unit, block, blocks } = this.header;
    const [bx, by, group, start, size, lines] = blocks[index]!;
    const b = this.body;
    let i = start;
    const varint = (): number => {
      let v = 0;
      let shift = 1;
      for (;;) {
        const c = b[i++]!;
        v += (c & 127) * shift;
        if (c < 128) return v;
        shift *= 128;
      }
    };
    const step = (): number => {
      const v = varint();
      return v % 2 ? -(v + 1) / 2 : v / 2;
    };
    // First gather everything, then sort so that bigger roads are drawn on top.
    const seg: number[] = [];
    const up: number[] = [];
    const kind: number[] = [];
    const wide: number[] = [];
    const name: number[] = [];
    for (let l = 0; l < lines; l++) {
      const id = varint();
      const style = b[i++]!;
      const flags = b[i++]!;
      const half = b[i++]!;
      const n = varint();
      let x = step();
      let y = step();
      let h = step();
      for (let p = 1; p < n; p++) {
        const x1 = x + step();
        const y1 = y + step();
        const h1 = h + step();
        seg.push(x, y, x1, y1);
        up.push(h, h1);
        kind.push(style, flags);
        wide.push(half);
        name.push(id);
        x = x1;
        y = y1;
        h = h1;
      }
    }
    if (i !== start + size) throw new Error(`Map block ${bx}_${by} is damaged.`);
    const order = name.map((_, k) => k).sort((p, q) => STYLES[kind[p * 2]!]!.rank - STYLES[kind[q * 2]!]!.rank);
    const out: Block = {
      bx, by, group,
      x: bx * block - ORIGIN_E,
      z: ORIGIN_N - by * block,
      seg: new Int16Array(seg.length),
      up: new Int16Array(up.length),
      kind: new Uint8Array(kind.length),
      wide: new Uint8Array(wide.length),
      name: new Uint32Array(name.length),
    };
    order.forEach((from, to) => {
      for (let k = 0; k < 4; k++) out.seg[to * 4 + k] = seg[from * 4 + k]!;
      out.up[to * 2] = up[from * 2]!;
      out.up[to * 2 + 1] = up[from * 2 + 1]!;
      out.kind[to * 2] = kind[from * 2]!;
      out.kind[to * 2 + 1] = kind[from * 2 + 1]!;
      out.wide[to] = wide[from]!;
      out.name[to] = name[from]!;
    });
    if (unit !== 0.2) throw new Error('Unexpected map scale.');
    return out;
  }
}

/** What each kind looks like when you stand near the ground. */
const REAL: Record<number, number> = { ...Object.fromEntries(Array.from({ length: 8 }, (_, k) => [k, ASPHALT])), ...PATH_COLOUR, 26: 0xa9a79f, 27: 0xa9a79f, 28: 0xb79b78, 30: 0x4a5154 };

const VERTEX = /* glsl */ `
attribute vec4 seg;
attribute vec2 up;
attribute vec2 kind;
attribute float wide;
uniform vec3 uColour[32];
uniform vec3 uReal[32];
uniform vec2 uSize[32];
uniform vec4 uShow; // roads, paths, tracks, tunnels only
uniform float uSoon; // also show what is being built or unconfirmed
uniform float uPixel;
uniform float uMark;
uniform float uHigh; // height of the camera
uniform float uPull; // bridges stand above the ground: they need no help to be seen
uniform vec3 uSun; uniform vec3 uSunC; uniform vec3 uSkyC;
varying vec2 vPlace;
varying vec3 vColour;
varying vec3 vReal;
varying float vSide;
varying float vFlags;
varying float vHalfPx;
varying float vHalf;
varying float vTrack;
varying float vFar;
varying float vEdge;
varying float vRun;
varying float vNear;
void main() {
  int k = int(kind.x + 0.5);
  float tunnel = mod(kind.y, 2.0);
  float bridge = mod(floor(kind.y / 2.0), 2.0);
  float on = kind.x > 19.5 ? uShow.z : (kind.x > 7.5 ? uShow.y : uShow.x);
  float soon = max(step(15.5, kind.y), step(0.5, mod(floor(kind.y / 4.0), 2.0)));
  if (soon > 0.5) on *= uSoon;
  if (uMark < 0.5 && (on < 0.5 || (uShow.w > 0.5 && tunnel < 0.5))) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  vNear = (1.0 - smoothstep(1500.0, 3500.0, uHigh)) * (1.0 - soon) * (1.0 - tunnel) * (1.0 - uMark);
  vec2 a = seg.xy * 0.2;
  vec2 b = seg.zw * 0.2;
  float len = distance(a, b);
  vec2 along = normalize(b - a + vec2(1e-4, 0.0));
  vec2 side = vec2(-along.y, along.x);
  vec2 p = mix(a, b, position.x);
  float h = mix(up.x, up.y, position.x) * 0.2 + mix(0.4, 0.12, vNear);
  float far = -(modelViewMatrix * vec4(p.x, h, -p.y, 1.0)).z;
  float pixel = uPixel * max(far, 1.0);
  float width = max(wide > 0.5 ? wide * 0.1 : uSize[k].x, uSize[k].y * mix(1.0, 0.7, vNear) * pixel) + uMark * 2.5 * pixel;
  p += side * position.y * width + along * (position.x * 2.0 - 1.0) * width * mix(0.7, 0.45, vNear);
  // the sides of a flyover
  h -= position.z * mix(1.4, 2.0, step(19.5, kind.x));
  vEdge = position.z > 0.0 || normal.x > 0.5 ? 1.0 : 0.0;
  if (vEdge > 0.5 && (bridge < 0.5 || vNear < 0.01)) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  vColour = uColour[k];
  vec3 face = vEdge > 0.5 ? vec3(side.x, 0.0, -side.y) * position.y : vec3(0.0, 1.0, 0.0);
  vec3 light = uSkyC * (0.86 + 0.14 * face.y) + uSunC * max(dot(face, uSun), 0.0);
  vReal = (vEdge > 0.5 ? vec3(0.55, 0.54, 0.49) : uReal[k]) * light;
  vSide = position.y;
  vFlags = kind.y;
  vHalf = width;
  vHalfPx = width / pixel;
  vTrack = step(19.5, kind.x);
  vRun = position.x * len;
  vec4 world = modelMatrix * vec4(p.x, h, -p.y, 1.0);
  vPlace = world.xz;
  vec4 seen = viewMatrix * world;
  vFar = -seen.z;
  float d = length(seen.xyz);
  seen.xyz *= 1.0 - min(0.5, (1.5 + d * 0.006) * mix(1.0, uPull, vNear) / max(d, 1.0)); // a little closer, so that the coarse ground never covers a road
  gl_Position = projectionMatrix * seen;
  if (tunnel > 0.5 && uShow.w < 0.5 && uMark < 0.5) {
    // seen from high above, tunnels show through the ground; near the ground they are hidden, as in real life
    if (uHigh < 900.0) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    else gl_Position.z = -0.9 * gl_Position.w;
  }
  if (uMark > 0.5) gl_Position.z = -0.95 * gl_Position.w;
}`;

const FRAGMENT = /* glsl */ `
${MASK_GLSL}
varying vec2 vPlace;
uniform vec3 uLand;
uniform vec3 uMarkColour;
uniform float uMark;
uniform vec3 uHaze; uniform float uFog; uniform float uNight; uniform vec3 uSunC; uniform vec3 uSkyC;
varying vec3 vColour;
varying vec3 vReal;
varying float vSide;
varying float vFlags;
varying float vHalfPx;
varying float vHalf;
varying float vTrack;
varying float vFar;
varying float vEdge;
varying float vRun;
varying float vNear;
void main() {
  if (uMark > 0.5) {
    gl_FragColor = vec4(uMarkColour, 1.0);
    #include <colorspace_fragment>
    return;
  }
  vec3 c = vColour;
  float edge = abs(vSide);
  bool tunnel = mod(vFlags, 2.0) > 0.5;
  bool bridge = mod(floor(vFlags / 2.0), 2.0) > 0.5;
  bool soon = mod(floor(vFlags / 4.0), 2.0) > 0.5;
  if (!soon && vFlags < 15.5 && detailed(vPlace)) discard; // the real thing is drawn there
  if (tunnel) c = mix(c, uLand, vHalfPx > 1.6 && edge > 0.62 ? 0.1 : vTrack > 0.5 ? (vHalfPx > 1.6 ? 0.5 : 0.25) : 0.55); // hollow: it runs underground
  else if (bridge && vHalfPx > 2.0 && edge > 0.78) c *= 0.55; // dark rails on bridges and flyovers
  bool check = vFlags > 15.5;
  if (check) c = vec3(0.75, 0.25, 0.42);
  if ((soon || check) && vHalfPx > 1.2 && edge < 0.55) c = mix(c, uLand, 0.8); // an outline only: not a road you can use yet
  else if (soon) c = mix(c, uLand, 0.45);
  if (vNear > 0.0) {
    // the same road as nearby: asphalt with white lines, in the same light and the same haze
    vec3 r = vReal;
    if (vEdge < 0.5) {
      float px = vHalf / max(vHalfPx, 0.01), off = edge * vHalf;
      if (vTrack > 0.5) r = mix(r, vColour * (uSkyC + uSunC * 0.7), (1.0 - smoothstep(0.12, 0.12 + px, off)) * min(1.0, 0.3 / px));
      else if (vHalf > 2.8) {
        float seen = min(1.0, 0.16 / px);
        float middle = (1.0 - smoothstep(0.08, 0.08 + px, off)) * mix(0.5, step(fract(vRun / 6.0), 0.5), 1.0 - smoothstep(0.3, 1.2, px));
        float rim = vHalf > 6.0 ? 1.0 - smoothstep(0.08, 0.08 + px, abs(off - vHalf + 0.6)) : 0.0;
        r = mix(r, vec3(0.86) * (uSkyC + uSunC * 0.7), seen * max(middle, rim) * 0.85);
      }
      if (bridge && vHalfPx > 1.5 && edge > 1.0 - 0.3 / max(vHalf, 1.0)) r = vec3(0.6, 0.59, 0.54) * (uSkyC + uSunC * 0.7);
      if (vTrack < 0.5) r += uNight * vec3(1.0, 0.72, 0.42) * (vHalf > 2.8 ? 0.1 : 0.03); // street lamps
    }
    c = mix(c, mix(r, uHaze, smoothstep(uFog * 0.2, uFog, vFar) * 0.85), vNear);
  }
  gl_FragColor = vec4(c, 1.0);
  #include <colorspace_fragment>
}`;

export interface Hit {
  name: string | null;
  style: number;
  flags: number;
}

export class Network extends Group {
  readonly show = { roads: true, paths: true, tracks: true, tunnelsOnly: false, soon: true };
  drawn = 0;
  private readonly material: ShaderMaterial;
  private readonly markMaterial: ShaderMaterial;
  private readonly bridgeMaterial: ShaderMaterial;
  /** The top, and for bridges both sides too. */
  private readonly quad = new BufferAttribute(new Float32Array([0, -1, 0, 1, -1, 0, 1, 1, 0, 0, 1, 0, 0, -1, 0, 1, -1, 0, 1, -1, 1, 0, -1, 1, 0, 1, 0, 1, 1, 0, 1, 1, 1, 0, 1, 1]), 3);
  private readonly isSide = new BufferAttribute(new Float32Array([...Array(12).fill(0), ...Array(8).fill([1, 0, 0]).flat()]), 3);
  private readonly corners = new BufferAttribute(new Uint16Array([0, 1, 2, 0, 2, 3]), 1);
  private readonly cornersBridge = new BufferAttribute(new Uint16Array([4, 5, 6, 4, 6, 7, 8, 9, 10, 8, 10, 11, 0, 1, 2, 0, 2, 3]), 1);
  private readonly blocks: { data: Block | null; mesh: Object3D | null; used: number; centre: Vector3 }[];
  private readonly mark = new Group();
  private readonly reach: number;

  constructor(readonly file: MapFile, land: Color, detail: Texture) {
    super();
    const colours = Array.from({ length: 32 }, (_, k) => new Color(STYLES[k]?.colour ?? 0xff00ff));
    const sizes = Array.from({ length: 32 }, (_, k) => new Vector2(STYLES[k]?.half ?? 1, STYLES[k]?.px ?? 1));
    const real = Array.from({ length: 32 }, (_, k) => new Color(REAL[k] ?? 0x8d867a));
    const make = (mark: number, pull = 1) =>
      new ShaderMaterial({
        vertexShader: VERTEX,
        fragmentShader: FRAGMENT,
        side: DoubleSide,
        depthWrite: pull < 1,
        uniforms: {
          uPull: { value: pull }, uReal: { value: real }, uSun: mood.uSunAt, uSunC: mood.uSunC, uSkyC: mood.uSkyC, uHaze: mood.uAir, uFog: mood.uFogM, uNight: mood.uNight,
          uDetail: { value: detail }, uHigh: { value: 1e5 },
          uColour: { value: colours }, uSize: { value: sizes }, uPixel: { value: 0.001 }, uMark: { value: mark },
          uShow: { value: [1, 1, 1, 0] }, uSoon: { value: 1 }, uLand: { value: land }, uMarkColour: { value: new Color(0xc43d17) },
        },
      });
    this.material = make(0);
    this.bridgeMaterial = make(0, 0.12);
    this.markMaterial = make(1);
    this.reach = (file.header.block * Math.SQRT2) / 2;
    this.blocks = file.header.blocks.map(([bx, by]) => ({
      data: null, mesh: null, used: 0,
      centre: new Vector3((bx + 0.5) * file.header.block - ORIGIN_E, 0, ORIGIN_N - (by + 0.5) * file.header.block),
    }));
    this.add(this.mark);
  }

  /** Choose what to draw for this view. `far` is the distance from the camera to the point it looks at, `paths` how far small paths reach. Small roads reach about three times as far. */
  update(target: Vector3, eye: Vector3, far: number, paths: number, pixel: number, high: number, visible: (s: Sphere) => boolean): void {
    const s = this.show;
    for (const m of [this.material, this.bridgeMaterial, this.markMaterial]) {
      m.uniforms.uHigh!.value = high;
      m.uniforms.uPixel!.value = pixel;
      m.uniforms.uShow!.value = [+s.roads, +s.paths, +s.tracks, +s.tunnelsOnly];
      m.uniforms.uSoon!.value = +s.soon;
    }
    const limit = [Infinity, 17000, 4200, 11000];
    const cells = [0, 0, Math.max(paths, far * 1.8) + 700, Math.max(paths * 2.7, far * 3) + 700];
    const now = performance.now();
    this.drawn = 0;
    this.file.header.blocks.forEach(([, , group], i) => {
      const b = this.blocks[i]!;
      const away = Math.hypot(b.centre.x - eye.x, b.centre.z - eye.z);
      // Small streets and paths far away are thinner than a pixel, so they are left out.
      const near = group === NEAR ? Math.hypot(b.centre.x - target.x, b.centre.z - target.z) < this.reach + 2500
        : group === SMALL ? away < this.reach + cells[SMALL]! : group !== MIDDLE || away < this.reach + Math.max(9000, far * 6);
      const on = far < limit[group]! && near && visible(new Sphere(b.centre, this.reach));
      if (on) {
        b.mesh ??= this.build(this.block(i), i);
        b.used = now;
        if (group >= NEAR)
          for (const cell of b.mesh.children) {
            const c = cell.userData.centre as Vector3;
            cell.visible = Math.hypot(c.x - eye.x, c.z - eye.z) < cells[group]! && visible(new Sphere(c, 900));
          }
        this.drawn += b.data!.name.length;
      }
      if (b.mesh) b.mesh.visible = on;
    });
    // Forget small paths that have been out of sight for a while, to save memory.
    const old = this.blocks.filter((b, i) => b.mesh && this.file.header.blocks[i]![2] === NEAR && !b.mesh.visible);
    for (const b of old.sort((p, q) => p.used - q.used).slice(0, Math.max(0, old.length - 6))) {
      this.remove(b.mesh!);
      for (const cell of b.mesh!.children) (cell as Mesh).geometry.dispose();
      b.mesh = b.data = null;
    }
  }

  /** The road, path or track nearest to a point on the ground, if one is close enough. */
  pick(x: number, z: number, within: number, tunnels = true): Hit | null {
    let best: Hit | null = null;
    let bestScore = within;
    this.file.header.blocks.forEach((_, i) => {
      const b = this.blocks[i]!;
      if (!b.mesh?.visible || !b.data) return;
      if (Math.abs(x - b.centre.x) > this.file.header.block / 2 + within || Math.abs(z - b.centre.z) > this.file.header.block / 2 + within) return;
      const { seg, kind, name } = b.data;
      const px = (x - b.data.x) / 0.2;
      const py = (b.data.z - z) / 0.2;
      for (let k = 0; k < name.length; k++) {
        const style = kind[k * 2]!;
        const flags = kind[k * 2 + 1]!;
        if (!(style >= 20 ? this.show.tracks : style >= 8 ? this.show.paths : this.show.roads) || (this.show.tunnelsOnly && !(flags & TUNNEL)) || (!this.show.soon && flags & (FUTURE | CHECK)) || (!tunnels && flags & TUNNEL)) continue;
        const ax = seg[k * 4]!;
        const ay = seg[k * 4 + 1]!;
        const dx = seg[k * 4 + 2]! - ax;
        const dy = seg[k * 4 + 3]! - ay;
        const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1)));
        const d = Math.hypot(px - ax - t * dx, py - ay - t * dy) * 0.2;
        const st = STYLES[style]!;
        const score = Math.max(0, d - st.half) - st.rank * 0.002 * within;
        if (score < bestScore) {
          bestScore = score;
          best = { name: name[k] ? this.file.header.names[name[k]! - 1]! : null, style, flags };
        }
      }
    });
    return best;
  }

  /** Paint every part of one named street. Pass null to clear. */
  highlight(street: string | null, x = 0, z = 0, across = 0): number {
    for (const m of [...this.mark.children] as Mesh[]) {
      this.mark.remove(m);
      m.geometry.dispose();
    }
    if (street === null) return 0;
    const id = this.file.header.names.indexOf(street) + 1;
    let parts = 0;
    if (!id) return 0;
    this.blocks.forEach((b, i) => {
      if (Math.hypot(b.centre.x - x, b.centre.z - z) > across + this.reach) return;
      const data = b.data ?? this.file.read(i);
      const keep: number[] = [];
      data.name.forEach((n, k) => n === id && data.kind[k * 2]! < 20 && keep.push(k));
      if (!keep.length) return;
      parts += keep.length;
      const mesh = this.meshOf(data, this.markMaterial, keep);
      mesh.renderOrder = 9;
      this.mark.add(mesh);
    });
    return parts;
  }

  private block(i: number): Block {
    return (this.blocks[i]!.data ??= this.file.read(i));
  }

  private build(data: Block, i: number): Object3D {
    const group = this.file.header.blocks[i]![2];
    // Roads on the ground come before the houses, which may hide them. Bridges come after.
    const order = [1.4, 1.3, 1.1, 1.2][group]!;
    const all = new Group();
    const put = (list: number[], centre: Vector3 | null) => {
      for (const bridge of [false, true]) {
        const keep = list.filter((k) => ((data.kind[k * 2 + 1]! & (BRIDGE | TUNNEL)) === BRIDGE) === bridge);
        if (!keep.length) continue;
        const mesh = this.meshOf(data, bridge ? this.bridgeMaterial : this.material, keep.length === data.name.length ? undefined : keep, bridge);
        mesh.renderOrder = bridge ? 3 + order : order;
        mesh.userData.centre = centre;
        all.add(mesh);
      }
    };
    if (group < NEAR) put(Array.from({ length: data.name.length }, (_, k) => k), null);
    else {
      // The many small paths are kept in squares of 1 km, so that only those in view are drawn.
      const side = Math.round(this.file.header.block / CELL_M);
      const cells: number[][] = Array.from({ length: side * side }, () => []);
      const at = (v: number) => Math.max(0, Math.min(side - 1, Math.floor((v * 0.1) / CELL_M)));
      for (let k = 0; k < data.name.length; k++) cells[at(data.seg[k * 4 + 1]! + data.seg[k * 4 + 3]!) * side + at(data.seg[k * 4]! + data.seg[k * 4 + 2]!)]!.push(k);
      cells.forEach((keep, c) => put(keep, new Vector3(data.x + ((c % side) + 0.5) * CELL_M, 0, data.z - (Math.floor(c / side) + 0.5) * CELL_M)));
    }
    this.add(all);
    return all;
  }

  private meshOf(data: Block, material: ShaderMaterial, only?: number[], bridge = false): Mesh {
    const g = new InstancedBufferGeometry();
    g.setAttribute('position', this.quad);
    g.setAttribute('normal', this.isSide);
    g.setIndex(bridge ? this.cornersBridge : this.corners);
    const pick = <T extends Int16Array | Uint8Array>(from: T, into: T, n: number): T => {
      only!.forEach((k, i) => into.set(from.subarray(k * n, k * n + n), i * n));
      return into;
    };
    const seg = only ? pick(data.seg, new Int16Array(only.length * 4), 4) : data.seg;
    const kind = only ? pick(data.kind, new Uint8Array(only.length * 2), 2) : data.kind;
    const up = only ? pick(data.up, new Int16Array(only.length * 2), 2) : data.up;
    const wide = only ? pick(data.wide, new Uint8Array(only.length), 1) : data.wide;
    g.setAttribute('seg', new InstancedBufferAttribute(seg, 4));
    g.setAttribute('up', new InstancedBufferAttribute(up, 2));
    g.setAttribute('kind', new InstancedBufferAttribute(kind, 2));
    g.setAttribute('wide', new InstancedBufferAttribute(wide, 1));
    g.instanceCount = seg.length / 4;
    const mesh = new Mesh(g, material);
    mesh.position.set(data.x, 0, data.z);
    mesh.frustumCulled = false;
    return mesh;
  }
}
