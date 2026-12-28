import { gunzipSync } from 'node:zlib';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { HOUSES } from '../src/look';
import { CAR_MAKES, busOf, makeOf, privateCar } from '../src/play/makes';
import { canOpen, Plan } from '../src/play/plan';
import { luck } from '../src/sim/core';
import { Tile, UNIT } from '../src/tilefile';

const box = (w: number, d: number): number[] => [0, 0, w, 0, w, -d, 0, -d];
const flat = () => 0;

describe('the inside of a building', () => {
  it('gives a house its real number of storeys, a door on the street and stairs', () => {
    const p = new Plan({ rings: [box(14, 8)], style: 3, ground: 5, tall: 7, floors: 2, full: true, seed: 3 });
    expect(p.count).toBe(2);
    expect(p.enterBy({ x: 7, z: 0 }, () => 5)).toBe(true);
    expect(Math.hypot(p.door!.x - 7, p.door!.z)).toBeLessThan(2.5);
    expect(p.door!.storey).toBe(0);
    expect(p.stairs).not.toBeNull();
    // the stairs really go from one floor to the next
    const s = p.stairs!;
    let y = p.floorY[0]!;
    const go = (from: [number, number], to: [number, number]) => {
      for (let i = 0; i <= 60; i++) {
        const [u, v] = p.stairAt(from[0] + ((to[0] - from[0]) * i) / 60, from[1] + ((to[1] - from[1]) * i) / 60);
        const h = p.floorAt(u, v, y + 0.5)!;
        expect(Math.abs(h - y)).toBeLessThan(0.45);
        y = h;
      }
    };
    go([0.4, s.wide / 2], [1 + s.run + s.rest / 2, s.wide / 2]);
    go([1 + s.run + s.rest / 2, s.wide / 2], [1 + s.run + s.rest / 2, s.wide * 1.5]);
    go([1 + s.run + s.rest / 2, s.wide * 1.5], [0.4, s.wide * 1.5]);
    expect(y).toBeCloseTo(p.floorY[1]!, 1);
  });
  it('puts steps in front of a door that lies above the street, and inside when the street is higher', () => {
    const low = new Plan({ rings: [box(20, 12)], style: 10, ground: 0, tall: 9, floors: 2, full: true, seed: 1 });
    expect(low.enterBy(null, () => -1.4)).toBe(true);
    expect(low.porch).toBeGreaterThan(1.5);
    const high = new Plan({ rings: [box(20, 12)], style: 10, ground: 0, tall: 9, floors: 2, full: true, seed: 1 });
    expect(high.enterBy(null, () => 1.2)).toBe(true);
    expect(high.door!.sill).toBeGreaterThan(1.1);
    expect(high.door!.high).toBeGreaterThan(1.8);
  });
  it('keeps the shapes of a real tile and lets people reach nearly every room', () => {
    const tile = new Tile('59_73', new Uint8Array(gunzipSync(readFileSync(new URL('../../shared/sample_tile.bin', import.meta.url)))));
    const [p, size, of, style, low, high, base, info] = ['house', 'houseRing', 'houseRingOf', 'houseStyle', 'houseLow', 'houseHigh', 'houseBase', 'houseInfo'].map((k) => tile.get(k));
    const rings: number[][][] = [];
    for (let r = 0, k = 0; r < size!.length; k += size![r++]!) (rings[of![r]!] ??= []).push(Array.from({ length: size![r]! * 2 }, (_, i) => p![k * 2 + i]! * (i % 2 ? -UNIT : UNIT)));
    let [open, all, good, up, flights] = [0, 0, 0, 0, 0];
    rings.forEach((list, b) => {
      if (!canOpen(style![b]!) || low![b] || high![b]! < 24) return;
      all++;
      const plan = new Plan({ rings: list, style: style![b]!, ground: base![b]! * UNIT, tall: high![b]! / 10, floors: info![b * 3 + 2]!, full: true, seed: b });
      if (!plan.enterBy(null, () => base![b]! * UNIT)) return;
      open++;
      // no floor is higher than the building, and the storeys lie one above the other
      expect(plan.floorY[plan.count - 1]!).toBeLessThan(base![b]! * UNIT + high![b]! / 10 - 1.9);
      const st = plan.storey(plan.count - 1);
      if (st.reach > 0.85) good++;
      for (const w of st.walls) expect(w.b).toBeGreaterThan(w.a);
      // somebody 70 cm wide can walk from the front door to the stairs
      if (!plan.stairs || plan.count < 2) return;
      flights++;
      const foot = plan.stairAt(-0.6, plan.stairs.wide / 2);
      const door = plan.arrive(plan.door!.storey)!;
      const last = plan.way(plan.storey(plan.door!.storey), door.u, door.v, ...foot)?.at(-1);
      if (last && Math.hypot(last[0] - foot[0], last[1] - foot[1]) < 1) up++;
    });
    expect(all).toBeGreaterThan(15);
    expect(open / all).toBeGreaterThan(0.95);
    expect(good / open).toBeGreaterThan(0.9);
    expect(up / flights).toBeGreaterThan(0.98);
  });
  it('keeps canopies, tanks and protected places shut', () => {
    for (const [i, h] of HOUSES.entries()) if (['Canopy', 'Tank', 'Protected place'].includes(h.name)) expect(canOpen(i)).toBe(false);
    expect(flat()).toBe(0);
  });
});

describe('cars and buses as LTA counts them', () => {
  it('follows the shares of the makes', () => {
    const n = 20000;
    const got: Record<string, number> = {};
    for (let i = 0; i < n; i++) {
      const c = privateCar(luck(i, 1), luck(i, 2));
      got[c.make] = (got[c.make] ?? 0) + 1;
    }
    const all = CAR_MAKES.reduce((s, m) => s + m[1], 0);
    for (const [make, count] of CAR_MAKES.slice(0, 6)) expect(got[make]! / n).toBeCloseTo(count / all, 1);
    expect(Object.entries(got).sort((a, b) => b[1] - a[1])[0]![0]).toBe('Toyota');
  });
  it('knows a make for every body, and few electric buses', () => {
    for (const k of ['saloon', 'hatch', 'suv', 'mpv', 'ev', 'van', 'lorry', 'minibus'] as const) expect(makeOf(k, 0.5)).not.toBe('');
    let e = 0;
    for (let i = 0; i < 5000; i++) e += +busOf(i % 2 === 0, luck(i, 5)).electric;
    expect(e / 5000).toBeGreaterThan(0.1);
    expect(e / 5000).toBeLessThan(0.18);
  });
});
