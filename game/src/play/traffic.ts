/** Cars around the player. They keep to lanes, hold their distance, stop at lights and for people. Farther away, traffic is only a number. */
import type { CityData, Lane } from './citydata';
import { clamp, dayKind, hourOf, luck, Track } from '../sim/core';
import { AMBER, GREEN, light, RED } from '../sim/lights';
import { rush } from '../sim/transit';
import { makeOf, privateCar } from './makes';
import { type CarKind, CARS, paintOf } from './vehicles';

export interface Car { id: number; kind: CarKind; /** The make, in words. */ make: string; colour: number; lane: Lane; path: Track; s: number; v: number; next: Lane | null; turn: number; joining: boolean; x: number; y: number; z: number; h: number; tilt: number; brake: boolean; stuck: number; ghost: number; pace: number; honk: number }
/** Something to stop for: a person, a bus, the player. */
export interface Block { x: number; y: number; z: number; h: number; v: number; long: number; wide: number; person: boolean }

const q = { x: 0, y: 0, z: 0 };
export class Traffic {
  cars: Car[] = [];
  private count = 0;
  honks = 0;
  ground: (x: number, y: number, z: number) => number = (_, y) => y;
  /** 1 = dry. Rain makes everyone slower. */
  grip = 1;

  constructor(private readonly city: CityData, public most: number) {}

  /** How many cars belong around the player now. */
  static density(t: number): number {
    const h = hourOf(t);
    const night = h < 5 ? 0.14 : h < 6.5 ? 0.35 : h > 23 ? 0.35 : h > 21 ? 0.6 : 0.7;
    return clamp(night + rush(t) * 0.38, 0.1, 1) * (dayKind(t) === 2 ? 0.85 : 1);
  }

  private follow(a: Lane, b: Lane): Track {
    // a smooth curve through the junction
    const [p, r] = [a.track.p, b.track.p];
    const e = p.length - 3;
    const [x0, y0, z0, x3, y3, z3] = [p[e], p[e + 1], p[e + 2], r[0], r[1], r[2]];
    const d = Math.hypot(x3 - x0, z3 - z0);
    if (d < 0.6) return new Track(new Float32Array([x0, y0, z0, x3 + 0.01, y3, z3]));
    const [ha, hb] = [a.track.place(a.track.length, q), b.track.place(0, q)];
    const k = d * 0.42;
    const [x1, z1, x2, z2] = [x0 + Math.sin(ha) * k, z0 - Math.cos(ha) * k, x3 - Math.sin(hb) * k, z3 + Math.cos(hb) * k];
    const n = Math.max(3, Math.min(12, Math.ceil(d / 2)));
    const out = new Float32Array((n + 1) * 3);
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const u = 1 - t;
      const [c0, c1, c2, c3] = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t];
      out.set([c0 * x0 + c1 * x1 + c2 * x2 + c3 * x3, y0 + (y3 - y0) * t, c0 * z0 + c1 * z1 + c2 * z2 + c3 * z3], i * 3);
    }
    return new Track(out);
  }
  private choose(c: Car): void {
    const l = c.lane;
    const options = l.to.map((id, i) => ({ lane: this.city.lanes.get(id), turn: l.turn[i] })).filter((o) => o.lane && !(o.lane.bus && o.lane.idx === 0));
    if (!options.length) return void ((c.next = null), (c.turn = 0));
    // most people go straight on
    const w = options.map((o) => (o.turn === 0 ? 3 : o.turn === 3 ? 0.06 : 1));
    let k = luck(c.id, l.id) * w.reduce((a, b) => a + b, 0);
    let i = 0;
    while (i < w.length - 1 && (k -= w[i]) > 0) i++;
    c.next = options[i].lane!;
    c.turn = options[i].turn;
  }

  private spawn(p: { x: number; z: number }, t: number, hidden: (x: number, z: number) => boolean, first: boolean): void {
    const all: Lane[] = [];
    for (const l of this.city.near('lanes', p, 270)) if (!l.bus && l.track.length > 14 && l.to.length) all.push(l);
    if (!all.length) return;
    for (let i = 0; i < 8; i++) {
      const id = ++this.count;
      const lane = all[Math.floor(luck(id, 1, i) * all.length)];
      if (lane.cls > 9 && luck(id, 2) < 0.75) continue; // few cars in small streets
      const s = luck(id, 3) * (lane.track.length - 5) + 2;
      const h = lane.track.place(s, q);
      const d = Math.hypot(q.x - p.x, q.z - p.z);
      if (d > 270 || d < (first ? 14 : 45) || (!first && d < 170 && !hidden(q.x, q.z))) continue;
      if (this.cars.some((c) => Math.hypot(c.x - q.x, c.z - q.z) < 13)) continue;
      const u = luck(id, 4);
      const small = lane.cls > 10;
      const own = privateCar(luck(id, 8), luck(id, 9));
      const kind: CarKind = u < 0.64 ? own.kind : u < 0.73 ? 'taxi' : u < 0.83 ? 'van' : u < 0.9 && !small ? 'lorry' : u < 0.915 && !small ? 'minibus' : u < 0.99 ? 'bike' : u < 0.995 ? 'police' : 'ambulance';
      const c: Car = { id, kind, make: u < 0.64 ? own.make : makeOf(kind, luck(id, 8)), colour: paintOf(luck(id, 5), kind), lane, path: lane.track, s, v: lane.speed * 0.6, next: null, turn: 0, joining: false, x: q.x, y: q.y, z: q.z, h, tilt: 0, brake: false, stuck: 0, ghost: 0, pace: 0.84 + luck(id, 6) * 0.24, honk: 0 };
      this.choose(c);
      this.cars.push(c);
      return;
    }
    void t;
  }

  /** Lights ahead on this lane: metres to the stop line, or -1. */
  private stopAt(c: Car, t: number, cross: (l: Lane) => boolean): number {
    if (c.joining || c.lane.stop < 0) return -1;
    const d = c.lane.stop - 1.2 - c.s - CARS[c.kind].long / 2;
    if (d < -1.5) return -1;
    if (c.lane.light) {
      const now = light(c.lane.light, t);
      if (now === RED || (now === AMBER && d > (c.v * c.v) / 6)) return d;
      return -1;
    }
    return c.lane.zebra && cross(c.lane) ? d : -1;
  }

  step(dt: number, t: number, p: { x: number; z: number }, blocks: Block[], crossing: (l: Lane) => boolean, hidden: (x: number, z: number) => boolean): void {
    const want = Math.round(this.most * Traffic.density(t));
    const first = this.cars.length === 0;
    for (let i = 0; i < (first ? want : 2) && this.cars.length < want; i++) this.spawn(p, t, hidden, first);
    const all = this.cars;
    for (const c of all) {
      const size = CARS[c.kind];
      let gap = 80;
      let ahead = c.lane.speed;
      const [s, k] = [Math.sin(c.h), Math.cos(c.h)];
      let person = false;
      const look = (x: number, z: number, y: number, h: number, v: number, long: number, wide: number, human: boolean) => {
        const [dx, dz] = [x - c.x, z - c.z];
        const f = dx * s - dz * k;
        if (f < 0.2 || f > 50 || Math.abs(y - c.y) > 3) return;
        const side = Math.abs(dx * k + dz * s);
        const turn = Math.cos(h - c.h);
        if (!human && turn < -0.5 && side > 0.9) return; // coming the other way
        if (side > size.wide / 2 + (human ? 0.75 : wide / 2 * Math.abs(turn) + (long / 2) * Math.sqrt(Math.max(0, 1 - turn * turn)) * 0.8) + 0.15) return;
        const g = f - size.long / 2 - (human ? 0.9 : Math.max(wide / 2, (long / 2) * Math.abs(turn)));
        if (g < gap) [gap, ahead, person] = [g, human ? 0 : Math.max(0, v * turn), human];
      };
      if (c.ghost <= 0) for (const o of all) if (o !== c && Math.abs(o.x - c.x) + Math.abs(o.z - c.z) < 60) look(o.x, o.z, o.y, o.h, o.v, CARS[o.kind].long, CARS[o.kind].wide, false);
      for (const b of blocks) if (b.person || c.ghost <= 0) look(b.x, b.z, b.y, b.h, b.v, b.long, b.wide, b.person);
      const stop = this.stopAt(c, t, crossing);
      if (stop >= 0 && stop < gap) [gap, ahead, person] = [stop + 1.5, 0, false];
      // slow down for turns
      let top = c.lane.speed * c.pace * this.grip;
      const left = c.path.length - c.s;
      if (c.joining && c.turn) top = Math.min(top, c.turn === 1 ? 5.5 : c.turn === 3 ? 3.5 : 7.5);
      else if (!c.joining && c.turn && left < 35) top = Math.min(top, Math.sqrt(36 + 2 * 1.8 * left));
      // the well known "intelligent driver" rule for following another car
      const wish = 2.2 + Math.max(0, c.v * 1.25 + (c.v * (c.v - ahead)) / 3.9);
      const a = clamp(1.7 * (1 - (c.v / Math.max(0.5, top)) ** 4 - (wish / Math.max(0.4, gap)) ** 2), -7 * this.grip, 1.7);
      c.brake = a < -0.6 || c.v < 0.2;
      c.v = Math.max(0, c.v + a * dt);
      if (gap < 0.5) c.v = 0;
      c.s += c.v * dt;
      if (c.v < 0.15 && !(stop >= 0 && stop < 6)) c.stuck += dt;
      else c.stuck = Math.max(0, c.stuck - dt * 3);
      if (person && c.v < 0.3 && c.stuck > 5 && c.honk <= 0) {
        c.honk = 9;
        this.honks++;
      }
      c.honk -= dt;
      c.ghost -= dt;
      if (c.stuck > 14 && !person) [c.ghost, c.stuck] = [5, 0];
      while (c.s >= c.path.length) {
        c.s -= c.path.length;
        if (c.joining) {
          [c.lane, c.joining] = [c.next!, false];
          c.path = c.lane.track;
          this.choose(c);
        } else if (c.next) [c.path, c.joining] = [this.follow(c.lane, c.next), true];
        else {
          c.stuck = 1e9;
          c.s = c.path.length - 0.01;
          break;
        }
      }
      const front = c.path.place(c.s, q);
      q.y = this.ground(q.x, q.y, q.z);
      [c.x, c.y, c.z] = [q.x, q.y, q.z];
      const y0 = q.y;
      const turn = Math.atan2(Math.sin(front - c.h), Math.cos(front - c.h));
      c.h += clamp(turn, -2.2 * dt * Math.max(0.6, c.v / 5), 2.2 * dt * Math.max(0.6, c.v / 5));
      c.path.place(Math.min(c.path.length, c.s + 1.5), q);
      q.y = this.ground(q.x, q.y, q.z);
      c.tilt += (clamp((q.y - y0) / 1.5, -0.3, 0.3) - c.tilt) * Math.min(1, dt * 5);
    }
    this.cars = all.filter((c) => {
      const d = Math.hypot(c.x - p.x, c.z - p.z);
      return d < 330 && c.stuck < 1e8 && !(c.stuck > 40 && hidden(c.x, c.z)) && this.city.lanes.has(c.lane.id);
    });
    if (this.cars.length > want + 3) {
      const i = this.cars.findIndex((c) => hidden(c.x, c.z) && Math.hypot(c.x - p.x, c.z - p.z) > 90);
      if (i >= 0) this.cars.splice(i, 1);
    }
  }
  /** Average speed as a share of the limit, for tests and the traffic news. */
  flow(): number {
    return this.cars.length ? this.cars.reduce((s, c) => s + c.v / c.lane.speed, 0) / this.cars.length : 1;
  }
}
export { GREEN };
