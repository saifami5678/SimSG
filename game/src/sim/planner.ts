/** The journey planner: walking, trains and buses together, with real departure times and fares. */
import { type Cents, clamp } from './core';
import { fare, early, type Card } from './money';
import type { Service, Transit, Trip } from './transit';

export interface XZ { x: number; z: number }
export interface Place extends XZ { name: string }
export interface Step {
  kind: 'walk' | 'train' | 'bus' | 'taxi' | 'cycle';
  from: Place;
  to: Place;
  start: number;
  end: number;
  metres: number;
  service?: Service;
  a?: number;
  b?: number;
  trip?: Trip;
}
export interface Itinerary { steps: Step[]; leave: number; arrive: number; cost: Cents; walk: number; label: string; changes: number }
export const WALK = 1.35;
const DETOUR = 1.28;
export const gap = (a: XZ, b: XZ): number => Math.hypot(a.x - b.x, a.z - b.z);
export const taxiFare = (m: number, t: number): Cents => Math.round((480 + Math.ceil(Math.max(0, m - 1000) / 400) * 27) * (early(t) || (t % 86400) / 3600 > 17.5 ? 1.25 : 1) / 10) * 10;

interface Node extends Place { kind: 'train' | 'bus'; place: number; doors: XZ[] }
const ENTER = 150; // from the street to the platform
const LEAVE = 110;

export class Planner {
  readonly nodes: Node[] = [];
  private readonly number = { train: new Map<number, number>(), bus: new Map<number, number>() };
  private readonly grid = new Map<string, number[]>();
  private near: [number, number][][] = [];

  constructor(readonly transit: Transit, stations: (Place & { doors: XZ[] })[], stops: Place[]) {
    stations.forEach((s, i) => transit.calls.train.has(i) && this.add({ ...s, kind: 'train', place: i, doors: s.doors.length ? s.doors : [s] }));
    stops.forEach((s, i) => transit.calls.bus.has(i) && this.add({ ...s, kind: 'bus', place: i, doors: [s] }));
    // people change between stops within 260 m of each other
    this.near = this.nodes.map((n, i) => n.doors.flatMap((d) => this.around(d, 260)).filter(([j]) => j !== i).sort((a, b) => a[1] - b[1]).filter(([j], k, all) => all.findIndex((x) => x[0] === j) === k).slice(0, 24));
  }
  private add(n: Node): void {
    const i = this.nodes.push(n) - 1;
    this.number[n.kind].set(n.place, i);
    for (const d of n.doors) {
      const key = `${Math.floor(d.x / 300)}_${Math.floor(d.z / 300)}`;
      const list = this.grid.get(key);
      if (list) list.push(i);
      else this.grid.set(key, [i]);
    }
  }
  private around(p: XZ, reach: number): [number, number][] {
    const best = new Map<number, number>();
    const n = Math.ceil(reach / 300);
    const [cx, cz] = [Math.floor(p.x / 300), Math.floor(p.z / 300)];
    for (let i = -n; i <= n; i++)
      for (let j = -n; j <= n; j++)
        for (const k of this.grid.get(`${cx + i}_${cz + j}`) ?? []) {
          const d = Math.min(...this.nodes[k].doors.map((q) => gap(p, q)));
          if (d <= reach && d < (best.get(k) ?? Infinity)) best.set(k, d);
        }
    return [...best];
  }

  plan(from: Place, to: Place, at: number, card: Card = 'adult'): Itinerary[] {
    const direct = gap(from, to);
    const out: Itinerary[] = [];
    if (direct < 3500) {
      const m = direct * DETOUR;
      out.push(this.finish([{ kind: 'walk', from, to, start: at, end: at + m / WALK, metres: m }], 'Walk', card));
    }
    if (direct > 350) out.push(...this.transitTrips(from, to, at, card));
    if (direct > 600) {
      const m = direct * 1.35 + 300;
      out.push(this.finish([{ kind: 'taxi', from, to, start: at + 240, end: at + 240 + m / (m > 6000 ? 13 : 9) + 60, metres: m }], 'Taxi', card));
      if (direct < 9000) out.push(this.finish([{ kind: 'cycle', from, to, start: at, end: at + (direct * DETOUR) / 4.4, metres: direct * DETOUR }], 'Cycle', card));
    }
    return out.sort((a, b) => a.arrive - b.arrive);
  }

  /** Round after round, each one more ride: the earliest time every stop can be reached. */
  private transitTrips(from: Place, to: Place, at: number, card: Card): Itinerary[] {
    const N = this.nodes.length;
    const reachOf = (p: XZ) => {
      for (const r of [900, 1600, 3000]) {
        const l = this.around(p, r);
        if (l.length) return l;
      }
      return [];
    };
    const goal = new Map(reachOf(to).map(([i, d]) => [i, (d * DETOUR) / WALK + (this.nodes[i].kind === 'train' ? LEAVE : 0)]));
    if (!goal.size) return [];
    type Way = { prev: number; round: number; service?: Service; a?: number; b?: number; trip?: Trip; walk?: number };
    const best = new Float64Array(N).fill(Infinity);
    let time = new Float64Array(N).fill(Infinity);
    const ways: Map<number, Way>[] = [new Map()];
    let marked = new Set<number>();
    for (const [i, d] of reachOf(from)) {
      const t = at + (d * DETOUR) / WALK + (this.nodes[i].kind === 'train' ? ENTER : 0);
      time[i] = best[i] = t;
      ways[0].set(i, { prev: -1, round: -1, walk: d * DETOUR });
      marked.add(i);
    }
    const found: Itinerary[] = [];
    let bestGoal = Infinity;
    for (let round = 1; round <= 5 && marked.size; round++) {
      const before = time;
      time = time.slice();
      const way = new Map<number, Way>();
      ways.push(way);
      const queue = new Map<Service, number>();
      for (const i of marked) {
        const n = this.nodes[i];
        for (const [s, k] of this.transit.calls[n.kind].get(n.place)!) if (k < (queue.get(s) ?? Infinity)) queue.set(s, k);
      }
      const next = new Set<number>();
      for (const [s, first] of queue) {
        const number = this.number[s.kind];
        let trip: Trip | null = null;
        let on = -1;
        for (let k = first; k < s.stops.length; k++) {
          const i = number.get(s.stops[k].place)!;
          if (trip) {
            const t = this.transit.eta(trip, k) + 3;
            if (t < Math.min(best[i], bestGoal) && t < time[i]) {
              time[i] = best[i] = t;
              way.set(i, { prev: number.get(s.stops[on].place)!, round: round - 1, service: s, a: on, b: k, trip });
              next.add(i);
            }
          }
          if (before[i] < Infinity && k < s.stops.length - 1) {
            const ready = before[i] + 20;
            if (!trip || ready < this.transit.eta(trip, k)) {
              const other = this.transit.next(s, k, ready);
              if (other && (!trip || other.dep < trip.dep)) [trip, on] = [other, k];
            }
          }
        }
      }
      // changing on foot
      for (const i of [...next]) {
        const n = this.nodes[i];
        for (const [j, d] of this.near[i]) {
          const q = this.nodes[j];
          const t = time[i] + (d * DETOUR) / WALK + (n.kind === 'train' ? LEAVE : 0) + (q.kind === 'train' ? ENTER : 0);
          if (t < best[j] && t < time[j]) {
            time[j] = best[j] = t;
            way.set(j, { prev: i, round, walk: d * DETOUR });
            next.add(j);
          }
        }
      }
      let [end, when] = [-1, bestGoal];
      for (const [i, extra] of goal) if (time[i] + extra < when - (round > 1 ? 90 : 0) && way.has(i)) [end, when] = [i, time[i] + extra];
      if (end >= 0) {
        bestGoal = when;
        const steps: Step[] = [{ kind: 'walk', from: this.nodes[end], to, start: time[end], end: when, metres: (when - time[end] - (this.nodes[end].kind === 'train' ? LEAVE : 0)) * WALK }];
        let [i, r] = [end, round];
        const seen = time; // times of earlier rounds are on the trips themselves
        for (let guard = 0; guard < 20; guard++) {
          const w = ways[r].get(i);
          if (!w) break;
          if (w.service) {
            const t = w.trip!;
            steps.unshift({ kind: w.service.kind, from: this.nodes[w.prev], to: this.nodes[i], start: this.transit.eta(t, w.a!) + 10, end: this.transit.eta(t, w.b!), metres: w.service.stops[w.b!].m - w.service.stops[w.a!].m, service: w.service, a: w.a, b: w.b, trip: t });
            i = w.prev;
            r = w.round;
            while (r > 0 && !ways[r].has(i)) r--;
          } else {
            const target = this.nodes[i];
            const dur = w.walk! / WALK + (target.kind === 'train' ? ENTER : 0) + (w.prev >= 0 && this.nodes[w.prev].kind === 'train' ? LEAVE : 0);
            const end = w.prev >= 0 ? 0 : at + dur;
            steps.unshift({ kind: 'walk', from: w.prev >= 0 ? this.nodes[w.prev] : from, to: target, start: end - dur, end, metres: w.walk! });
            if (w.prev < 0) break;
            i = w.prev;
          }
        }
        void seen;
        // times of the walks between rides follow from the ride before
        for (let q = 1; q < steps.length; q++) if (steps[q].kind === 'walk') {
          const s = steps[q];
          const dur = s.metres / WALK + ((s.to as Node).kind === 'train' ? ENTER : 0) + ((s.from as Node).kind === 'train' ? LEAVE : 0);
          s.start = steps[q - 1].end;
          s.end = s.start + dur;
        }
        if (steps[0].kind !== 'walk') steps.unshift({ kind: 'walk', from, to: steps[0].from, start: at, end: at, metres: 0 });
        found.push(this.finish(steps, '', card));
      }
      marked = next;
    }
    return found.slice(-3);
  }

  private finish(steps: Step[], label: string, card: Card): Itinerary {
    const rides = steps.filter((s) => s.service);
    let cost = 0;
    if (rides.length) {
      const km = rides.reduce((s, r) => s + r.metres, 0) / 1000;
      cost = fare(km, card, rides.every((r) => r.service!.feeder) ? 'feeder' : rides.some((r) => r.service!.express) ? 'express' : rides[0].kind === 'train' ? 'train' : 'trunk', rides[0].start);
    }
    const taxi = steps.find((s) => s.kind === 'taxi');
    if (taxi) cost = taxiFare(taxi.metres, taxi.start);
    return { steps, leave: steps[0].start, arrive: steps[steps.length - 1].end, cost, walk: steps.filter((s) => s.kind === 'walk').reduce((s, w) => s + w.metres, 0), label: label || rides.map((r) => (r.kind === 'train' ? r.service!.line : r.service!.line)).join(' → '), changes: Math.max(0, rides.length - 1) };
  }
}
export const minutes = (s: number): number => Math.max(1, Math.round(clamp(s, 0, 1e7) / 60));
