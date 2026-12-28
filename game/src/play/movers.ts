/** The trains and buses near the player, as real vehicles with doors, seats and passengers. */
import { Group, type Vector3 } from 'three';
import type { Bodies, Look } from './bodies';
import type { CityData } from './citydata';
import { lookFor } from './crowd';
import type { Block } from './traffic';
import { board } from './rooms';
import { busOf } from './makes';
import { BUS_LONG, busCoach, type Coach, trainCar, Vehicle } from './vehicles';
import { clamp, luck } from '../sim/core';
import { AMBER, light, type Light, RED } from '../sim/lights';
import { person } from '../sim/people';
import { crowd, LINE_COLOUR, type Service, type Transit, type Trip, type Where } from '../sim/transit';
import { Mesh, MeshBasicMaterial, PlaneGeometry } from 'three';

export interface CarAt { x: number; y: number; z: number; h: number; p: number }
export interface Mover { key: string; trip: Trip; service: Service; at: Where; vehicle: Vehicle; cars: CarAt[]; side: number; open: number; rate: number; away: number; v: number; /** Seconds it has stood still behind something, or, below zero, seconds in which it squeezes past. */ stuck: number }

const q = { x: 0, y: 0, z: 0 };
const r = { x: 0, y: 0, z: 0 };
const angle = (a: number, b: number) => Math.atan2(Math.sin(a - b), Math.cos(a - b));

export class Movers {
  readonly list = new Map<string, Mover>();
  readonly group = new Group();
  /** Seconds that the bus the player is on is told to wait. */
  hold: string | null = null;
  reach = 420;
  private near: { s: Service; spans: [number, number][] }[] = [];
  private readonly box = new Map<Service, [number, number, number, number]>();
  private scanAt = { x: 1e9, z: 0, t: -1e9 };
  private readonly coaches = new Map<string, Coach>();
  private readonly spare = new Map<string, Vehicle[]>();
  private readonly folk = new Map<number, Look>();

  constructor(private readonly transit: Transit, private readonly bodies: Bodies) {
    for (const s of transit.services) {
      const p = s.track.p;
      let [a, b, c, d] = [Infinity, -Infinity, Infinity, -Infinity];
      for (let i = 0; i < p.length; i += 3) [a, b, c, d] = [Math.min(a, p[i]), Math.max(b, p[i]), Math.min(c, p[i + 2]), Math.max(d, p[i + 2])];
      this.box.set(s, [a, b, c, d]);
    }
  }
  private coach(key: string, make: () => Coach): Coach {
    let c = this.coaches.get(key);
    if (!c) this.coaches.set(key, (c = make()));
    return c;
  }
  /** For example "SBS Transit, double-deck electric bus by BYD". */
  tell(s: Service, dep: number): string {
    const { make, electric } = this.bus(s, dep);
    return `${s.by ? `${s.by}, ` : ''}${s.double ? 'double-deck' : 'single-deck'} ${electric ? 'electric ' : ''}bus by ${make}`;
  }
  /** The make of the bus on this trip, and whether it is electric. */
  bus(s: Service, dep: number): { make: string; electric: boolean } {
    return busOf(s.double, luck(s.id, Math.round(dep / 60) % 1440, 91));
  }
  private build(s: Service, dep: number): Vehicle {
    const { electric } = s.kind === 'bus' ? this.bus(s, dep) : { electric: false };
    const kind = s.kind === 'bus' ? `${s.double ? 'double' : 'single'}${electric ? 'E' : ''}` : s.line;
    const old = this.spare.get(kind)?.pop();
    const v = old ?? new Vehicle(s.kind, s.kind === 'bus' ? [this.coach(kind, () => busCoach(s.double, electric))] : Array.from({ length: s.cars }, (_, i) => this.coach(`${s.line}${i === 0 ? 'F' : i === s.cars - 1 ? 'B' : 'M'}`, () => trainCar(s.line, i === 0, i === s.cars - 1))));
    v.userData.kind = kind;
    // the sign with the number or destination
    for (const g of [...v.cars[0].children]) if (g.userData.sign) g.removeFromParent();
    const text = s.kind === 'bus' ? `${s.line}   ${s.to}` : s.to.replace(' (loop)', '');
    const m = new Mesh(new PlaneGeometry(s.kind === 'bus' ? 2 : 1.7, 0.27), board(text, '#101315', '#ffb52e', 7));
    const c = v.coaches[0];
    m.position.set(0, s.kind === 'bus' ? 2.36 : 2.16, -c.long / 2 - 0.06);
    m.rotation.y = Math.PI;
    m.userData.sign = true;
    v.cars[0].add(m);
    if (s.kind === 'bus') {
      const side = new Mesh(new PlaneGeometry(0.8, 0.3), board(s.line, '#101315', '#ffb52e', 2.7));
      side.position.set(-c.half - 0.02, 2.18, -c.long / 2 + 2.3);
      side.rotation.y = -Math.PI / 2;
      side.userData.sign = true;
      const back = new Mesh(new PlaneGeometry(electric ? 1.7 : 0.9, 0.26), electric ? board(`${s.line}   ${s.to}`, '#123a2b', '#ffffff', 6.5) : board(s.line, '#101315', '#ffb52e', 3.4));
      back.position.set(0, 2.12, c.long / 2 + 0.05);
      back.userData.sign = true;
      v.cars[0].add(side, back);
      if (s.double) {
        const lamp = new Mesh(new PlaneGeometry(0.07, 0.07), new MeshBasicMaterial({ color: 0x3fd06a }));
        lamp.position.set(0.3, 1.68, c.long / 2 - 2.45);
        lamp.rotation.y = Math.PI;
        lamp.userData.sign = true;
        v.userData.stairs = lamp;
        v.cars[0].add(lamp);
      }
    }
    return v;
  }

  /** The real height of the road surface at a place. */
  ground: (x: number, y: number, z: number) => number = (_, y) => y;
  /** Which services pass near here, and on which stretch of their line. */
  private scan(p: { x: number; z: number }): void {
    const R = this.reach + 160;
    this.near = [];
    for (const [s, [a, b, c, d]] of this.box) {
      if (p.x < a - R || p.x > b + R || p.z < c - R || p.z > d + R) continue;
      const spans: [number, number][] = [];
      const t = s.track;
      for (let i = 0; i + 1 < t.at.length; i++) {
        const [x0, z0, x1, z1] = [t.p[i * 3], t.p[i * 3 + 2], t.p[i * 3 + 3], t.p[i * 3 + 5]];
        const [dx, dz] = [x1 - x0, z1 - z0];
        const k = clamp(((p.x - x0) * dx + (p.z - z0) * dz) / (dx * dx + dz * dz || 1), 0, 1);
        if (Math.hypot(p.x - x0 - dx * k, p.z - z0 - dz * k) > R) continue;
        const last = spans[spans.length - 1];
        const len = t.at[i + 1] - t.at[i];
        // only the part of a long straight that is really near
        const mid = t.at[i] + k * len;
        const [lo, hi] = [Math.max(t.at[i], mid - R), Math.min(t.at[i + 1], mid + R)];
        if (last && lo - last[1] < 5) last[1] = hi;
        else spans.push([lo, hi]);
      }
      if (spans.length) this.near.push({ s, spans });
    }
  }

  step(dt: number, t: number, p: { x: number; y: number; z: number }, city: CityData, blocks: Block[], keep: string | null): void {
    if (Math.hypot(p.x - this.scanAt.x, p.z - this.scanAt.z) > 90) {
      this.scan(p);
      this.scanAt = { x: p.x, z: p.z, t };
    }
    const seen = new Set<string>();
    for (const { s, spans } of this.near) {
      for (const trip of this.transit.running(s, t, 90)) {
        const key = this.transit.key(s, trip.dep);
        const w = this.transit.where(trip, t);
        const size = (s.cars * s.carM) / 2;
        if (key !== keep && !spans.some(([a, b]) => w.m > a - size && w.m < b + size)) continue;
        seen.add(key);
        let m = this.list.get(key);
        if (!m) {
          if (s.kind === 'bus' && this.list.size > 34) continue;
          const vehicle = this.build(s, trip.dep);
          m = { key, trip, service: s, at: w, vehicle, cars: Array.from({ length: s.kind === 'bus' ? 1 : s.cars }, () => ({ x: 0, y: 0, z: 0, h: 0, p: 0 })), side: 1, open: 0, rate: 1, away: 0, v: 0, stuck: 0 };
          this.list.set(key, m);
          this.group.add(vehicle);
        }
        m.at = w;
        if (s.kind === 'bus') this.drive(m, dt, t, city, blocks);
        this.place(m, dt);
        m.away = Math.hypot(m.cars[0].x - p.x, m.cars[0].z - p.z);
      }
    }
    for (const [key, m] of this.list) {
      if (seen.has(key)) continue;
      this.list.delete(key);
      m.vehicle.removeFromParent();
      const kind = m.vehicle.userData.kind as string;
      const l = this.spare.get(kind);
      if (l) l.push(m.vehicle);
      else this.spare.set(kind, [m.vehicle]);
    }
  }

  /** A bus follows its timetable, but its clock stands still while something is in the way: then it really runs late, also on the phone. */
  private drive(m: Mover, dt: number, t: number, city: CityData, blocks: Block[]): void {
    const c = m.cars[0];
    let gap = 60;
    let red = 60;
    const free = m.stuck < 0; // nobody could move: this one goes first
    if (m.at.v > 0.2) {
      const [s, k] = [Math.sin(c.h), Math.cos(c.h)];
      for (const b of blocks) {
        if (free && !b.person) continue;
        const [dx, dz] = [b.x - c.x, b.z - c.z];
        const f = dx * s - dz * k;
        if (f < 1 || f > 45 || Math.abs(b.y - c.y) > 3) continue;
        if (Math.abs(dx * k + dz * s) > 1.3 + b.wide / 2 || (!b.person && Math.cos(b.h - c.h) < -0.4)) continue;
        gap = Math.min(gap, f - BUS_LONG / 2 - (b.person ? 0.8 : b.long / 2) + (b.person ? 0 : b.v * 0.8));
      }
      // buses queue behind each other at a stop
      for (const o of this.list.values()) {
        if (free || o === m || o.service.kind !== 'bus') continue;
        const [dx, dz] = [o.cars[0].x - c.x, o.cars[0].z - c.z];
        const f = dx * s - dz * k;
        if (f > 3 && f < 45 && Math.abs(dx * k + dz * s) < 2.4 && Math.abs(o.cars[0].y - c.y) < 3 && Math.cos(o.cars[0].h - c.h) > 0.5) gap = Math.min(gap, f - BUS_LONG + o.v * 0.8);
      }
      // one pole can carry two lights: one for straight on, and one for turning right
      const ahead = new Map<number, { f: number; l: Light }[]>();
      for (const g of city.near('signals', c, 50)) {
        const [dx, dz] = [g.x - c.x, g.z - c.z];
        const f = dx * s - dz * k;
        if (f < BUS_LONG / 2 - 1 || f > 48 || Math.abs(dx * k + dz * s) > 7 || Math.abs(g.y - c.y) > 3 || Math.cos(g.heading - c.h) < 0.7) continue;
        ahead.set(g.light.junction, [...(ahead.get(g.light.junction) ?? []), { f, l: g.light }]);
      }
      for (const list of ahead.values()) {
        list.sort((a, b) => a.l.phase - b.l.phase);
        const right = angle(m.service.track.place(Math.min(m.service.track.length, m.at.m + list[0].f + 32), q), c.h) > 0.6;
        const { f, l } = right ? list[list.length - 1] : list[0];
        const now = light(l, t);
        if (now === RED || (now === AMBER && f > 22)) red = Math.min(red, f - BUS_LONG / 2 - 1.5);
      }
    }
    if (free) m.stuck = Math.min(0, m.stuck + dt);
    else if (m.rate < 0.05 && gap < 3.5 && gap < red && m.key !== this.hold) m.stuck = m.stuck > 18 ? -7 : m.stuck + dt;
    else m.stuck = Math.max(0, m.stuck - dt);
    gap = Math.min(gap, red);
    const safe = Math.sqrt(2 * 1.7 * Math.max(0, gap - 2.2));
    const late = this.transit.late.get(m.key) ?? 0;
    const want = m.key === this.hold ? 0 : m.at.v > safe ? safe / m.at.v : late > 45 && gap > 30 ? 1.12 : 1;
    m.rate += clamp(want - m.rate, -3 * dt, 0.8 * dt);
    if (m.rate !== 1) this.transit.late.set(m.key, Math.max(0, late + (1 - m.rate) * dt));
    m.v = m.at.v * m.rate;
  }

  /** A bus that the player drives. It is not part of the timetable. */
  make(s: Service): Mover {
    const vehicle = this.build(s, 0);
    this.group.add(vehicle);
    return { key: 'mine', trip: { service: s, dep: 0, n: 1 }, service: s, at: { m: 0, v: 0, at: -1, next: 0, doors: 0 }, vehicle, cars: [{ x: 0, y: 0, z: 0, h: 0, p: 0 }], side: -1, open: 0, rate: 1, away: 0, v: 0, stuck: 0 };
  }
  set(m: Mover, dt: number): void {
    this.place(m, dt);
  }

  private place(m: Mover, dt: number): void {
    const s = m.service;
    const bus = s.kind === 'bus';
    const n = m.cars.length;
    const wheel = bus ? 3 : s.carM * 0.34;
    m.cars.forEach((c, i) => {
      const at = m.at.m + (bus ? 0 : (n / 2 - i - 0.5) * s.carM);
      s.track.place(at + wheel, q);
      s.track.place(at - wheel, r);
      const h = Math.atan2(q.x - r.x, -(q.z - r.z));
      c.x = (q.x + r.x) / 2;
      if (bus) {
        [q.y, r.y] = [this.ground(q.x, q.y, q.z), this.ground(r.x, r.y, r.z)];
        // small steps between road pieces are swallowed by the springs
        if (dt && c.y && Math.abs((q.y + r.y) / 2 + 0.36 - c.y) < 1.5) {
          const [mid, tilt] = [(q.y + r.y) / 2 + 0.36, q.y - r.y];
          const y = c.y + clamp(mid - c.y, -1.6 * dt, 1.6 * dt);
          const p = Math.tan(c.p) * wheel * 2;
          const k = p + clamp(tilt - p, -1.2 * dt, 1.2 * dt);
          [q.y, r.y] = [y - 0.36 + k / 2, y - 0.36 - k / 2];
        }
      }
      c.y = (q.y + r.y) / 2 + (bus ? 0.36 : 1.1);
      c.z = (q.z + r.z) / 2;
      const jump = Math.abs(angle(h, c.h)) > 1 || !dt;
      c.h = bus && !jump ? c.h + clamp(angle(h, c.h), -1.4 * dt, 1.4 * dt) : h;
      c.p = Math.atan2(q.y - r.y, wheel * 2);
      const g = m.vehicle.cars[i];
      g.position.set(c.x, c.y, c.z);
      g.rotation.set(c.p, -c.h, 0, 'YXZ');
    });
    if (m.at.at >= 0) m.side = bus ? -1 : s.stops[m.at.at].right ? 1 : -1;
    m.open = m.at.doors;
    m.vehicle.doors(m.open, m.side);
    if (!bus) m.v = m.at.v;
  }
  /** From a place inside a car to a place in the world. */
  world(m: Mover, car: number, lx: number, ly: number, lz: number): { x: number; y: number; z: number; h: number } {
    const c = m.cars[car];
    const [s, k] = [Math.sin(c.h), Math.cos(c.h)];
    const f = -lz; // metres towards the front
    return { x: c.x + k * lx + s * f * Math.cos(c.p), y: c.y + ly + Math.sin(c.p) * f, z: c.z + s * lx - k * f * Math.cos(c.p), h: c.h };
  }
  local(m: Mover, car: number, x: number, z: number): { x: number; z: number } {
    const c = m.cars[car];
    const [dx, dz] = [x - c.x, z - c.z];
    return { x: dx * Math.cos(c.h) + dz * Math.sin(c.h), z: -(dx * Math.sin(c.h) - dz * Math.cos(c.h)) };
  }
  /** The nearest open door to someone standing outside. */
  door(p: { x: number; y: number; z: number }, reach = 2.6): { m: Mover; car: number; door: number; d: number } | null {
    let best: { m: Mover; car: number; door: number; d: number } | null = null;
    for (const m of this.list.values()) {
      if (m.open < 0.7 || m.at.at < 0 || m.at.at === m.service.stops.length - 1) continue;
      m.vehicle.coaches.forEach((c, car) => c.doors.forEach((d, door) => {
        if (Math.sign(d.x) !== m.side) return;
        const w = this.world(m, car, d.x, 0, d.z);
        const g = Math.hypot(w.x - p.x, w.z - p.z);
        if (g < (best?.d ?? reach) && Math.abs(w.y - p.y) < 1.6) best = { m, car, door, d: g };
      }));
    }
    return best;
  }

  private look(seed: number): Look {
    let l = this.folk.get(seed);
    if (!l) {
      if (this.folk.size > 3000) this.folk.clear();
      let who = person(seed);
      for (let i = 1; who.age < 8 && i < 4; i++) who = person(seed + i * 7919);
      this.folk.set(seed, (l = lookFor(who, this.bodies)));
    }
    return l;
  }
  /** Who sits in a seat now: the same person from one stop to the next. */
  taken(m: Mover, car: number, seat: number, t: number): boolean {
    const leg = Math.max(0, m.at.next - 1);
    const c = crowd(m.service, m.trip.n, m.service.stops[leg].m, t);
    return luck(m.service.id, m.trip.n, car * 100 + seat, Math.floor((leg + (seat % 5)) / 5)) < Math.min(0.96, c * 1.02);
  }
  draw(eye: Vector3, t: number, mine: { m: Mover; car: number; seat: number } | null): number {
    let n = 0;
    // the player's own vehicle first, then the nearest: the number of people is limited
    for (const m of [...this.list.values()].sort((a, b) => (a === mine?.m ? -1 : b === mine?.m ? 1 : a.away - b.away))) {
      if (m.away > 150 && m !== mine?.m) continue;
      const bus = m.service.kind === 'bus';
      const c = crowd(m.service, m.trip.n, m.service.stops[Math.max(0, m.at.next - 1)].m, t);
      const lamp = m.vehicle.userData.stairs as Mesh | undefined; // green: there are seats upstairs
      if (lamp) (lamp.material as MeshBasicMaterial).color.setHex(c < 0.92 ? 0x3fd06a : 0xe0392b);
      const near = m.cars.map((q, i) => [i, Math.hypot(q.x - eye.x, q.z - eye.z)] as const).sort((a, b) => a[1] - b[1]).map(([i]) => i);
      near.forEach((car) => {
        const coach = m.vehicle.coaches[car];
        const at = m.cars[car];
        const away = Math.hypot(at.x - eye.x, at.z - eye.z);
        if (away > (m === mine?.m ? 60 : 38)) return;
        coach.seats.forEach((s, i) => {
          if (n > 150 || (m === mine?.m && car === mine.car && i === mine.seat) || !this.taken(m, car, i, t)) return;
          const w = this.world(m, car, s.x, s.y, s.z);
          const seed = m.service.id * 50021 + m.trip.n * 997 + car * 100 + i + Math.floor((Math.max(0, m.at.next - 1) + (i % 5)) / 5) * 31;
          this.bodies.put(this.look(seed), w.x, w.y, w.z, w.h + s.turn, 'sit', t / 6 + luck(seed), Math.hypot(w.x - eye.x, w.z - eye.z));
          n++;
        });
        if (c > 0.7) coach.stand.forEach((s, i) => {
          if (n > 170 || luck(m.service.id, m.trip.n, i, car, Math.max(0, m.at.next - 1)) > (c - 0.7) * 0.85) return;
          const w = this.world(m, car, s.x, s.y, s.z);
          const seed = m.service.id * 50021 + m.trip.n * 997 + car * 100 + i + 7777 + m.at.next * 13;
          this.bodies.put(this.look(seed), w.x, w.y, w.z, w.h + s.turn, luck(seed, 1) < 0.6 ? 'phone' : 'idle', t / 5 + luck(seed), Math.hypot(w.x - eye.x, w.z - eye.z));
          n++;
        });
        if (bus) {
          const w = this.world(m, car, 0.62, 0.05, -coach.long / 2 + 1.0);
          this.bodies.put(this.look(m.service.id * 7 + 3), w.x, w.y, w.z, w.h, 'sit', 0, away);
        }
      });
    }
    return n;
  }
  blocks(out: Block[], skip: Mover | null = null): void {
    for (const m of this.list.values()) if (m.service.kind === 'bus' && m !== skip) out.push({ x: m.cars[0].x, y: m.cars[0].y, z: m.cars[0].z, h: m.cars[0].h, v: m.v, long: BUS_LONG, wide: 2.5, person: false });
  }
}
export { LINE_COLOUR };
