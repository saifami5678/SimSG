/** Traffic lights. Every junction runs through its phases; phases that cross each other are never green together. */
import { luck } from './core';

export interface Light { junction: number; mask: number; phase: number }
export const [RED, AMBER, GREEN] = [0, 1, 2];
const cache = new Map<number, { size: number; steps: [number, number, number][]; shift: number }>();

/** Phases in order: number, first second, seconds of green. 3 s amber and 2 s all red follow each. */
function plan(junction: number, mask: number) {
  const key = junction * 256 + mask;
  let p = cache.get(key);
  if (!p) {
    const steps: [number, number, number][] = [];
    let t = 0;
    for (let k = 0; k < 8; k++) {
      if (!(mask & (1 << k))) continue;
      const green = k === 0 ? 30 : k === 1 ? 14 : 22;
      steps.push([k, t, green]);
      t += green + 5;
    }
    if (steps.length < 2) t += 17; // time for people to cross
    cache.set(key, (p = { size: t, steps, shift: Math.floor(luck(junction, 9) * t) }));
  }
  return p;
}
export function light(l: Light, t: number): number {
  const p = plan(l.junction, l.mask);
  const now = (t + p.shift) % p.size;
  for (const [k, from, green] of p.steps) if (k === l.phase) return now >= from && now < from + green ? GREEN : now >= from + green && now < from + green + 3 ? AMBER : RED;
  return RED;
}
/** Seconds of green man left for people who cross the lanes of this phase. 0 = wait. */
export function walkTime(l: Light, t: number): number {
  const p = plan(l.junction, l.mask);
  const now = (t + p.shift) % p.size;
  const mine = p.steps.find((s) => s[0] === l.phase);
  if (!mine) return 30;
  // the longest stretch in which this phase is red, less the time a slow walker needs
  const from = mine[1] + mine[2] + 5;
  const red = p.size - mine[2] - 5;
  const since = (now - from + p.size) % p.size;
  return since < red - 3 ? Math.max(0, red - 3 - since) : 0;
}
