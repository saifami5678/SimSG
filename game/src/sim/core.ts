/** Time, chance and small helpers. Nothing here knows about graphics. */
export const DAY = 86400;
export type Cents = number;

/** The same numbers every time for the same seed. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** One number from 0 to 1 for any few numbers. */
export function luck(...n: number[]): number {
  let h = 0x9e3779b9;
  for (const v of n) {
    h = Math.imul(h ^ (v | 0), 0x85ebca6b);
    h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
    h ^= h >>> 16;
  }
  return (h >>> 0) / 4294967296;
}
export const pick = <T>(list: readonly T[], k: number): T => list[Math.min(list.length - 1, Math.floor(k * list.length))];
export const clamp = (v: number, a: number, b: number): number => Math.max(a, Math.min(b, v));
export const mix = (a: number, b: number, k: number): number => a + (b - a) * k;

/** Seconds since Saturday 26 December 2026, 00:00, Singapore time. */
export const START_DATE = Date.UTC(2026, 11, 26);
const NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** Public holidays, as month-day of 2026-27. Days in lieu are included. */
const HOLIDAYS: Record<string, string> = {
  '2027-1-1': "New Year's Day", '2027-2-6': 'Chinese New Year', '2027-2-7': 'Chinese New Year', '2027-2-8': 'Chinese New Year holiday', '2027-3-10': 'Hari Raya Puasa', '2027-3-26': 'Good Friday', '2027-5-1': 'Labour Day',
  '2027-5-17': 'Hari Raya Haji', '2027-5-20': 'Vesak Day', '2027-8-9': 'National Day', '2027-10-28': 'Deepavali', '2027-12-25': 'Christmas Day',
};
export const dayOf = (t: number): number => Math.floor(t / DAY);
export const weekday = (t: number): number => (dayOf(t) + 6 + 7000) % 7;
export const dateOf = (t: number): Date => new Date(START_DATE + dayOf(t) * DAY * 1000);
export const holiday = (t: number): string | null => {
  const d = dateOf(t);
  return HOLIDAYS[`${d.getUTCFullYear()}-${d.getUTCMonth() + 1}-${d.getUTCDate()}`] ?? null;
};
/** 0 = working day, 1 = Saturday, 2 = Sunday or public holiday. */
export const dayKind = (t: number): 0 | 1 | 2 => (holiday(t) || weekday(t) === 0 ? 2 : weekday(t) === 6 ? 1 : 0);
export const hourOf = (t: number): number => (((t % DAY) + DAY) % DAY) / 3600;
export const dayName = (t: number): string => NAMES[weekday(t)];
export function clockText(t: number): string {
  const m = Math.floor((((t % DAY) + DAY) % DAY) / 60);
  return `${((Math.floor(m / 60) + 11) % 12) + 1}:${String(m % 60).padStart(2, '0')} ${m < 720 ? 'am' : 'pm'}`;
}
export const dateText = (t: number): string => `${dayName(t).slice(0, 3)} ${dateOf(t).getUTCDate()} ${MONTHS[dateOf(t).getUTCMonth()].slice(0, 3)}`;
export const longDate = (t: number): string => `${dayName(t)}, ${dateOf(t).getUTCDate()} ${MONTHS[dateOf(t).getUTCMonth()]} ${dateOf(t).getUTCFullYear()}`;
export const money = (c: Cents): string => `${c < 0 ? '−' : ''}$${Math.floor(Math.abs(c) / 100).toLocaleString('en-SG')}.${String(Math.abs(Math.round(c)) % 100).padStart(2, '0')}`;
export const span = (s: number): string => (s < 45 ? 'now' : s < 5400 ? `${Math.max(1, Math.round(s / 60))} min` : `${Math.floor(s / 3600)} h ${Math.round((s % 3600) / 60)} min`);
export const far = (m: number): string => (m < 950 ? `${Math.max(10, Math.round(m / 10) * 10)} m` : `${(m / 1000).toFixed(1)} km`);

export class Clock {
  /** How many game seconds pass in one real second. */
  rate = 1;
  paused = false;
  constructor(public t = 7 * 3600) {}
  now(): number {
    return this.t;
  }
  step(real: number): number {
    const dt = this.paused ? 0 : real * this.rate;
    this.t += dt;
    return dt;
  }
}

/** A line on the map that things travel along. */
export class Track {
  readonly at: Float32Array;
  readonly length: number;
  /** x, y, z, x, y, z ... */
  constructor(readonly p: Float32Array) {
    const n = p.length / 3;
    this.at = new Float32Array(n);
    for (let i = 1; i < n; i++) this.at[i] = this.at[i - 1] + Math.hypot(p[i * 3] - p[i * 3 - 3], p[i * 3 + 2] - p[i * 3 - 1]);
    this.length = this.at[n - 1];
  }
  private find(d: number): number {
    let [a, b] = [0, this.at.length - 1];
    while (b - a > 1) {
      const m = (a + b) >> 1;
      if (this.at[m] <= d) a = m;
      else b = m;
    }
    return a;
  }
  /** Position at `d` metres from the start. Past the ends it goes straight on. */
  place(d: number, out: { x: number; y: number; z: number }): number {
    const i = this.find(d);
    const p = this.p;
    const len = Math.max(1e-6, this.at[i + 1] - this.at[i]);
    const k = (d - this.at[i]) / len;
    const [dx, dz] = [p[i * 3 + 3] - p[i * 3], p[i * 3 + 5] - p[i * 3 + 2]];
    out.x = p[i * 3] + dx * k;
    out.y = p[i * 3 + 1] + (p[i * 3 + 4] - p[i * 3 + 1]) * clamp(k, 0, 1);
    out.z = p[i * 3 + 2] + dz * k;
    return Math.atan2(dx, -dz);
  }
  /** The nearest place on the line, in metres from the start, and how far away it is. */
  nearest(x: number, z: number, from = 0, to = Infinity): { d: number; gap: number } {
    let [best, d] = [Infinity, 0];
    const p = this.p;
    for (let i = 0; i + 1 < this.at.length; i++) {
      if (this.at[i + 1] < from || this.at[i] > to) continue;
      const [ax, az] = [p[i * 3], p[i * 3 + 2]];
      const [dx, dz] = [p[i * 3 + 3] - ax, p[i * 3 + 5] - az];
      const k = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1), 0, 1);
      const g = Math.hypot(x - ax - dx * k, z - az - dz * k);
      if (g < best) [best, d] = [g, this.at[i] + k * (this.at[i + 1] - this.at[i])];
    }
    return { d, gap: best };
  }
}
