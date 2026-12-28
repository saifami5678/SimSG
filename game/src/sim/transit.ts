/** Every train and bus in the city, all day long. Where a vehicle is follows from the time alone, so the phone, the platform and the street always agree. */
import { clamp, DAY, dayKind, hourOf, luck, Track } from './core';

export interface Stop { place: number; m: number; plat: number; right: boolean }
export interface Service {
  id: number;
  kind: 'train' | 'bus';
  /** NSL, EWL ... or the bus number. */
  line: string;
  name: string;
  to: string;
  track: Track;
  stops: Stop[];
  /** Seconds after the start when it arrives at and leaves each stop. */
  arrive: number[];
  leave: number[];
  cars: number;
  carM: number;
  speed: number;
  pull: number;
  feeder: boolean;
  express: boolean;
  double: boolean;
  dir: number;
  /** The company that runs this bus. */
  by?: string;
}
export interface Trip { service: Service; dep: number; n: number }
export interface Where { m: number; v: number; /** Index of the stop it stands at, or -1. */ at: number; /** The next stop to come. */ next: number; /** 0 shut to 1 open. */ doors: number }

const MRT: Record<string, { cars: number; carM: number; v: number; peak: number; off: number; late: number }> = {
  NSL: { cars: 6, carM: 23, v: 72, peak: 150, off: 300, late: 420 }, EWL: { cars: 6, carM: 23, v: 72, peak: 150, off: 300, late: 420 }, NEL: { cars: 6, carM: 23, v: 72, peak: 150, off: 330, late: 420 },
  CCL: { cars: 3, carM: 23, v: 68, peak: 360, off: 600, late: 840 }, DTL: { cars: 3, carM: 23, v: 70, peak: 150, off: 330, late: 420 }, TEL: { cars: 4, carM: 23, v: 74, peak: 210, off: 360, late: 480 },
  BPLRT: { cars: 2, carM: 12, v: 45, peak: 240, off: 360, late: 480 }, SKLRT: { cars: 2, carM: 12, v: 50, peak: 240, off: 360, late: 480 }, PGLRT: { cars: 2, carM: 12, v: 50, peak: 240, off: 360, late: 480 },
  SENTOSA: { cars: 2, carM: 12, v: 45, peak: 300, off: 360, late: 480 }, SKYTRAIN: { cars: 2, carM: 12, v: 45, peak: 180, off: 240, late: 300 },
};
export const LINE_NAME: Record<string, string> = {
  NSL: 'North South Line', EWL: 'East West Line', NEL: 'North East Line', CCL: 'Circle Line', DTL: 'Downtown Line', TEL: 'Thomson-East Coast Line', BPLRT: 'Bukit Panjang LRT', SKLRT: 'Sengkang LRT', PGLRT: 'Punggol LRT', SENTOSA: 'Sentosa Express', SKYTRAIN: 'Changi Skytrain',
};
export const LINE_COLOUR: Record<string, string> = { NSL: '#d42e12', EWL: '#00853e', NEL: '#8f1fa3', CCL: '#e88f00', DTL: '#0a58b8', TEL: '#8a5024', BPLRT: '#5f706a', SKLRT: '#5f706a', PGLRT: '#5f706a', SENTOSA: '#2f8f8a', SKYTRAIN: '#2f8f8a', BUS: '#2c6e49' };

/** Seconds to cover a distance from standstill to standstill. */
export function runTime(d: number, v: number, a: number): number {
  return d >= (v * v) / a ? d / v + v / a : 2 * Math.sqrt(d / a);
}
/** How far along, and how fast, after `t` seconds of such a run. */
export function runAt(d: number, v: number, a: number, t: number): [number, number] {
  const top = Math.min(v, Math.sqrt(d * a));
  const up = top / a;
  const all = runTime(d, v, a);
  if (t <= 0) return [0, 0];
  if (t >= all) return [d, 0];
  if (t < up) return [(a * t * t) / 2, a * t];
  if (t > all - up) return [d - (a * (all - t) ** 2) / 2, a * (all - t)];
  return [(a * up * up) / 2 + top * (t - up), top];
}

const peak = (h: number, kind: number): boolean => kind === 0 && ((h >= 7 && h < 9.25) || (h >= 17 && h < 19.75));
/** Buses get stuck in the morning and evening rush. */
export const rush = (t: number): number => {
  const h = hourOf(t);
  const k = dayKind(t);
  const hill = (m: number, w: number) => Math.exp(-(((h - m) / w) ** 2));
  return k === 0 ? 0.25 + hill(8.1, 1.1) * 0.75 + hill(18.3, 1.4) * 0.75 + hill(13, 4) * 0.25 : 0.2 + hill(14.5, 4.5) * 0.5;
};
/** How full: 0 empty, 1 all seats taken, 2 packed. */
export function crowd(s: Service, trip: number, m: number, t: number): number {
  const h = hourOf(t);
  const middle = 1 - Math.abs(m / Math.max(1, s.track.length) - 0.5) * 1.3;
  const night = h > 22.5 || h < 6 ? 0.35 : 1;
  return clamp((0.25 + rush(t) * 1.25) * (0.45 + middle * 0.85) * night * (0.7 + luck(s.id, trip, Math.floor(m / 2500)) * 0.6), 0.03, 1.95);
}

export function makeService(o: { id: number; kind: 'train' | 'bus'; line: string; name: string; to: string; track: Track; stops: Stop[]; dir: number; by?: string }): Service {
  const rail = MRT[o.line];
  const loop = o.stops.length > 2 && o.stops[0].place === o.stops[o.stops.length - 1].place;
  const express = o.kind === 'bus' && /^(5\d\d|65\d|\d+e|X|.*X)$/.test(o.line) && o.track.length > 15000 && o.stops.length < 45;
  const s: Service = {
    ...o, arrive: [], leave: [], cars: rail?.cars ?? 1, carM: rail?.carM ?? 12, speed: (rail?.v ?? 50) / 3.6, pull: rail ? 0.9 : 1, feeder: o.kind === 'bus' && loop && o.track.length < 11500, express, double: o.kind === 'bus' && luck(o.id, 77) < 0.55 && o.track.length > 9000,
  };
  let t = 0;
  s.stops.forEach((p, i) => {
    if (i) {
      const d = Math.max(20, p.m - s.stops[i - 1].m);
      // a bus also loses time at lights and turns, less so on an expressway
      t += rail ? runTime(d, s.speed, s.pull) : runTime(d, d > 3000 ? 20 : 12.5, 1) + Math.min(d, 3000) / 1000 * 38;
    }
    s.arrive.push(t);
    t += rail ? (s.carM < 20 ? 30 : 38) : 14;
    s.leave.push(t);
  });
  return s;
}

/** Departure times of one service on one day, in seconds after midnight. */
function departures(s: Service, kind: number): number[] {
  const out: number[] = [];
  const rail = MRT[s.line];
  if (s.kind === 'train' && rail) {
    const first = s.line === 'SENTOSA' ? 7 : s.line === 'SKYTRAIN' ? 5 : (kind === 2 ? 5.85 : 5.5) + luck(s.id, 3) * 0.2;
    const last = 23.55 + luck(s.id, 4) * 0.15;
    for (let h = first; h < last; ) {
      out.push(h * 3600);
      h += (peak(h, kind) ? rail.peak : h > 21.5 || h < 6.2 ? rail.late : rail.off * (kind ? 1.15 : 1)) / 3600;
    }
    return out;
  }
  const n = parseInt(s.line, 10) || 0;
  if (/^\d+N|NR/.test(s.line)) {
    for (let h = 23.5; h < 26; h += 0.5) out.push(h * 3600);
    return out;
  }
  if (s.express || (n >= 650 && n < 700)) {
    // expressway services for the rush hour only
    if (kind) return out;
    for (const [a, b] of [[6.5, 8.6], [17.4, 19.2]]) for (let h = a; h < b; h += 0.28) out.push(h * 3600);
    return out;
  }
  const base = 9 + luck(s.id, 5) * 6;
  for (let h = 5.6 + luck(s.id, 6) * 0.4; h < 23.4 + luck(s.id, 7) * 0.4; ) {
    out.push(h * 3600);
    h += (peak(h, kind) ? base * 0.62 : h > 21 || h < 6.3 ? base * 1.45 : base * (kind ? 1.15 : 1)) / 60;
  }
  return out;
}

export interface Arrival { service: Service; trip: Trip; eta: number; load: 'seats' | 'standing' | 'full'; k: number }

export class Transit {
  private readonly days = new Map<string, number[]>();
  /** Extra seconds a bus has lost in real traffic near the player. */
  readonly late = new Map<string, number>();
  /** Station or bus stop -> services that call there, and which stop it is on their way. */
  readonly calls = { train: new Map<number, [Service, number][]>(), bus: new Map<number, [Service, number][]>() };

  constructor(readonly services: Service[]) {
    for (const s of services)
      s.stops.forEach((p, k) => {
        const m = this.calls[s.kind];
        let list = m.get(p.place);
        if (!list) m.set(p.place, (list = []));
        list.push([s, k]);
      });
  }
  /** Departures on the service day that contains `day`. */
  table(s: Service, day: number): number[] {
    const kind = dayKind(day * DAY + 1);
    const key = `${s.id}_${kind}`;
    let d = this.days.get(key);
    if (!d) this.days.set(key, (d = departures(s, kind)));
    return d;
  }
  key(s: Service, dep: number): string {
    return `${s.id}@${Math.round(dep)}`;
  }
  /** A bus runs a little early or late, always the same for the same trip. */
  delay(trip: Trip): number {
    if (trip.service.kind === 'train') return 0;
    return luck(trip.service.id, trip.dep) * 80 - 15 + (this.late.get(this.key(trip.service, trip.dep)) ?? 0);
  }
  /** All trips that are out on the line at time t. */
  *running(s: Service, t: number, early = 0): Generator<Trip> {
    const size = s.leave[s.leave.length - 1] + 30;
    const today = Math.floor(t / DAY);
    for (const day of [today - 1, today]) {
      const list = this.table(s, day);
      const at = t - day * DAY;
      // first departure that could still be on its way
      let [a, b] = [0, list.length];
      while (a < b) {
        const m = (a + b) >> 1;
        if (list[m] < at - size - 900) a = m + 1;
        else b = m;
      }
      for (let i = a; i < list.length && list[i] - early <= at; i++) {
        const trip = { service: s, dep: day * DAY + list[i], n: i };
        if (t - trip.dep - this.delay(trip) <= size) yield trip;
      }
    }
  }
  where(trip: Trip, t: number): Where {
    const s = trip.service;
    const u = t - trip.dep - this.delay(trip);
    const n = s.stops.length;
    let [a, b] = [0, n];
    while (a < b) {
      const m = (a + b) >> 1;
      if (s.arrive[m] <= u) a = m + 1;
      else b = m;
    }
    const i = Math.max(0, a - 1); // the last stop it has reached
    if (u < 0) return { m: s.stops[0].m, v: 0, at: 0, next: 1, doors: clamp((u + 90) / 1.5, 0, 1) };
    if (u <= s.leave[i] || i === n - 1) {
      const w = u - s.arrive[i];
      const stay = s.leave[i] - s.arrive[i];
      return { m: s.stops[i].m, v: 0, at: i, next: Math.min(n - 1, i + 1), doors: clamp(Math.min((w - 1) / 1.5, (stay - w - 1) / 1.5), 0, 1) };
    }
    const d = s.stops[i + 1].m - s.stops[i].m;
    const time = s.arrive[i + 1] - s.leave[i];
    const w = u - s.leave[i];
    if (s.kind === 'train') {
      const [m, v] = runAt(d, s.speed, s.pull, w);
      return { m: s.stops[i].m + m, v, at: -1, next: i + 1, doors: 0 };
    }
    // the same gentle start and stop for a bus, stretched over the time it takes
    const v = Math.max(d / time * 1.02, 0.5);
    const top = Math.min(v * 1.35, 22);
    const acc = clamp((top * top) / Math.max(1, top * time - d), 0.12, 3);
    const [m, speed] = runAt(d, top, acc, w);
    return { m: s.stops[i].m + Math.min(d, m), v: speed, at: -1, next: i + 1, doors: 0 };
  }
  /** When trip will reach stop k, or did. */
  eta(trip: Trip, k: number): number {
    return trip.dep + this.delay(trip) + trip.service.arrive[k];
  }
  /** The next trip of a service from stop k at or after t. */
  next(s: Service, k: number, t: number, skip = 0): Trip | null {
    const off = s.leave[k];
    for (let day = Math.floor((t - off) / DAY) - (hourOf(t) < 4 ? 1 : 0); day <= Math.floor(t / DAY) + 1; day++) {
      const list = this.table(s, day);
      const want = t - off - day * DAY;
      let [a, b] = [0, list.length];
      while (a < b) {
        const m = (a + b) >> 1;
        if (list[m] + 200 < want) a = m + 1;
        else b = m;
      }
      for (; a < list.length; a++) {
        const trip = { service: s, dep: day * DAY + list[a], n: a };
        if (trip.dep + this.delay(trip) + off < t) continue;
        if (skip-- <= 0) return trip;
      }
    }
    return null;
  }
  arrivals(kind: 'train' | 'bus', place: number, t: number, limit = 8, plat = -1): Arrival[] {
    const out: Arrival[] = [];
    for (const [s, k] of this.calls[kind].get(place) ?? []) {
      if (k === s.stops.length - 1 || (plat >= 0 && s.stops[k].plat !== plat)) continue; // it ends here
      for (let i = 0; i < 2; i++) {
        const trip = this.next(s, k, t, i);
        if (!trip) break;
        const eta = Math.max(0, this.eta(trip, k) - t);
        if (eta > 7200) break;
        const c = crowd(s, trip.n, s.stops[k].m, t + eta);
        out.push({ service: s, trip, eta, k, load: c > 1.7 ? 'full' : c > 0.95 ? 'standing' : 'seats' });
      }
    }
    return out.sort((a, b) => a.eta - b.eta).slice(0, limit);
  }
  /** Trains that pair up into one physical train all day: arriving at the end, it goes back the other way. */
  trainNumber(trip: Trip): number {
    return 100 + ((trip.n * 7 + trip.service.id * 31) % 180);
  }
}
