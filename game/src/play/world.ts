/** The picture: city, sky, weather and light. The game tells it where the camera is. */
import {
  NeutralToneMapping, AdditiveBlending, AmbientLight, BufferAttribute, BufferGeometry, CanvasTexture, Color, DataTexture, DirectionalLight, DynamicDrawUsage, Fog, Frustum, Group, HemisphereLight, type InstancedMesh, LinearFilter, LineBasicMaterial, LineSegments, Matrix4, Mesh, PCFShadowMap, PerspectiveCamera, PlaneGeometry, Points, RGBAFormat, Scene, ShaderMaterial, type Sphere, SphereGeometry, Vector3, WebGLRenderer,
} from 'three';
import { City, MASK_GLSL, SEA_Y } from '../city';
import { mapFile } from '../data';
import { Far } from '../far';
import { makeLeaves } from '../leaves';
import { mood, sky, waterMaterial } from '../materials';
import { Network } from '../network';
import { LAMP_HIGH, Pools } from '../pools';
import { clamp, hourOf, mix } from '../sim/core';
import { sun } from '../sim/sun';
import { type Sky, weather } from '../sim/weather';
import { Packs } from '../tilefile';

export interface Level { name: 'Low' | 'Medium' | 'High' | 'Ultra'; ratio: number; full: number; simple: number; trees: { near: number; far: number; room: number }; paths: number; shadow: number; shadowM: number; people: number; cars: number }
export const LEVELS: Level[] = [
  { name: 'Low', ratio: 1, full: 170, simple: 650, trees: { near: 70, far: 480, room: 4000 }, paths: 900, shadow: 1024, shadowM: 70, people: 55, cars: 26 },
  { name: 'Medium', ratio: 1.25, full: 330, simple: 1100, trees: { near: 130, far: 900, room: 9000 }, paths: 1800, shadow: 2048, shadowM: 120, people: 90, cars: 44 },
  { name: 'High', ratio: 1.5, full: 560, simple: 1700, trees: { near: 220, far: 1500, room: 18000 }, paths: 3500, shadow: 2048, shadowM: 180, people: 140, cars: 64 },
  { name: 'Ultra', ratio: 2, full: 900, simple: 2600, trees: { near: 320, far: 2200, room: 26000 }, paths: 6000, shadow: 4096, shadowM: 260, people: 200, cars: 90 },
];

/** A building is left out when it is this many times farther away than it is high: then it is only a pixel or two on the screen. */
const HOUSE_FAR: Record<Level['name'], number> = { Low: 420, Medium: 650, High: 900, Ultra: 1200 };

const c = (h: number) => new Color(h);
/** Sky colours by height of the sun in degrees: overhead, horizon, sunlight, strength of sun, strength of sky. */
const HOURS: [number, Color, Color, Color, number, number][] = [
  [-18, c(0x0a1426), c(0x1d2a3d), c(0x7f95b8), 0.3, 0.75], [-8, c(0x15233f), c(0x3d4660), c(0x8494b4), 0.32, 0.85], [-2, c(0x35507a), c(0xd08a6a), c(0xffa070), 0.35, 0.85], [3, c(0x5585b0), c(0xeec49a), c(0xffb478), 1.3, 1.15],
  [14, c(0x5b97c6), c(0xd6dfe0), c(0xffe2b8), 2.9, 1.25], [60, c(0x4488c4), c(0xc3d9e3), c(0xfff1da), 3.6, 1.3],
];

export function glowPicture(inner = 'rgba(255,255,255,1)', outer = 'rgba(255,255,255,0)'): CanvasTexture {
  const k = document.createElement('canvas');
  k.width = k.height = 64;
  const g = k.getContext('2d')!;
  const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  r.addColorStop(0, inner);
  r.addColorStop(0.35, inner.replace(/[\d.]+\)$/, '0.35)'));
  r.addColorStop(1, outer);
  g.fillStyle = r;
  g.fillRect(0, 0, 64, 64);
  return new CanvasTexture(k);
}

/** The picture of the lamps' light: points on a side, and metres on a side. */
const LIT = 256;
const LIT_M = 512;

export class World {
  readonly camera = new PerspectiveCamera(62, 1, 0.12, 40000);
  readonly scene = new Scene();
  readonly renderer: WebGLRenderer;
  readonly city: City;
  readonly far: Far;
  readonly network: Network;
  readonly pools: Pools;
  /** Everything outdoors. Switched off inside sealed rooms. */
  readonly outside = new Group();
  readonly inside = new Group();
  sky!: Sky;
  night = 0;
  /** Below ground there is no sun and no sky. */
  deep = false;
  indoors = false;
  /** The player is inside an open building: no rain there. */
  covered = false;
  scale = 1;
  ms = 30;
  flash = 0;
  /** Lamps of the room or train the player is in. */
  lamp = 0;
  private readonly sun = new DirectionalLight(0xffffff, 2);
  private readonly hemi = new HemisphereLight(0xdfeaf2, 0x8f8a78, 1.6);
  private readonly fill = new AmbientLight(0xffffff, 0.35);
  private readonly sea: Mesh;
  private readonly dome: Mesh;
  private readonly rain: LineSegments;
  private readonly lamps: Points;
  /** Light of the lamps on the land: how bright (red) and how high the ground is (green). */
  private readonly lit = new DataTexture(new Uint8Array(LIT * LIT * 4), LIT, LIT, RGBAFormat);
  private readonly lampAt = { x: 1e9, z: 0, version: -1 };
  private readonly shadowAt = new Vector3(1e9, 0, 0);
  private shadowTime = 0;
  private readonly fog = new Fog(0xcfdde0, 500, 9000);

  constructor(readonly canvas: HTMLCanvasElement, public level: Level) {
    this.renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', preserveDrawingBuffer: false });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFShadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.info.autoReset = false;
    this.renderer.toneMapping = NeutralToneMapping;
    mood.uGrain.value = 1;
    const scene = this.scene;
    scene.fog = this.fog;
    scene.add(this.hemi, this.fill, this.sun, this.sun.target, this.outside, this.inside);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(level.shadow, level.shadow);
    this.sun.shadow.bias = -0.0008;
    this.sun.shadow.normalBias = 0.06;
    const o = this.sun.shadow.camera;
    [o.left, o.right, o.top, o.bottom, o.near, o.far] = [-level.shadowM, level.shadowM, level.shadowM, -level.shadowM, 10, 900];
    sky.side = 1;
    this.dome = new Mesh(new SphereGeometry(1, 24, 12), sky);
    this.dome.frustumCulled = false;
    this.dome.renderOrder = -10;
    this.city = new City(new Packs('map_tiles'), new Set(mapFile.header.tiles ?? []), mapFile.header.marks ?? [], level, () => {});
    const sea = waterMaterial.clone();
    const base = waterMaterial.onBeforeCompile;
    sea.onBeforeCompile = (s, r) => {
      base(s, r);
      s.uniforms.uDetail = { value: this.city.mask.texture };
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\n${MASK_GLSL}`).replace('#include <map_fragment>', 'if (detailed(vSpot.xz)) discard;');
    };
    this.sea = new Mesh(new PlaneGeometry(300000, 300000).rotateX(-Math.PI / 2), sea);
    this.sea.position.y = SEA_Y;
    this.sea.renderOrder = -1;
    this.far = new Far(mapFile, this.city.mask.texture);
    this.network = new Network(mapFile, new Color(0xa3ac86), this.city.mask.texture);
    this.network.show.soon = false;
    this.pools = new Pools(level.trees, makeLeaves(this.renderer, { Low: 0.15, Medium: 0.5, High: 0.85, Ultra: 1 }[level.name]));
    for (const m of this.pools.children as InstancedMesh[]) m.castShadow = true;
    this.rain = this.makeRain();
    this.lamps = this.makeLamps();
    this.lit.minFilter = this.lit.magFilter = LinearFilter;
    mood.uLamps.value = this.lit;
    mood.uRich.value = level.name === 'Low' ? 0 : 1;
    this.outside.add(this.dome, this.sea, this.far, this.network, this.city, this.city.underground, this.pools, this.lamps);
    scene.add(this.rain);
    this.resize();
    addEventListener('resize', () => this.resize());
  }

  resize(): void {
    const { clientWidth: w, clientHeight: h } = this.canvas;
    if (!w || !h) return;
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, this.level.ratio) * this.scale);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  /** Height of the land as well as it is known now. */
  land(x: number, z: number): number {
    return this.city.height(x, z) ?? this.far.height(x, z);
  }

  private makeRain(): LineSegments {
    const n = 2600;
    const p = new Float32Array(n * 6);
    const k = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) {
      const [x, y, z] = [Math.random() * 40, Math.random() * 24, Math.random() * 40];
      p.set([x, y, z, x, y, z], i * 6);
      k[i * 2 + 1] = 1;
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(p, 3));
    g.setAttribute('end', new BufferAttribute(k, 1));
    const m = new ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { uTime: mood.uTime, uEye: { value: new Vector3() }, uRain: { value: 0 }, uAir: mood.uAir },
      vertexShader: `attribute float end; uniform float uTime; uniform vec3 uEye; uniform float uRain; varying float vA;
void main() {
  float fast = 13.0 + fract(position.x * 7.0) * 4.0;
  vec3 p = position; p.y -= uTime * fast; p.x += uTime * 1.2;
  p = mod(p - uEye + vec3(20.0, 8.0, 20.0), vec3(40.0, 24.0, 40.0)) - vec3(20.0, 8.0, 20.0) + uEye;
  p.y += end * 0.55; p.x -= end * 0.05;
  vA = step(fract(position.z * 3.7), uRain) * smoothstep(20.0, 6.0, length(p - uEye)) * 0.46;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`,
      fragmentShader: 'uniform vec3 uAir; varying float vA; void main() { if (vA < 0.01) discard; gl_FragColor = vec4(mix(uAir, vec3(0.85, 0.9, 0.95), 0.6), vA); }',
    });
    const l = new LineSegments(g, m as unknown as LineBasicMaterial);
    l.frustumCulled = false;
    l.renderOrder = 30;
    l.visible = false;
    return l;
  }

  private makeLamps(): Points {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(900 * 3), 3).setUsage(DynamicDrawUsage));
    const m = new ShaderMaterial({
      transparent: true, depthWrite: false, blending: AdditiveBlending,
      uniforms: { uNight: mood.uNight, uMap: { value: glowPicture('rgba(255,226,170,1)', 'rgba(255,180,90,0)') }, uH: { value: 700 } },
      vertexShader: 'uniform float uH; varying float vFar; void main() { vec4 p = modelViewMatrix * vec4(position, 1.0); vFar = -p.z; gl_Position = projectionMatrix * p; gl_PointSize = clamp(uH * 1.7 / max(1.0, -p.z), 3.0, 90.0); }',
      fragmentShader: 'uniform sampler2D uMap; uniform float uNight; varying float vFar; void main() { gl_FragColor = vec4(texture2D(uMap, gl_PointCoord).rgb, 1.0) * uNight * texture2D(uMap, gl_PointCoord).a * mix(0.9, 0.5, smoothstep(50.0, 600.0, vFar)); }',
    });
    const p = new Points(g, m);
    p.frustumCulled = false;
    p.renderOrder = 25;
    return p;
  }

  /** Every lamp post of the loaded city: its foot, the direction of its arm, and how high its light is. */
  *posts(): Generator<[number, number, number, number, number]> {
    for (const t of this.city.tiles.values()) for (const b of t.batches) {
      const high = LAMP_HIGH[b.kind];
      if (high) for (let i = 0; i < b.data.length; i += 6) yield [t.x + b.data[i], b.data[i + 1], t.z + b.data[i + 2], b.data[i + 3], high];
    }
  }

  /** Street lamps near the player give light: a glow at the lamp, and a picture of how bright it is under them, which everything outdoors looks up. */
  private light(eye: Vector3): void {
    const on = this.night > 0.05 && !this.deep;
    this.lamps.visible = on;
    if (!on) return;
    if (Math.hypot(eye.x - this.lampAt.x, eye.z - this.lampAt.z) < 40 && this.lampAt.version === this.city.version) return;
    Object.assign(this.lampAt, { x: eye.x, z: eye.z, version: this.city.version });
    const near: [number, number, number, number, number][] = [];
    for (const [px, y, pz, a, high] of this.posts()) {
      const reach = high > 7 ? 1.9 : 0;
      const [x, z] = [px + Math.cos(a) * reach, pz + Math.sin(a) * reach];
      const d = Math.hypot(x - eye.x, z - eye.z);
      if (d < 700) near.push([x, y, z, d, high]);
    }
    near.sort((a, b) => a[3] - b[3]);
    const p = this.lamps.geometry.getAttribute('position') as BufferAttribute;
    near.slice(0, 900).forEach((q, i) => p.setXYZ(i, q[0], q[1] + q[4] - 0.2, q[2]));
    this.lamps.geometry.setDrawRange(0, Math.min(900, near.length));
    p.needsUpdate = true;
    // the picture: LIT_M metres on a side, with the player in the middle
    const step = LIT_M / LIT;
    const [x0, z0] = [Math.round(eye.x / step) * step - LIT_M / 2, Math.round(eye.z / step) * step - LIT_M / 2];
    const sum = new Float32Array(LIT * LIT);
    for (const [x, , z, d, high] of near) {
      if (d > LIT_M * 0.75) break;
      const wide = high > 7 ? 7.5 : 4.5;
      const n = Math.ceil((wide * 3.2) / step);
      const [ci, cj] = [Math.round((z - z0) / step), Math.round((x - x0) / step)];
      for (let i = Math.max(1, ci - n); i <= Math.min(LIT - 2, ci + n); i++) for (let j = Math.max(1, cj - n); j <= Math.min(LIT - 2, cj + n); j++) {
        const r = Math.hypot(x0 + (j + 0.5) * step - x, z0 + (i + 0.5) * step - z) / wide;
        if (r < 3.2) sum[i * LIT + j] += (1 / (1 + r * r) ** 1.5) * (1 - r / 3.2);
      }
    }
    // height of the ground, looked up every 16 m
    const G = LIT / 8 + 1;
    const land = new Float32Array(G * G);
    for (let i = 0; i < G; i++) for (let j = 0; j < G; j++) land[i * G + j] = this.land(x0 + j * 8 * step, z0 + i * 8 * step);
    const base = Math.round(eye.y);
    const data = this.lit.image.data as Uint8Array;
    for (let i = 0; i < LIT; i++) for (let j = 0; j < LIT; j++) {
      const [u, v] = [j / 8, i / 8];
      const [a, b] = [Math.floor(u), Math.floor(v)];
      const [f, g, k] = [u - a, v - b, b * G + a];
      const h = (land[k] * (1 - f) + land[k + 1] * f) * (1 - g) + (land[k + G] * (1 - f) + land[k + G + 1] * f) * g;
      const o = (i * LIT + j) * 4;
      data[o] = Math.min(255, sum[i * LIT + j] * 190);
      data[o + 1] = clamp((h - base) * 2 + 128, 0, 255);
    }
    this.lit.needsUpdate = true;
    mood.uLampAt.value.set(x0, z0, LIT_M, base);
  }

  /** Sun, sky, clouds and wet streets for this moment. */
  weatherAt(t: number, eye: Vector3): void {
    const w = (this.sky = weather(t));
    const s = sun(t);
    const deg = (s.up * 180) / Math.PI;
    let i = 0;
    while (i < HOURS.length - 2 && HOURS[i + 1][0] < deg) i++;
    const [a, b] = [HOURS[i], HOURS[i + 1]];
    const k = clamp((deg - a[0]) / (b[0] - a[0]), 0, 1);
    this.night = clamp((2 - deg) / 7, 0, 1);
    const grey = clamp(w.cloud * 0.55 + w.rain * 0.5, 0, 0.95);
    const dim = 1 - grey * 0.45 - w.rain * 0.15;
    const top = a[1].clone().lerp(b[1], k);
    const low = a[2].clone().lerp(b[2], k);
    const dull = new Color(0x8d979d).multiplyScalar(mix(1, 0.09, this.night));
    top.lerp(dull, grey * 0.8).multiplyScalar(dim);
    low.lerp(dull, grey * 0.7).lerp(new Color(0xc9b89a).multiplyScalar(1 - this.night * 0.85), w.haze * 0.6).multiplyScalar(dim);
    if (this.night > 0.5) low.lerp(new Color(0x4a3a30), 0.35); // the glow of the city
    if (this.flash > 0) top.lerp(new Color(0xdfe8ff), this.flash);
    const u = sky.uniforms;
    u.uTop.value.copy(top);
    u.uLow.value.copy(low);
    u.uCloud.value = clamp(w.cloud, 0, 1);
    u.uCloudC.value.set(0xffffff).lerp(low, 0.25 + this.night * 0.6).multiplyScalar(mix(1, 0.16, this.night) * dim);
    u.uGlow.value = (1 - grey) * (1 - this.night);
    // at night the moon takes over, high in the sky
    const lunar = this.night > 0.95;
    const way = lunar ? s.way + Math.PI : s.way;
    const up = lunar ? 0.9 : Math.max(0.05, s.up);
    const dir = new Vector3(Math.sin(way) * Math.cos(up), Math.sin(up), -Math.cos(way) * Math.cos(up));
    u.uSun.value.copy(dir);
    this.sun.color.copy(a[3]).lerp(b[3], k);
    this.sun.intensity = this.deep ? 0 : mix(a[4], b[4], k) * (1 - grey * 0.85) + this.flash * 2;
    this.hemi.intensity = this.deep ? 1.5 : mix(a[5], b[5], k) * (1 - grey * 0.25) + this.flash;
    this.hemi.color.copy(top).lerp(new Color(0xffffff), 0.55);
    this.hemi.groundColor.set(0x8f8a78);
    this.fill.intensity = this.deep ? 0.8 : mix(0.3, 0.42, this.night) + this.lamp;
    mood.uNight.value = this.night;
    mood.uWind.value = 0.6 + w.rain * 2.2 + w.cloud * 0.5;
    mood.uSunAt.value.copy(dir);
    mood.uSunC.value.copy(this.sun.color).multiplyScalar(this.sun.intensity / Math.PI);
    mood.uSkyC.value.copy(this.hemi.color).multiplyScalar((this.hemi.intensity * 0.92 + this.fill.intensity) / Math.PI);
    mood.uFogM.value = mix(52000, 3600, clamp(w.rain * 0.9 + w.haze, 0, 1));
    mood.uHour.value = hourOf(t);
    const hour = hourOf(t);
    mood.uRoom.value = mix(0.2, hour > 23.5 || hour < 5.5 ? 0.3 : 0.55, this.night);
    mood.uWet.value = this.deep ? 0 : w.wet * 0.95;
    mood.uAir.value.copy(low).lerp(top, 0.4);
    mood.uTopC.value.copy(top);
    mood.uLowC.value.copy(low);
    // haze takes the colour of a low sun
    const warm = clamp(1 - (deg - 4) / 26, 0, 1) * (1 - grey) * (1 - this.night);
    mood.uWarm.value.setRGB(1 + 0.22 * warm + 0.06 * (1 - grey), 1 + 0.02 * warm + 0.05 * (1 - grey), 1 - 0.22 * warm + 0.02);
    this.fog.color.copy(low);
    this.fog.near = mix(900, 120, clamp(w.rain * 0.9 + w.haze, 0, 1));
    this.fog.far = mix(26000, 2600, clamp(w.rain * 0.9 + w.haze, 0, 1));
    this.scene.background = low;
    this.rain.visible = w.rain > 0.02 && !this.deep && !this.indoors && !this.covered;
    const r = (this.rain.material as unknown as ShaderMaterial).uniforms;
    r.uRain.value = w.rain;
    r.uEye.value.copy(eye);
    // the shadow picture follows the player, but is only drawn again now and then
    const far = 420;
    const snap = 4;
    const [cx, cz] = [Math.round(eye.x / snap) * snap, Math.round(eye.z / snap) * snap];
    this.sun.target.position.set(cx, eye.y - 1.6, cz);
    this.sun.position.set(cx + dir.x * far, eye.y - 1.6 + dir.y * far, cz + dir.z * far);
    const now = performance.now();
    const shade = this.sun.intensity > 0.5 && up > 0.08;
    this.sun.castShadow = shade && !this.indoors;
    if (this.sun.castShadow && (this.shadowAt.distanceTo(eye) > this.level.shadowM * 0.12 || now - this.shadowTime > (this.level.name === 'Low' ? 900 : 250))) {
      this.shadowAt.copy(eye);
      this.shadowTime = now;
      this.renderer.shadowMap.needsUpdate = true;
    }
  }

  frame(t: number, budget = 6): void {
    const cam = this.camera;
    const eye = cam.position;
    mood.uTime.value = (t % 3600) + (performance.now() % 1000) / 1000 * 0;
    this.flash = Math.max(0, this.flash - 0.06);
    this.weatherAt(t, eye);
    cam.updateMatrixWorld();
    const view = new Frustum().setFromProjectionMatrix(new Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
    const seen = (s: Sphere) => view.intersectsSphere(s);
    this.outside.visible = !this.indoors;
    if (!this.indoors) {
      const below = this.deep;
      this.far.visible = this.sea.visible = this.dome.visible = this.pools.visible = this.network.visible = !below;
      this.city.visible = true;
      this.city.update(eye, budget);
      if (!below) {
        const pixel = (2 * Math.tan((cam.fov * Math.PI) / 360)) / this.canvas.clientHeight;
        this.network.update(eye, eye, Math.max(30, eye.y), this.level.paths, pixel, eye.y, seen);
        this.pools.update(eye, [...this.city.tiles.values()], this.city.version);
        this.far.thrift = this.level.name === 'Low' ? 2.2 : 1;
        this.far.leavesFrom.value = this.level.trees.far * 0.6;
        this.far.update(eye, seen, (away) => away / HOUSE_FAR[this.level.name]);
      } else this.scene.background = new Color(0x14181a);
      this.light(eye);
    } else this.scene.background = new Color(0x1d2224);
    this.renderer.info.reset();
    this.renderer.render(this.scene, cam);
  }

  /** Keep the picture smooth: draw fewer pixels when the computer is slow. */
  pace(ms: number): void {
    this.ms += (Math.min(ms, 200) - this.ms) * 0.05;
    const want = this.ms > 36 ? this.scale - 0.02 : this.ms < 22 ? this.scale + 0.01 : this.scale;
    const next = clamp(want, 0.6, 1);
    if (Math.abs(next - this.scale) > 0.001 && Math.floor(next * 20) !== Math.floor(this.scale * 20)) {
      this.scale = next;
      this.resize();
    } else this.scale = next;
  }
}
