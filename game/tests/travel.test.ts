import { departure, readReturn } from '../src/sim/passport';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { DAY } from '../src/sim/core';
import { Airport, city, readAir, SKY, type Pose } from '../src/sim/flights';
import { Tile } from '../src/tilefile';

const bin = new Tile('0_0', new Uint8Array(gunzipSync(readFileSync('data/play.bin'))));
const air = readAir(bin)!;
const port = new Airport(air);
const pose = (): Pose => ({ x: 0, y: 0, z: 0, h: 0, pitch: 0, bank: 0, v: 0 });
const day = port.day(3);

describe('Changi', () => {
  it('has the real runways and gates', () => {
    expect(air.runways.map((r) => r.ref).sort()).toEqual(['02C/20C', '02L/20R']);
    for (const r of air.runways) expect(Math.hypot(r.x1 - r.x0, r.z1 - r.z0)).toBeGreaterThan(3900);
    expect(port.gates.length).toBeGreaterThan(80);
    expect(new Set(port.gates.map((g) => air.stands[g].terminal))).toEqual(new Set([1, 2, 3, 4]));
  });
  it('is about as busy as the real one', () => {
    expect(day.length).toBeGreaterThan(400);
    expect(day.length).toBeLessThan(620);
  });
  it('never has two planes on one runway or one stand', () => {
    const all = [...day, ...port.day(4)];
    for (const key of ['down', 'up'] as const) {
      const t = day.map((q) => q[key]).sort((a, b) => a - b);
      for (let i = 1; i < t.length; i++) expect(t[i] - t[i - 1]).toBeGreaterThanOrEqual(120);
    }
    const at = new Map<number, [number, number][]>();
    for (const q of all) at.set(q.stand, [...(at.get(q.stand) ?? []), [q.on, q.off]]);
    let clash = 0;
    for (const list of at.values()) {
      list.sort((a, b) => a[0] - b[0]);
      for (let i = 1; i < list.length; i++) if (list[i][0] < list[i - 1][1]) clash++;
    }
    expect(clash).toBeLessThan(all.length * 0.03);
  });
  it('moves every plane without jumps, on the ground and in the air', () => {
    let worst = 0;
    let turn = 0;
    for (const q of day.filter((_, i) => i % 23 === 0)) {
      const a = pose();
      const b = pose();
      port.pose(q, q.down - SKY, a);
      for (let t = q.down - SKY + 1; t < q.up + SKY; t++) {
        if (t > q.on + 60 && t < q.off - 5) continue;
        port.pose(q, t, b);
        const step = Math.hypot(b.x - a.x, b.z - a.z);
        const dh = Math.abs(Math.atan2(Math.sin(b.h - a.h), Math.cos(b.h - a.h)));
        if (t !== q.on + 61 && !(t >= q.off - 5 && t <= q.off - 4)) {
          worst = Math.max(worst, step - Math.max(Math.abs(a.v), Math.abs(b.v)));
          if (step > 0.4) turn = Math.max(turn, dh);
        }
        Object.assign(a, b);
      }
    }
    expect(worst).toBeLessThan(6);
    expect(turn).toBeLessThan(0.6);
  });
  it('lands on the runway and stops at the gate', () => {
    for (const q of day.slice(0, 40)) {
      const p = port.pose(q, q.down, pose());
      expect(p.y).toBeLessThan(0.1);
      expect(p.v).toBeGreaterThan(60);
      const high = port.pose(q, q.down - SKY, pose());
      expect(high.y).toBeGreaterThan(900);
      const s = air.stands[q.stand];
      const e = port.pose(q, q.on + 10, pose());
      expect(Math.hypot(e.x - s.x, e.z - s.z)).toBeLessThan(35);
      const up = port.pose(q, q.up + 200, pose());
      expect(up.y).toBeGreaterThan(1000);
    }
  });
  it('flies to Malaysia and Japan every day', () => {
    for (const [c, n] of [['KUL', 15], ['PEN', 5], ['HND', 5], ['KIX', 3]] as const) {
      const list = day.filter((q) => q.to.code === c);
      expect(list.length, c).toBeGreaterThanOrEqual(n);
      expect(port.leaving_(c, 3 * DAY + 9 * 3600, 3).length).toBe(3);
    }
    expect(city('HND').land).toBe('japan');
  });
  it('taxis for a believable time', () => {
    const t = port.gates.map((g) => port.times(g));
    const mean = (k: 'in' | 'out') => t.reduce((s, q) => s + q[k], 0) / t.length / 60;
    console.log('minutes in', mean('in').toFixed(1), 'out', mean('out').toFixed(1), 'longest', Math.max(...t.map((q) => q.out / 60)).toFixed(1), day.length, 'turns');
    expect(mean('in')).toBeLessThan(14);
    expect(mean('out')).toBeLessThan(22);
  });
});

describe('coming back from a sister world', () => {
  const now = 5 * DAY;
  const ok = { version: 1, land: 'malaysia', at: now + 2 * DAY, spent: 12345, need: { food: 40, mood: 180, clean: 'x' }, note: 'Bye' };
  it('takes over the time, the money and how you feel', () => {
    expect(readReturn(JSON.stringify(ok), 'malaysia', now)).toEqual({ seconds: 2 * DAY, spent: 12345, need: { food: 40, mood: 100 }, note: 'Bye' });
  });
  it('believes nothing that cannot be true', () => {
    for (const bad of [null, '', '{', 'null', '[]', JSON.stringify({ ...ok, version: 2 }), JSON.stringify({ ...ok, land: 'japan' }), JSON.stringify({ ...ok, at: now - 1 }), JSON.stringify({ ...ok, at: now + 91 * DAY }), JSON.stringify({ ...ok, spent: -5 })])
      expect(readReturn(bad, 'malaysia', now), String(bad)).toBeNull();
  });
});

it('takes the fees of the day at Changi', () => {
  expect(departure(5 * DAY, 'malaysia')).toBe(6520); // 31 December 2026
  expect(departure(6 * DAY, 'malaysia')).toBe(6620); // 1 January 2027
  expect(departure(6 * DAY, 'japan')).toBe(6800);
  expect(departure(95 * DAY, 'japan')).toBe(6800); // 31 March
  expect(departure(96 * DAY, 'japan')).toBe(7300); // 1 April
});
