/** Where the sun and moon stand over Singapore. */
import { DAY, START_DATE } from './core';

const [LAT, LON] = [(1.35 * Math.PI) / 180, 103.82];
/** Height above the horizon and direction (clockwise from north), in radians. Good to a fraction of a degree (method of the US NOAA). */
export function sun(t: number): { up: number; way: number } {
  const n = (START_DATE + (t - 8 * 3600) * 1000 - Date.UTC(2000, 0, 1, 12)) / 86400000;
  const g = ((357.528 + 0.9856003 * n) * Math.PI) / 180;
  const l = ((280.46 + 0.9856474 * n + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * Math.PI) / 180;
  const e = ((23.439 - 0.0000004 * n) * Math.PI) / 180;
  const dec = Math.asin(Math.sin(e) * Math.sin(l));
  const ra = Math.atan2(Math.cos(e) * Math.sin(l), Math.cos(l));
  const sidereal = ((18.697374558 + 24.06570982441908 * n) * 15 + LON) * (Math.PI / 180);
  const h = sidereal - ra;
  const up = Math.asin(Math.sin(LAT) * Math.sin(dec) + Math.cos(LAT) * Math.cos(dec) * Math.cos(h));
  const way = Math.atan2(-Math.sin(h) * Math.cos(dec), Math.sin(dec) * Math.cos(LAT) - Math.cos(dec) * Math.cos(h) * Math.sin(LAT));
  return { up, way };
}
/** Sunrise and sunset on the day of t, in hours. */
export function daylight(t: number): [number, number] {
  const day = Math.floor(t / DAY) * DAY;
  const edge = (a: number, b: number, rising: boolean) => {
    for (let i = 0; i < 24; i++) {
      const m = (a + b) / 2;
      if (sun(day + m * 3600).up > -0.01454 === rising) b = m;
      else a = m;
    }
    return a;
  };
  return [edge(5, 9, true), edge(17, 21, false)];
}
