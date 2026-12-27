/** People in the street near the player. They walk the real paths, wait for the green man, stand at bus stops and look at things. */
import type { Block } from './traffic';
import type { Bodies, Look, Pose } from './bodies';
import type { CityData, Link, Node } from './citydata';
import { clamp, luck } from '../sim/core';
import { walkTime } from '../sim/lights';
import { dayPlan, nowDoing, outdoors, person, type Person } from '../sim/people';

export interface Walker { seed: number; who: Person; look: Look; link: Link; dir: 1 | -1; s: number; side: number; pace: number; v: number; x: number; y: number; z: number; h: number; pose: Pose; old: Pose; blend: number; phase: number; wait: number; stop: number; aim: number; umbrella: boolean; talk: boolean; fixed: boolean; react: number; follow: { p: Float32Array; i: number } | null }

const q = { x: 0, y: 0, z: 0 };
const angle = (a: number, b: number) => Math.atan2(Math.sin(a - b), Math.cos(a - b));

/** Choose a body and clothes that suit the person. */
export function lookFor(p: Person, bodies: Bodies, role = ''): Look {
  const L = (k: number) => luck(p.seed, 90 + k);
  const age = p.age < 13 ? 'child' : p.age < 19 ? 'teen' : p.age < 33 ? 'young' : p.age < 60 ? 'adult' : 'senior';
  const office = /office|banker|account|civil|engineer|teacher/.test(p.job) && L(1) < 0.55;
  let pool = role ? bodies.who((f) => f.dress === role) : [];
  if (!pool.length) pool = bodies.who((f) => f.sex === p.sex && !/cook|staff/.test(f.dress) && (age === 'child' ? f.age === 'child' : f.age !== 'child') && (f.dress === 'scarf' ? p.group === 'Malay' && L(2) < 0.75 : f.dress === 'kurta' ? p.group === 'Malay' && L(2) < 0.35 : true) && (p.group === 'Malay' && p.sex === 'f' && L(2) < 0.75 && age !== 'child' ? f.dress === 'scarf' : true) && (age === 'senior' ? f.age === 'senior' || L(3) < 0.4 : age === 'child' || f.age !== 'senior' || L(3) < 0.1) && (f.dress === 'office' ? office : !office || L(4) < 0.4));
  if (!pool.length) pool = bodies.who((f) => f.sex === p.sex && !/cook|staff|scarf/.test(f.dress));
  return { who: pool[Math.floor(L(5) * pool.length)] ?? 0, tint: role ? 0 : L(6), size: (p.age < 13 ? 0.72 + p.age * 0.02 : 0.93 + L(7) * 0.1) };
}

export class Crowd {
  walkers: Walker[] = [];
  private count = 1;
  /** Where the player is and what they do, so that people can react. */
  noise = 0;
  ground: (x: number, y: number, z: number) => number = (_, y) => y;
  constructor(private readonly city: CityData, private readonly bodies: Bodies, public most: number) {}

  private make(link: Link, s: number, t: number, town: string): Walker | null {
    const seed = this.count++ * 7919 + Math.floor(t / 86400) * 13;
    let who = person(seed, luck(seed, 70) < 0.7 ? town : '');
    // someone who really would be out now
    for (let k = 1; k < 6 && !nowDoing(who, t).out; k++) who = person(seed + k * 104729, luck(seed, 70 + k) < 0.7 ? town : '');
    const pace = clamp(1.28 + (luck(seed, 71) - 0.5) * 0.5 - (who.age > 65 ? 0.35 : who.age < 10 ? 0.15 : 0), 0.7, 1.7);
    const run = luck(seed, 72) < 0.03 && who.age < 55 && who.age > 14;
    const h = link.track.place(s, q);
    const dir = luck(seed, 73) < 0.5 ? 1 : -1;
    return { seed, who, look: lookFor(who, this.bodies), link, dir, s, side: (luck(seed, 74) - 0.5) * 0.9, pace: run ? 2.9 : pace, v: 0, x: q.x, y: q.y, z: q.z, h: dir > 0 ? h : h + Math.PI, pose: run ? 'run' : 'walk', old: 'walk', blend: 0, phase: luck(seed, 75), wait: 0, stop: 0, aim: 0, umbrella: false, talk: false, fixed: false, react: 0, follow: null };
  }
  land: (x: number, z: number) => number = () => -1e3;
  private readonly deep = new WeakMap<Link, boolean>();
  /** Subways: people up in the street do not walk along them. */
  private below(l: Link): boolean {
    let v = this.deep.get(l);
    if (v === undefined) {
      l.track.place(l.track.length / 2, q);
      this.deep.set(l, (v = q.y < this.land(q.x, q.z) - 0.8));
    }
    return v;
  }
  private open(l: Link): boolean {
    return !this.below(l) && l.kind !== 5 && l.kind !== 6 && l.kind !== 8 && l.kind !== 3;
  }

  step(dt: number, t: number, p: { x: number; y: number; z: number; v: number }, rain: number, cars: { x: number; z: number; v: number; h: number }[], hidden: (x: number, z: number) => boolean, town: string, busy: number): void {
    const want = Math.round(this.most * clamp(outdoors(t) * 2.6 * busy, 0.03, 1) * (1 - rain * 0.45));
    const first = this.walkers.length === 0;
    if (this.walkers.length < want) {
      const all: Link[] = [];
      for (const l of this.city.near('links', p, first ? 80 : 95)) if (this.open(l) && l.track.length > 3) all.push(l);
      for (let i = 0; i < (first ? want : 3) && all.length; i++) {
        const l = all[Math.floor(luck(this.count, i, 5) * all.length)];
        const s = luck(this.count, i, 6) * l.track.length;
        l.track.place(s, q);
        const d = Math.hypot(q.x - p.x, q.z - p.z);
        if (d > 95 || Math.abs(q.y - p.y) > 14 || d < (first ? 4 : 22) || (!first && d < 60 && !hidden(q.x, q.z)) || (l.kind === 4 && luck(this.count, 8) < 0.6)) {
          this.count++;
          continue;
        }
        const w = this.make(l, s, t, town);
        if (w) this.walkers.push(w);
      }
    }
    for (const w of this.walkers) this.walk(w, dt, t, p, rain, cars);
    this.noise = Math.max(0, this.noise - dt);
    this.walkers = this.walkers.filter((w) => {
      const d = Math.hypot(w.x - p.x, w.z - p.z);
      return w.follow || w.talk || (d < 118 && (this.walkers.length <= want + 6 || d < 50 || !hidden(w.x, w.z)));
    });
  }

  private pose(w: Walker, next: Pose): void {
    if (w.pose === next) return;
    [w.old, w.pose, w.blend] = [w.pose, next, 1];
  }

  private walk(w: Walker, dt: number, t: number, p: { x: number; y: number; z: number; v: number }, rain: number, cars: { x: number; z: number; v: number; h: number }[]): void {
    w.blend = Math.max(0, w.blend - dt * 4);
    w.umbrella = rain > 0.08 && luck(w.seed, 76) < 0.7 && !w.link.covered;
    w.react = Math.max(0, w.react - dt);
    const dp = Math.hypot(p.x - w.x, p.z - w.z);
    if (w.talk) {
      w.v = 0;
      this.pose(w, 'talk');
      w.h += clamp(angle(Math.atan2(p.x - w.x, -(p.z - w.z)), w.h), -3 * dt, 3 * dt);
      w.phase += dt / this.bodies.seconds(w.look.who, 'talk');
      return;
    }
    if (w.fixed) {
      this.pose(w, luck(w.seed, Math.floor(t / 40)) < 0.45 ? 'phone' : 'idle');
      w.phase += dt / this.bodies.seconds(w.look.who, w.pose);
      return;
    }
    if (w.stop > 0 || w.react > 0) {
      w.stop -= dt;
      w.v = Math.max(0, w.v - dt * 4);
      if (w.react > 0) w.h += clamp(angle(Math.atan2(p.x - w.x, -(p.z - w.z)), w.h), -2.5 * dt, 2.5 * dt);
      this.pose(w, w.react > 0 ? 'idle' : 'phone');
      w.phase += dt / this.bodies.seconds(w.look.who, w.pose);
      return;
    }
    let want = w.pace * (rain > 0.08 && !w.umbrella && !w.link.covered ? 1.6 : 1) * (w.link.kind === 1 ? 0.62 : 1);
    const run = want > 2.2;
    const track = w.link.track;
    // wait at the kerb for the green man
    const c = this.city.crossOn(w.link);
    if (c && w.link.kind !== 4) {
      const mid = track.nearest(c.x, c.z).d;
      const left = (mid - w.s) * w.dir;
      const half = Math.min(7, track.length / 2);
      if (left > half - 0.8 && left < half + 1.2 && !(luck(w.seed, 77) < 0.06)) {
        if (c.light ? walkTime(c.light, t) < left / w.pace + 1.5 : cars.some((k) => k.v > 1.5 && Math.hypot(k.x - c.x, k.z - c.z) < 7 + k.v * 1.6)) want = 0;
      }
      if (Math.abs(left) < half + 1.5) c.busy = t;
    } else if (w.link.kind === 4 && cars.some((k) => k.v > 0.5 && Math.hypot(k.x - w.x, k.z - w.z) < 5)) want *= 0.3;
    // keep out of each other's way
    let push = 0;
    for (const o of this.walkers) {
      if (o === w) continue;
      const [dx, dz] = [o.x - w.x, o.z - w.z];
      if (Math.abs(dx) > 1.6 || Math.abs(dz) > 1.6 || Math.abs(o.y - w.y) > 1.5) continue;
      const f = dx * Math.sin(w.h) - dz * Math.cos(w.h);
      const r = dx * Math.cos(w.h) + dz * Math.sin(w.h);
      if (f > 0 && f < 1.5 && Math.abs(r) < 0.55) push -= Math.sign(r || luck(w.seed, 9) - 0.5) * 0.9;
    }
    if (dp < 2 && Math.abs(p.y - w.y) < 1.6) {
      const r = (p.x - w.x) * Math.cos(w.h) + (p.z - w.z) * Math.sin(w.h);
      const f = (p.x - w.x) * Math.sin(w.h) - (p.z - w.z) * Math.cos(w.h);
      if (f > -0.2 && Math.abs(r) < 0.7) push -= Math.sign(r || 1) * 1.6;
      if (dp < 0.5 && p.v > 2.5) w.react = 2.5; // you ran into them
    }
    if (this.noise > 2 && dp < 25 && luck(w.seed, 78) < 0.8) w.react = 1.5;
    w.side = clamp(w.side + push * dt, -1.1, 1.1);
    w.v += clamp(want - w.v, -4 * dt, 2.5 * dt);
    w.s += w.v * dt * w.dir;
    if (luck(w.seed, Math.floor(t / 7)) < 0.006 && w.v > 0.5 && !c) w.stop = 5 + luck(w.seed, 79) * 15; // stops to answer a message
    let guard = 0;
    while ((w.s < 0 || w.s > w.link.track.length) && guard++ < 6) {
      const over = w.s < 0 ? -w.s : w.s - w.link.track.length;
      const node: Node = w.dir > 0 ? w.link.b : w.link.a;
      const next = this.pick(w, node);
      if (!next) {
        w.dir = -w.dir as 1 | -1;
        w.s = clamp(w.s, 0.01, w.link.track.length - 0.01);
        break;
      }
      w.dir = next.a === node ? 1 : -1;
      w.link = next;
      w.s = w.dir > 0 ? over : next.track.length - over;
    }
    let h = w.link.track.place(w.s, q);
    if (w.dir < 0) h += Math.PI;
    // people keep to the side of small streets, not in the middle
    const off = w.link.kind === 4 ? 2.3 + w.side * 0.5 : w.side * 0.8;
    const [tx, tz] = [q.x + Math.cos(h) * -off, q.z + Math.sin(h) * -off];
    const ease = Math.min(1, dt * 3.5);
    const [ox, oz] = [w.x, w.z];
    if (Math.hypot(tx - w.x, tz - w.z) > 4) [w.x, w.z] = [tx, tz];
    else [w.x, w.z] = [w.x + (tx - w.x) * ease + Math.sin(h) * w.v * dt * (1 - ease), w.z + (tz - w.z) * ease - Math.cos(h) * w.v * dt * (1 - ease)];
    w.y += (this.ground(w.x, q.y, w.z) - w.y) * Math.min(1, dt * 9);
    const moved = Math.hypot(w.x - ox, w.z - oz);
    const face = w.v > 0.2 && moved > 0.004 ? Math.atan2(w.x - ox, -(w.z - oz)) : h;
    w.h += clamp(angle(face, w.h), -4 * dt, 4 * dt);
    this.pose(w, w.v < 0.15 ? 'idle' : run ? 'run' : 'walk');
    // steps match the ground that is covered, so feet do not slide
    if (w.v >= 0.15) w.phase += moved / ((run ? 2.66 : 1.45) * w.look.size);
    else w.phase += dt / this.bodies.seconds(w.look.who, 'idle');
  }

  private pick(w: Walker, node: Node): Link | null {
    const here = w.link;
    const options = node.links.filter((l) => l !== here && this.open(l));
    if (!options.length) return null;
    const score = options.map((l) => {
      const out = l.a === node ? l.track.place(0, q) : l.track.place(l.track.length, q) + Math.PI;
      return (Math.max(0.05, Math.cos(angle(out, w.h)) + 0.45) ** 2) * (l.kind === 4 ? 0.25 : 1) * (l.track.length < 1.5 && l.b.links.length + l.a.links.length < 3 ? 0.1 : 1);
    });
    let k = luck(w.seed, Math.round(node.x * 10), Math.round(node.z * 10)) * score.reduce((a, b) => a + b, 0);
    let i = 0;
    while (i < score.length - 1 && (k -= score[i]) > 0) i++;
    return options[i];
  }

  /** People as things that cars must stop for. */
  blocks(out: Block[]): void {
    for (const w of this.walkers) if (w.link.kind === 4 || (w.link.cross && w.v > 0.1)) out.push({ x: w.x, y: w.y, z: w.z, h: w.h, v: w.v, long: 0.6, wide: 0.6, person: true });
  }
  draw(eye: { x: number; z: number }): void {
    for (const w of this.walkers) this.bodies.put(w.look, w.x, w.y, w.z, w.h, w.pose, w.phase, Math.hypot(w.x - eye.x, w.z - eye.z), w.blend > 0 ? w.old : null, w.blend);
  }
  near(p: { x: number; y: number; z: number }, r: number): Walker | null {
    let [best, d]: [Walker | null, number] = [null, r];
    for (const w of this.walkers) {
      const g = Math.hypot(w.x - p.x, w.z - p.z) + Math.abs(w.y - p.y);
      if (g < d) [best, d] = [w, g];
    }
    return best;
  }
}
export { dayPlan };
