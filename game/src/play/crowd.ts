/** People in the street near the player. They walk the real paths, wait for the green man, stand at bus stops and look at things. */
import type { Block } from './traffic';
import type { Bodies, Gait, Look, Pose } from './bodies';
import type { CityData, Link, Node } from './citydata';
import { clamp, luck } from '../sim/core';
import { walkTime } from '../sim/lights';
import { dayPlan, nowDoing, outdoors, person, type Person } from '../sim/people';

export interface Walker {
  seed: number; who: Person; look: Look; link: Link; dir: 1 | -1; s: number; side: number; pace: number; v: number; x: number; y: number; z: number; h: number; pose: Pose; old: Pose; blend: number; phase: number; oldPhase: number;
  wait: number; stop: number; umbrella: boolean; talk: boolean; fixed: boolean; react: number;
  /** The way chosen at the next fork. undefined: not looked at yet. */
  next: Link | null | undefined;
  /** Ways of walking this person has, and what they carry or do meanwhile. */
  gaits: readonly Gait[]; hold: Pose | null; lean: number; tilt: number;
  /** People who are out together walk beside the first one. */
  lead: Walker | null; slot: number; mates: number;
  /** Went in through a door. */
  gone: boolean;
}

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
  return { who: pool[Math.floor(L(5) * pool.length)] ?? 0, tint: role ? 0 : L(6), size: (p.age < 13 ? 0.72 + p.age * 0.02 : 0.93 + L(7) * 0.1), girth: p.age < 13 ? 1 : 0.94 + L(8) * L(9) * 0.34 };
}

export class Crowd {
  walkers: Walker[] = [];
  private count = 1;
  /** Where the player is and what they do, so that people can react. */
  noise = 0;
  ground: (x: number, y: number, z: number) => number = (_, y) => y;
  constructor(private readonly city: CityData, private readonly bodies: Bodies, public most: number) {}

  private make(link: Link, s: number, dir: 1 | -1, t: number, town: string, lead: Walker | null = null, slot = 0): Walker {
    const seed = this.count++ * 7919 + Math.floor(t / 86400) * 13;
    const home = () => (luck(seed, 70) < 0.7 ? town : '');
    let who = person(seed, home());
    // someone who really would be out now
    for (let k = 1; k < 6 && !nowDoing(who, t).out; k++) who = person(seed + k * 104729, home());
    // a small child does not walk alone
    for (let k = 7; !lead && k < 12 && who.age < 11; k++) who = person(seed + k * 104729, home());
    const old = who.age > 65;
    const pace = clamp(1.3 + (luck(seed, 71) - 0.5) * 0.5 - (old ? 0.38 : who.age < 10 ? 0.15 : 0), 0.7, 1.7);
    const run = !lead && luck(seed, 72) < 0.03 && who.age < 55 && who.age > 14;
    const h = link.track.place(s, q);
    const L = luck(seed, 80);
    const alone = !lead && who.age > 13 && !run;
    const hold: Pose | null = alone && L < 0.1 && !old ? 'walkphone' : alone && L < 0.14 ? 'walkcall' : who.age > 20 && L > 0.86 ? 'walkbag' : null;
    return {
      seed, who, look: lookFor(who, this.bodies), link, dir, s, side: 0.28 + (luck(seed, 74) - 0.5) * 0.55, pace: lead ? lead.pace : run ? 2.9 : hold === 'walkphone' ? pace * 0.8 : pace, v: 0, x: q.x, y: q.y, z: q.z, h: dir > 0 ? h : h + Math.PI,
      pose: 'walk', old: 'walk', blend: 0, phase: luck(seed, 75), oldPhase: 0, wait: 0, stop: 0, umbrella: false, talk: false, fixed: false, react: 0, next: undefined,
      gaits: old ? ['slow', 'stroll', 'walk'] : who.age < 30 && luck(seed, 81) < 0.35 ? ['stroll', 'cool', 'walk3', 'fast'] : luck(seed, 82) < 0.5 ? ['slow', 'walk', 'walk3', 'fast'] : ['stroll', 'walk2', 'fast'], hold, lean: 0, tilt: 0, lead, slot, mates: 0, gone: false,
    };
  }
  private readonly door = new WeakMap<Node, boolean>();
  /** Does this end of a way lie at the door of a building? */
  private atDoor(n: Node): boolean {
    let v = this.door.get(n);
    if (v === undefined) {
      v = false;
      if (n.links.length === 1) for (const d of this.city.near('doors', n, 3)) if (Math.hypot(d.x - n.x, d.z - n.z) < 1.2) v = true;
      this.door.set(n, v);
    }
    return v;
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
      const doors: Link[] = [];
      for (const l of this.city.near('links', p, first ? 80 : 95)) if (this.open(l)) {
        if (l.track.length > 3) all.push(l);
        if (!first && l.kind === 7 && (this.atDoor(l.a) || this.atDoor(l.b))) doors.push(l);
      }
      for (let i = 0; i < (first ? want : 3) && all.length; i++) {
        // some come out of a building, others are on their way already
        const out = doors.length > 0 && luck(this.count, i, 7) < 0.4;
        const from = out ? doors : all;
        const l = from[Math.floor(luck(this.count, i, 5) * from.length)];
        const dir: 1 | -1 = out ? (this.atDoor(l.a) ? 1 : -1) : luck(this.count, i, 9) < 0.5 ? 1 : -1;
        const s = out ? (dir > 0 ? 0.05 : l.track.length - 0.05) : luck(this.count, i, 6) * l.track.length;
        l.track.place(s, q);
        const d = Math.hypot(q.x - p.x, q.z - p.z);
        if (d > 95 || Math.abs(q.y - p.y) > 14 || d < (first ? 4 : out ? 8 : 22) || (!first && !out && d < 60 && !hidden(q.x, q.z)) || (l.kind === 4 && !l.safe && luck(this.count, 8) < 0.9)) {
          this.count++;
          continue;
        }
        const w = this.make(l, s, dir, t, town);
        this.walkers.push(w);
        // couples, friends and families
        const many = w.pace > 2 || w.hold ? 0 : luck(w.seed, 83) < 0.24 ? 1 : luck(w.seed, 83) < 0.31 ? 2 : 0;
        w.mates = many;
        for (let k = 1; k <= many; k++) {
          const m = this.make(l, s, dir, t, town, w, k);
          const a = w.h;
          Object.assign(m, { x: w.x + Math.cos(a) * 0.6 * (k === 1 ? 1 : -1), z: w.z + Math.sin(a) * 0.6 * (k === 1 ? 1 : -1), y: w.y, h: a });
          this.walkers.push(m);
        }
      }
    }
    for (const w of this.walkers) this.walk(w, dt, t, p, rain, cars);
    this.noise = Math.max(0, this.noise - dt);
    this.walkers = this.walkers.filter((w) => {
      if (w.gone) return false;
      const d = Math.hypot(w.x - p.x, w.z - p.z);
      return w.talk || (d < 118 && (this.walkers.length <= want + 6 || d < 50 || !hidden(w.x, w.z)));
    });
  }

  private pose(w: Walker, next: Pose): void {
    if (w.pose === next) return;
    // all ways of walking begin with the same foot, so the feet carry on in step
    const step = /^(walk|slow|stroll|cool|fast|run)/;
    [w.old, w.oldPhase, w.pose, w.blend] = [w.pose, w.phase, next, 1];
    if (!step.test(next) || !step.test(w.old)) w.phase = step.test(next) ? 0 : luck(w.seed, Math.round(w.phase * 10));
  }

  /** The place a few steps ahead on the way, also beyond the next fork. Returns the direction of the way there. */
  private ahead(w: Walker, far: number): number {
    let [l, dir, s] = [w.link, w.dir, w.s + far * w.dir];
    if (s < 0 || s > l.track.length) {
      const node = dir > 0 ? l.b : l.a;
      if (w.next === undefined) w.next = this.pick(w, node);
      if (w.next) {
        const over = Math.min(s < 0 ? -s : s - l.track.length, w.next.track.length);
        dir = w.next.a === node ? 1 : -1;
        l = w.next;
        s = dir > 0 ? over : l.track.length - over;
      }
    }
    let h = l.track.place(clamp(s, 0, l.track.length), q);
    if (dir < 0) h += Math.PI;
    // people keep to the left, and to the side of small streets, not in the middle
    const off = l.kind === 4 ? l.off[dir > 0 ? 0 : 1] + (l.safe ? (w.side - 0.28) * 0.9 : (w.side - 0.5) * 0.5) : l.kind === 7 ? w.side * 0.3 : w.side;
    q.x -= Math.cos(h) * off;
    q.z -= Math.sin(h) * off;
    return h;
  }

  private stand(w: Walker, pose: Pose, dt: number, turnTo: number | null = null): void {
    w.v = Math.max(0, w.v - dt * 3);
    if (turnTo !== null) w.h += clamp(angle(turnTo, w.h) * 3, -2.4, 2.4) * dt;
    this.pose(w, pose);
    w.phase += dt / this.bodies.seconds(w.look.who, w.pose);
    [w.lean, w.tilt] = [w.lean * 0.9, w.tilt * 0.9];
  }

  private walk(w: Walker, dt: number, t: number, p: { x: number; y: number; z: number; v: number }, rain: number, cars: { x: number; z: number; v: number; h: number }[]): void {
    w.blend = Math.max(0, w.blend - dt * 3.4);
    w.umbrella = rain > 0.08 && luck(w.seed, 76) < 0.7 && !w.link.covered;
    w.react = Math.max(0, w.react - dt);
    const dp = Math.hypot(p.x - w.x, p.z - w.z);
    const toMe = Math.atan2(p.x - w.x, -(p.z - w.z));
    if (w.talk) return this.stand(w, 'talk', dt, toMe);
    if (w.fixed) return this.stand(w, (['phone', 'idle', 'look', 'wait'] as const)[Math.floor(luck(w.seed, Math.floor(t / 40)) * 4)], dt);
    const lead = w.lead;
    if (lead && (lead.gone || lead.talk || Math.hypot(lead.x - w.x, lead.z - w.z) > 9)) {
      if (lead.talk) return this.stand(w, luck(w.seed, 3) < 0.5 ? 'idle' : 'look', dt, toMe);
      if (lead.gone) w.gone = true;
      Object.assign(w, { lead: null, link: lead.link, dir: lead.dir, s: lead.s, next: undefined });
      return;
    }
    if (w.react > 0) return this.stand(w, 'idle', dt, toMe);
    if (w.stop > 0) {
      w.stop -= dt;
      return this.stand(w, w.mates ? 'look' : 'phone', dt);
    }

    let want = w.pace * (rain > 0.08 && !w.umbrella && !w.link.covered ? 1.6 : 1) * (w.link.kind === 1 ? 0.62 : 1);
    const track = w.link.track;
    let [tx, tz, ground] = [0, 0, 0];
    const far = 0.75 + w.v * 0.55;
    let waiting = false;
    if (lead) {
      // beside the first one, or behind on stairs and narrow ways
      const line = lead.link.kind === 1 || lead.link.kind === 7;
      const [side, back] = line ? [0, 0.85 * w.slot] : [w.slot === 1 ? 0.68 : -0.68, w.slot === 1 ? 0.05 : 0.2];
      const [sn, cs] = [Math.sin(lead.h), Math.cos(lead.h)];
      const [ax, az] = [lead.x + cs * side - sn * back, lead.z + sn * side + cs * back];
      const along = (ax - w.x) * sn - (az - w.z) * cs;
      [tx, tz, ground] = [ax + sn * far, az - cs * far, lead.y];
      want = lead.v < 0.12 && Math.abs(along) < 0.35 ? 0 : clamp(lead.v + along * 1.3, 0, Math.max(1.9, lead.v * 1.4));
      waiting = lead.v < 0.12;
      w.link = lead.link;
    } else {
      // wait at the kerb for the green man
      const c = this.city.crossOn(w.link);
      if (c && w.link.kind !== 4) {
        const mid = track.nearest(c.x, c.z).d;
        const left = (mid - w.s) * w.dir;
        const half = Math.min(7, track.length / 2) + luck(w.seed, 84) * 0.9;
        if (left > half - 0.8 && left < half + 1.2 && !(luck(w.seed, 77) < 0.05)) {
          if (c.light ? walkTime(c.light, t) < left / w.pace + 1.5 : cars.some((k) => k.v > 1.5 && Math.hypot(k.x - c.x, k.z - c.z) < 7 + k.v * 1.6)) [want, waiting] = [0, true];
        }
        if (Math.abs(left) < half + 1.5) c.busy = t;
        // hurry a little when the green man blinks
        if (left < half - 0.8 && left > -half && c.light && walkTime(c.light, t) < 5) want = Math.max(want, 1.75);
      } else if (w.link.kind === 4 && !w.link.safe && cars.some((k) => k.v > 0.5 && Math.hypot(k.x - w.x, k.z - w.z) < 5)) want *= 0.3;
      if (luck(w.seed, Math.floor(t / 7)) < 0.004 && w.v > 0.5 && !c) w.stop = 5 + luck(w.seed, 79) * 15; // stops to answer a message
      this.ahead(w, far);
      [tx, tz, ground] = [q.x, q.z, q.y];
    }

    const gap = Math.hypot(tx - w.x, tz - w.z);
    if (gap > 16) {
      [w.x, w.z, w.y] = [tx, tz, ground];
      return;
    }
    let way = Math.atan2(tx - w.x, -(tz - w.z));
    // keep out of each other's way: look at who is coming, and pass on the left
    const meet = (x: number, z: number, h: number, v: number, strong: number): void => {
      const [dx, dz] = [x - w.x, z - w.z];
      const f = dx * Math.sin(w.h) - dz * Math.cos(w.h);
      const r = dx * Math.cos(w.h) + dz * Math.sin(w.h);
      if (f < -0.1 || f > 3 || Math.abs(r) > 0.75) return;
      const same = Math.cos(angle(h, w.h));
      const closing = w.v - v * same;
      if (closing < 0.1 && f > 0.6) return;
      const away = Math.abs(r) < 0.18 ? (same < 0 ? -1 : 1) : -Math.sign(r);
      way += away * strong * (1 - Math.max(0, f) / 3) * (1 - Math.abs(r) / 0.95);
      if (f < 0.85 && f > 0 && Math.abs(r) < 0.45) want = Math.min(want, same > 0.3 ? v * 0.9 : 0.55);
    };
    for (const o of this.walkers) {
      if (o === w || o.lead === w || lead === o || (lead && o.lead === lead)) continue;
      if (Math.abs(o.x - w.x) > 3 || Math.abs(o.z - w.z) > 3 || Math.abs(o.y - w.y) > 1.5) continue;
      meet(o.x, o.z, o.h, o.v, 0.75);
    }
    if (dp < 3.2 && Math.abs(p.y - w.y) < 1.6) {
      meet(p.x, p.z, w.h + Math.PI, p.v, 1.15);
      if (dp < 0.5 && p.v > 2.5) w.react = 2.5; // you ran into them
    }
    if (this.noise > 2 && dp < 25 && luck(w.seed, 78) < 0.8) w.react = 1.5;

    // turn like a person: slower in a sharp bend, and always walking the way one looks
    const bend = angle(way, w.h);
    want *= 1 - 0.6 * Math.min(1, Math.abs(bend) / 1.3);
    if (Math.abs(bend) > 2.2 && w.v > 0.25) want = 0.2;
    const before = w.v;
    w.v += clamp(want - w.v, -2.6 * dt, 1.5 * dt);
    const turn = w.v > 0.05 || want > 0 ? clamp(bend * 4.2, -2.7, 2.7) : 0;
    w.h += turn * dt;
    const ease = Math.min(1, dt * 5);
    w.lean += (clamp(turn * w.v * 0.045, -0.12, 0.12) - w.lean) * ease;
    w.tilt += (clamp(((w.v - before) / Math.max(dt, 1e-3)) * 0.05 + (w.v > 2 ? 0.05 : 0.012), -0.06, 0.12) - w.tilt) * ease;
    const moved = w.v * dt;
    w.x += Math.sin(w.h) * moved;
    w.z -= Math.cos(w.h) * moved;
    w.y += (this.ground(w.x, ground, w.z) - w.y) * Math.min(1, dt * 9);

    if (!lead) {
      // the place on the way keeps the same distance in front
      w.s += moved * clamp(1 + (far - gap) * 1.4, 0, 2.2) * w.dir;
      let guard = 0;
      while ((w.s < 0 || w.s > w.link.track.length) && guard++ < 6) {
        const over = w.s < 0 ? -w.s : w.s - w.link.track.length;
        const node: Node = w.dir > 0 ? w.link.b : w.link.a;
        const next = w.next === undefined ? this.pick(w, node) : w.next;
        w.next = undefined;
        if (!next) {
          if (this.atDoor(node)) {
            w.gone = true;
            return;
          }
          w.dir = -w.dir as 1 | -1;
          w.s = clamp(w.s, 0.01, w.link.track.length - 0.01);
          break;
        }
        w.dir = next.a === node ? 1 : -1;
        w.link = next;
        w.s = w.dir > 0 ? over : next.track.length - over;
      }
    }
    if (w.v < 0.12) {
      const what = luck(w.seed, Math.floor(t / 11));
      this.pose(w, waiting && what < 0.3 ? 'look' : waiting && what < 0.55 ? 'wait' : waiting && what < 0.75 && !w.mates && !lead ? 'phone' : 'idle');
      w.phase += dt / this.bodies.seconds(w.look.who, w.pose);
      return;
    }
    // one of them tells a story while they walk
    const tells = (lead ?? w).mates > 0 && w.who.age > 12 && Math.floor(luck((lead ?? w).seed, Math.floor(t / 8)) * ((lead ?? w).mates + 2)) === (lead ? w.slot : 0);
    const next: Pose = w.v > 2.1 ? 'run' : w.umbrella ? 'walkbrolly' : w.hold ?? (tells ? 'walktalk' : w.blend > 0 ? w.pose : this.bodies.gait(w.look, Math.max(0.6, w.v), w.gaits));
    if (next !== w.pose && w.blend <= 0) this.pose(w, next);
    // steps match the ground that is covered, so feet do not slide
    w.phase += moved / this.bodies.stride(w.look, w.pose);
    w.oldPhase += moved / this.bodies.stride(w.look, w.old);
  }

  private pick(w: Walker, node: Node): Link | null {
    const here = w.link;
    const options = node.links.filter((l) => l !== here && this.open(l));
    if (!options.length) return null;
    const score = options.map((l) => {
      const out = l.a === node ? l.track.place(0, q) : l.track.place(l.track.length, q) + Math.PI;
      return (Math.max(0.05, Math.cos(angle(out, (w.dir > 0 ? here.track.place(here.track.length, q) : here.track.place(0, q) + Math.PI))) + 0.45) ** 2) * (l.kind === 4 && !l.safe ? 0.08 : 1) * (l.track.length < 1.5 && l.b.links.length + l.a.links.length < 3 ? 0.1 : 1);
    });
    let k = luck(w.seed, Math.round(node.x * 10), Math.round(node.z * 10)) * score.reduce((a, b) => a + b, 0);
    let i = 0;
    while (i < score.length - 1 && (k -= score[i]) > 0) i++;
    return options[i];
  }

  /** People as things that cars must stop for. */
  blocks(out: Block[]): void {
    for (const w of this.walkers) if ((w.link.kind === 4 && !w.link.safe) || (w.link.cross && w.v > 0.1)) out.push({ x: w.x, y: w.y, z: w.z, h: w.h, v: w.v, long: 0.6, wide: 0.6, person: true });
  }
  draw(eye: { x: number; z: number }): void {
    for (const w of this.walkers) {
      // slow steps are short steps: a little of standing still is mixed in
      const short = w.blend <= 0 && w.v > 0.12 && w.v < 0.85 && !w.hold ? 0.62 * (1 - w.v / 0.85) : 0;
      this.bodies.put(w.look, w.x, w.y, w.z, w.h, w.pose, w.phase, Math.hypot(w.x - eye.x, w.z - eye.z), w.blend > 0 ? w.old : short ? 'idle' : null, w.blend > 0 ? w.blend : short, w.lean, w.tilt, w.blend > 0 ? w.oldPhase : 0);
    }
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
