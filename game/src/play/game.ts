/** The game: the player, what they can do, and the loop that keeps the city alive around them. */
import { AdditiveBlending, AmbientLight, BufferAttribute, BufferGeometry, DirectionalLight, DoubleSide, Group, Mesh, MeshBasicMaterial, PerspectiveCamera, Scene, SRGBColorSpace, Vector3, WebGLRenderTarget } from 'three';
import { mapFile } from '../data';
import { ORIGIN_E, ORIGIN_N } from '../geo';
import { THINGS } from '../look';
import { mood } from '../materials';
import type { Tile } from '../tilefile';
import { Packs } from '../tilefile';
import { Bodies, type Look, type Pose } from './bodies';
import { CityData, type Door, type Lane } from './citydata';
import { Animals } from './animals';
import { Festive } from './festive';
import { Crowd, lookFor, type Walker } from './crowd';
import { Interiors } from './interiors';
import { Fronts } from './fronts';
import { Input } from './input';
import { type Mover, Movers } from './movers';
import { Planes } from './planes';
import { Ships } from './ships';
import { type Flying, type Sailing_, Travels } from './travel';
import { PlatformKit } from './platform';
import { makeRoom, type Room, type RoomInfo, shopName_ } from './exports';
import { read, type Store, write } from './saves';
import { Social } from './social';
import { Sound } from './sound';
import { Surface } from './surface';
import { type Block, Traffic } from './traffic';
import { $, closeDialog, dialog, dialogOpen, el, fade, Hud } from './ui';
import { nameOf } from './makes';
import { CARS, type CarKind, Fleet, paintOf } from './vehicles';
import { tr } from './words';
import { glowPicture, type Level, World } from './world';
import { type Cents, clamp, Clock, clockText, dateOf, DAY, dayOf, far, hourOf, longDate, luck, money, pick } from '../sim/core';
import { goodsFor, hoursText, isShop, openAt, shopName } from '../sim/goods';
import { type JobKind, JOBS, Life } from '../sim/life';
import { AMBER, GREEN, light, RED, walkTime } from '../sim/lights';
import type { Mode } from '../sim/money';
import { person } from '../sim/people';
import { type Itinerary, type Place, Planner, type Step, taxiFare } from '../sim/planner';
import { type Play, setup, type Spot } from '../sim/setup';
import { LINE_NAME, rush, type Service } from '../sim/transit';
import { bumped, byeLine, chat, clockLine, doing, type Friend, greet, suggest } from '../sim/talk';
import { weather } from '../sim/weather';

export type At =
  | { at: 'street' }
  | { at: 'room'; room: Room; info: RoomInfo; o: { x: number; y: number; z: number }; real: boolean; back: { x: number; y: number; z: number; h: number }; outer: Extract<At, { at: 'room' }> | null; station: number; paid: boolean }
  | { at: 'platform'; id: number; kit: PlatformKit }
  | { at: 'ride'; m: Mover; car: number; x: number; z: number; deck: number; seat: number; from: number; bell: boolean; start: number }
  | { at: 'drive'; kind: CarKind; mine: boolean; v: number; steer: number; lane: Lane | null; s: number; fast: number; lights: boolean; tilt: number; since: number; metres: number; colour: number }
  | { at: 'captain'; service: Service; group: Mover; s: number; v: number; next: number; doors: number; score: number[]; harsh: number; started: number; ran: number }
  | Flying | Sailing_;
export interface Guide { it: Itinerary | null; to: Place; step: number; path: Float32Array | null; text: string; sub: string; asked: boolean }
interface Prompt { text: string; go: () => void; d: number }
export interface Shot { at: number; place: string; url: string }

const angle = (a: number, b: number) => Math.atan2(Math.sin(a - b), Math.cos(a - b));

export class Game {
  readonly clock = new Clock();
  readonly life = new Life();
  readonly social = new Social(this.life);
  readonly city = CityData.from(new Packs('city_data', 'sgData'));
  readonly play: Play;
  readonly planner: Planner;
  readonly world: World;
  readonly surface: Surface;
  /** Buildings around the player that are open, with everything in them. */
  readonly rooms: Interiors;
  /** The building the player is in, if any. */
  within: ReturnType<Interiors['where']> = null;
  private settled = false;
  private climb = { push: 0, over: 0, told: false };
  readonly fronts: Fronts;
  readonly bodies = new Bodies('people');
  readonly crowd: Crowd;
  readonly animals: Animals;
  readonly festive = new Festive();
  readonly traffic: Traffic;
  readonly movers: Movers;
  readonly planes: Planes | null;
  readonly ships: Ships;
  readonly travels: Travels;
  readonly fleet: Fleet;
  readonly sound = new Sound();
  readonly input: Input;
  readonly hud: Hud;
  me = { x: 0, y: 0, z: 0, h: 0, v: 0, vy: 0, pose: 'idle' as Pose, old: 'idle' as Pose, blend: 0, phase: 0, oldPhase: 0, lean: 0, stamina: 1, held: 0 };
  cam = { yaw: 0, pitch: -0.12, dist: 3.4, first: false, x: 0, y: 0, z: 0 };
  spot: At = { at: 'street' };
  guide: Guide | null = null;
  photos: Shot[] = [];
  running = false;
  paused = true;
  /** Tests move time by hand. */
  manual = false;
  frames = 0;
  phoneOpen = false;
  onPhone: () => void = () => {};
  onMenu: () => void = () => {};
  onMap: () => void = () => {};
  parked: { kind: CarKind; x: number; y: number; z: number; h: number; mine: boolean; colour: number; until: number }[] = [];
  order: { stage: 'go' | 'bring'; from: Spot; to: Door; pay: Cents; start: number; limit: number } | null = null;
  taxi: { at: number; to: Place | null; cost: Cents; here: boolean } | null = null;
  lens: { zoom: number; selfie: boolean; night: boolean } | null = null;
  finder: () => DOMRect | null = () => null;
  more: { save(): unknown; load(x: unknown): void } | null = null;
  silent = false;
  /** The title screen: the city turns slowly behind the words. */
  attract = true;
  food: { at: number; name: string; food: number; mood: number } | null = null;
  railKm = 0;
  private prompt: Prompt | null = null;
  private choices: Prompt[] = [];
  private chosen = '';
  private last = 0;
  private slow = 0;
  private saveAt = 0;
  private day = 0;
  private talkTo: Walker | null = null;
  private readonly trail: Mesh;
  private readonly signalGroup: Mesh;
  private readonly umbrellas: Group = new Group();
  private readonly shade: Mesh;
  private thunderAt = 0;
  private announced = '';
  private shotWanted: ((url: string) => void) | null = null;
  private steps = 0;
  private freed = 0;
  store: Store;

  constructor(play: Tile, canvas: HTMLCanvasElement, public level: Level, store: Store) {
    this.store = store;
    this.play = setup(play, mapFile.lines('bus', 0.2), mapFile.header.buses as [string, number, number, number][]);
    this.planner = new Planner(this.play.transit, this.play.stations.map((s) => ({ name: s.name, x: s.x, z: s.z, doors: s.exits })), this.play.stops);
    this.world = new World(canvas, level);
    this.surface = new Surface(this.world.city);
    const [most, reach, view] = ({ Low: [2, 16, 26], Medium: [3, 24, 36], High: [4, 30, 48], Ultra: [6, 38, 70] } as const)[level.name];
    this.rooms = new Interiors(this.world.city, most, reach, view, {
      land: (x, z) => this.world.land(x, z),
      outside: (x, y, z) => this.surface.ground(x, y, z, 3.4),
    }, (x0, z0, x1, z1) => [...this.city.near('doors', { x: (x0 + x1) / 2, z: (z0 + z1) / 2 }, Math.hypot(x1 - x0, z1 - z0) / 2 + 2)].filter((d) => d.x > x0 && d.x < x1 && d.z > z0 && d.z < z1));
    this.surface.rooms = this.rooms;
    this.fronts = new Fronts(this.surface, this.city);
    this.crowd = new Crowd(this.city, this.bodies, level.people);
    this.traffic = new Traffic(this.city, level.cars);
    this.movers = new Movers(this.play.transit, this.bodies);
    this.movers.ground = this.traffic.ground = this.crowd.ground = (x, y, z) => this.surface.settle(x, y, z);
    this.crowd.land = (x, z) => this.world.land(x, z);
    const spot = new MeshBasicMaterial({ map: glowPicture(), transparent: true, blending: AdditiveBlending, depthWrite: false, fog: false, side: DoubleSide });
    const beam = new MeshBasicMaterial({ map: glowPicture('rgba(255,244,214,0.5)', 'rgba(255,240,200,0)'), transparent: true, blending: AdditiveBlending, depthWrite: false, fog: false, side: DoubleSide, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -10 });
    this.fleet = new Fleet(level.cars + 20, spot, beam);
    this.planes = this.play.airport && new Planes(this.play.airport, (x, z) => this.world.land(x, z), level.name !== 'Low');
    this.ships = new Ships(this.play.harbour, this.play.port, (x, z) => this.world.land(x, z));
    this.animals = new Animals((x, z) => this.world.far.cover(x, z), (x, y, z) => this.surface.floor(x, y, z, 0), (x, y, z) => !this.surface.roof(x, y, z));
    this.world.outside.add(this.rooms, this.movers.group, this.fleet, this.fronts.group, this.animals.group, this.festive.group, this.ships);
    if (this.planes) this.world.outside.add(this.planes);
    this.world.scene.add(this.bodies);
    this.input = new Input(canvas, $('touch'));
    this.hud = new Hud(this.life, this.input);
    this.trail = new Mesh(new BufferGeometry(), new MeshBasicMaterial({ color: 0x2f8fe0, transparent: true, opacity: 0.75, depthWrite: false, side: DoubleSide, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -12 }));
    this.trail.frustumCulled = false;
    this.trail.renderOrder = 6;
    this.signalGroup = new Mesh(new BufferGeometry(), new MeshBasicMaterial({ vertexColors: true, fog: false }));
    this.signalGroup.frustumCulled = false;
    this.shade = new Mesh(new BufferGeometry(), new MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 }));
    this.shade.frustumCulled = false;
    this.shade.renderOrder = 3;
    this.world.outside.add(this.trail, this.signalGroup, this.umbrellas);
    this.world.scene.add(this.shade);
    this.travels = new Travels(this);
    this.input.onPress = (a) => this.press(a);
    this.life.tell = (from, text) => this.message(from, text);
    this.sound.captions = (text) => this.hud.say(text);
    requestAnimationFrame(this.tick);
  }

  // ---- starting ----
  async begin(o: { name: string; look: Look; job: JobKind; easy?: boolean }): Promise<void> {
    this.clock.t = 7 * 3600 + 20 * 60;
    this.day = dayOf(this.clock.t);
    this.attract = false;
    this.life.name = o.name;
    this.life.look = o.look;
    this.life.easy = !!o.easy;
    const here = { x: -285, z: -7056 };
    await this.city.around(here, 700);
    let home: Door | null = null;
    let best = Infinity;
    for (const d of this.city.near('doors', here, 700)) {
      if (d.style > 1 || d.storeys < 10) continue;
      const g = Math.hypot(d.x - here.x, d.z - here.z) + (d.name === 'Blk 110 Bishan Street 12' || d.name === 'Blk 110 Bishan St 12' ? -1000 : 0);
      if (g < best) [best, home] = [g, d];
    }
    const h = home ?? { x: here.x, y: 10, z: here.z, name: 'Blk 110 Bishan St 12', storeys: 12, style: 0 };
    Object.assign(this.life.home, { name: h.name, x: h.x, y: h.y, z: h.z, floor: Math.max(3, Math.min(h.storeys - 2, 9)) });
    this.life.begin(o.job, o.name, this.clock.t);
    this.social.begin();
    this.goHome();
    this.message('mei', 'Good morning, new neighbour! I am Aunty Mei, two doors down. The coffee shop downstairs has nice kaya toast. Eat first, then unpack.');
    this.message('hafiz', 'Bro, welcome to Bishan! Take the train and explore. Your card already has some value.');
    this.guideTo(null);
    this.paused = false;
    this.running = true;
  }
  goHome(): void {
    const h = this.life.home;
    this.enter({ kind: 'home', id: 1, name: h.name, extra: { flat: h.kind === 'flat' } }, { x: h.x, y: h.y, z: h.z, h: 0 }, true);
  }

  // ---- rooms ----
  /** Step into a room. Home is placed at its real height in the real block, so the window looks over the city. */
  enter(info: RoomInfo, back: { x: number; y: number; z: number; h: number }, real = false, station = -1, outer: Extract<At, { at: 'room' }> | null = null): void {
    this.leaveNow();
    this.rooms.closeAll();
    this.settled = false;
    const room = makeRoom(info);
    // a helper starts the shift behind the counter of the stall or cafe where they work
    const counter = room.uses.find((u) => u.act === 'shop');
    if (counter && ['hawker', 'cafe'].includes(this.life.job.where) && this.closest([this.life.job.where], this.life.home, 9000, false)?.id === info.id) room.uses.push({ ...counter, x: counter.x - 1, label: 'Start work', act: 'work', arg: this.life.job.where, r: 1.3 });
    const at = info.extra?.at;
    const o = at ? { ...at } : real ? { x: back.x, y: back.y + this.life.home.floor * 2.8 + 0.4, z: back.z } : { x: Math.round(back.x), y: -500, z: Math.round(back.z) };
    room.group.position.set(o.x, o.y, o.z);
    this.world.inside.add(room.group);
    this.world.indoors = !real;
    this.spot = { at: 'room', room, info, o, real, back, outer, station, paid: false };
    Object.assign(this.me, { x: o.x + room.entry.x, y: o.y, z: o.z + room.entry.z, h: room.entry.turn, v: 0, vy: 0 });
    this.cam.yaw = room.entry.turn;
    this.cam.pitch = -0.1;
    this.world.deep = false;
  }
  leaveNow(): void {
    const s = this.spot;
    this.travels.gone();
    if (s.at === 'room') {
      s.room.group.removeFromParent();
      s.room.group.traverse((m) => (m as Mesh).geometry?.dispose?.());
    } else if (s.at === 'platform') {
      s.kit.group.removeFromParent();
      this.surface.extra = [];
    } else if (s.at === 'captain') s.group.vehicle.removeFromParent();
    this.world.indoors = false;
    this.spot = { at: 'street' };
  }
  leaveRoom(to?: { x: number; y: number; z: number; h?: number }): void {
    const s = this.spot;
    if (s.at !== 'room') return;
    if (s.outer && !to) {
      const o = s.outer;
      this.enter(o.info, o.back, o.real, o.station, o.outer);
      return;
    }
    const b = to ?? s.back;
    this.leaveNow();
    this.world.deep = false;
    Object.assign(this.me, { x: b.x, y: b.y + 0.4, z: b.z, v: 0, vy: 0, h: b.h ?? s.back.h });
    this.cam.yaw = this.me.h;
    this.crowd.walkers = [];
  }
  enterStation(i: number, exit: number, paid = false): void {
    const s = this.play.stations[i];
    const e = s.exits[exit] ?? { x: s.x, y: this.world.land(s.x, s.z), z: s.z, label: '' };
    const platforms: { id: number; label: string; colour: string }[] = [];
    for (const id of s.platforms) {
      const p = this.play.platforms[id];
      const to = new Set<string>();
      for (const [q, k] of this.play.transit.calls.train.get(i) ?? []) if (q.stops[k].plat === id && k < q.stops.length - 1) to.add(q.to.replace(' (loop)', ''));
      if (to.size) platforms.push({ id, label: `${LINE_NAME[p.line]}\nto ${[...to].join(' / ')}`, colour: { NSL: '#d42e12', EWL: '#00853e', NEL: '#8f1fa3', CCL: '#b86f00', DTL: '#0a58b8', TEL: '#8a5024' }[p.line] ?? '#4f5f5b' });
    }
    this.enter({ kind: 'station', id: i, name: `${s.name}  ${s.zh}`, extra: { exits: s.exits.map((x) => x.label.split(' ')[0]), platforms } }, { x: e.x, y: e.y, z: e.z, h: 0 }, false, i);
    const r = this.spot as Extract<At, { at: 'room' }>;
    r.paid = paid;
    if (paid) {
      this.me.z = r.o.z - 5;
      this.me.h = this.cam.yaw = Math.PI;
    }
  }
  toPlatform(id: number, near?: { x: number; z: number; h: number }): void {
    this.leaveNow();
    const kit = new PlatformKit(this.play.platforms[id], id, this.play);
    this.world.outside.add(kit.group);
    this.surface.extra = kit.walls;
    this.spot = { at: 'platform', id, kit };
    const s = near ?? kit.start;
    Object.assign(this.me, { x: s.x, y: kit.p.y, z: s.z, h: s.h, v: 0, vy: 0 });
    this.cam.yaw = s.h;
    this.world.deep = kit.p.under;
    this.freed = performance.now();
  }

  // ---- messages, saving, time ----
  message(from: string, text: string, quiet = false): void {
    this.life.notes.push({ at: this.clock.t, from, text, read: false });
    if (this.life.notes.length > 400) this.life.notes.splice(0, 100);
    if (quiet || !this.life.phone.on) return;
    if (!this.silent) this.sound.play('message');
    const f = this.social.friend(from);
    this.hud.toast(`${f ? f.name : from}: ${text}`, 5200);
    this.onPhone();
  }
  /** Jump forward in time, living through it. */
  async pass(seconds: number, load: number, text = '', work?: () => void): Promise<void> {
    await fade(() => {
      const w = weather(this.clock.t);
      let left = seconds;
      while (left > 0) {
        const dt = Math.min(900, left);
        this.clock.t += dt;
        left -= dt;
        this.life.step(dt, load, load ? 28 : 25, 0);
        this.newDay();
      }
      void w;
      work?.();
      this.crowd.walkers = [];
      this.traffic.cars = [];
    }, text);
  }
  private newDay(): void {
    while (this.day < dayOf(this.clock.t)) {
      this.day++;
      this.life.newDay(this.day * DAY + 60);
    }
  }
  data(): unknown {
    const s = this.spot;
    const place = s.at === 'room' ? { at: 'room', info: s.info, back: s.back, real: s.real, station: s.station, paid: s.paid, outer: s.outer ? { info: s.outer.info, back: s.outer.back, station: s.outer.station } : null }
      : s.at === 'flight' ? { at: 'flight', turn: s.q.id, way: s.way } : s.at === 'boat' ? { at: 'boat', route: s.sail.route.id, dir: s.sail.dir, dep: s.sail.dep, seat: s.seat }
      : s.at === 'platform' ? { at: 'platform', id: s.id } : s.at === 'ride' ? { at: 'ride', service: s.m.service.id, dep: s.m.trip.dep, n: s.m.trip.n, car: s.car, x: s.x, z: s.z, deck: s.deck, seat: s.seat, from: s.from, start: s.start, late: this.play.transit.late.get(s.m.key) ?? 0 }
        : s.at === 'drive' ? { at: 'drive', kind: s.kind, mine: s.mine, colour: s.colour } : { at: 'street' };
    const { x, y, z, h } = this.me;
    return { t: this.clock.t, me: { x, y, z, h }, cam: { yaw: this.cam.yaw, first: this.cam.first }, place, life: this.life.save(), social: this.social.save(), photos: this.photos, parked: this.parked.filter((p) => p.kind !== 'taxi'), railKm: this.railKm, phone: this.more?.save(), order: null };
  }
  save(slot: string): boolean {
    const ok = write(this.store, slot, `${this.life.name}  ·  ${longDate(this.clock.t)}, ${clockText(this.clock.t)}  ·  ${this.where()}`, this.data());
    if (!ok && this.photos.length) {
      this.photos = this.photos.slice(-4); // the browser gives only a few megabytes
      return write(this.store, slot, `${this.life.name}  ·  ${longDate(this.clock.t)}`, this.data());
    }
    return ok;
  }
  async load(slot: string): Promise<string | null> {
    const r = read(this.store, slot);
    if (!r) return 'There is no save here.';
    await this.restore(r.save.data);
    return r.repaired ? 'This save was damaged, so the one before it was loaded.' : null;
  }
  async restore(raw: unknown): Promise<void> {
    this.settled = false;
    const d = raw as { t: number; me: { x: number; y: number; z: number; h: number }; cam: { yaw: number; first: boolean }; place: Record<string, unknown>; life: ReturnType<Life['save']>; social: ReturnType<Social['save']>; photos: Shot[]; parked: Game['parked']; railKm: number; phone: unknown };
    this.leaveNow();
    this.more?.load(d.phone);
    this.order = this.taxi = this.food = null;
    this.attract = false;
    this.clock.t = d.t;
    this.day = dayOf(d.t);
    this.life.load(d.life);
    this.social.load(d.social);
    this.photos = d.photos ?? [];
    this.parked = d.parked ?? [];
    this.railKm = d.railKm ?? 0;
    this.crowd.walkers = [];
    this.traffic.cars = [];
    Object.assign(this.me, d.me, { v: 0, vy: 0 });
    Object.assign(this.cam, d.cam);
    const p = d.place as never as { at: string; info: RoomInfo; back: { x: number; y: number; z: number; h: number }; real: boolean; station: number; paid: boolean; outer: { info: RoomInfo; back: { x: number; y: number; z: number; h: number }; station: number } | null; id: number; service: number; dep: number; n: number; car: number; x: number; z: number; deck: number; seat: number; from: number; start: number; late: number; kind: CarKind; mine: boolean; colour: number; turn: string; way: 'out' | 'in'; route: number; dir: 0 | 1 };
    if (p.at === 'flight') this.travels.resume(p.turn, p.way);
    else if (p.at === 'boat') this.travels.resumeBoat(p.route, p.dir, p.dep, p.seat);
    else if (p.at === 'room') {
      if (p.outer) {
        this.enter(p.outer.info, p.outer.back, false, p.outer.station);
        const outer = this.spot as Extract<At, { at: 'room' }>;
        this.enter(p.info, p.back, p.real, p.station, outer);
      } else this.enter(p.info, p.back, p.real, p.station);
      (this.spot as Extract<At, { at: 'room' }>).paid = p.paid;
      Object.assign(this.me, d.me);
      this.travels.welcome();
    } else if (p.at === 'platform') {
      this.toPlatform(p.id);
      Object.assign(this.me, d.me);
    } else if (p.at === 'ride') {
      const service = this.play.services.find((s) => s.id === p.service)!;
      const key = this.play.transit.key(service, p.dep);
      if (p.late) this.play.transit.late.set(key, p.late);
      await this.city.around(d.me, 300);
      this.movers.step(0, d.t, d.me, this.city, [], key);
      const m = this.movers.list.get(key);
      if (m) this.spot = { at: 'ride', m, car: p.car, x: p.x, z: p.z, deck: p.deck, seat: p.seat, from: p.from, bell: true, start: p.start };
    } else if (p.at === 'drive') this.drive(p.kind, p.mine, p.colour);
    this.guideTo(null);
    this.running = true;
    this.paused = false;
  }

  // ---- where am I ----
  private town = { name: 'Bishan', x: 1e9, z: 0 };
  nearestStation(p: { x: number; z: number } = this.me): { i: number; d: number; name: string } {
    let best = { i: 0, d: Infinity, name: '' };
    this.play.stations.forEach((s, i) => {
      if (!s.open || !this.play.transit.calls.train.has(i)) return;
      for (const e of s.exits.length ? s.exits : [s]) {
        const d = Math.hypot(e.x - p.x, e.z - p.z);
        if (d < best.d) best = { i, d, name: s.name };
      }
    });
    return best;
  }
  where(): string {
    const s = this.spot;
    if (s.at === 'room') return s.info.kind === 'home' ? `Home, ${this.life.home.name}` : s.station >= 0 ? `${this.play.stations[s.station].name} station` : s.room.title;
    if (s.at === 'platform') return `${this.play.stations[s.kit.p.station].name}, ${LINE_NAME[s.kit.p.line]} platform`;
    if (s.at === 'flight' || s.at === 'boat') return this.travels.where();
    if (s.at === 'ride') {
      const n = this.stopName(s.m.service, s.m.at.at >= 0 ? s.m.at.at : s.m.at.next);
      return `${s.m.service.kind === 'bus' ? `Bus ${s.m.service.line}` : LINE_NAME[s.m.service.line]}  ·  ${s.m.at.at >= 0 ? 'at' : 'next'} ${n}`;
    }
    if (this.within && s.at === 'street') return this.rooms.title(this.within);
    if (Math.hypot(this.me.x - this.town.x, this.me.z - this.town.z) > 60) {
      const street = this.street();
      this.town = { name: `${street ? `${street}, ` : ''}${this.nearestStation().name}`, x: this.me.x, z: this.me.z };
    }
    return this.town.name;
  }
  street(p: { x: number; z: number } = this.me): string {
    const t = this.world.city.tiles.get(`${Math.floor((p.x + ORIGIN_E) / 500)}_${Math.floor((ORIGIN_N - p.z) / 500)}`);
    if (!t) return '';
    const [e, size, name] = [t.tile.get('edge'), t.tile.get('edgeSize'), t.tile.get('edgeName')];
    let [best, found] = [45, 0];
    for (let i = 0, k = 0; i < size.length; k += size[i++]) if (name[i]) for (let j = 0; j + 1 < size[i]; j++) {
      const [ax, az, bx, bz] = [t.x + e[(k + j) * 3] * 0.02, t.z - e[(k + j) * 3 + 1] * 0.02, t.x + e[(k + j + 1) * 3] * 0.02, t.z - e[(k + j + 1) * 3 + 1] * 0.02];
      const [dx, dz] = [bx - ax, bz - az];
      const u = clamp(((p.x - ax) * dx + (p.z - az) * dz) / (dx * dx + dz * dz || 1), 0, 1);
      const d = Math.hypot(p.x - ax - dx * u, p.z - az - dz * u);
      if (d < best) [best, found] = [d, name[i]];
    }
    return t.tile.text(found);
  }
  stopName(s: Service, k: number): string {
    const p = s.stops[clamp(k, 0, s.stops.length - 1)].place;
    return s.kind === 'bus' ? this.play.stops[p].name : this.play.stations[p].name;
  }
  /** Where the player stands on the map, also inside a room. */
  outdoors(): { x: number; y: number; z: number } {
    const s = this.spot;
    if (s.at === 'room') return s.outer ? s.outer.back : s.back;
    return this.me;
  }

  // ---- buttons ----
  private press(a: string): void {
    this.sound.start();
    if (!this.running) return;
    if (a === 'menu') {
      if (dialogOpen()) return closeDialog();
      if (this.phoneOpen) return this.togglePhone(false);
      return this.onMenu();
    }
    if (a === 'phone') return this.togglePhone();
    if (a === 'map') {
      this.togglePhone(true);
      return this.onMap();
    }
    if (this.paused || dialogOpen()) return;
    const s = this.spot;
    if (a === 'use') this.prompt?.go();
    else if (a === 'other' && this.choices.length > 1) {
      this.prompt = this.choices[(this.choices.indexOf(this.prompt!) + 1) % this.choices.length];
      this.chosen = this.prompt.text;
      this.hud.prompt(this.prompt.text, this.choices.length - 1);
    }
    else if (a === 'camera') this.cam.first = !this.cam.first;
    else if (a === 'enter') s.at === 'drive' ? this.stopDriving() : this.nearCar()?.go();
    else if (a === 'horn') {
      this.sound.play(s.at === 'ride' ? 'bell' : 'horn');
      if (s.at === 'ride') this.ring();
      else this.crowd.noise = 3;
    } else if (a === 'skip') this.skipRide();
    else if (a === 'sit') this.sit();
    else if (a === 'jump' && (s.at === 'street' || s.at === 'platform' || s.at === 'room') && this.me.vy === 0) this.me.vy = 3.2;
    else if (a === 'lights' && s.at === 'drive') s.lights = !s.lights;
    else if (a === 'photo') void this.photo();
    else if (a === 'wave') {
      const w = this.crowd.near(this.me, 3);
      if (w) this.talk(w);
    }
  }
  togglePhone(on = !this.phoneOpen): void {
    if (on && this.life.phone.battery <= 0) return this.hud.toast('Your phone is flat. It charges at home.');
    if (on && !this.life.phone.on) this.life.phone.on = true;
    this.phoneOpen = on;
    this.input.free = on;
    this.lens = null;
    if (on) document.exitPointerLock?.();
    this.onPhone();
  }
  private seated = false;
  private sit(): void {
    const s = this.spot;
    if (s.at === 'ride') {
      if (s.seat >= 0) {
        s.seat = -1;
        s.x = s.m.service.kind === 'bus' ? 0 : clamp(s.x, -0.6, 0.6);
        return;
      }
      const c = s.m.vehicle.coaches[s.car];
      let [best, k] = [1.6, -1];
      c.seats.forEach((q, i) => {
        const d = Math.hypot(q.x - s.x, q.z - s.z);
        if (Math.abs(q.y - c.decks[s.deck]) < 0.2 && d < best && !this.movers.taken(s.m, s.car, i, this.clock.t)) [best, k] = [d, i];
      });
      if (k < 0) return this.hud.toast('No free seat within reach.');
      s.seat = k;
      Object.assign(s, { x: c.seats[k].x, z: c.seats[k].z });
      return;
    }
    this.seated = !this.seated;
  }

  // ---- buying ----
  shop(kind: string, id: number, name: string, how?: string[]): void {
    const items = goodsFor(kind, id, this.clock.t);
    const list = el('div', { class: 'goods' });
    const paint = () => {
      list.replaceChildren(...items.map((i) => el('button', { class: 'good', onclick: () => {
        const paid = this.life.buy(i, `shop: ${name}`, this.clock.t, how);
        if (!paid) return (this.sound.play('deny'), this.hud.toast('Not enough money for that.'));
        this.sound.play('coin');
        this.hud.toast(`${i.name}, ${money(i.price)} paid by ${paid === 'cash' ? 'cash' : paid === 'credit' ? 'credit card' : 'phone'}.${i.keep ? '' : i.food || i.drink ? ' You eat and drink on the spot.' : ''}`);
        paint();
      } }, el('span', {}, i.name), el('b', {}, money(i.price)))), el('p', { class: 'fine' }, `${tr('Bank')} ${money(this.life.ledger.balance('bank'))}  ·  ${tr('Cash')} ${money(this.life.ledger.balance('cash'))}`));
    };
    paint();
    dialog(name, list, [], { wide: true, cancel: 'Leave the counter' });
  }

  private act(act: string, arg = ''): void {
    const s = this.spot;
    if (s.at !== 'room') return;
    const L = this.life;
    const t = this.clock.t;
    const pay = (c: Cents, memo: string, cat: string, go: () => void) => {
      if (!L.pay(c, 'shop', memo, cat, t)) return (this.sound.play('deny'), this.hud.toast('Not enough money for that.'));
      this.sound.play('coin');
      go();
    };
    switch (act) {
      default: return this.travels.act(act, arg);
      case 'leave': return void fade(() => (s.info.kind === 'home' ? this.leaveHome() : this.leaveRoom()));
      case 'lift': {
        const mine = s.info.name === L.home.name;
        return dialog('Lift', mine ? 'Your floor is lit.' : 'Residents only above the ground floor.', mine ? [{ text: `Floor ${L.home.floor}: home`, go: () => void fade(() => this.goHome()) }] : []) && undefined;
      }
      case 'shop': return this.shop(arg, s.info.id, s.info.name);
      case 'inner': {
        const [kind, id, name] = arg.split('|');
        return void fade(() => this.enter({ kind, id: +id, name }, s.back, false, -1, s));
      }
      case 'sleep': return this.sleep();
      case 'shower': return void this.pass(15 * 60, 1, 'A long, cool shower', () => { L.need.clean = 100; L.need.mood = clamp(L.need.mood + 3, 0, 100); });
      case 'cook': return void this.pass(35 * 60, 1.2, 'Cooking', () => this.hud.toast(L.cook()));
      case 'computer': return void dialog('Computer', 'Shop online, study, or look for a new job.', [{ text: 'Study for an hour', hint: 'Better mood, a little tired', go: () => void this.pass(3600, 1, 'Studying', () => (L.need.mood = clamp(L.need.mood + 2, 0, 100))) }, { text: 'Watch videos for an hour', go: () => void this.pass(3600, 1, 'One more video…', () => (L.need.mood = clamp(L.need.mood + 6, 0, 100))) }, ...(L.job.id === 'office' && L.shift(t) ? [{ text: 'Work from home', go: () => this.work('office') }] : [])]);
      case 'wardrobe': return this.wardrobe();
      case 'topup': case 'atm': return act === 'atm' ? this.atm() : this.topUp();
      case 'toilet': return void this.pass(180, 1, '', () => (L.need.clean = clamp(L.need.clean + 6, 0, 100)));
      case 'tray': L.need.mood = clamp(L.need.mood + 1, 0, 100); return this.hud.toast(pick(['The cleaner smiles. "Thank you, ah!"', 'Tray returned. Good citizen.'], Math.random()));
      case 'film': return pay(1350, 'Cinema ticket', 'Fun', () => void this.pass(2 * 3600, 1, pick(['The Last Durian', 'Platform Nine-ish', 'Otters!'], Math.random()), () => { L.need.mood = clamp(L.need.mood + 18, 0, 100); }));
      case 'gym': return pay(arg ? 600 : 800, arg ? 'Badminton court' : 'Gym visit', 'Health', () => void this.pass(3600, 4, 'One hour later', () => { L.need.health = clamp(L.need.health + 6, 0, 100); L.need.mood = clamp(L.need.mood + 9, 0, 100); }));
      case 'doctor': return pay(3800, 'Doctor and medicine', 'Health', () => void this.pass(40 * 60, 1, 'Waiting for your number', () => { L.need.health = clamp(L.need.health + 35, 0, 100); this.hud.toast('The doctor gives you medicine and tells you to drink more water.'); }));
      case 'read': return arg === 'museum' ? pay(500, 'Museum ticket', 'Fun', () => void this.pass(3600, 1, 'Room after room of old Singapore', () => (L.need.mood = clamp(L.need.mood + 11, 0, 100)))) : void this.pass(3600, 1, 'A good book', () => (L.need.mood = clamp(L.need.mood + 8, 0, 100)));
      case 'salon': return pay(1800, 'Haircut', 'Personal', () => void this.pass(30 * 60, 1, 'Snip, snip', () => { L.need.clean = clamp(L.need.clean + 15, 0, 100); L.need.mood = clamp(L.need.mood + 6, 0, 100); }));
      case 'quiet': return void this.pass(20 * 60, 1, '', () => (L.need.mood = clamp(L.need.mood + 7, 0, 100)));
      case 'coffee': L.need.energy = clamp(L.need.energy + 7, 0, 100); return this.hud.toast('Office coffee. Hot, at least.');
      case 'desk': return void dialog(s.room.title, arg === 'police' ? 'An officer looks up. "Everything all right? If you are lost, use the map, or ask me the way."' : '"Good day! Can I help you?"', arg === 'police' && L.points ? [{ text: `Ask about your demerit points (${L.points})`, go: () => this.hud.toast(L.points >= 24 ? 'Your licence is suspended until your points run out.' : 'Points are cleared after a year of safe driving.') }] : []);
      case 'work': return this.work(arg);
      case 'exit': {
        const st = this.play.stations[s.station];
        const e = st.exits[+arg] ?? { ...s.back };
        if (s.paid) return this.hud.toast('Tap out first.');
        return void fade(() => this.leaveRoom({ x: e.x, y: e.y, z: e.z + 4.6, h: Math.PI }));
      }
      case 'tapin': {
        if (s.paid) return;
        const no = L.travel.tapIn('train', 'MRT', this.play.stations[s.station].name, t);
        if (no) return (this.sound.play('deny'), this.hud.toast(no));
        this.sound.play('tap');
        this.railKm = 0;
        s.paid = true;
        this.me.z = s.o.z - 0.6;
        return this.hud.toast(L.travel.pass ? 'Travel pass accepted.' : `Card value ${money(L.ledger.balance('card'))}.`);
      }
      case 'tapout': {
        if (!s.paid) return;
        const f = L.travel.tapOut(this.railKm, this.play.stations[s.station].name, t);
        if (f === null) return (this.sound.play('deny'), this.topUp('Not enough value to leave. Top up here.'));
        this.sound.play('tap');
        s.paid = false;
        this.me.z = s.o.z + 3.6;
        return this.hud.toast(`Fare ${money(f)}. Card value ${money(L.ledger.balance('card'))}.`);
      }
      case 'platform': {
        if (!s.paid) return this.hud.toast('Tap in first.');
        return void fade(() => this.toPlatform(+arg));
      }
      case 'staff': return void dialog('Passenger service', `"Hello! First train is about 5:30, last train about midnight. ${this.play.transit.arrivals('train', s.station, t, 1).length ? 'Trains are running normally.' : 'No more trains for now. Take a taxi, or wait for the first train.'}"`, [{ text: 'Top up my card', go: () => this.topUp() }, ...(s.paid ? [] : [{ text: L.travel.pass ? 'You have a monthly pass' : 'Buy a monthly travel pass ($122)', off: L.travel.pass, go: () => L.pay(12200, 'transport', 'Monthly travel pass', 'Transport', t) ? ((L.travel.pass = true), this.hud.toast('Unlimited basic buses and trains for a month.')) : this.hud.toast('Not enough money for that.') }])]);
    }
  }
  private leaveHome(): void {
    const h = this.life.home;
    this.leaveRoom({ x: h.x, y: h.y, z: h.z, h: Math.PI });
    void this.city.around(h, 200).then(() => {
      // step out on the side where the path is
      const n = this.city.nearestLink({ x: h.x, z: h.z, y: h.y }, 60, (l) => l.kind !== 5);
      if (n && this.spot.at === 'street') {
        const q = { x: 0, y: 0, z: 0 };
        n.link.track.place(n.d, q);
        Object.assign(this.me, { x: q.x, y: q.y + 0.3, z: q.z, h: Math.atan2(q.x - h.x, -(q.z - h.z)) });
        this.cam.yaw = this.me.h;
      }
    });
  }
  topUp(text = 'Move money from your bank to your transport card.'): void {
    dialog('Top up', text, [1000, 2000, 5000].map((c) => ({ text: money(c), off: !this.life.ledger.can('bank', c), go: () => {
      this.life.ledger.post({ at: this.clock.t, from: 'bank', to: 'card', amount: c, memo: 'Card top-up', category: 'Transport' });
      this.sound.play('coin');
      this.hud.toast(`Card value ${money(this.life.ledger.balance('card'))}.`);
    } })));
  }
  private atm(): void {
    dialog('Cash machine', `${tr('Balance')} ${money(this.life.ledger.balance('bank'))}`, [2000, 5000, 10000].map((c) => ({ text: `Take out ${money(c)}`, off: !this.life.ledger.can('bank', c), go: () => {
      this.life.ledger.post({ at: this.clock.t, from: 'bank', to: 'cash', amount: c, memo: 'Cash withdrawal', category: 'Cash' });
      this.sound.play('coin');
    } })));
  }
  private wardrobe(): void {
    const mine = this.bodies.folk[this.life.look.who];
    const same = this.bodies.who((f) => f.sex === mine.sex && f.age !== 'child' && !/cook|staff/.test(f.dress));
    dialog('Change clothes', null, [{ text: 'Another outfit', go: () => { this.life.look.who = same[(same.indexOf(this.life.look.who) + 1) % same.length]; this.wardrobe(); } }, { text: 'Another colour', go: () => { this.life.look.tint = (this.life.look.tint + 0.13) % 1; this.wardrobe(); } }], { cancel: 'Done' });
    this.cam.first = false;
  }
  private sleep(): void {
    const h = hourOf(this.clock.t);
    const until = (to: number) => ((to - h + 24) % 24 || 24) * 3600;
    const go = (s: number, text: string) => void this.pass(s, 0, text, () => { this.life.phone.battery = 100; this.save('auto'); this.hud.toast('Game saved.'); });
    dialog('Sleep', 'Your phone charges while you sleep, and the game is saved.', [...(h > 19 || h < 5 ? [6, 7, 8].map((k) => ({ text: `Until ${k}:00 am`, go: () => go(until(k), 'Good night') })) : [{ text: 'Nap for an hour', go: () => go(3600, 'A short nap') }, { text: 'Until 7:00 am', go: () => go(until(7), 'Good night') }])]);
  }

  // ---- work ----
  onWork: (kind: string, done: (quality: number) => void) => void = (_, done) => done(0.8);
  work(kind: string): void {
    const L = this.life;
    const t = this.clock.t;
    const s = L.shift(t);
    const h = hourOf(t);
    if (!s) return this.hud.toast('No shift today. Enjoy your day off!');
    if (h < s.from - 0.75) return this.hud.toast(`Your shift starts at ${clockText(s.from * 3600)}.`);
    const done = L.worked[String(Math.floor(t / DAY))]?.hours ?? 0;
    if (h > s.to - 0.4 || done > 0) return this.hud.toast('Your shift for today is over.');
    const lateBy = Math.max(0, h - s.from);
    this.onWork(kind, (quality) => {
      const hours = s.to - Math.max(h, s.from);
      const k = clamp(quality - (lateBy > 0.15 ? 0.12 + lateBy * 0.05 : 0), 0, 1);
      void this.pass((s.to - h) * 3600, 1.4, `Working until ${clockText(s.to * 3600)}`, () => {
        const pay = L.work(t, hours, k);
        L.need.mood = clamp(L.need.mood - 4 + quality * 8, 0, 100);
        this.social.like('darren', L.job.id === 'office' ? (k > 0.75 ? 2 : -1) : 0);
        this.sound.play('good');
        this.hud.toast(`${hours.toFixed(1)} hours, quality ${Math.round(k * 100)}%. ${money(pay)} earned, paid on the last day of the month.${lateBy > 0.15 ? ' You were late.' : ''}`, 6500);
      });
    });
  }

  // ---- people ----
  talk(w: Walker): void {
    const p = w.who;
    const L = this.life;
    const t = this.clock.t;
    const key = p.seed;
    const known = L.seen.filter((s) => s === key).length;
    L.seen.push(key);
    if (L.seen.length > 300) L.seen.shift();
    w.talk = true;
    this.talkTo = w;
    this.me.h = this.cam.yaw = Math.atan2(w.x - this.me.x, -(w.z - this.me.z));
    const end = (text?: string) => {
      if (text) this.hud.say(`${p.first}: ${text}`);
      w.talk = false;
      w.stop = 0;
      this.talkTo = null;
    };
    const say = (text: string) => {
      const box = dialog(`${p.first}, ${p.age}`, `“${text}”`, [
        { text: 'What are you up to?', go: () => say(doing(p, t)) }, { text: 'Chat for a bit', go: () => { L.need.mood = clamp(L.need.mood + 1.5, 0, 100); say(chat(p, t)); } }, { text: 'What time is it?', go: () => say(clockLine(p, t)) },
        { text: 'How do I get to…', go: () => this.askWay(p.first, say) }, { text: 'Any good food near here?', go: () => { const f = this.closest(['hawker', 'food', 'cafe'], this.me, 900); say(suggest(p, t, f ? shopName(f.kind, f.id, f.name) : null)); } },
      ], { cancel: 'Say goodbye', closed: () => this.talkTo === w && end(byeLine(p, t)) });
      box.classList.add('talk');
    };
    say(greet(p, t, known));
  }
  /** Ask someone the way. The answer comes from the walking network, so it is always right. */
  private askWay(who: string, say: (text: string) => void): void {
    const me = this.outdoors();
    const st = this.nearestStation(me);
    const goals: (Place & { y?: number })[] = [];
    const e = this.play.stations[st.i].exits.reduce((a, b) => (Math.hypot(a.x - me.x, a.z - me.z) < Math.hypot(b.x - me.x, b.z - me.z) ? a : b), this.play.stations[st.i].exits[0]);
    if (e) goals.push({ name: `${st.name} MRT`, x: e.x, z: e.z });
    for (const [kinds, name] of [[['hawker'], 'a hawker centre'], [['supermarket'], 'a supermarket'], [['toilets', 'mall'], 'a toilet'], [['park'], 'a park']] as const) {
      const f = this.closest([...kinds], me, 1800);
      if (f) goals.push({ name: f.name || name, x: f.x, z: f.z });
    }
    if (this.guide) goals.unshift(this.guide.to);
    dialog('How do I get to…', null, goals.slice(0, 5).map((g) => ({ text: g.name, go: () => void this.city.route(me, g).then((r) => say(r ? `${this.directions(r.p, g.name)}` : `${g.name}? That one I'm not sure, sorry. Check the map app.`)) })), { cancel: 'Never mind', closed: () => { if (!dialogOpen()) this.talkTo && (this.talkTo.talk = false); } });
    void who;
  }
  directions(p: Float32Array, name: string): string {
    const parts: string[] = [];
    let dir = 0;
    let run = 0;
    let total = 0;
    for (let i = 3; i < p.length; i += 3) {
      const [dx, dz] = [p[i] - p[i - 3], p[i + 2] - p[i - 1]];
      const d = Math.hypot(dx, dz);
      if (d < 0.5) continue;
      const h = Math.atan2(dx, -dz);
      total += d;
      if (!parts.length && run === 0) dir = h;
      const turn = angle(h, dir);
      if (Math.abs(turn) > 0.7 && d > 6) {
        if (run > 12) parts.push(`${parts.length ? 'go' : `go ${['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'][Math.round((((dir / Math.PI) * 4) % 8) + 8) % 8]}`} ${far(run)}, then turn ${turn > 0 ? 'right' : 'left'}`);
        run = 0;
        dir = h;
      }
      run += d;
    }
    const tail = `${parts.length ? 'after that ' : 'go straight '}about ${far(run)}, and you're there`;
    const list = parts.length > 3 ? [...parts.slice(0, 3), 'then keep following the path'] : parts;
    return `${name}? ${[...list, tail].join('; ')}. About ${Math.max(1, Math.round(total / 80))} minutes on foot.`.replace(/\? (\w)/, (_, c: string) => `? ${c.toUpperCase()}`);
  }
  closest(kinds: string[], p: { x: number; z: number }, reach: number, open = true): Spot | null {
    let [best, d]: [Spot | null, number] = [null, reach];
    for (const s of this.play.places) {
      const g = Math.hypot(s.x - p.x, s.z - p.z);
      if (g < d && kinds.includes(s.kind) && (!open || openAt(s.kind, s.id, this.clock.t))) [best, d] = [s, g];
    }
    return best;
  }
  /** Meet a friend who is waiting here. */
  private meet(f: Friend): void {
    const m = this.social.due(this.clock.t);
    if (!m) return;
    m.state = 'met';
    this.social.like(f.id, 8);
    void this.pass(80 * 60, 1.3, `An hour with ${f.name}`, () => {
      this.life.need.mood = clamp(this.life.need.mood + 20, 0, 100);
      if (m.place === 'hawker' || m.place === 'food' || m.place === 'home') this.life.need.food = clamp(this.life.need.food + 40, 0, 100);
      this.message(f.id, pick(['That was fun! Again soon?', 'Thanks for coming. It made my week.', 'Next time, my treat.'], luck(m.at)), true);
      this.hud.toast(`You had a good time with ${f.name}.`);
    });
  }

  // ---- public transport ----
  private board(d: { m: Mover; car: number; door: number }): void {
    const s = d.m.service;
    const c = d.m.vehicle.coaches[d.car].doors[d.door];
    if (s.kind === 'bus') {
      const L = this.life;
      const mode: Mode = s.express ? 'express' : s.feeder ? 'feeder' : 'trunk';
      const no = L.travel.open ? null : L.travel.tapIn(mode, s.line, this.stopName(s, d.m.at.at), this.clock.t);
      if (no) return (this.sound.play('deny'), this.hud.toast(no));
      this.sound.play('tap');
      this.hud.toast(`Bus ${s.line} to ${s.to}. Card value ${money(L.ledger.balance('card'))}. Press the bell before your stop.`);
      this.hud.say(this.movers.tell(s, d.m.trip.dep));
    }
    const from = d.m.at.at;
    this.leaveNow();
    this.spot = { at: 'ride', m: d.m, car: d.car, x: Math.sign(c.x) * (Math.abs(c.x) - 0.55), z: c.z, deck: 0, seat: -1, from, bell: false, start: this.clock.t };
    this.me.v = 0;
    this.announced = '';
  }
  private alight(): void {
    const s = this.spot;
    if (s.at !== 'ride' || s.m.at.at < 0) return;
    const { m } = s;
    const v = m.service;
    const k = m.at.at;
    const km = Math.abs(v.stops[k].m - v.stops[s.from].m) / 1000;
    const c = m.vehicle.coaches[s.car];
    const door = c.doors.filter((d) => Math.sign(d.x) === m.side).reduce((a, b) => (Math.abs(a.z - s.z) < Math.abs(b.z - s.z) ? a : b));
    const w = this.movers.world(m, s.car, door.x + m.side * 1.15, 0, door.z);
    const h = m.cars[s.car].h + (m.side > 0 ? Math.PI / 2 : -Math.PI / 2);
    if (v.kind === 'train') {
      this.railKm += km;
      this.toPlatform(v.stops[k].plat, { x: w.x, z: w.z, h });
      return;
    }
    const L = this.life;
    const f = L.travel.tapOut(km, this.stopName(v, k), this.clock.t);
    if (f === null) {
      // the driver lets you off; what is left on the card is taken
      const rest = L.ledger.balance('card');
      L.ledger.post({ at: this.clock.t, from: 'card', to: 'transport', amount: rest, memo: `Bus ${v.line}`, category: 'Transport' });
      L.travel.open = null;
      this.hud.toast(`Your card had only ${money(rest)}. Please top up.`);
    } else {
      this.sound.play('tap');
      this.hud.toast(`Fare ${money(f)}. Card value ${money(L.ledger.balance('card'))}.`);
    }
    this.leaveNow();
    Object.assign(this.me, { x: w.x, y: w.y + 0.3, z: w.z, h, v: 0, vy: 0 });
    this.cam.yaw = h;
  }
  private ring(): void {
    const s = this.spot;
    if (s.at !== 'ride' || s.m.service.kind !== 'bus' || s.bell) return;
    s.bell = true;
    this.sound.play('bell');
    this.hud.say('Bus stopping.');
  }
  /** Jump to shortly before a chosen stop. */
  skipRide(): void {
    const s = this.spot;
    if (s.at === 'flight' || s.at === 'boat') return this.travels.skip();
    if (s.at !== 'ride') return;
    const v = s.m.service;
    const k0 = s.m.at.at >= 0 ? s.m.at.at + 1 : s.m.at.next;
    const want = this.guide?.it?.steps[this.guide.step];
    const list = v.stops.map((_, k) => k).filter((k) => k >= k0);
    const go = (k: number) => {
      const lead = v.kind === 'train' ? 14 : 30;
      const to = this.play.transit.eta(s.m.trip, k) - lead;
      if (to <= this.clock.t) return;
      s.bell = true;
      void this.pass(to - this.clock.t, 1, `${this.stopName(v, k)}`);
    };
    if (want?.service === v && want.b! >= k0) return go(want.b!);
    dialog('Skip to your stop', null, list.slice(0, 40).map((k) => ({ text: this.stopName(v, k), hint: clockText(this.play.transit.eta(s.m.trip, k)), go: () => go(k) })), { wide: true });
  }
  private rideStep(dt: number): void {
    const s = this.spot as Extract<At, { at: 'ride' }>;
    const { m } = s;
    const v = m.service;
    const live = this.movers.list.get(m.key);
    if (!live) {
      // the journey is over
      const end = v.stops.length - 1;
      if (v.kind === 'train') {
        this.railKm += Math.abs(v.stops[end].m - v.stops[s.from].m) / 1000;
        this.toPlatform(v.stops[end].plat);
      } else {
        const p = this.play.stops[v.stops[end].place];
        this.life.travel.tapOut(Math.abs(v.stops[end].m - v.stops[s.from].m) / 1000, p.name, this.clock.t);
        this.life.travel.open = null;
        this.leaveNow();
        Object.assign(this.me, { x: p.x, y: p.y + 0.5, z: p.z, v: 0 });
      }
      return this.hud.toast('This is the last stop. Everyone gets off here.');
    }
    const c = m.vehicle.coaches[s.car];
    const bus = v.kind === 'bus';
    if (s.seat < 0) {
      const world = this.wish(1.35);
      const l = m.cars[s.car];
      const [sn, cs] = [Math.sin(l.h), Math.cos(l.h)];
      // braking and turning sways people who stand
      const sway = luck(Math.floor(this.clock.t * 1.3)) - 0.5;
      const lx = world.x * cs + world.z * sn + sway * 0.03 * Math.min(1, m.v / 8);
      const lz = -(world.x * sn - world.z * cs);
      s.x += lx * dt;
      s.z += lz * dt;
      const byDoor = c.doors.some((d) => Math.abs(d.z - s.z) < d.w / 2 + 0.1 && d.y === 0);
      const wide = bus ? (byDoor && s.deck === 0 ? c.half - 0.35 : 0.3) : byDoor ? c.half - 0.35 : c.half - 0.95;
      s.x = clamp(s.x, bus ? -wide : -wide, bus ? 0.3 : wide);
      const h = c.long / 2;
      if (!bus && s.z < -h + 0.1 && s.car > 0) (s.car--, (s.z = h - 0.15));
      else if (!bus && s.z > h - 0.1 && s.car < m.cars.length - 1) (s.car++, (s.z = -h + 0.15));
      s.z = clamp(s.z, -h + (bus && s.deck === 0 ? 1.7 : !bus && s.car > 0 ? 0 : 0.45), h - (!bus && s.car < m.cars.length - 1 ? 0 : bus && s.deck ? 2.6 : 0.6));
      this.me.v = Math.hypot(lx, lz);
      if (this.me.v > 0.2) this.me.h += clamp(angle(Math.atan2(world.x, -world.z), this.me.h), -8 * dt, 8 * dt);
      this.pose(this.me.v > 0.2 ? 'walk' : this.phoneOpen ? 'phone' : 'idle');
    } else {
      this.me.v = 0;
      this.pose('sit');
    }
    const w = this.movers.world(m, s.car, s.x, s.seat >= 0 ? c.seats[s.seat].y : c.decks[s.deck], s.z);
    if (s.seat >= 0) this.me.h = w.h + c.seats[s.seat].turn;
    else this.me.h += angle(w.h, s.m.cars[s.car].h);
    Object.assign(this.me, { x: w.x, y: w.y, z: w.z });
    if (bus) this.world.deep = false;
    else this.world.deep = w.y < this.world.land(w.x, w.z) - 3.5;
    // the view turns with the vehicle
    const turned = angle(m.cars[s.car].h, this.lastTurn ?? m.cars[s.car].h);
    this.cam.yaw += turned;
    if (s.seat < 0) this.me.h += turned;
    this.lastTurn = m.cars[s.car].h;
    this.announce(s);
  }
  private lastTurn: number | null = null;
  private announce(s: Extract<At, { at: 'ride' }>): void {
    const { m } = s;
    const v = m.service;
    const w = m.at;
    const last = v.stops.length - 1;
    if (w.at < 0 && w.next > 0) {
      const key = `${m.key}:${w.next}`;
      const left = v.stops[w.next].m - w.m;
      if (this.announced !== key && (v.kind === 'train' ? left < Math.max(700, (v.stops[w.next].m - v.stops[w.next - 1].m) * 0.8) : left < 260)) {
        this.announced = key;
        const p = v.stops[w.next].place;
        if (v.kind === 'train') {
          const st = this.play.stations[p];
          const lines = [...new Set((this.play.transit.calls.train.get(p) ?? []).map(([q]) => q.line).filter((l) => l !== v.line))];
          const change = lines.length ? ` Change here for the ${lines.map((l) => LINE_NAME[l]).join(' and the ')}.` : '';
          const end = w.next === last ? ' The train ends here.' : '';
          this.sound.play('doors');
          this.sound.say([['en-SG', `Next stop, ${st.name}.${change}${end}`], ['zh-CN', `下一站，${st.zh}。`], ['ms-MY', `Stesen berikutnya, ${st.ms}.`], ['ta-IN', `அடுத்த நிலையம், ${st.ta}.`]], `Next stop: ${st.name}  ${st.zh}  ${st.ta}.${change}${end}  Doors open on the ${v.stops[w.next].right ? 'right' : 'left'}.`);
        } else this.hud.say(`Next: ${this.play.stops[p].name}`);
      }
    }
    if (w.at >= 0 && w.at !== this.doorAt) {
      this.doorAt = w.at;
      if (v.kind === 'train') this.sound.play('doors');
    }
    if (w.at < 0) this.doorAt = -1;
  }
  private doorAt = -1;

  // ---- driving ----
  drive(kind: CarKind, mine: boolean, colour: number): void {
    this.leaveNow();
    this.spot = { at: 'drive', kind, mine, v: 0, steer: 0, lane: null, s: 0, fast: 0, lights: false, tilt: 0, since: this.clock.t, metres: 0, colour };
    this.sound.play('engine');
    this.cam.dist = 7;
  }
  private nearCar(): Prompt | null {
    for (const p of this.parked) {
      const d = Math.hypot(p.x - this.me.x, p.z - this.me.z);
      if (d > 3.2 || Math.abs(p.y - this.me.y) > 2) continue;
      if (p.kind === 'taxi') return { d: d - 1, text: `Get in: ${this.taxi?.to?.name ?? 'your ride'}`, go: () => {
        const ride = this.taxi;
        this.parked.splice(this.parked.indexOf(p), 1);
        this.taxi = null;
        if (ride?.to) void this.takeTaxi(ride.to, ride.cost);
      } };
      return { d: d - 0.5, text: `${tr('Get in')}: ${p.kind === 'bike' ? 'electric bike' : `${p.mine ? 'your car' : 'shared car'} (${nameOf(p.kind, p.colour < 1 ? p.colour : (p.colour * 0.137) % 1)})`}`, go: () => {
        if (p.kind !== 'bike' && !this.life.licence) return this.hud.toast('You need a driving licence. Take lessons in the Jobs app.');
        if (this.life.points >= 24) return this.hud.toast('Your licence is suspended. Try the bus!');
        this.parked.splice(this.parked.indexOf(p), 1);
        Object.assign(this.me, { x: p.x, y: p.y, z: p.z, h: p.h });
        this.cam.yaw = p.h;
        this.drive(p.kind, p.mine, p.colour);
      } };
    }
    return null;
  }
  stopDriving(): void {
    const s = this.spot;
    if (s.at !== 'drive') return;
    if (Math.abs(s.v) > 1.5) return this.hud.toast('Stop first.');
    const me = this.me;
    this.parked.push({ kind: s.kind, x: me.x, y: me.y, z: me.z, h: me.h, mine: s.mine, colour: s.colour, until: this.clock.t + (s.mine ? 1e9 : 2 * 3600) });
    if (!s.mine) {
      const cost = Math.max(100, Math.round(((this.clock.t - s.since) / 60) * (s.kind === 'bike' ? 12 : 38) / 10) * 10);
      this.life.pay(cost, 'car share', s.kind === 'bike' ? 'Shared bike' : 'Shared car', 'Transport', this.clock.t);
      this.hud.toast(`${money(cost)} for ${far(s.metres)}.`);
    } else if (this.life.car) Object.assign(this.life.car, { x: me.x, y: me.y, z: me.z, h: me.h });
    this.spot = { at: 'street' };
    const side = this.surface.push(me.x + Math.cos(me.h) * -1.7, me.y, me.z - Math.sin(me.h) * 1.7, 0.35);
    Object.assign(me, { x: side.x, z: side.z, v: 0 });
    this.cam.dist = 3.4;
  }
  fine(amount: Cents, points: number, why: string): void {
    this.life.points += points;
    this.life.pay(amount, 'traffic fines', why, 'Fines', this.clock.t, ['bank', 'savings', 'credit']);
    this.sound.play('bad');
    this.message('Traffic Police', `${why}: ${money(amount)} fine${points ? ` and ${points} demerit points. You have ${this.life.points} of 24` : ''}.`);
  }
  private driveStep(dt: number): void {
    const s = this.spot as Extract<At, { at: 'drive' }>;
    const me = this.me;
    const bike = s.kind === 'bike';
    const inp = this.input;
    const top = bike ? 7 : 38;
    const wet = 1 - weather(this.clock.t).wet * 0.3;
    const gas = inp.move.y;
    const fuel = !s.mine || (this.life.car?.fuel ?? 0) > 0;
    let a = gas > 0 ? (fuel ? gas * (bike ? 1.8 : 3.4) * (1 - Math.abs(s.v) / top) : 0) : gas < 0 ? (s.v > 0.3 ? gas * 8 * wet : gas * 2) : 0;
    a -= s.v * 0.05 + Math.sign(s.v) * (Math.abs(s.v) > 0.1 ? 0.35 : 0);
    if (inp.on('jump')) a -= Math.sign(s.v) * 9 * wet;
    const before = s.v;
    s.v = clamp(s.v + a * dt, -4, top);
    if (Math.sign(before) !== Math.sign(s.v) && gas === 0) s.v = 0;
    const want = inp.move.x * (0.55 / (1 + Math.abs(s.v) * 0.09));
    s.steer += clamp(want - s.steer, -2.4 * dt, 2.4 * dt);
    const base = bike ? 1.15 : 2.65;
    const grip = 6.5 * wet;
    const turn = clamp((s.v / base) * Math.tan(s.steer), -grip / Math.max(2, Math.abs(s.v)), grip / Math.max(2, Math.abs(s.v)));
    me.h += turn * dt;
    this.cam.yaw += turn * dt * 0.9;
    let [x, z] = [me.x + Math.sin(me.h) * s.v * dt, me.z - Math.cos(me.h) * s.v * dt];
    const long = CARS[s.kind].long / 2;
    let bang = 0;
    if (!this.surface.ready(x, z)) {
      s.v *= 1 - Math.min(1, dt * 4); // the road ahead is still loading
      return;
    }
    for (const e of [1, -1]) {
      const [px, pz] = [x + Math.sin(me.h) * long * 0.6 * e, z - Math.cos(me.h) * long * 0.6 * e];
      const w = this.surface.push(px, me.y, pz, bike ? 0.4 : 0.95, 1.2);
      if (w.hit) {
        bang = Math.max(bang, Math.abs(s.v));
        [x, z] = [x + w.x - px, z + w.z - pz];
      }
    }
    for (const c of this.traffic.cars) {
      const d = Math.hypot(c.x - x, c.z - z);
      if (d < 3 && Math.abs(c.y - me.y) < 2) {
        const [nx, nz] = [(x - c.x) / (d || 1), (z - c.z) / (d || 1)];
        bang = Math.max(bang, Math.abs(s.v - c.v * Math.cos(c.h - me.h)));
        [x, z] = [c.x + nx * 3, c.z + nz * 3];
        c.v = 0;
        c.stuck = -4;
      }
    }
    if (bang > 1.2) {
      s.v *= -0.15;
      if (bang > 4) {
        this.sound.play('crash');
        this.crowd.noise = 5;
        if (bang > 9) this.life.phone.cracked = true;
        if (this.freed + 4000 < performance.now()) {
          this.freed = performance.now();
          this.life.pay(Math.round(bang * 25) * 100, 'workshop', 'Repair after a bump', 'Car', this.clock.t);
          this.hud.toast('Bang! The repair costs money. Slow down near other people.');
        }
      }
    }
    for (const w of this.crowd.walkers) {
      const [dx, dz] = [w.x - x, w.z - z];
      const f = dx * Math.sin(me.h) - dz * Math.cos(me.h);
      if (f > 0 && f < long + 1 && Math.abs(dx * Math.cos(me.h) + dz * Math.sin(me.h)) < 1.2 && Math.abs(w.y - me.y) < 2 && s.v > 1) {
        s.v = 0; // the car's emergency brake
        w.react = 3;
        w.side += Math.sign(dx) || 1;
        if (this.freed + 6000 < performance.now()) {
          this.freed = performance.now();
          this.fine(20000, 6, 'Not giving way to a pedestrian');
        }
      }
    }
    me.x = x;
    me.z = z;
    const y = this.surface.floor(x, me.y, z, 1.1);
    if (y !== null) me.y += (y - me.y) * Math.min(1, dt * 12);
    const [f1, f2] = [this.surface.floor(x + Math.sin(me.h) * long, me.y, z - Math.cos(me.h) * long, 1.1), this.surface.floor(x - Math.sin(me.h) * long, me.y, z + Math.cos(me.h) * long, 1.1)];
    if (f1 !== null && f2 !== null) s.tilt += (clamp(Math.atan2(f1 - f2, long * 2), -0.35, 0.35) - s.tilt) * Math.min(1, dt * 6);
    me.v = Math.abs(s.v);
    s.metres += me.v * dt;
    if (s.mine && this.life.car) this.life.car.fuel = Math.max(0, this.life.car.fuel - (me.v * dt) / 5200);
    this.pose('sit');
    if (!bike) this.rules(s);
  }
  /** Red lights, speed and road tolls. */
  private rules(s: Extract<At, { at: 'drive' }>): void {
    let [best, lane, at]: [number, Lane | null, number] = [2.6, null, 0];
    const q = { x: 0, y: 0, z: 0 };
    for (const l of this.city.near('lanes', this.me, 25)) {
      const p = l.track.p;
      if (Math.min(Math.hypot(p[0] - this.me.x, p[2] - this.me.z), 1e9) - l.track.length > 6) continue;
      const n = l.track.nearest(this.me.x, this.me.z);
      if (n.gap > best) continue;
      const h = l.track.place(n.d, q);
      if (Math.abs(q.y - this.me.y) > 2.5 || Math.cos(h - this.me.h) < 0.75) continue;
      [best, lane, at] = [n.gap, l, n.d];
    }
    const t = this.clock.t;
    if (s.lane && s.lane.light && s.lane.stop >= 0 && s.v > 2) {
      const passed = lane === s.lane ? at > s.lane.stop + 1 : s.s < s.lane.stop && s.s > s.lane.stop - 14;
      if (s.s <= s.lane.stop + 1 && passed && light(s.lane.light, t) === RED && this.freed + 5000 < performance.now()) {
        this.freed = performance.now();
        this.fine(40000, 12, 'Driving through a red light');
      }
    }
    if (lane) {
      const over = s.v - lane.speed * 1.12;
      s.fast = over > 0 ? s.fast + 0.016 * (1 + over) : 0;
      if (s.fast > 6) {
        s.fast = 0;
        if (luck(Math.floor(t)) < 0.45) this.fine(over > 8 ? 30000 : 20000, over > 8 ? 8 : 4, `Speeding, ${Math.round(s.v * 3.6)} in a ${Math.round(lane.speed * 3.6)} zone`);
        else this.hud.toast(`The limit here is ${Math.round(lane.speed * 3.6)} km/h.`);
      }
    }
    s.lane = lane;
    s.s = at;
    // toll gantries in the rush hour
    if (rush(t) > 0.75 && this.freed + 30000 < performance.now()) {
      const g = this.gantries();
      if (g.some((p) => Math.hypot(p.x - this.me.x, p.z - this.me.z) < 9)) {
        this.freed = performance.now();
        if (this.life.pay(200, 'road tolls', 'ERP charge', 'Transport', t)) (this.sound.play('tap'), this.hud.toast('Road toll: $2.00.'));
      }
    }
  }
  private gantryAt = { v: -1, list: [] as { x: number; z: number }[] };
  private gantries(): { x: number; z: number }[] {
    if (this.gantryAt.v !== this.world.city.version) {
      this.gantryAt = { v: this.world.city.version, list: [] };
      for (const t of this.world.city.tiles.values()) {
        const [l, size, kind] = [t.tile.get('line'), t.tile.get('lineSize'), t.tile.get('lineKind')];
        for (let i = 0, k = 0; i < size.length; k += size[i++]) if (kind[i] === 2) this.gantryAt.list.push({ x: t.x + ((l[k * 3] + l[(k + size[i] - 1) * 3]) / 2) * 0.02, z: t.z - ((l[k * 3 + 1] + l[(k + size[i] - 1) * 3 + 1]) / 2) * 0.02 });
      }
    }
    return this.gantryAt.list;
  }
  /** Put a car or bike at the side of the nearest road. */
  async deliverCar(kind: CarKind, mine: boolean, colour: number): Promise<boolean> {
    const me = this.outdoors();
    await this.city.around(me, 260);
    let [best, lane, d]: [number, Lane | null, number] = [240, null, 0];
    for (const l of this.city.near('lanes', me, 240)) {
      if (l.idx || l.cls < 4 || l.track.length < 18) continue;
      const n = l.track.nearest(me.x, me.z);
      if (n.gap < best) [best, lane, d] = [n.gap, l, n.d];
    }
    if (!lane) return false;
    const q = { x: 0, y: 0, z: 0 };
    const h = lane.track.place(clamp(d, 8, lane.track.length - 8), q);
    this.parked = this.parked.filter((p) => p.mine || p.kind !== kind);
    this.parked.push({ kind, x: q.x - Math.cos(h) * 1.1, y: this.surface.settle(q.x, q.y, q.z), z: q.z - Math.sin(h) * 1.1, h, mine, colour, until: this.clock.t + (mine ? 1e9 : 3600) });
    return true;
  }
  async takeTaxi(to: Place, agreed?: Cents): Promise<void> {
    const me = this.outdoors();
    const m = Math.hypot(to.x - me.x, to.z - me.z) * 1.35 + 300;
    const cost = agreed ?? taxiFare(m, this.clock.t);
    if (!this.life.pay(cost, 'taxi', `Ride to ${to.name}`, 'Transport', this.clock.t)) return this.hud.toast('Not enough money for that.');
    this.sound.play('coin');
    const secs = 60 + m / ((m > 6000 ? 13 : 8.5) * (1 - rush(this.clock.t) * 0.3));
    await this.pass(secs, 1, `${tr('Taxi')}  ·  ${money(cost)}  ·  ${Math.round(secs / 60)} min`, () => this.arrive(to));
    this.guideTo(null);
  }
  /** Set the player down next to a place. */
  async arrive(to: { x: number; z: number; y?: number }): Promise<void> {
    this.leaveNow();
    this.world.deep = false;
    Object.assign(this.me, { x: to.x, z: to.z, y: (to.y ?? this.world.land(to.x, to.z)) + 0.5, v: 0, vy: 0 });
    await this.city.around(to, 220);
    const n = this.city.nearestLink({ x: to.x, z: to.z }, 200, (l) => l.kind !== 5 && l.kind !== 8);
    if (n) {
      const q = { x: 0, y: 0, z: 0 };
      n.link.track.place(n.d, q);
      Object.assign(this.me, { x: q.x, y: q.y + 0.4, z: q.z, h: Math.atan2(to.x - q.x, -(to.z - q.z)) });
      this.cam.yaw = this.me.h;
    }
  }

  // ---- bus captain ----
  startCaptain(): void {
    const s = this.life.shift(this.clock.t);
    const h = hourOf(this.clock.t);
    if (!s || h < s.from - 0.75 || h > s.to - 1) return this.hud.toast(s ? `Your shift runs from ${clockText(s.from * 3600)} to ${clockText(s.to * 3600)}.` : 'No shift today. Enjoy your day off!');
    const start = this.play.stops.findIndex((p) => p.name === 'Bishan Int');
    const routes = this.play.services.filter((v) => v.kind === 'bus' && v.stops[0].place === start && v.track.length < 24000);
    const v = pick(routes, luck(dayOf(this.clock.t), 88));
    void fade(async () => {
      const p = v.stops[0];
      const q = { x: 0, y: 0, z: 0 };
      v.track.place(p.m, q);
      await this.city.around(q, 400);
      this.leaveNow();
      const m = this.movers.make(v);
      this.spot = { at: 'captain', service: v, group: m, s: p.m, v: 0, next: 0, doors: 0, score: [], harsh: 0, started: this.clock.t, ran: 0 };
      Object.assign(this.me, { x: q.x, y: q.y, z: q.z });
      this.cam.pitch = -0.16;
      this.hud.toast(`Bus ${v.line} to ${v.to}: ${v.stops.length} stops. The bus steers itself along the route; you accelerate, brake, and open the doors.`, 9000);
    }, `Bus ${v.line}`);
  }
  private captainStep(dt: number): void {
    const s = this.spot as Extract<At, { at: 'captain' }>;
    const t = this.clock.t;
    const g = this.input.move.y;
    const { service: v, group: m } = s;
    s.doors = Math.max(0, s.doors - dt);
    const a = s.doors > 0 ? (s.v > 0 ? -6 : 0) : g > 0 ? g * 1.5 * (1 - s.v / 17) : g < 0 ? g * 4.5 : -0.25;
    if (a < -3.4 && s.v > 3) s.harsh += dt;
    s.v = Math.max(0, s.v + a * dt);
    const was = s.s;
    s.s = Math.min(v.track.length, s.s + s.v * dt);
    m.at = { ...m.at, m: s.s, v: s.v, at: s.doors > 0 ? s.next : -1, next: s.next, doors: clamp(Math.min(s.doors, 6 - s.doors + 0.01) * 1.2, 0, 1) };
    this.movers.set(m, dt);
    // red lights
    const c = m.cars[0];
    for (const l of this.city.near('signals', c, 40)) {
      const [dx, dz] = [l.x - c.x, l.z - c.z];
      const f = dx * Math.sin(c.h) - dz * Math.cos(c.h);
      if (Math.cos(l.heading - c.h) < 0.7 || Math.abs(dx * Math.cos(c.h) + dz * Math.sin(c.h)) > 6 || Math.abs(f - 6) > (s.s - was) + 0.05 || s.v < 2) continue;
      if (light(l.light, t) === RED) (s.ran++, this.sound.play('bad'), this.hud.toast('That light was red!'));
    }
    if (s.next < v.stops.length && s.s > v.stops[s.next].m + 25) {
      s.score.push(0);
      this.hud.toast(`You missed ${this.stopName(v, s.next)}.`);
      s.next++;
    }
    if (s.next >= v.stops.length || s.s >= v.track.length - 1) return this.endCaptain();
    const left = v.stops[s.next].m - s.s;
    this.hud.guide(`${this.stopName(v, s.next)}  ·  ${left > 0 ? far(left) : 'here'}`, `Stop ${s.next + 1} of ${v.stops.length}. ${Math.abs(left) < 6 && s.v < 0.4 ? 'Open the doors.' : 'Stop with the front at the bus stop.'}`);
    const w = this.movers.world(m, 0, 0.62, 0.25, -BUS_FRONT);
    Object.assign(this.me, { x: w.x, y: w.y, z: w.z, h: w.h, v: s.v });
    const turned = angle(c.h, this.lastTurn ?? c.h);
    this.cam.yaw += turned;
    this.lastTurn = c.h;
  }
  endCaptain(): void {
    const s = this.spot;
    if (s.at !== 'captain') return;
    const k = s.score.length ? clamp(s.score.reduce((a, b) => a + b, 0) / Math.max(4, s.score.length) - s.ran * 0.08 - Math.min(0.2, s.harsh * 0.01), 0, 1) : 0;
    const p = { ...this.me };
    this.hud.guide(null);
    this.leaveNow();
    void this.arrive(p);
    if (!s.score.length) return;
    const shift = this.life.shift(this.clock.t)!;
    const left = Math.max(0, shift.to - hourOf(this.clock.t));
    void this.pass(left * 3600, 1.4, 'The rest of your shift', () => {
      const pay = this.life.work(this.clock.t, (shift.to - shift.from) * clamp(s.score.length / 8, 0.3, 1), k);
      this.hud.toast(`${s.score.length} stops, quality ${Math.round(k * 100)}%. ${money(pay)} earned.`, 6000);
    });
  }

  // ---- deliveries ----
  async newOrder(): Promise<boolean> {
    const me = this.outdoors();
    const from = this.closest(['food', 'hawker', 'cafe', 'bakery'], me, 1300);
    if (!from) return false;
    await this.city.around(from, 1000);
    const doors = [...this.city.near('doors', from, 1000)].filter((d) => d.name && d.style < 4 && Math.hypot(d.x - from.x, d.z - from.z) > 250);
    if (!doors.length) return false;
    const to = doors[Math.floor(Math.random() * doors.length)];
    const m = Math.hypot(to.x - from.x, to.z - from.z) + Math.hypot(me.x - from.x, me.z - from.z) * 0.5;
    const pay = Math.round((420 + m * 0.42 + weather(this.clock.t).rain * 300) / 10) * 10;
    this.order = { stage: 'go', from, to, pay, start: this.clock.t, limit: 900 + m * 1.1 };
    this.guideTo({ name: shopName(from.kind, from.id, from.name), x: from.x, z: from.z });
    this.hud.toast(`New order: collect at ${shopName(from.kind, from.id, from.name)}, bring it to ${to.name}. Pays ${money(pay)}.`, 6500);
    return true;
  }

  // ---- guidance ----
  /** The way on foot from where you are. Inside a building it first leads to the front door, or to the stairs. */
  async way(goal: { x: number; y?: number; z: number }): Promise<{ p: Float32Array; metres: number; upstairs?: boolean } | null> {
    const out = this.within ? this.rooms.wayOut(this.me) : null;
    const from = out?.outside ?? { x: this.me.x, y: this.me.y, z: this.me.z };
    const r = out && !out.outside ? null : await this.city.route(from, goal);
    if (!out) return r;
    if (out.outside && !r) return null;
    let metres = r?.metres ?? 0;
    for (let i = 3; i < out.p.length; i += 3) metres += Math.hypot(out.p[i] - out.p[i - 3], out.p[i + 2] - out.p[i - 1]);
    return { p: new Float32Array([...out.p, ...(r?.p ?? [])]), metres, upstairs: !out.outside };
  }
  guideTo(to: Place | null, it: Itinerary | null = null): void {
    this.guide = to ? { it, to, step: 0, path: null, text: '', sub: '', asked: false } : null;
    this.trail.visible = false;
    this.hud.guide(null);
  }
  private guideStep(): void {
    const g = this.guide;
    if (!g || this.spot.at === 'captain') return;
    const steps: Step[] = g.it?.steps ?? [];
    const s = steps[g.step];
    const at = this.spot;
    const me = this.outdoors();
    let goal: Place & { y?: number } = g.to;
    let [text, sub] = [`${g.to.name}`, ''];
    const next = steps.slice(g.step).find((q) => q.service);
    if (s?.service) {
      const board = this.stopName(s.service, s.a!);
      const off = this.stopName(s.service, s.b!);
      const n = s.b! - s.a!;
      if (at.at === 'ride' && at.m.service.kind === s.kind && (s.kind === 'train' ? at.m.service.line === s.service.line : at.m.service.line === s.service.line)) {
        const here = at.m.at.at >= 0 ? at.m.at.at : at.m.at.next;
        const goalStop = at.m.service.stops.findIndex((q, k) => k >= here && q.place === s.service!.stops[s.b!].place);
        const left = goalStop < 0 ? -1 : goalStop - here + (at.m.at.at >= 0 ? 0 : 1);
        text = left < 0 ? `This one does not go to ${off}` : left === 0 || (left === 1 && at.m.at.at < 0) ? `Get off at ${off}` : `${off}, ${left} stops to go`;
        sub = left < 0 ? 'Get off at the next stop.' : `${this.input.hint('skip')}: skip to your stop`;
        if (s.kind === 'bus' && left === 1 && !at.bell) sub = `${this.input.hint('horn')}: press the bell`;
        if (left === 0 && at.m.at.at < 0) g.step++;
        this.hud.guide(text, sub);
        this.trail.visible = false;
        return;
      }
      if ((at.at === 'platform' && at.kit.p.station === s.service.stops[s.b!].place && s.kind === 'train') || (s.kind === 'bus' && at.at === 'street' && Math.hypot(me.x - s.to.x, me.z - s.to.z) < 60 && this.clock.t > s.start)) {
        if (g.asked) {
          g.step++;
          g.asked = false;
          return;
        }
      }
      if (s.kind === 'train') {
        const name = `${LINE_NAME[s.service.line]} to ${s.service.to.replace(' (loop)', '')}`;
        if (at.at === 'platform') [text, sub] = [`Board the ${name}`, `Get off at ${off} (${n} ${n === 1 ? 'stop' : 'stops'})`];
        else if (at.at === 'room' && at.station >= 0) [text, sub] = [at.paid ? `Take the escalator: ${name}` : 'Tap in at the gates', `Get off at ${off} (${n} ${n === 1 ? 'stop' : 'stops'})`];
        else [text, sub] = [`Go into ${board} station`, name];
        g.asked = true;
        if (at.at !== 'street') {
          this.trail.visible = false;
          return this.hud.guide(text, sub);
        }
        const st = this.play.stations[s.service.stops[s.a!].place];
        const e = st.exits.reduce((a, b) => (Math.hypot(a.x - me.x, a.z - me.z) < Math.hypot(b.x - me.x, b.z - me.z) ? a : b), st.exits[0]);
        goal = e ? { name: board, x: e.x, y: e.y, z: e.z } : s.from;
      } else {
        const p = this.play.stops[s.service.stops[s.a!].place];
        const eta = this.play.transit.arrivals('bus', s.service.stops[s.a!].place, this.clock.t, 12).find((a) => a.service.line === s.service!.line);
        [text, sub] = [`Bus ${s.service.line} at ${board}`, `${eta ? (eta.eta < 50 ? 'Arriving now' : `In ${Math.round(eta.eta / 60)} min`) : 'No bus now'}. Get off at ${off} (${n} stops)`];
        goal = { name: board, x: p.x, y: p.y, z: p.z };
        g.asked = true;
      }
    } else if (s) {
      goal = s.to;
      const last = g.step === steps.length - 1;
      if (!last && next) {
        const node = next.service!.kind === 'train' ? this.play.stations[next.service!.stops[next.a!].place] : null;
        if (node?.exits.length) goal = { ...node.exits.reduce((a, b) => (Math.hypot(a.x - me.x, a.z - me.z) < Math.hypot(b.x - me.x, b.z - me.z) ? a : b)), name: node.name };
      }
      if (last) goal = g.to;
      const inStation = (at.at === 'room' && at.station >= 0) || at.at === 'platform';
      if (inStation) {
        const change = next?.kind === 'train' && next.from.name === s.from.name;
        if (change || (next?.kind === 'train' && at.at === 'room' && this.play.stations[at.station].name === goal.name)) g.step++;
        else {
          this.trail.visible = false;
          return this.hud.guide(at.at === 'platform' ? 'Take the escalator up' : at.paid ? 'Tap out at the gates' : `Leave the station`, `Then walk to ${goal.name}`);
        }
        return;
      }
      const d = Math.hypot(goal.x - me.x, goal.z - me.z);
      [text, sub] = [`Walk to ${goal.name}`, far(d * 1.2)];
      if (d < (last ? 14 : 30) && at.at === 'street') {
        if (last) {
          this.hud.toast(`You have arrived: ${g.to.name}.`);
          this.sound.play('good');
          return this.guideTo(null);
        }
        g.step++;
        return;
      }
    } else {
      const d = Math.hypot(goal.x - me.x, goal.z - me.z);
      sub = far(d * 1.2);
      if (d < 12 && (at.at === 'street' || at.at === 'drive') && !this.order) {
        this.hud.toast(`You have arrived: ${g.to.name}.`);
        return this.guideTo(null);
      }
    }
    this.hud.guide(text, sub);
    if (at.at === 'street' || at.at === 'drive') this.showPath(goal);
    else this.trail.visible = false;
  }
  private pathFor = { x: 1e9, z: 0, mx: 0, mz: 0, busy: false, t: 0 };
  private showPath(goal: { x: number; z: number; y?: number }): void {
    // to the door of a shop, not to the middle of its building
    for (const [p, f] of this.fronts.list) if (f && Math.hypot(p.x - goal.x, p.z - goal.z) < 1) goal = f;
    const p = this.pathFor;
    const me = this.me;
    if (p.busy || (Math.hypot(goal.x - p.x, goal.z - p.z) < 3 && Math.hypot(me.x - p.mx, me.z - p.mz) < 14 && this.trail.visible)) return;
    p.busy = true;
    void this.way(goal).then((r) => {
      Object.assign(p, { x: goal.x, z: goal.z, mx: me.x, mz: me.z, busy: false });
      if (!r || !this.guide) return void (this.trail.visible = false);
      this.guide.path = r.p;
      this.drawTrail(r.p);
    }).catch(() => (p.busy = false));
  }
  /** Arrows on the ground that show the way. */
  private drawTrail(p: Float32Array): void {
    const v: number[] = [];
    const ix: number[] = [];
    let run = 1.5;
    let total = 0;
    for (let i = 3; i < p.length && total < 260; i += 3) {
      const [x0, y0, z0] = [p[i - 3], p[i - 2], p[i - 1]];
      const [dx, dy, dz] = [p[i] - x0, p[i + 1] - y0, p[i + 2] - z0];
      const len = Math.hypot(dx, dz);
      if (len < 0.01) continue;
      const [ux, uz] = [dx / len, dz / len];
      for (; run < len; run += 2.4) {
        const [x, y, z] = [x0 + ux * run, y0 + (dy * run) / len + 0.09, z0 + uz * run];
        const n = v.length / 3;
        for (const [f, r] of [[0.55, 0], [-0.15, 0.36], [0.05, 0], [-0.15, -0.36]]) v.push(x + ux * f - uz * r, y, z + uz * f + ux * r);
        ix.push(n, n + 1, n + 2, n, n + 2, n + 3);
      }
      run -= len;
      total += len;
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(v), 3));
    g.setIndex(ix);
    this.trail.geometry.dispose();
    this.trail.geometry = g;
    this.trail.visible = true;
  }

  // ---- what can be used here ----
  private look(): void {
    const s = this.spot;
    const me = this.me;
    const list: Prompt[] = [];
    const add = (x: number, z: number, reach: number, text: string, go: () => void, weight = 0) => {
      const [dx, dz] = [x - me.x, z - me.z];
      const d = Math.hypot(dx, dz);
      if (d > reach) return;
      const facing = d < 0.4 ? 1 : (dx * Math.sin(this.cam.yaw) - dz * Math.cos(this.cam.yaw)) / d;
      list.push({ d: d - facing * 0.7 - weight, text, go });
    };
    const t = this.clock.t;
    if (s.at === 'room') {
      for (const u of s.room.uses) {
        if ((u.act === 'tapin' && s.paid) || (u.act === 'tapout' && !s.paid)) continue;
        if (u.act === 'tapin' || u.act === 'tapout') {
          if (Math.abs(me.z - s.o.z - u.z) < 1.4 && Math.abs(me.x - s.o.x) < u.r) list.push({ d: 0, text: u.act === 'tapin' ? 'Tap in' : 'Tap out', go: () => this.act(u.act) });
          continue;
        }
        add(s.o.x + u.x, s.o.z + u.z, u.r, u.label, () => this.act(u.act, u.arg));
      }
      const m = this.social.due(t);
      if (m && ((m.place === 'home' && s.info.kind === 'home') || m.place === s.info.kind || (m.place === 'food' && /food|cafe|hawker/.test(s.info.kind)))) {
        const f = this.social.friend(m.id)!;
        list.push({ d: 0.2, text: `Meet ${f.name}`, go: () => this.meet(f) });
      }
    } else if (s.at === 'platform') {
      const d = this.movers.door(me, 2.4);
      if (d) list.push({ d: -2, text: `Board the train to ${d.m.service.to.replace(' (loop)', '')}`, go: () => this.board(d) });
      const u = s.kit.up;
      add(u.x, u.z, 2.2, 'Escalator to the concourse', () => void fade(() => this.enterStation(s.kit.p.station, 0, true)), 2.2);
    } else if (s.at === 'ride') {
      const m = s.m;
      const c = m.vehicle.coaches[s.car];
      const bus = m.service.kind === 'bus';
      const allowed = !bus || s.bell || luck(m.service.id, m.trip.n, m.at.at) < 0.55 || m.at.at === m.service.stops.length - 1;
      if (m.open > 0.6 && m.at.at >= 0 && s.deck === 0 && c.doors.some((d) => Math.sign(d.x) === m.side && Math.abs(d.z - s.z) < 2.2)) list.push(allowed ? { d: -1, text: bus ? 'Tap out and get off' : 'Get off', go: () => void this.alight() } : { d: -1, text: 'Nobody rang the bell. The doors stay shut.', go: () => this.ring() });
      else if (s.seat >= 0) list.push({ d: 0, text: 'Stand up', go: () => this.sit() });
      else {
        if (bus && c.decks.length > 1 && s.z > c.long / 2 - 3.2) list.push({ d: 0.3, text: s.deck ? 'Go downstairs' : 'Go upstairs', go: () => { s.deck = s.deck ? 0 : 1; s.z = c.long / 2 - 2.9; } });
        const free = c.seats.findIndex((q, i) => Math.abs(q.y - c.decks[s.deck]) < 0.2 && Math.hypot(q.x - s.x, q.z - s.z) < 1.15 && !this.movers.taken(m, s.car, i, t));
        if (free >= 0) list.push({ d: 0.5, text: 'Sit down', go: () => this.sit() });
        else if (bus && !s.bell) list.push({ d: 1, text: 'Press the bell', go: () => this.ring() });
      }
    } else if (s.at === 'flight') list.push(...this.travels.flightChoices(s));
    else if (s.at === 'boat') list.push(...this.travels.boatChoices(s));
    else if (s.at === 'drive') {
      if (Math.abs(s.v) < 1) list.push({ d: 0, text: `Get out${s.mine ? '' : ' and return it'}`, go: () => this.stopDriving() });
      const f = this.closest(['petrol'], me, 25);
      if (f && s.mine && Math.abs(s.v) < 1) list.push({ d: -1, text: 'Fill up', go: () => this.shop('petrol', f.id, shopName('petrol', f.id)) });
    } else if (s.at === 'captain') {
      const left = s.service.stops[s.next] ? s.service.stops[s.next].m - s.s : 99;
      if (s.v < 0.5 && Math.abs(left) < 8 && s.doors <= 0) list.push({ d: 0, text: 'Open the doors', go: () => {
        s.score.push(clamp(1.1 - Math.abs(left) * 0.14, 0.3, 1));
        s.doors = 6;
        this.sound.play('doors');
        this.hud.say(Math.abs(left) < 1.5 ? 'Perfect stop.' : 'Doors opening.');
        setTimeout(() => this.spot === s && s.next++, 5200);
      } });
    } else {
      const d = this.movers.door(me, 3);
      if (d) list.push({ d: -2, text: `Board bus ${d.m.service.line} to ${d.m.service.to}`, go: () => this.board(d) });
      const w = this.crowd.near(me, 2);
      if (w) add(w.x, w.z, 2, `Talk to ${w.who.age < 13 ? 'the child' : w.who.sex === 'f' ? 'her' : 'him'}`, () => this.talk(w), -0.6);
      for (const [i, st] of this.nearStations()) st.exits.forEach((e, k) => Math.abs(e.y - me.y) < 4 && add(e.x, e.z, 4.6, `Enter ${st.name} station, Exit ${e.label.split(' ')[0]}`, () => {
        if (hourOf(t) > 0.7 && hourOf(t) < 5.2) return this.hud.toast('The station is closed. The first train is at about 5:30.');
        void fade(() => this.enterStation(i, k));
      }, 0.3));
      for (const p of this.placesNear) {
        const open = openAt(p.kind, p.id, t);
        const name = shopName(p.kind, p.id, p.name);
        const f = this.fronts.list.get(p);
        const [px, pz] = f ? [f.x, f.z] : [p.x, p.z];
        if (this.order?.stage === 'go' && this.order.from === p) add(px, pz, 6, 'Collect the order', () => this.collect(), 3);
        if (p.kind === 'park') {
          const m = this.social.due(t);
          if (m?.place === 'park') add(p.x, p.z, 60, `Meet ${this.social.friend(m.id)!.name}`, () => this.meet(this.social.friend(m.id)!), 1);
          continue;
        }
        add(px, pz, p.kind === 'hawker' || p.kind === 'mall' ? 4.5 : 2.8, open ? (p.kind === 'atm' ? 'Cash machine' : `Enter ${name}`) : `${name} is closed (${hoursText(p.kind)})`, () => {
          if (!open) return this.hud.toast(`${name}: ${hoursText(p.kind)}.`);
          if (p.kind === 'atm') return this.atm();
          if (p.kind === 'toilets') return void this.pass(180, 1, '', () => (this.life.need.clean = clamp(this.life.need.clean + 6, 0, 100)));
          const kinds = this.play.kinds.filter((k, i) => p.has & (1 << i) && isShop(k));
          void fade(() => this.enter({ kind: p.kind === 'hawker' && !p.name ? 'kopitiam' : p.kind, id: p.id, name: p.kind === 'hawker' && !p.name ? shopName('hawker', p.id) : name, kinds }, f ? { x: f.x, y: f.y, z: f.z, h: f.turn } : { x: p.x, y: me.y, z: p.z, h: this.me.h + Math.PI }));
        });
      }
      this.travels.look(add);
      const home = this.life.home;
      add(home.x, home.z, 6, 'Go home', () => void fade(() => this.goHome()), 1.5);
      for (const q of this.city.near('doors', me, 12)) {
        const near = Math.hypot(q.x - me.x, q.z - me.z);
        if (near > 5 || Math.abs(q.y - me.y) > 4) continue;
        if (this.order?.stage === 'bring' && this.order.to === q) add(q.x, q.z, 8, 'Hand over the order', () => this.handOver(), 4);
        else if (q.style <= 2 && !(q.x === home.x && q.z === home.z) && !this.rooms.openAt(q)) add(q.x, q.z, 3.4, `${q.name || 'Block'}: lift lobby`, () => void fade(() => this.enter({ kind: 'lobby', id: Math.round(q.x), name: q.name || 'Lift lobby' }, { x: me.x, y: me.y, z: me.z, h: this.me.h + Math.PI })), -1.2);
        else if (q.style === 5 && this.life.job.id === 'office') add(q.x, q.z, 4, `${q.name || 'Office tower'}: go up`, () => void fade(() => this.enter({ kind: 'office', id: Math.round(q.x), name: q.name || 'Office' }, { x: me.x, y: me.y, z: me.z, h: this.me.h + Math.PI })), 0.2);
      }
      for (const u of this.rooms.uses(me)) add(u.x, u.z, 1.9, u.label, () => {
        if (u.act !== 'lift') return this.shop(u.act, Math.round(u.x), shopName(u.act, Math.round(u.x)));
        this.lift(u.open, u.storey, u.label);
      }, u.act === 'lift' ? 0.6 : 0);
      const car = this.nearCar();
      if (car) list.push(car);
      for (const v of this.vending) add(v.x, v.z, 1.7, 'Buy a drink ($1.80)', () => {
        if (!this.life.pay(180, 'vending machine', 'Drink from a machine', 'Food', t)) return this.hud.toast('Not enough money for that.');
        this.life.need.drink = clamp(this.life.need.drink + 24, 0, 100);
        this.sound.play('coin');
      });
      if (this.seated) list.push({ d: 0, text: 'Stand up', go: () => (this.seated = false) });
    }
    list.sort((a, b) => a.d - b.d);
    this.choices = list.filter((q, i) => list.findIndex((o) => o.text === q.text) === i);
    // a choice made with the "next" key stays while it is still here
    const kept = this.chosen ? this.choices.find((q) => q.text === this.chosen) : undefined;
    if (!kept) this.chosen = '';
    this.prompt = kept ?? this.choices[0] ?? null;
    this.hud.prompt(dialogOpen() ? null : (this.prompt?.text ?? null), this.choices.length - 1);
  }
  /** Choose a storey. In your own block the button for home is there too. */
  private lift(o: Parameters<Interiors['landing']>[0], now: number, label: string): void {
    const p = o.plan;
    const home = this.life.home;
    const own = p.onColumns && Math.hypot(home.x - o.t.x - p.ox, home.z - o.t.z - p.oz) < 90 && this.rooms.openAt(home) === o;
    const go = (k: number) => void fade(() => {
      const at = this.rooms.landing(o, k, this.me);
      Object.assign(this.me, { x: at.x, y: at.y, z: at.z, h: at.h, v: 0, vy: 0 });
      this.cam.yaw = at.h;
      this.rooms.update(this.me, true, performance.now(), true);
      this.sound.play('doors');
    });
    const list = Array.from({ length: p.count + (p.onColumns ? 1 : 0) }, (_, i) => (p.onColumns ? i - 1 : i)).filter((k) => k !== now);
    dialog(label, this.rooms.title({ open: o, storey: now }), [...(own ? [{ text: `Floor ${home.floor}: home`, go: () => void fade(() => this.goHome()) }] : []), ...list.map((k) => ({ text: this.rooms.level(p, k), go: () => go(k) }))], { wide: list.length > 6 });
  }
  private collect(): void {
    const o = this.order!;
    o.stage = 'bring';
    this.sound.play('good');
    this.hud.toast(`Got it. Bring it to ${o.to.name} within ${Math.round(Math.max(60, o.limit - (this.clock.t - o.start)) / 60)} minutes.`);
    this.guideTo({ name: o.to.name, x: o.to.x, z: o.to.z });
  }
  private handOver(): void {
    const o = this.order!;
    const took = this.clock.t - o.start;
    const tip = took < o.limit * 0.6 ? 100 : 0;
    const pay = took > o.limit ? Math.round(o.pay * 0.7) : o.pay;
    this.life.ledger.post({ at: this.clock.t, from: 'delivery platform', to: 'bank', amount: pay + tip, memo: `Delivery to ${o.to.name}`, category: 'Salary' });
    this.life.need.mood = clamp(this.life.need.mood + 2, 0, 100);
    this.sound.play('coin');
    this.hud.toast(`${took > o.limit ? 'A bit late, so less pay.' : tip ? 'Fast! The customer adds a tip.' : 'Delivered.'} ${money(pay + tip)}.`);
    this.order = null;
    this.guideTo(null);
  }
  private placesNear: Spot[] = [];
  private vending: { x: number; z: number }[] = [];
  private stationsNear: [number, Play['stations'][number]][] = [];
  private nearStations() {
    return this.stationsNear;
  }
  /** Once in a while: which places are around here? */
  private survey(): void {
    const me = this.me;
    this.placesNear = this.play.places.filter((p) => Math.abs(p.x - me.x) < 110 && Math.abs(p.z - me.z) < 110).sort((a, b) => Math.hypot(a.x - me.x, a.z - me.z) - Math.hypot(b.x - me.x, b.z - me.z));
    this.stationsNear = this.play.stations.map((s, i) => [i, s] as [number, Play['stations'][number]]).filter(([i, s]) => s.open && this.play.transit.calls.train.has(i) && s.exits.some((e) => Math.hypot(e.x - me.x, e.z - me.z) < 60));
    this.vending = [];
    const k = THINGS.indexOf('vending');
    for (const t of this.world.city.tiles.values()) for (const b of t.batches) if (b.kind === k) for (let i = 0; i < b.data.length; i += 6) if (Math.hypot(t.x + b.data[i] - me.x, t.z + b.data[i + 2] - me.z) < 40) this.vending.push({ x: t.x + b.data[i], z: t.z + b.data[i + 2] });
  }

  // ---- moving ----
  setPose(p: Pose): void {
    this.pose(p);
  }
  private pose(p: Pose): void {
    if (this.me.pose === p) return;
    [this.me.old, this.me.oldPhase, this.me.pose, this.me.blend] = [this.me.pose, this.me.phase, p, 1];
  }
  /** The direction the player asks for, in world metres per second. */
  private wish(speed: number): { x: number; z: number } {
    const { x, y } = this.input.move;
    const l = Math.max(1, Math.hypot(x, y));
    const [s, c] = [Math.sin(this.cam.yaw), Math.cos(this.cam.yaw)];
    return { x: ((s * y + c * x) / l) * speed, z: ((-c * y + s * x) / l) * speed };
  }
  private onPath(x: number, y: number, z: number): boolean {
    const n = this.city.nearestLink({ x, z }, 1.3);
    if (!n) return false;
    const q = { x: 0, y: 0, z: 0 };
    n.link.track.place(n.d, q);
    return Math.abs(q.y - y) < 2.6;
  }
  private lastH = 0;
  private walkStep(dt: number): void {
    const me = this.me;
    const s = this.spot;
    const run = this.input.on('run') && me.stamina > 0.05 && this.life.need.energy > 6;
    if (this.seated) {
      if (Math.hypot(this.input.move.x, this.input.move.y) > 0.3) this.seated = false;
      else return void ((me.v = 0), this.pose('sit'));
    }
    const swim = s.at === 'street' && me.y < -0.75 && this.world.land(me.x, me.z) < -0.9;
    const speed = swim ? 0.9 : run ? 4.4 : this.input.mode === 'touch' ? 2 : 1.75;
    const w = this.wish(speed);
    const want = Math.hypot(w.x, w.z);
    me.v += clamp(want - me.v, -9 * dt, 6 * dt);
    if (want > 0.05) {
      const h = Math.atan2(w.x, -w.z);
      me.h += clamp(angle(h, me.h), -10 * dt, 10 * dt);
    }
    me.stamina = clamp(me.stamina + (run && want > 0.5 ? -dt / 28 : dt / 14), 0, 1);
    const k = want > 0.05 ? me.v / want : 0;
    let [x, z] = [me.x + w.x * k * dt, me.z + w.z * k * dt];
    if (s.at === 'room') {
      const r = s.room;
      for (let i = 0; i < 2; i++) for (const q of r.walls) {
        if (q.high < 0.3 || q.low > 1.5) continue;
        const [x0, z0] = [q.x0 + s.o.x, q.z0 + s.o.z];
        const [dx, dz] = [q.x1 - q.x0, q.z1 - q.z0];
        const u = clamp(((x - x0) * dx + (z - z0) * dz) / (dx * dx + dz * dz || 1), 0, 1);
        const [ox, oz] = [x - x0 - dx * u, z - z0 - dz * u];
        const d = Math.hypot(ox, oz);
        if (d < 0.3 && d > 1e-6) [x, z] = [x + (ox / d) * (0.3 - d), z + (oz / d) * (0.3 - d)];
      }
      me.x = clamp(x, s.o.x - r.w / 2 + 0.3, s.o.x + r.w / 2 - 0.3);
      me.z = clamp(z, s.o.z - r.d / 2 + 0.3, s.o.z + r.d / 2 - 0.3);
      me.vy -= 9.8 * dt;
      me.y = Math.max(s.o.y, me.y + me.vy * dt);
      if (me.y <= s.o.y) me.vy = 0;
    } else {
      if (!this.surface.ready(x, z)) {
        me.v = 0; // wait for the ground ahead
        return this.pose('idle');
      }
      const climb = this.climb;
      climb.over -= dt;
      const below = s.at === 'street' && !this.within && me.y < this.world.land(x, z) - 1.5;
      let free = this.surface.push(x, me.y, z, 0.32, 1.7, climb.over > 0, below);
      // a fence or a garden wall: whoever keeps walking, or jumps, climbs over it
      if (free.fence > 0 && free.fence < 2.6 && s.at === 'street' && want > 0.3) {
        climb.push += dt;
        if (!climb.told && climb.push > 0.25) {
          climb.told = true;
          this.hud.toast('A fence. Keep walking, or jump, to climb over it.');
        }
        if (climb.push > 0.75 || (me.vy > 0 && climb.push > 0.02)) {
          me.vy = Math.sqrt(2 * 9.8 * (Math.max(0.3, free.fence) + 0.12));
          climb.over = (me.vy / 9.8) * 2 + 0.1;
          climb.push = 0;
          me.v = Math.max(me.v, 1.6);
          free = this.surface.push(x, me.y, z, 0.32, 1.7, true);
        }
      } else climb.push = 0;
      // where a footpath goes through a wall, there is a gate or a passage
      if (free.hit && s.at === 'street' && this.onPath(x, me.y, z)) free = { x, z, hit: false, fence: 0 };
      if (free.hit && dt > 0) me.v = Math.min(me.v, Math.hypot(free.x - me.x, free.z - me.z) / dt);
      [me.x, me.z] = [free.x, free.z];
      const y = this.surface.floor(me.x, me.y, me.z, 0.62);
      const sea = -1.15;
      const land = this.world.land(me.x, me.z);
      const ground = y === null ? (this.world.deep ? me.y : Math.max(sea, land)) : s.at === 'street' && y < sea && land < sea + 0.2 ? sea : y;
      if (me.vy > 0 || me.y > ground + 0.35) {
        me.vy -= 9.8 * dt;
        me.y += me.vy * dt;
        if (me.y <= ground) (me.y = ground), (me.vy = 0);
      } else {
        me.y += (ground - me.y) * Math.min(1, dt * 14);
        me.vy = 0;
      }
    }
    const still = me.v < 0.15;
    const wet = this.world.sky?.rain > 0.08 && this.life.has('umbrella') && s.at === 'street' && !this.world.covered;
    const gait = me.v > 2.6 ? 'run' : wet ? 'walkbrolly' : this.phoneOpen ? 'walkphone' : me.blend > 0 && me.pose.startsWith('walk') ? me.pose : this.bodies.gait(this.life.look, me.v, ['walk', 'walk3', 'fast']);
    this.pose(still ? (this.phoneOpen ? 'phone' : this.talkTo ? 'talk' : 'idle') : gait);
    const swing = clamp((angle(me.h, this.lastH) / Math.max(dt, 1e-3)) * me.v * 0.03, -0.14, 0.14);
    me.lean += (swing - me.lean) * Math.min(1, dt * 6);
    this.lastH = me.h;
    if (!still) {
      this.steps += me.v * dt;
      if (this.steps > (me.v > 2.6 ? 1.3 : 0.74)) {
        this.steps = 0;
        this.sound.step(me.v > 2.6);
      }
    }
    if (s.at === 'street' && !still && me.v > 2.5) {
      const w2 = this.crowd.near(me, 0.55);
      if (w2 && w2.react <= 0) {
        w2.react = 2.5;
        this.hud.say(`${w2.who.first}: ${bumped(w2.who)}`);
        this.life.need.mood = clamp(this.life.need.mood - 0.5, 0, 100);
      }
    }
  }

  private camera(dt: number): void {
    this.travels.frame();
    const c = this.cam;
    const cam = this.world.camera;
    const inp = this.input;
    c.yaw += inp.look.x;
    c.pitch = clamp(c.pitch - inp.look.y, -1.25, 1.1);
    inp.look.x = inp.look.y = 0;
    const s = this.spot;
    if (inp.zoom) {
      c.dist = clamp(c.dist * (1 + inp.zoom * 0.12), 1.4, s.at === 'drive' ? 16 : 9);
      inp.zoom = 0;
    }
    if (s.at === 'drive' && Math.abs(s.v) > 2) c.yaw += clamp(angle(this.me.h, c.yaw), -1, 1) * Math.min(1, dt * 1.6);
    if (this.travels.camera()) return;
    const me = this.me;
    const seat = me.pose === 'sit' && s.at !== 'drive';
    const eye = s.at === 'captain' ? 1.35 : s.at === 'drive' ? (s.kind === 'bike' ? 1.35 : 1.2) : seat ? 1.18 : 1.6 * this.life.look.size;
    const lens = this.lens;
    const first = !!lens || c.first || s.at === 'ride' || s.at === 'captain' || (s.at === 'room' && s.info.kind === 'home' && c.dist < 2);
    const dir = new Vector3(Math.sin(c.yaw) * Math.cos(c.pitch), Math.sin(c.pitch), -Math.cos(c.yaw) * Math.cos(c.pitch));
    const head = new Vector3(me.x, me.y + eye, me.z);
    if (lens?.selfie) {
      // at arm's length, looking back
      const h = c.yaw;
      cam.position.set(me.x + Math.sin(h) * 0.72, head.y + 0.08, me.z - Math.cos(h) * 0.72);
      me.h += angle(h, me.h);
      dir.set(-Math.sin(h), -0.08, Math.cos(h));
    } else if (first && s.at !== 'drive') {
      const bob = me.v > 0.3 && s.at !== 'captain' && !this.calm ? Math.sin(me.phase * Math.PI * 4) * 0.018 : 0;
      cam.position.set(head.x + Math.sin(me.h) * 0.08, head.y + bob, head.z - Math.cos(me.h) * 0.08);
    } else {
      let d = c.dist;
      const side = s.at === 'drive' ? 0 : 0.38;
      const base = new Vector3(head.x + Math.cos(c.yaw) * side, head.y + (s.at === 'drive' ? 0.7 : 0.12), head.z + Math.sin(c.yaw) * side);
      if (s.at === 'room') {
        // stay inside the walls
        for (let q = 0.2; q <= d; q += 0.15) {
          const [x, y, z] = [base.x - dir.x * q - s.o.x, base.y - dir.y * q - s.o.y, base.z - dir.z * q - s.o.z];
          if (Math.abs(x) > s.room.w / 2 - 0.2 || Math.abs(z) > s.room.d / 2 - 0.2 || y > s.room.h - 0.15 || y < 0.15) {
            d = Math.max(0.25, q - 0.2);
            break;
          }
        }
      } else {
        d = Math.min(d, Math.max(0.3, this.surface.clear(base.x, base.y - 0.3, base.z, -dir.x, -dir.z, d) + 0.05));
        if (this.world.deep) d = Math.min(d, 2.2);
        const roof = this.rooms.ceiling(me.x, me.y, me.z);
        if (roof !== null && dir.y < -0.02 && base.y - dir.y * d > roof - 0.2) d = Math.max(0.3, (roof - 0.2 - base.y) / -dir.y);
      }
      c.x = d;
      cam.position.copy(base).addScaledVector(dir, -d);
      const low = s.at === 'room' ? s.o.y + 0.15 : (this.surface.floor(cam.position.x, me.y + 0.4, cam.position.z, 1) ?? me.y - 1) + 0.25;
      if (cam.position.y < low) cam.position.y = low;
    }
    cam.lookAt(cam.position.x + dir.x, cam.position.y + dir.y, cam.position.z + dir.z);
    const fov = lens ? 62 / lens.zoom ** 0.92 : s.at === 'drive' ? 66 + Math.min(12, Math.abs(s.v) * 0.4) : 62;
    if (Math.abs(cam.fov - fov) > 0.1) {
      cam.fov += (fov - cam.fov) * Math.min(1, dt * 4);
      cam.updateProjectionMatrix();
    }
  }
  calm = false;

  // ---- drawing people and small things ----
  private draw(t: number): void {
    const cam = this.world.camera;
    const eye = cam.position;
    if (!this.world.indoors && !this.world.deep) {
      this.planes?.update(eye, t, this.spot.at === 'flight' ? this.spot.q : null, this.cam.first);
      this.ships.update(eye, t);
    }
    if (this.planes) this.planes.visible = !this.world.deep;
    this.ships.visible = !this.world.deep;
    const me = this.me;
    this.bodies.begin(eye.x, eye.z);
    const s = this.spot;
    const first = s.at === 'flight' || eye.distanceTo(new Vector3(me.x, me.y + 1.5, me.z)) < 0.75;
    if (!first && !(s.at === 'drive' && s.kind !== 'bike') && s.at !== 'captain') this.bodies.put(this.life.look, me.x, me.y + (s.at === 'drive' ? 0.32 : 0), me.z, me.h, me.pose, me.phase, 1, me.blend > 0 ? me.old : null, me.blend, me.pose === 'sit' ? 0 : me.lean, me.v > 2.6 ? 0.06 : 0, me.oldPhase);
    const shadows: number[] = [];
    const under = (x: number, y: number, z: number) => shadows.push(x, y, z, 0.42, 0.42, 0, 0.5);
    if (!first && s.at !== 'drive') under(me.x, me.y, me.z);
    if (s.at === 'room') {
      const busy = s.info.kind === 'station' ? clamp(0.25 + rush(t) * 0.9, 0, 1) : clamp(0.35 + Math.exp(-(((hourOf(t) - 12.5) / 1.3) ** 2)) * 0.9 + Math.exp(-(((hourOf(t) - 19) / 1.6) ** 2)) * 0.9, 0.2, 1.15);
      const slot = Math.floor(t / 1500);
      s.room.people.forEach((p, i) => {
        if (!p.role && luck(s.info.id, i, slot) > p.chance * busy) return;
        const who = person(s.info.id * 977 + i * 31 + (p.role ? 0 : slot * 7), 'Bishan');
        const l = this.lookOf(who.seed, p.role);
        const [x, z] = [s.o.x + p.x, s.o.z + p.z];
        if (Math.hypot(x - me.x, z - me.z) < 0.35) return;
        this.bodies.put(l, x, s.o.y + p.y, z, p.turn, p.pose, t / this.bodies.seconds(l.who, p.pose) + luck(i, 3), Math.hypot(x - eye.x, z - eye.z));
        under(x, s.o.y + p.y, z);
      });
    } else {
      if (!this.world.deep) this.crowd.draw(eye);
      this.animals.group.visible = !this.world.deep;
      if (!this.world.deep) this.animals.draw();
      for (const w of this.crowd.walkers) if (Math.hypot(w.x - eye.x, w.z - eye.z) < 45) under(w.x, w.y, w.z);
      if (s.at === 'platform') {
        const share = clamp(0.12 + rush(t) * 0.75, 0, 1) * (this.play.transit.arrivals('train', s.kit.p.station, t, 1, s.id).length ? 1 : 0);
        const slot = Math.floor(t / 240);
        s.kit.people.forEach((p, i) => {
          if (p.chance > share || Math.hypot(p.x - me.x, p.z - me.z) < 0.5) return;
          const l = this.lookOf(s.id * 991 + i * 17 + slot * 3);
          this.bodies.put(l, p.x, p.y, p.z, p.turn, p.pose, t / this.bodies.seconds(l.who, p.pose) + luck(i, 5), Math.hypot(p.x - eye.x, p.z - eye.z));
          under(p.x, p.y, p.z);
        });
      }
      let folk = 0;
      for (const q of this.rooms.people(me, 24)) if (folk++ < (this.level.name === 'Low' ? 14 : 40)) this.bodies.put(this.lookOf(q.seed), q.x, q.y, q.z, q.turn, q.pose, t / this.bodies.seconds(this.lookOf(q.seed).who, q.pose) + luck(q.seed), Math.hypot(q.x - eye.x, q.z - eye.z));
      this.movers.draw(eye, t, s.at === 'ride' ? { m: s.m, car: s.car, seat: s.seat } : null);
      this.fleet.begin(eye.x, eye.z);
      const car = (kind: CarKind, x: number, y: number, z: number, h: number) => Math.hypot(x - eye.x, z - eye.z) < 90 && shadows.push(x, y, z, CARS[kind].wide / 2 + 0.28, CARS[kind].long / 2 + 0.3, h, 0.72);
      for (const c of this.traffic.cars) car(c.kind, c.x, c.y, c.z, c.h);
      for (const p of this.parked) car(p.kind, p.x, p.y, p.z, p.h);
      if (s.at === 'drive') car(s.kind, me.x, me.y, me.z, me.h);
      const night = this.world.night > 0.3 || this.world.sky?.rain > 0.3 ? Math.max(this.world.night, 0.5) : 0;
      for (const c of this.traffic.cars) this.fleet.put(c.kind, c.x, c.y, c.z, c.h, c.tilt, c.colour, night, c.brake, c.joining && c.turn && Math.floor(t * 2.6) % 2 ? (c.turn === 1 ? -1 : 1) : 0, Math.hypot(c.x - eye.x, c.z - eye.z), eye);
      for (const p of this.parked) if (Math.hypot(p.x - eye.x, p.z - eye.z) < 300) this.fleet.put(p.kind, p.x, p.y, p.z, p.h, 0, paintOf(p.colour, p.kind), 0, false, 0, Math.hypot(p.x - eye.x, p.z - eye.z), eye);
      if (s.at === 'drive') this.fleet.put(s.kind, me.x, me.y, me.z, me.h, s.tilt, paintOf(s.colour, s.kind), s.lights || night ? 1 : 0, this.input.move.y < 0, this.input.move.x < -0.4 ? (Math.floor(t * 2.6) % 2 ? -1 : 0) : this.input.move.x > 0.4 && Math.floor(t * 2.6) % 2 ? 1 : 0, 5, eye);
      this.fleet.end();
      this.signals(eye, t);
      this.brollies(eye);
      for (const q of this.travels.aboard()) {
        const l = this.lookOf(q.seed, q.role);
        this.bodies.put(l, q.x, q.y, q.z, q.h, q.pose, t / this.bodies.seconds(l.who, q.pose) + luck(q.seed), Math.hypot(q.x - eye.x, q.z - eye.z), null, 0, 0, q.pitch);
      }
    }
    this.bodies.end();
    this.discs(shadows);
  }
  private readonly looks = new Map<string, Look>();
  private lookOf(seed: number, role = ''): Look {
    const key = `${seed}${role}`;
    let l = this.looks.get(key);
    if (!l) {
      if (this.looks.size > 1500) this.looks.clear();
      this.looks.set(key, (l = lookFor(person(seed), this.bodies, role)));
    }
    return l;
  }
  /** Soft dark discs that keep people on the ground. */
  private discs(at: number[]): void {
    const n = at.length / 7;
    const K = 16;
    const p = new Float32Array(n * (K + 1) * 3);
    const c = new Float32Array(n * (K + 1) * 4);
    const ix = new Uint16Array(n * K * 3);
    for (let i = 0; i < n; i++) {
      const [x, y0, z, rx, rz, h, dark] = at.slice(i * 7, i * 7 + 7);
      const y = y0 + 0.03;
      const v = i * (K + 1);
      const [s, k0] = [Math.sin(h), Math.cos(h)];
      p.set([x, y, z], v * 3);
      c[v * 4 + 3] = dark;
      for (let k = 0; k < K; k++) {
        const a = (k / K) * Math.PI * 2;
        const [u, w] = [Math.cos(a) * rx, Math.sin(a) * rz];
        p.set([x + k0 * u - s * w, y, z + s * u + k0 * w], (v + 1 + k) * 3);
        ix.set([v, v + 1 + ((k + 1) % K), v + 1 + k], (i * K + k) * 3);
      }
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(p, 3));
    g.setAttribute('color', new BufferAttribute(c, 4));
    g.setIndex(new BufferAttribute(ix, 1));
    this.shade.geometry.dispose();
    this.shade.geometry = g;
  }
  /** The lamps of traffic lights near the player, in the colour they show now. They sit in the heads that LTA has mapped. */
  private signals(eye: Vector3, t: number): void {
    const p: number[] = [];
    const c: number[] = [];
    for (const s of this.city.near('heads', eye, 190)) {
      const [ex, ez] = [eye.x - s.x, eye.z - s.z];
      const d = Math.hypot(ex, ez);
      const [fx, fz] = [Math.sin(s.heading), -Math.cos(s.heading)];
      if (d > 190 || ex * fx + ez * fz < 0) continue; // seen from behind
      const walk = s.kind === 2;
      const left = walk ? walkTime(s.light, t) : 0;
      const now = walk ? (left > 0 ? GREEN : RED) : light(s.light, t);
      if ((s.kind === 4 && now !== GREEN) || (walk && left > 0 && left < 6 && t % 1 > 0.5)) continue; // the green man blinks at the end
      const col = now === RED ? [1, 0.1, 0.07] : now === AMBER ? [1, 0.6, 0.04] : [0.08, 1, 0.42];
      const land = this.world.land(s.x, s.z);
      const step = now === RED ? (walk ? 1 : 2) : now === AMBER ? 1 : 0;
      const y = (Math.abs(land - s.y) < 0.7 ? land : s.y) + LENS[s.kind]! + step * 0.34;
      const size = Math.min(0.13 + d * 0.0006, 0.24);
      const [x, z] = [s.x + fx * 0.2, s.z + fz * 0.2];
      for (let k = 0; k < 8; k++) {
        for (const a of [null, k, k + 1]) {
          const [u, v] = a === null ? [0, 0] : [Math.cos((a * Math.PI) / 4) * size, Math.sin((a * Math.PI) / 4) * size];
          p.push(x - fz * u, y + v, z + fx * u);
          c.push(...col);
        }
      }
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(p), 3));
    g.setAttribute('color', new BufferAttribute(new Float32Array(c), 3));
    this.signalGroup.geometry.dispose();
    this.signalGroup.geometry = g;
    (this.signalGroup.material as MeshBasicMaterial).side = DoubleSide;
  }
  /** Umbrellas over people who have one. */
  private brollies(eye: Vector3): void {
    const p: number[] = [];
    const c: number[] = [];
    const one = (x: number, y: number, z: number, seed: number) => {
      const col = pick([[0.12, 0.13, 0.15], [0.55, 0.12, 0.12], [0.12, 0.28, 0.5], [0.85, 0.75, 0.3], [0.2, 0.45, 0.35], [0.8, 0.82, 0.82]], luck(seed, 9));
      for (let k = 0; k < 8; k++) {
        const [a, b] = [(k / 8) * Math.PI * 2, ((k + 1) / 8) * Math.PI * 2];
        const shade = 0.75 + 0.25 * Math.sin(a + 0.6);
        p.push(x, y + 0.24, z, x + Math.cos(b) * 0.62, y, z + Math.sin(b) * 0.62, x + Math.cos(a) * 0.62, y, z + Math.sin(a) * 0.62);
        for (let q = 0; q < 3; q++) c.push(col[0] * shade, col[1] * shade, col[2] * shade);
      }
      for (const [a, b] of [[0.012, 0], [0, 0.012]]) {
        p.push(x - a, y - 0.85, z - b, x + a, y - 0.85, z + b, x + a, y + 0.2, z + b, x - a, y - 0.85, z - b, x + a, y + 0.2, z + b, x - a, y + 0.2, z - b);
        for (let q = 0; q < 6; q++) c.push(0.2, 0.21, 0.22);
      }
    };
    for (const w of this.crowd.walkers) if (w.umbrella && Math.hypot(w.x - eye.x, w.z - eye.z) < 90) one(w.x, w.y + 1.92 * w.look.size, w.z, w.seed);
    if (this.world.sky?.rain > 0.08 && this.life.has('umbrella') && this.spot.at === 'street') one(this.me.x, this.me.y + 1.95, this.me.z, 4);
    let m = this.umbrellas.children[0] as Mesh | undefined;
    if (!m) {
      m = new Mesh(new BufferGeometry(), new MeshBasicMaterial({ vertexColors: true, side: DoubleSide }));
      m.frustumCulled = false;
      this.umbrellas.add(m);
    }
    m.visible = p.length > 0;
    if (!p.length) return;
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(p), 3));
    g.setAttribute('color', new BufferAttribute(new Float32Array(c), 3));
    m.geometry.dispose();
    m.geometry = g;
  }

  async photo(): Promise<void> {
    if (this.photos.length >= 12) this.photos.shift();
    const url = await new Promise<string>((ok) => (this.shotWanted = ok));
    this.photos.push({ at: this.clock.t, place: this.where(), url });
    this.sound.play('shutter');
    this.hud.toast('Photo saved in Photos.');
    this.onPhone();
  }

  // ---- the loop ----
  private readonly tick = (now: number): void => {
    requestAnimationFrame(this.tick);
    if (this.manual) return;
    const gap = Math.min(250, now - this.last);
    this.last = now;
    if (this.attract) return this.turn(now / 1000);
    if (!this.running) return;
    this.step(gap / 1000);
    this.world.pace(gap);
  };

  /** Draw one person on a small canvas, for the character screen. */
  async portrait(look: Look, c: HTMLCanvasElement): Promise<void> {
    const b = this.bodies;
    for (let i = 0; i < 120; i++) {
      b.begin(0, 0);
      b.put(look, 0, 0, 0, Math.PI, 'idle', 0.2, 1);
      const there = b.drawn > 0;
      b.end();
      if (there) break;
      await new Promise((r) => setTimeout(r, 50));
      if (!c.isConnected) return;
    }
    const [w, h] = [c.width, c.height];
    const scene = new Scene();
    const key = new DirectionalLight(0xfff0dc, 2.6);
    key.position.set(-1.5, 2.6, 3);
    const rim = new DirectionalLight(0x9fd0e0, 1.4);
    rim.position.set(2, 2, -2.5);
    scene.add(b, key, rim, new AmbientLight(0xffffff, 1.1));
    const cam = new PerspectiveCamera(24, w / h, 0.1, 20);
    cam.position.set(0.5, 1.15, 4.8);
    cam.lookAt(0, 0.92, 0);
    const r = this.world.renderer;
    const target = new WebGLRenderTarget(w, h, { samples: 4, colorSpace: SRGBColorSpace });
    r.setRenderTarget(target);
    r.setClearColor(0x000000, 0);
    r.clear();
    r.render(scene, cam);
    const px = new Uint8Array(w * h * 4);
    r.readRenderTargetPixels(target, 0, 0, w, h, px);
    r.setRenderTarget(null);
    target.dispose();
    this.world.scene.add(b);
    b.begin(0, 0);
    b.end();
    const out = new ImageData(w, h);
    for (let y = 0; y < h; y++) out.data.set(px.subarray((h - 1 - y) * w * 4, (h - y) * w * 4), y * w * 4);
    c.getContext('2d')!.putImageData(out, 0, 0);
  }
  /** Marina Bay at nightfall, seen from the water. */
  turn(s: number): void {
    const cam = this.world.camera;
    const a = this.calm ? 0 : Math.sin(s * 0.03);
    cam.position.set(860 + a * 60, 24, 180 + a * 190);
    cam.lookAt(-60, 74, 420);
    if (cam.fov !== 48) {
      cam.fov = 48;
      cam.updateProjectionMatrix();
    }
    this.world.indoors = this.world.deep = false;
    this.world.frame(19.27 * 3600, 9);
    this.frames++;
  }

  step(real: number): void {
    const dt = Math.min(0.05, real);
    this.input.blocked = dialogOpen() || this.paused;
    this.input.poll();
    if (this.paused) return this.render(0);
    const still = this.me.v < 0.1;
    this.clock.rate = this.input.on('hurry') && still && this.spot.at !== 'captain' ? 45 : 1;
    const game = this.clock.step(real);
    const t = this.clock.t;
    this.newDay();
    const w = weather(t);
    const s = this.spot;
    const out = s.at === 'street' || s.at === 'drive';
    this.life.step(game, s.at === 'ride' || s.at === 'flight' || s.at === 'boat' || this.seated ? 1 : this.me.v > 2.6 && s.at !== 'drive' ? 4 : this.me.v > 0.2 ? 2 : 1.2, out && !this.within ? w.temp : 26, s.at === 'street' && !this.within && !this.life.has('umbrella') && !this.world.deep ? w.rain : 0);
    const ph = this.life.phone;
    ph.battery = clamp(ph.battery + (s.at === 'room' && s.info.kind === 'home' ? game / 60 : -(game / 3600) * (this.phoneOpen ? 9 : 2.2)), 0, 100);
    if (ph.battery <= 0 && this.phoneOpen) this.togglePhone(false);
    this.me.blend = Math.max(0, this.me.blend - dt * 5);
    this.me.phase += GOING.test(this.me.pose) ? (this.me.v * dt) / this.bodies.stride(this.life.look, this.me.pose) : dt / this.bodies.seconds(this.life.look.who, this.me.pose);
    this.me.oldPhase += GOING.test(this.me.old) ? (this.me.v * dt) / this.bodies.stride(this.life.look, this.me.old) : dt / this.bodies.seconds(this.life.look.who, this.me.old);
    // everything that is in the way of cars and buses
    const blocks: Block[] = [];
    this.crowd.blocks(blocks);
    this.movers.blocks(blocks);
    if (s.at === 'street') blocks.push({ x: this.me.x, y: this.me.y, z: this.me.z, h: this.me.h, v: this.me.v, long: 0.6, wide: 0.6, person: true });
    if (s.at === 'drive') blocks.push({ x: this.me.x, y: this.me.y, z: this.me.z, h: this.me.h, v: this.me.v, long: CARS[s.kind].long, wide: CARS[s.kind].wide, person: false });
    const others = [...blocks];
    for (const c of this.traffic.cars) others.push({ x: c.x, y: c.y, z: c.z, h: c.h, v: c.v, long: CARS[c.kind].long, wide: CARS[c.kind].wide, person: false });
    const inside = s.at === 'room' && !s.real;
    mood.uYou.value.set(this.me.x, this.me.y, this.me.z);
    if (s.at === 'street' && this.surface.ready(this.me.x, this.me.z)) {
      this.rooms.update(this.me, true, performance.now(), !this.settled);
      this.settled = true;
    } else if (s.at !== 'room' && s.at !== 'flight' && s.at !== 'boat') this.rooms.update(this.me, s.at === 'drive' && Math.abs(s.v) < 3, performance.now());
    this.within = s.at === 'street' ? this.rooms.where(this.me) : null;
    this.world.covered = !!this.within;
    if (!inside) this.movers.step(Math.min(0.1, game), t, s.at === 'ride' ? s.m.cars[s.car] : this.me, this.city, others.filter((b) => b.long !== 12), s.at === 'ride' ? s.m.key : null);
    if (s.at === 'ride') this.rideStep(dt);
    else if (s.at === 'flight') this.travels.flight(dt);
    else if (s.at === 'boat') this.travels.boat();
    else {
      this.lastTurn = s.at === 'captain' ? this.lastTurn : null;
      if (s.at === 'drive') this.driveStep(dt);
      else if (s.at === 'captain') this.captainStep(dt);
      else this.walkStep(dt);
    }
    const cam = this.world.camera.position;
    const [fx, fz] = [Math.sin(this.cam.yaw), -Math.cos(this.cam.yaw)];
    const hidden = (x: number, z: number) => {
      const [dx, dz] = [x - cam.x, z - cam.z];
      return (dx * fx + dz * fz) / (Math.hypot(dx, dz) || 1) < 0.35;
    };
    if (!inside && !this.world.deep && s.at !== 'room' && s.at !== 'flight' && s.at !== 'boat') {
      this.traffic.grip = 1 - w.rain * 0.25;
      const honks = this.traffic.honks;
      this.traffic.step(Math.min(0.1, game), t, this.me, blocks, (l) => {
        const q = { x: 0, y: 0, z: 0 };
        l.track.place(l.stop, q);
        for (const c of this.city.near('cross', q, 9)) if (c.zebra && Math.hypot(c.x - q.x, c.z - q.z) < 9 && (t - c.busy < 0.7 || (s.at === 'street' && Math.hypot(this.me.x - c.x, this.me.z - c.z) < 4.5))) return true;
        return false;
      }, hidden);
      if (this.traffic.honks > honks) this.sound.play('horn');
      const st = this.nearestStationCached();
      const busy = clamp(1.15 - st.d / 900, 0.35, 1.1);
      this.crowd.step(Math.min(0.1, game), t, this.me, w.rain, this.traffic.cars, hidden, st.name, busy);
      if (s.at === 'street') this.animals.step(Math.min(0.1, game), hourOf(t), this.me, w.rain);
    }
    this.slow -= real;
    if (this.slow <= 0) {
      this.slow = 0.22;
      const where = this.outdoors();
      if (s.at !== 'flight' && s.at !== 'boat') void this.city.around(where, s.at === 'ride' || s.at === 'drive' || s.at === 'captain' ? 520 : 330);
      this.city.trim(where, 1900);
      if (this.frames % 3 === 0) this.survey();
      if (s.at === 'street' || s.at === 'drive' || s.at === 'captain') this.fronts.update(this.placesNear, this.me, (x, z) => this.world.land(x, z));
      const date = dateOf(t);
      this.festive.update(this.world.camera.position, date.getUTCMonth() + 1, date.getUTCDate(), this.world.city.version, () => this.world.posts());
      this.look();
      if (s.at === 'street' || s.at === 'drive') this.surface.warm(this.me.x, this.me.z);
      this.guideStep();
      this.hud.update(t, w.name, w.temp, this.where(), s.at === 'drive' ? Math.abs(s.v) * 3.6 : s.at === 'captain' ? s.v * 3.6 : s.at === 'ride' ? s.m.v * 3.6 : s.at === 'flight' || s.at === 'boat' ? this.travels.speed() * 3.6 : null);
      if (s.at === 'platform') s.kit.show(t);
      this.social.step(t, (f, x) => this.message(f, x));
      this.errands(t);
      if (this.onSlow) this.onSlow();
      if (w.thunder && t > this.thunderAt) {
        this.thunderAt = t + 9 + Math.random() * 25;
        if (!inside && !this.world.deep) (this.world.flash = 1), setTimeout(() => this.sound.play('thunder'), 500 + Math.random() * 1800);
      }
      const advice = this.life.advice(t);
      if (advice && t > this.advised) {
        this.advised = t + 1500;
        this.hud.toast(advice);
      }
      if (this.clock.t - this.saveAt > 300 && this.clock.rate === 1) {
        if (this.saveAt) this.save('auto');
        this.saveAt = this.clock.t;
      }
      const green = this.closestPark();
      this.sound.update({ traffic: clamp(this.traffic.cars.length / this.level.cars, 0, 1) * (this.world.deep ? 0 : 1), crowd: inside ? 0.7 : clamp(this.crowd.walkers.length / 40, 0, 1), rain: w.rain, park: green, hour: hourOf(t), indoors: inside ? s.info.kind : '', tunnel: this.world.deep, train: s.at === 'ride' && s.m.service.kind === 'train' ? 1 : 0, bus: (s.at === 'ride' && s.m.service.kind === 'bus') || s.at === 'captain' ? 1 : 0, car: s.at === 'drive' || s.at === 'boat' ? 1 : 0, jet: s.at === 'flight' ? 1 : clamp((this.planes?.loud ?? []).reduce((m, q) => Math.max(m, 1 - Math.hypot(q.x - this.me.x, q.y - this.me.y, q.z - this.me.z) / 700), 0), 0, 1) * (inside ? 0.2 : 1), speed: s.at === 'ride' ? s.m.v : s.at === 'flight' || s.at === 'boat' ? this.travels.speed() : this.me.v, roof: s.at === 'street' && w.rain > 0 && this.surface.roof(this.me.x, this.me.y, this.me.z), night: this.world.night }, performance.now() / 1000);
    }
    this.render(dt);
  }
  onSlow: (() => void) | null = null;
  private advised = 0;
  private stationAt = { x: 1e9, z: 0, v: { i: 0, d: 0, name: '' } };
  private nearestStationCached() {
    if (Math.hypot(this.me.x - this.stationAt.x, this.me.z - this.stationAt.z) > 50) this.stationAt = { x: this.me.x, z: this.me.z, v: this.nearestStation() };
    return this.stationAt.v;
  }
  private parkAt = { x: 1e9, z: 0, v: 0 };
  private closestPark(): number {
    if (Math.hypot(this.me.x - this.parkAt.x, this.me.z - this.parkAt.z) > 40) {
      const p = this.closest(['park'], this.me, 400, false);
      this.parkAt = { x: this.me.x, z: this.me.z, v: p ? 1 - Math.hypot(p.x - this.me.x, p.z - this.me.z) / 400 : 0.05 };
    }
    return this.parkAt.v;
  }
  private errands(t: number): void {
    this.parked = this.parked.filter((p) => t < p.until);
    if (this.food && t > this.food.at) {
      const f = this.food;
      this.food = null;
      if (this.spot.at === 'room' && this.spot.info.kind === 'home') {
        this.life.need.food = clamp(this.life.need.food + f.food, 0, 100);
        this.life.need.mood = clamp(this.life.need.mood + f.mood, 0, 100);
        this.sound.play('ring');
        this.hud.toast(`Your food is here: ${f.name}. Delicious.`);
      } else {
        this.life.bag.push({ item: { id: 'delivery', name: f.name, price: 0, food: f.food, mood: f.mood, keep: true, kind: 'food' }, left: 1 });
        this.message('Food delivery', `Your ${f.name} was left at your door.`);
      }
    }
  }

  /** Platform doors slide open where the train's doors stand open. */
  private gates(): void {
    const s = this.spot;
    const all: [number, number, number, number, number][] = [];
    if (s.at === 'platform' || s.at === 'ride') {
      const eye = this.world.camera.position;
      for (const m of this.movers.list.values()) {
        if (m.service.kind !== 'train' || m.at.at < 0 || m.open < 0.05 || m.away > 160) continue;
        const plat = this.play.platforms[m.service.stops[m.at.at].plat];
        m.vehicle.coaches.forEach((c, car) => c.doors.forEach((d) => {
          if (Math.sign(d.x) !== m.side) return;
          const w = this.movers.world(m, car, d.x + m.side * 0.35, 0, d.z);
          const away = Math.hypot(w.x - eye.x, w.z - eye.z);
          if (away < 60) all.push([away, w.x, plat.y, w.z, d.w * 0.52 * m.open]);
        }));
      }
    }
    all.sort((a, b) => a[0] - b[0]).slice(0, 24).forEach(([, x, y, z, r], i) => mood.uGate.value[i].set(x, y, z, r));
    mood.uGates.value = Math.min(24, all.length);
  }
  render(dt: number): void {
    this.camera(dt);
    const s = this.spot;
    this.gates();
    this.world.lamp = s.at === 'room' ? (s.info.kind === 'lounge' ? 0.25 + this.world.night * 0.9 : s.real ? 1.5 : 0.1 + this.world.night * 0.9) : s.at === 'ride' ? 1.1 : s.at === 'platform' ? 0.9 : s.at === 'flight' && this.cam.first ? this.travels.dim() : 0;
    this.draw(this.clock.t);
    this.world.frame(this.clock.t, s.at === 'drive' || s.at === 'ride' || s.at === 'flight' ? 9 : 5);
    this.frames++;
    if (this.shotWanted) {
      const src = this.world.canvas;
      const k = document.createElement('canvas');
      const f = this.finder();
      const r = src.width / (src.clientWidth || 1);
      const [x, y, w, h] = f ? [f.left * r, f.top * r, f.width * r, f.height * r] : [0, 0, src.width, src.height];
      const size = 480 / Math.max(w, h);
      [k.width, k.height] = [Math.round(w * size), Math.round(h * size)];
      const g = k.getContext('2d')!;
      if (this.lens?.night) g.filter = 'brightness(1.7) contrast(1.05)';
      g.drawImage(src, x, y, w, h, 0, 0, k.width, k.height);
      this.shotWanted(k.toDataURL('image/jpeg', 0.72));
      this.shotWanted = null;
    }
  }
}
const BUS_FRONT = 4.95;
/** Movements that go somewhere. */
/** Height of the lowest glass above the foot of each kind of traffic light. */
const LENS = [2.39, 5.39, 2.19, 2.39, 2.39];
const GOING = /^(walk|slow|stroll|cool|fast|run)/;
export { JOBS, shopName_ };
