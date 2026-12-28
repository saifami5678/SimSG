/** Draws many different people at once. Shapes and movements come from the Microsoft Rocketbox library (MIT licence). */
import {
  BufferAttribute, DataTexture, DoubleSide, DynamicDrawUsage, FloatType, Group, InstancedBufferAttribute, InstancedBufferGeometry, LinearFilter, LinearMipmapLinearFilter, Matrix4, Mesh, MeshLambertMaterial, NearestFilter, Quaternion, RGBAFormat, SRGBColorSpace, Texture, Vector3,
} from 'three';
import { outdoor } from '../materials';
import { fromBase64, Tile, unzip } from '../tilefile';

export type Gait = 'walk' | 'walk2' | 'walk3' | 'slow' | 'stroll' | 'cool' | 'fast' | 'run';
type Plain = Gait | 'idle' | 'look' | 'wait' | 'sit' | 'phone' | 'talk' | 'call' | 'brolly' | 'bag';
/** Movements put together from two: the legs of one and the arms of the other. */
type Mixed = 'walkphone' | 'walkcall' | 'walkbrolly' | 'walkbag' | 'walktalk';
export type Pose = Plain | Mixed;
/** `stride`: how far one goes in one round of the movement, for a body of usual size. */
interface Clip { first: number; frames: number; seconds: number; stride: number }
export interface Look { who: number; tint: number; size: number; /** 1 = usual, more is stouter. */ girth?: number }
const ARMS = [7, 8, 9, 10, 15, 16, 17, 18];
const RIGHT = [15, 16, 17, 18];
const LEFT = [7, 8, 9, 10];
const HEAD = [5, 6];
/** name, legs, arms, which bones the arms bring along, how strongly, rounds of the legs. */
const MIXED: [Mixed, Gait, Plain, number[], number, number][] = [
  ['walkphone', 'slow', 'phone', [...ARMS, ...HEAD], 1, 1], ['walkcall', 'walk', 'call', [...RIGHT, ...HEAD], 0.95, 1], ['walkbrolly', 'walk', 'brolly', RIGHT, 1, 1], ['walkbag', 'walk', 'bag', LEFT, 0.9, 1], ['walktalk', 'walk', 'talk', [...ARMS, ...HEAD], 0.55, 2],
];
interface Folk { name: string; sex: string; age: string; dress: string; near: Batch | null; far: Batch | null; asked: boolean }

const ROOM = { near: 40, far: 90 };
const STRIDE = 12;

class Batch {
  readonly mesh: Mesh;
  readonly data: InstancedBufferAttribute[];
  n = 0;
  constructor(shape: { attributes: Record<string, BufferAttribute>; index: BufferAttribute }, material: MeshLambertMaterial, readonly room: number) {
    const g = new InstancedBufferGeometry();
    for (const [k, a] of Object.entries(shape.attributes)) g.setAttribute(k, a);
    g.setIndex(shape.index);
    this.data = [4, 4, 4, 4].map((s) => new InstancedBufferAttribute(new Float32Array(room * s), s));
    this.data.forEach((a, i) => {
      a.setUsage(DynamicDrawUsage);
      g.setAttribute(['iPlace', 'iMove', 'iTint', 'iMore'][i], a);
    });
    this.mesh = new Mesh(g, material);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }
  done(): void {
    (this.mesh.geometry as InstancedBufferGeometry).instanceCount = this.n;
    this.mesh.visible = this.n > 0;
    if (this.n) for (const a of this.data) {
      a.clearUpdateRanges();
      a.addUpdateRange(0, this.n * 4);
      a.needsUpdate = true;
    }
    this.n = 0;
  }
}

export class Bodies extends Group {
  readonly folk: Folk[] = [];
  ready = false;
  nearM = 14;
  drawn = 0;
  private clips: Record<string, Record<Pose, Clip>> = {};
  private quat!: Int16Array;
  private root!: Int32Array;
  private rows: Record<string, [number, number]> = {};
  /** For every movement that is put together: the frames of the legs and of the arms. */
  private readonly mixed: Record<string, { legs: number; arms: number; bones: Set<number>; much: number }[]> = {};
  private readonly waiting = new Map<string, (d: [string, string]) => void>();

  constructor(private readonly folder: string) {
    super();
    (globalThis as unknown as { sgPeople: (n: string, d: string, p: string) => void }).sgPeople = (n, d, p) => this.waiting.get(n)?.([d, p]);
  }

  private file(name: string): Promise<[string, string]> {
    return new Promise((ok, no) => {
      this.waiting.set(name, ok);
      const s = document.createElement('script');
      s.src = `${this.folder}/${name}.js`;
      s.onerror = () => no(new Error(`Cannot load ${name}`));
      s.onload = () => s.remove();
      document.head.append(s);
    });
  }

  async start(): Promise<void> {
    const t = new Tile('0_0', await unzip(fromBase64((await this.file('clips'))[0])));
    const m = t.meta as unknown as { clips: [string, Pose, number, number][]; people: [string, string, string, string][] };
    this.quat = t.get('quat') as Int16Array;
    this.root = t.get('root') as Int32Array;
    let at = 0;
    for (const sex of ['m', 'f']) {
      const from = at;
      this.clips[sex] = {} as Record<Pose, Clip>;
      for (const [s, name, seconds, frames] of m.clips) if (s === sex) {
        const gone = (this.root[(at + frames - 1) * 3 + 2] - this.root[at * 3 + 2]) / 10000;
        this.clips[sex][name] = { first: at - from, frames, seconds, stride: gone > 0.5 ? (gone * frames) / (frames - 1) : 0 };
        at += frames;
      }
      this.rows[sex] = [from, at - from];
      let more = at - from;
      this.mixed[sex] = [];
      for (const [name, legs, arms, bones, much, rounds] of MIXED) {
        const [a, b] = [this.clips[sex][legs], this.clips[sex][arms]];
        const frames = a.frames * rounds;
        for (let k = 0; k < frames; k++) this.mixed[sex].push({ legs: a.first + (k % a.frames), arms: b.first + Math.floor((k / frames) * b.frames), bones: new Set(bones), much });
        this.clips[sex][name] = { first: more, frames, seconds: a.seconds * rounds, stride: a.stride * rounds };
        more += frames;
      }
    }
    for (const [name, sex, age, dress] of m.people) this.folk.push({ name, sex, age, dress, near: null, far: null, asked: false });
    this.ready = true;
  }

  /** Numbers of everyone who fits, for example a woman who dresses for the office. */
  who(test: (f: { sex: string; age: string; dress: string }) => boolean): number[] {
    return this.folk.flatMap((f, i) => (test(f) ? [i] : []));
  }

  private async load(f: Folk): Promise<void> {
    f.asked = true;
    const [d, p] = await this.file(f.name);
    const t = new Tile('0_0', await unzip(fromBase64(d)));
    const m = t.meta as unknown as { parent: number[]; pos: number[][]; quat: number[][]; top: number[] };
    const n = m.parent.length;
    // the skeleton at rest, in centimetres
    const top = new Matrix4().fromArray(m.top);
    const one = new Vector3(1, 1, 1);
    const rest: Matrix4[] = [];
    for (let i = 0; i < n; i++) rest.push(new Matrix4().compose(new Vector3(...(m.pos[i] as [number, number, number])), new Quaternion(...(m.quat[i] as [number, number, number, number])), one).premultiply(m.parent[i] < 0 ? top : rest[m.parent[i]]));
    const back = rest.map((r) => r.clone().invert());
    // every frame of every movement, worked out for this body
    const [first, plain] = this.rows[f.sex];
    const mixed = this.mixed[f.sex];
    const frames = plain + mixed.length;
    const tex = new Float32Array(n * 3 * frames * 4);
    const now: Matrix4[] = Array.from({ length: n }, () => new Matrix4());
    const [v, q, a, arm] = [new Vector3(), new Quaternion(), new Matrix4(), new Quaternion()];
    const turnOf = (k: number, i: number, to: Quaternion) => {
      const o = ((first + k) * n + i) * 4;
      return to.set(this.quat[o] / 32767, this.quat[o + 1] / 32767, this.quat[o + 2] / 32767, this.quat[o + 3] / 32767).normalize();
    };
    const clipOf = Object.values(this.clips[f.sex]);
    const standing = m.pos[0][1];
    const model = this.root[(first + this.clips[f.sex].idle.first) * 3 + 1] / 100;
    for (let k = 0; k < frames; k++) {
      const two = k >= plain ? mixed[k - plain] : null;
      const legs = two ? two.legs : k;
      const c = clipOf.find((c) => legs >= c.first && legs < c.first + c.frames)!;
      for (let i = 0; i < n; i++) {
        turnOf(legs, i, q);
        if (two?.bones.has(i)) q.slerp(turnOf(two.arms, i, arm), two.much);
        if (i === 0) {
          // walking on the spot: the game moves people itself
          const r = (first + legs) * 3;
          v.set(0, (this.root[r + 1] / 100) * (standing / model), c.stride ? 0 : (this.root[r + 2] - this.root[(first + c.first) * 3 + 2]) / 100);
        } else v.set(...(m.pos[i] as [number, number, number]));
        now[i].compose(v, q, one).premultiply(m.parent[i] < 0 ? top : now[m.parent[i]]);
        a.multiplyMatrices(now[i], back[i]);
        const e = a.elements;
        const p0 = (k * n * 3 + i * 3) * 4;
        for (let r = 0; r < 3; r++) tex.set([e[r], e[r + 4], e[r + 8], e[r + 12] * 0.01], p0 + r * 4);
      }
    }
    const bones = new DataTexture(tex, n * 3, frames, RGBAFormat, FloatType);
    bones.minFilter = bones.magFilter = NearestFilter;
    bones.needsUpdate = true;
    const picture = await createImageBitmap(new Blob([fromBase64(p) as BlobPart], { type: 'image/webp' }), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
    const map = new Texture(picture as unknown as HTMLImageElement);
    map.flipY = false;
    map.colorSpace = SRGBColorSpace;
    map.minFilter = LinearMipmapLinearFilter;
    map.magFilter = LinearFilter;
    map.anisotropy = 2;
    map.needsUpdate = true;
    const material = new MeshLambertMaterial({ map, alphaTest: 0.45, side: DoubleSide });
    material.onBeforeCompile = (s) => {
      s.uniforms.uBones = { value: bones };
      s.vertexShader = s.vertexShader
        .replace('#include <common>', `#include <common>
attribute vec4 iPlace; attribute vec4 iMove; attribute vec4 iTint; attribute vec4 iMore; attribute vec3 bone; attribute vec3 heavy;
uniform sampler2D uBones; varying vec4 vTint;
mat4 boneAt(float b, int row) {
  int x = int(b) * 3;
  return transpose(mat4(texelFetch(uBones, ivec2(x, row), 0), texelFetch(uBones, ivec2(x + 1, row), 0), texelFetch(uBones, ivec2(x + 2, row), 0), vec4(0.0, 0.0, 0.0, 1.0)));
}
mat4 pose(int row) {
  mat4 m = boneAt(bone.x, row) * heavy.x;
  if (heavy.y > 0.02) m += boneAt(bone.y, row) * heavy.y;
  if (heavy.z > 0.02) m += boneAt(bone.z, row) * heavy.z;
  return m;
}`)
        .replace('#include <beginnormal_vertex>', `mat4 body = pose(int(iMove.x));
if (iMove.z > 0.01) { mat4 other = pose(int(iMove.y)); body = body * (1.0 - iMove.z) + other * iMove.z; }
float turnS = sin(iPlace.w), turnC = cos(iPlace.w);
mat3 turn = mat3(turnC, 0.0, turnS, 0.0, 1.0, 0.0, -turnS, 0.0, turnC);
vec3 objectNormal = turn * (mat3(body) * normal);
vTint = iTint;`)
        .replace('#include <begin_vertex>', `vec3 shaped = (body * vec4(position, 1.0)).xyz * iMove.w;
// stouter or slimmer around the middle, not at the head
float waist = smoothstep(0.55, 0.95, shaped.y) * (1.0 - smoothstep(1.2, 1.5, shaped.y));
shaped.z *= 1.0 + (iMore.z - 1.0) * (0.35 + 1.1 * waist);
shaped.x *= 1.0 + (iMore.z - 1.0) * (0.25 + 0.5 * waist);
// people lean into a bend and into a start
shaped.xz += shaped.y * iMore.xy;
vec3 transformed = turn * shaped + iPlace.xyz;`);
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec4 vTint;')
        .replace('#include <map_fragment>', `#include <map_fragment>
{
  // clothes get another colour, skin and hair stay as they are
  vec3 c = diffuseColor.rgb;
  float hi = max(c.r, max(c.g, c.b)), lo = min(c.r, min(c.g, c.b));
  float skin = step(c.b, c.g) * step(c.g, c.r) * smoothstep(0.12, 0.3, (hi - lo) / max(hi, 0.001)) * smoothstep(0.03, 0.12, hi);
  float cloth = (1.0 - skin) * step(vMapUv.x, 0.6666);
  float a = vTint.x * 6.28318;
  vec3 k = vec3(0.57735);
  vec3 turned = c * cos(a) + cross(k, c) * sin(a) + k * dot(k, c) * (1.0 - cos(a));
  diffuseColor.rgb = mix(c, clamp(turned * vTint.y + vTint.z * hi * vec3(0.9, 0.35, 0.2), 0.0, 1.0), cloth);
}`);
      outdoor(s);
    };
    const attributes = {
      position: new BufferAttribute(Float32Array.from(t.get('p'), (x) => x / 10000), 3), normal: new BufferAttribute(new Int8Array(t.get('n') as unknown as Int8Array), 3, true), uv: new BufferAttribute(new Uint16Array(t.get('uv')), 2, true),
      bone: new BufferAttribute(new Uint8Array(t.get('b')), 3), heavy: new BufferAttribute(new Uint8Array(t.get('w')), 3, true),
    };
    f.near = new Batch({ attributes, index: new BufferAttribute(new Uint16Array(t.get('near')), 1) }, material, ROOM.near);
    f.far = new Batch({ attributes, index: new BufferAttribute(new Uint16Array(t.get('far')), 1) }, material, ROOM.far);
    this.add(f.near.mesh, f.far.mesh);
  }

  /** Fetch everyone quietly, one after the other. */
  async preload(): Promise<void> {
    for (const f of this.folk) if (!f.asked) await this.load(f).catch(() => {});
  }
  /** Put one person into the next picture. `phase` runs from 0 to 1 through the movement; `blend` mixes in a second pose while changing. Turn 0 looks north. */
  put(look: Look, x: number, y: number, z: number, turn: number, pose: Pose, phase: number, away: number, from: Pose | null = null, blend = 0, lean = 0, forward = 0, old = phase): void {
    const f = this.folk[look.who];
    if (!f) return;
    if (!f.near) {
      if (!f.asked) void this.load(f).catch(() => {});
      return;
    }
    const b = away < this.nearM ? f.near : f.far!;
    if (b.n >= b.room) return;
    const c = this.clips[f.sex][pose];
    const p = (((phase % 1) + 1) % 1) * c.frames;
    const i = Math.floor(p) % c.frames;
    let [r1, r2, w] = [c.first + i, c.first + ((i + 1) % c.frames), away < this.nearM ? p - Math.floor(p) : 0];
    if (from && blend > 0.02) {
      const d = this.clips[f.sex][from];
      r2 = d.first + (Math.floor((((old % 1) + 1) % 1) * d.frames) % d.frames);
      w = blend;
    }
    const k = b.n++ * 4;
    const [A, B, C, D] = b.data.map((q) => q.array as Float32Array);
    A[k] = x - this.position.x;
    A[k + 1] = y;
    A[k + 2] = z - this.position.z;
    A[k + 3] = turn + Math.PI; // the bodies are modelled looking south
    B[k] = r1;
    B[k + 1] = r2;
    B[k + 2] = w;
    B[k + 3] = look.size;
    C[k] = look.tint;
    C[k + 1] = 0.75 + ((look.tint * 7.31) % 1) * 0.5;
    C[k + 2] = (look.tint * 3.77) % 1 > 0.7 ? 0.25 : 0;
    D[k] = -lean;
    D[k + 1] = forward;
    D[k + 2] = look.girth ?? 1;
    this.drawn++;
  }
  seconds(who: number, pose: Pose): number {
    const f = this.folk[who];
    return f ? this.clips[f.sex][pose].seconds : 1;
  }
  /** Metres that go by in one round of a movement, so that feet stay where they touch the ground. */
  stride(look: Look, pose: Pose): number {
    const f = this.folk[look.who];
    return Math.max(0.6, (f ? this.clips[f.sex][pose].stride : 1.3) * look.size);
  }
  /** The way of walking that suits a speed: of those a person may use, the one whose natural speed is nearest. */
  gait(look: Look, v: number, may: readonly Gait[]): Gait {
    const f = this.folk[look.who];
    if (!f) return 'walk';
    let [best, d]: [Gait, number] = [may[0], Infinity];
    for (const g of may) {
      const c = this.clips[f.sex][g];
      const off = Math.abs(Math.log((c.stride * look.size) / c.seconds / v));
      if (off < d) [best, d] = [g, off];
    }
    return best;
  }
  begin(x: number, z: number): void {
    this.drawn = 0;
    this.position.set(Math.round(x), 0, Math.round(z));
    this.updateMatrix();
  }
  end(): void {
    for (const f of this.folk) {
      f.near?.done();
      f.far?.done();
    }
  }
}
export { STRIDE };
