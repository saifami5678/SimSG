import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { Coverage, Land, ROAD } from '../src/land';
import { Harbour, readBoats, WAIT } from '../src/sim/boats';
import { DAY } from '../src/sim/core';
import { Tile } from '../src/tilefile';

const bin = new Tile('0_0', new Uint8Array(gunzipSync(readFileSync('data/play.bin'))));

describe('roads and paths as a picture on the land', () => {
  const area = (c: Coverage) => { let s = 0; for (let i = 0; i < c.data.length; i += 4) s += c.data[i]!; return (s / 255) * (500 / c.size) ** 2; };
  const fill = (c: Coverage, p: number[][]) => p.forEach((a, i) => { const b = p[(i + 1) % p.length]!; c.side(a[0]!, a[1]!, b[0]!, b[1]!); });
  it('covers exactly as much as the shape', () => {
    const c = new Coverage(512);
    c.begin();
    fill(c, [[100, 100], [220.5, 130.2], [180.3, 260.7], [90, 190]]);
    c.end(ROAD);
    expect(Math.abs(area(c) - 12880.6)).toBeLessThan(60);
  });
  it('leaves holes open and stays inside the tile', () => {
    const c = new Coverage(512);
    c.begin();
    fill(c, [[-50, 10], [600, 10], [600, 110], [-50, 110]]);
    fill(c, [[200, 40], [200, 80], [240, 80], [240, 40]]); // the other way round
    c.end(ROAD);
    expect(Math.abs(area(c) - (500 * 100 - 1600))).toBeLessThan(120);
  });
});

describe('the land', () => {
  const flat = (y: number) => ({ get: (k: string) => (k === 'ground' ? new Int16Array(51 * 51).fill(y / 0.02) : new Uint8Array(0)) }) as unknown as Tile;
  it('goes down under a road and comes back beside it', () => {
    const l = new Land(flat(10), true);
    // a road 8 m wide that lies 0.4 m lower than the land around it
    l.fit(0, 9.6, 246, 500, 9.6, 246, 500, 9.6, 254);
    l.fit(0, 9.6, 246, 500, 9.6, 254, 0, 9.6, 254);
    l.settle();
    expect(l.at(250, 250)).toBeLessThan(9.55);
    for (let x = 5; x < 495; x += 7) for (let n = 246.5; n < 254; n += 0.5) expect(l.at(x, n)).toBeLessThan(9.6);
    expect(l.at(250, 300)).toBeCloseTo(10, 2);
    expect(l.lift(250, 250)).toBeLessThan(-0.4);
  });
  it('stays where it is under a bridge', () => {
    const l = new Land(flat(10), true);
    l.fit(0, 16, 246, 500, 16, 246, 500, 16, 254);
    l.settle();
    expect(Math.abs(l.at(400, 251) - 10)).toBeLessThan(0.06); // only the edge of the grass, 5 cm
  });
});

describe('boats', () => {
  const h = new Harbour(readBoats(bin));
  const route = (a: string) => h.routes.find((r) => r.ends[0] === a)!;
  it('sail when the operators say', () => {
    const r = route('Marina South Pier');
    const hours = (d: number) => h.day(r, 0, d).map((t) => (t - d * DAY) / 3600);
    expect(hours(2)).toEqual([10, 11, 14]); // a Monday
    expect(hours(1)).toEqual([9, 11, 13, 15, 17]); // a Sunday
    const b = h.day(route('Changi Point'), 0, 2);
    expect(b[0]! - 2 * DAY).toBeGreaterThanOrEqual(6 * 3600);
    expect(b.at(-1)! - 2 * DAY).toBeLessThan(19 * 3600);
    expect(b.length).toBeGreaterThan(30);
  });
  it('move smoothly from pier to pier', () => {
    const p = { x: 0, y: 0, z: 0, h: 0, v: 0 };
    const q = { ...p };
    for (const r of h.routes) for (const dir of [0, 1] as const) {
      const s = { route: r, dir, dep: 1000 };
      h.pose(s, 1000 - WAIT, p);
      let worst = 0;
      for (let t = 1000 - WAIT + 1; t < 1000 + h.length(r) + 60; t++) {
        h.pose(s, t, q);
        worst = Math.max(worst, Math.hypot(q.x - p.x, q.z - p.z));
        Object.assign(p, q);
      }
      expect(worst, r.ends.join(' to ')).toBeLessThan(24);
      const end = { x: 0, y: 0, z: 0 };
      r.track.place(dir ? 0 : r.track.length, end);
      expect(Math.hypot(p.x - end.x, p.z - end.z)).toBeLessThan(30);
    }
  });
});
