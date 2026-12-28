import {
  AmbientLight, BufferAttribute, BufferGeometry, Color, CylinderGeometry, DirectionalLight, Fog, Frustum, Group, HemisphereLight, InstancedMesh, LineBasicMaterial, LineSegments, Matrix4, Mesh, MeshLambertMaterial,
  PerspectiveCamera, PlaneGeometry, Points, Raycaster, Scene, ShaderMaterial, Sphere, SphereGeometry, Vector2, Vector3, WebGLRenderer,
} from 'three';
import { MapControls } from 'three/addons/controls/MapControls.js';
import { Line2 } from 'three/addons/lines/Line2.js';
import { LineGeometry } from 'three/addons/lines/LineGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { City, MASK_GLSL, SEA_Y } from './city';
import { mapFile, pilot, stops, tiles } from './data';
import { Far } from './far';
import { TILE_M, tileCorner, tileOf } from './geo';
import { HAZE, SKY, sky, SUN, waterMaterial } from './materials';
import { type Hit, Network } from './network';
import { Pools } from './pools';
import type { Ride } from './ride';
import { Packs, type Tile, UNIT } from './tilefile';

const LAND = 0xa3ac86;
const CHOSEN = new Color(0xc43d17);
const FEW = new Color(0x5f979d);
const MANY = new Color(0x0c3440);

export const pinHeight = (services: number): number => 30 + services * 22;

export interface Quality {
  name: 'Low' | 'Medium' | 'High';
  ratio: number;
  /** How far whole detail and simple shapes reach, in metres. */
  full: number;
  simple: number;
  trees: { near: number; far: number; room: number };
  /** How far footpaths and service roads reach, in metres. */
  paths: number;
}
export const QUALITY: Quality[] = [
  { name: 'Low', ratio: 1, full: 260, simple: 850, trees: { near: 110, far: 700, room: 5000 }, paths: 1800 },
  { name: 'Medium', ratio: 1.25, full: 520, simple: 1500, trees: { near: 180, far: 1200, room: 11000 }, paths: 3500 },
  { name: 'High', ratio: 1.75, full: 950, simple: 2600, trees: { near: 320, far: 2200, room: 26000 }, paths: 7000 },
];

export interface House {
  kind: 'house';
  tile: Tile;
  number: number;
}
export interface Street {
  kind: 'street';
  tile: Tile;
  number: number;
}

export class MapScene {
  readonly camera = new PerspectiveCamera(50, 1, 0.5, 160000);
  readonly controls: MapControls;
  /** Called after every frame that was really drawn, with the time since the last one. */
  onFrame: (ms: number) => void = () => {};
  onPick: (stop: number | null, road: Hit | null, close: House | Street | null) => void = () => {};
  frames = 0;
  /** Tests stop the clock and ask for single frames. */
  paused = false;
  readonly city: City;
  readonly far: Far;
  readonly network: Network;
  readonly pools: Pools;
  readonly grid = new Group();
  ride: Ride | null = null;
  onRideEnd: () => void = () => {};

  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly pins: InstancedMesh;
  private readonly pinWidth = { value: 1 };
  private readonly sea: Mesh;
  private dots: Points | null = null;
  private readonly dome: Mesh;
  private routes: Line2[] = [];
  private dirty = true;
  private last = 0;
  private flight: { from: Vector3; to: Vector3; lookFrom: Vector3; lookTo: Vector3; start: number; ms: number } | null = null;
  private readonly held = new Set<string>();
  private chosen: number | null = null;
  private tunnels = false;

  constructor(private readonly canvas: HTMLCanvasElement, public quality: Quality) {
    this.renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.scene.background = SKY;
    this.scene.fog = new Fog(HAZE, 6000, 90000);
    this.scene.add(new HemisphereLight(0xdfeaf2, 0x8f8a78, 1.75), new AmbientLight(0xffffff, 0.35));
    const sun = new DirectionalLight(0xfff3dc, 2.1);
    sun.position.copy(SUN);
    this.scene.add(sun);
    const dome = (this.dome = new Mesh(new SphereGeometry(1, 24, 12), sky));
    sky.side = 1;
    dome.frustumCulled = false;
    dome.renderOrder = -10;
    this.scene.add(dome);
    this.city = new City(new Packs('map_tiles'), new Set(mapFile.header.tiles ?? []), mapFile.header.marks ?? [], quality, () => (this.dirty = true));
    const sea = waterMaterial.clone();
    sea.onBeforeCompile = (s) => {
      s.uniforms.uDetail = { value: this.city.mask.texture };
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vPlace;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvPlace = position.xz;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec2 vPlace;\n${MASK_GLSL}`).replace('#include <map_fragment>', 'if (detailed(vPlace)) discard;');
    };
    this.sea = new Mesh(new PlaneGeometry(400000, 400000).rotateX(-Math.PI / 2), sea);
    this.sea.position.y = SEA_Y;
    this.sea.renderOrder = -1;
    this.scene.add(this.sea);
    this.far = new Far(mapFile, this.city.mask.texture);
    this.network = new Network(mapFile, new Color(LAND), this.city.mask.texture);
    this.pools = new Pools(quality.trees);
    this.scene.add(this.far, this.network, this.city, this.city.underground, this.pools);
    this.addGrid();
    this.addStations();
    this.pins = this.addPins();

    this.controls = new MapControls(this.camera, canvas);
    this.controls.minDistance = 12;
    this.controls.maxDistance = 75000;
    this.controls.maxPolarAngle = Math.PI * 0.495;
    this.controls.zoomToCursor = true;
    this.controls.addEventListener('change', () => (this.dirty = true));
    this.controls.addEventListener('start', () => (this.flight = null));

    this.listen();
    this.resize();
    requestAnimationFrame(this.tick);
  }

  redraw(): void {
    this.dirty = true;
  }

  /** Show only what is underground. */
  set tunnelsOnly(on: boolean) {
    this.tunnels = this.network.show.tunnelsOnly = this.city.show.below = on;
    this.far.visible = this.sea.visible = this.pools.visible = this.dome.visible = !on;
    this.scene.background = on ? new Color(0x20292d) : SKY;
    this.city.apply();
    this.city.rebuild();
    this.dirty = true;
  }

  get tunnelsOnly(): boolean {
    return this.tunnels;
  }

  /** Height of the land at a place, as well as we know it now. */
  land(x: number, z: number): number {
    return Math.max(0, this.city.height(x, z) ?? this.far.height(x, z));
  }

  flyTo(x: number, z: number, distance: number, tilt = 0.9, instant = false, turn = 0): void {
    this.stopRide();
    const y = this.land(x, z);
    const lookTo = new Vector3(x, y, z);
    const flat = Math.sin(tilt) * distance;
    const to = new Vector3(x + Math.sin(turn) * flat, y + Math.cos(tilt) * distance, z + Math.cos(turn) * flat);
    if (instant || matchMedia('(prefers-reduced-motion: reduce)').matches) {
      this.camera.position.copy(to);
      this.controls.target.copy(lookTo);
      this.controls.update();
      this.dirty = true;
      return;
    }
    this.flight = { from: this.camera.position.clone(), to, lookFrom: this.controls.target.clone(), lookTo, start: performance.now(), ms: 1300 };
    this.dirty = true;
  }

  startRide(r: Ride): void {
    this.flight = null;
    this.ride = r;
    this.controls.enabled = false;
    this.dirty = true;
  }

  stopRide(): void {
    if (!this.ride) return;
    this.ride = null;
    this.controls.enabled = true;
    const p = this.camera.position;
    const y = this.land(p.x, p.z);
    this.controls.target.set(p.x, y, p.z - 60);
    p.set(p.x, Math.max(y + 45, p.y + 30), p.z + 40);
    this.controls.update();
    this.onRideEnd();
    this.dirty = true;
  }

  choose(i: number | null): void {
    if (this.chosen !== null) this.paint(this.chosen, false);
    this.chosen = i;
    if (i !== null) this.paint(i, true);
    this.pins.instanceColor!.needsUpdate = true;
    this.dirty = true;
  }

  /** Draw lines on the map, for a bus route or a train line. */
  showRoutes(lines: Float32Array[]): void {
    for (const r of this.routes) {
      this.scene.remove(r);
      r.geometry.dispose();
      r.material.dispose();
    }
    this.routes = lines
      .filter((d) => d.length > 3)
      .map((d) => {
        const g = new LineGeometry();
        const p = d.slice();
        for (let i = 1; i < p.length; i += 3) p[i]! += 1.5;
        g.setPositions(p);
        const m = new LineMaterial({ color: 0xc43d17, linewidth: 4, fog: true, depthTest: false });
        m.resolution.copy(this.renderer.getSize(new Vector2()));
        const line = new Line2(g, m);
        line.renderOrder = 15;
        this.scene.add(line);
        return line;
      });
    this.dirty = true;
  }

  /** Screen position of a map point, or null when it is behind the camera. */
  project(x: number, y: number, z: number): { x: number; y: number } | null {
    const v = new Vector3(x, y, z).project(this.camera);
    if (v.z > 1) return null;
    return { x: ((v.x + 1) / 2) * this.canvas.clientWidth, y: ((1 - v.y) / 2) * this.canvas.clientHeight };
  }

  set showStops(on: boolean) {
    this.pins.visible = on;
    this.dirty = true;
  }

  get showStops(): boolean {
    return this.pins.visible;
  }

  private addGrid(): void {
    this.scene.add(this.grid);
    this.grid.visible = false;
    const pts: number[] = [];
    for (const k of new Set([...tiles, ...pilot, ...(mapFile.header.tiles ?? [])])) {
      const { x, z } = tileCorner(k);
      const [r, b] = [x + TILE_M, z + TILE_M];
      const y = this.far.height(x + 250, z + 250) + 6;
      pts.push(x, y, z, r, y, z, r, y, z, r, y, b, r, y, b, x, y, b, x, y, b, x, y, z);
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(pts), 3));
    this.grid.add(new LineSegments(g, new LineBasicMaterial({ color: 0xffffff })));
  }

  private addStations(): void {
    const list = mapFile.header.stations;
    if (!list.length) return;
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(list.flatMap((s) => [s[3], this.far.height(s[3], s[4]) + 12, s[4]])), 3));
    g.setAttribute('open', new BufferAttribute(new Float32Array(list.map((s) => s[5])), 1));
    const m = new ShaderMaterial({
      depthTest: false,
      uniforms: { uRatio: { value: Math.min(devicePixelRatio, 1.25) } },
      vertexShader: 'attribute float open; varying float vOpen; uniform float uRatio; void main() { vOpen = open; vec4 p = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * p; if (-p.z < 900.0 || (cameraPosition.y < 600.0 && -p.z > 3000.0)) gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = uRatio * clamp(120000.0 / -p.z, 4.0, 15.0); }',
      fragmentShader: 'varying float vOpen; void main() { float r = length(gl_PointCoord - 0.5) * 2.0; if (r > 1.0) discard; gl_FragColor = vec4(r > 0.58 ? mix(vec3(0.5, 0.57, 0.58), vec3(0.07, 0.16, 0.2), vOpen) : vec3(1.0), 1.0); }',
    });
    const dots = (this.dots = new Points(g, m));
    dots.renderOrder = 12;
    dots.frustumCulled = false;
    this.scene.add(dots);
  }

  private addPins(): InstancedMesh {
    const g = new CylinderGeometry(1, 1, 1, 8).translate(0, 0.5, 0);
    const m = new MeshLambertMaterial();
    // Pins get wider as you zoom out, so they never disappear.
    m.onBeforeCompile = (s) => {
      s.uniforms.uWide = this.pinWidth;
      s.vertexShader = `uniform float uWide;\n${s.vertexShader}`.replace(
        '#include <begin_vertex>',
        'vec3 transformed = vec3(position.x * uWide, position.y, position.z * uWide);',
      );
    };
    const mesh = new InstancedMesh(g, m, stops.length);
    stops.forEach((s, i) => {
      mesh.setMatrixAt(i, new Matrix4().makeScale(1, pinHeight(s.services), 1).setPosition(s.x, this.far.height(s.x, s.z), s.z));
      mesh.setColorAt(i, this.colour(i));
    });
    mesh.frustumCulled = false;
    mesh.renderOrder = 20;
    this.scene.add(mesh);
    return mesh;
  }

  private colour(i: number): Color {
    return new Color().lerpColors(FEW, MANY, Math.min(1, Math.sqrt(stops[i]!.services / 24)));
  }

  private paint(i: number, chosen: boolean): void {
    this.pins.setColorAt(i, chosen ? CHOSEN : this.colour(i));
  }

  private listen(): void {
    addEventListener('resize', () => this.resize());
    let down: { x: number; y: number; t: number } | null = null;
    this.canvas.addEventListener('pointerdown', (e) => (down = { x: e.clientX, y: e.clientY, t: e.timeStamp }));
    this.canvas.addEventListener('pointermove', (e) => {
      if (!this.ride || !e.buttons) return;
      this.ride.turn += e.movementX * 0.004;
      this.ride.nod = Math.max(-1.2, Math.min(1, this.ride.nod - e.movementY * 0.004));
      this.dirty = true;
    });
    this.canvas.addEventListener('pointerup', (e) => {
      if (down && !this.ride && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 8 && e.timeStamp - down.t < 600) this.pick(e.clientX, e.clientY);
      down = null;
    });
    this.canvas.addEventListener('keydown', (e) => {
      if (/^(Arrow|Key[WASDQERF]$)/.test(e.code) && !e.ctrlKey && !e.metaKey) {
        this.held.add(e.code);
        this.flight = null;
        this.dirty = true;
        e.preventDefault();
      }
    });
    addEventListener('keyup', (e) => this.held.delete(e.code));
    addEventListener('blur', () => this.held.clear());
  }

  /** What was tapped: a pin, then a building or road close by, then the nearest line on the map. */
  private pick(px: number, py: number): void {
    let best = -1;
    let bestD = 20;
    if (this.pins.visible) stops.forEach((s, i) => {
      const h = pinHeight(s.services);
      const base = this.far.height(s.x, s.z);
      const a = this.project(s.x, base, s.z);
      const b = this.project(s.x, base + h, s.z);
      if (!a || !b) return;
      const [dx, dy] = [b.x - a.x, b.y - a.y];
      const t = Math.max(0, Math.min(1, ((px - a.x) * dx + (py - a.y) * dy) / (dx * dx + dy * dy || 1)));
      const d = Math.hypot(px - a.x - t * dx, py - a.y - t * dy);
      if (d < bestD) [best, bestD] = [i, d];
    });
    if (best >= 0) return this.onPick(best, null, null);
    const point = this.ground(px, py);
    const reach = point ? point.distanceTo(this.camera.position) : Infinity;
    const house = this.tunnels ? null : this.house(px, py, reach);
    if (house) return this.onPick(null, null, house);
    if (!point) return this.onPick(null, null, null);
    const slack = reach * this.pixel * 14;
    const street = this.street(point, slack);
    if (street) return this.onPick(null, null, street);
    this.onPick(null, this.network.pick(point.x, point.z, reach * this.pixel * 20, this.tunnels || this.camera.position.y >= 900), null); // tunnels can be tapped only when they are drawn
  }

  private house(px: number, py: number, reach: number): House | null {
    const ray = new Raycaster();
    ray.setFromCamera(new Vector2((px / this.canvas.clientWidth) * 2 - 1, 1 - (py / this.canvas.clientHeight) * 2), this.camera);
    let found: House | null = null;
    let best = reach - 0.3;
    for (const t of this.city.tiles.values()) {
      if (!t.houses?.visible) continue;
      t.houses.updateMatrixWorld();
      const hit = ray.intersectObject(t.houses, false)[0];
      if (!hit?.face || hit.distance >= best) continue;
      best = hit.distance;
      let k = t.houseStart.length - 1;
      while (k > 0 && t.houseStart[k]! > hit.face.a) k--;
      found = { kind: 'house', tile: t.tile, number: k };
    }
    return found;
  }

  private street(p: Vector3, slack: number): Street | null {
    const t = this.city.tiles.get(tileOf(p.x, p.z));
    if (!t || !this.network.show.roads) return null;
    const [a, size, info] = [t.tile.get('edge'), t.tile.get('edgeSize'), t.tile.get('edgeInfo')];
    const [x, n] = [(p.x - t.x) / UNIT, (t.z - p.z) / UNIT];
    let found: Street | null = null;
    let best = Infinity;
    for (let i = 0, at = 0; i < size.length; at += size[i++]!) {
      if (info[i * 6 + 1]! & 1) continue;
      for (let k = at; k + 1 < at + size[i]!; k++) {
        const [ax, an, bx, bn] = [a[k * 3]!, a[k * 3 + 1]!, a[k * 3 + 3]!, a[k * 3 + 4]!];
        const [dx, dn] = [bx - ax, bn - an];
        const s = Math.max(0, Math.min(1, ((x - ax) * dx + (n - an) * dn) / (dx * dx + dn * dn || 1)));
        const d = Math.hypot(x - ax - s * dx, n - an - s * dn) * UNIT - info[i * 6 + 2]! / 10;
        if (d < Math.min(best, slack)) {
          best = d;
          found = { kind: 'street', tile: t.tile, number: i };
        }
      }
    }
    return found;
  }

  /** Size of one screen pixel, in metres, at a distance of one metre. */
  private get pixel(): number {
    return (2 * Math.tan((this.camera.fov * Math.PI) / 360)) / this.canvas.clientHeight;
  }

  /** Where a tap meets the land. */
  private ground(px: number, py: number): Vector3 | null {
    const p = new Vector3((px / this.canvas.clientWidth) * 2 - 1, 1 - (py / this.canvas.clientHeight) * 2, 0.5).unproject(this.camera);
    const dir = p.sub(this.camera.position).normalize();
    if (dir.y > -1e-3) return null;
    let y = this.controls.target.y;
    const out = new Vector3();
    for (let i = 0; i < 6; i++) {
      out.copy(this.camera.position).addScaledVector(dir, (y - this.camera.position.y) / dir.y);
      y = this.land(out.x, out.z);
    }
    return out;
  }

  private resize(): void {
    const { clientWidth: w, clientHeight: h } = this.canvas;
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, this.quality.ratio));
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    // On wide screens the left 306 px hold panels, so centre the map in the space that is left.
    const pad = w > 860 ? 306 : 0;
    this.camera.setViewOffset(w, h, -pad / 2, 0, w, h);
    for (const r of this.routes) r.material.resolution.set(w, h);
    this.dirty = true;
  }

  private moveByKeys(dt: number): void {
    if (!this.held.size || this.ride) return;
    const look = new Vector3().subVectors(this.controls.target, this.camera.position).setY(0).normalize();
    const side = new Vector3(-look.z, 0, look.x);
    const has = (...k: string[]) => (k.some((c) => this.held.has(c)) ? 1 : 0);
    const step = Math.max(14, this.camera.position.distanceTo(this.controls.target) * 0.9) * dt;
    const move = new Vector3()
      .addScaledVector(look, has('KeyW', 'ArrowUp') - has('KeyS', 'ArrowDown'))
      .addScaledVector(side, has('KeyD', 'ArrowRight') - has('KeyA', 'ArrowLeft'))
      .multiplyScalar(step);
    this.camera.position.add(move);
    this.controls.target.add(move);
    const turn = (has('KeyQ') - has('KeyE')) * dt * 1.2;
    const arm = this.camera.position.clone().sub(this.controls.target);
    if (turn) this.camera.position.copy(arm.applyAxisAngle(new Vector3(0, 1, 0), turn)).add(this.controls.target);
    const lift = has('KeyR') - has('KeyF');
    if (lift) this.camera.position.sub(this.controls.target).multiplyScalar(1 + lift * dt).add(this.controls.target);
    this.dirty = true;
  }

  /** Keep the point we look at on the land, and the camera above it. */
  private settle(): void {
    const t = this.controls.target;
    const want = this.tunnels ? Math.min(0, this.land(t.x, t.z)) : this.land(t.x, t.z);
    const lift = (want - t.y) * (Math.abs(want - t.y) < 0.02 ? 1 : 0.2);
    if (Math.abs(lift) > 0.001) {
      t.y += lift;
      this.camera.position.y += lift;
      this.dirty = true;
    }
    const p = this.camera.position;
    const floor = this.land(p.x, p.z) + 1.7;
    if (!this.tunnels && p.y < floor) p.y = floor;
  }

  /** Draw one frame now. Tests use it too. */
  frame(gap = 16): void {
    const d = this.ride ? 30 : this.camera.position.distanceTo(this.controls.target);
    const above = this.camera.position.y - this.land(this.camera.position.x, this.camera.position.z);
    this.pinWidth.value = Math.max(2, Math.min(70, d / 700));
    this.camera.near = Math.max(0.25, Math.min(d, Math.max(above, 2) * 4) / 60);
    this.camera.far = d < 3000 ? 60000 : 160000;
    this.camera.updateProjectionMatrix();
    this.camera.updateMatrixWorld();
    const view = new Frustum().setFromProjectionMatrix(new Matrix4().multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse));
    const seen = (s: Sphere) => view.intersectsSphere(s);
    this.network.update(this.controls.target, this.camera.position, d, this.quality.paths, this.pixel, this.tunnels ? 0 : this.camera.position.y, seen);
    const busy = this.city.update(this.camera.position);
    this.pools.update(this.camera.position, [...this.city.tiles.values()], this.city.version);
    if (this.dots) this.dots.visible = !this.ride;
    // From far away, leave out buildings that are lower than one or two pixels.
    const low = this.quality.name === 'Low';
    const least = low ? Math.max(0, (d - 3000) / 500) : d < 9000 ? 0 : (d - 9000) / 900;
    this.far.leavesFrom.value = this.quality.trees.far * 0.6;
    this.far.update(this.camera.position, seen, (away) => Math.max(least, away / (low ? 450 : 900)));
    const fog = this.scene.fog as Fog;
    fog.near = 3500 + this.camera.position.y * 2.4;
    fog.far = 38000 + this.camera.position.y * 6;
    this.renderer.render(this.scene, this.camera);
    this.frames++;
    this.onFrame(gap);
    if (busy) this.dirty = true;
  }

  get info(): { calls: number; triangles: number } {
    return this.renderer.info.render;
  }

  private readonly tick = (now: number): void => {
    requestAnimationFrame(this.tick);
    if (this.paused) return;
    const gap = now - this.last;
    this.last = now;
    if (this.ride) {
      const look = new Vector3();
      const on = this.ride.step(Math.min(gap, 100) / 1000, this.camera.position, look);
      this.camera.lookAt(look);
      this.controls.target.copy(look);
      this.dirty = true;
      if (!on && this.ride.playing) this.ride.playing = false;
    } else {
      this.moveByKeys(Math.min(gap, 100) / 1000);
      if (this.flight) {
        const f = this.flight;
        const t = Math.min(1, (performance.now() - f.start) / f.ms);
        const k = t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2;
        this.camera.position.lerpVectors(f.from, f.to, k);
        this.controls.target.lerpVectors(f.lookFrom, f.lookTo, k);
        if (t === 1) this.flight = null;
        this.dirty = true;
      } else this.settle();
      this.controls.update();
    }
    if (!this.dirty) return; // nothing moved: save the battery
    this.dirty = this.flight !== null;
    this.frame(gap);
  };
}
