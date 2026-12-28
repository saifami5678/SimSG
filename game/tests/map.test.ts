import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import points from '../../shared/geo_points.json';
import preview from '../data/preview.json';
import { tileCorner, tileOf, toLonLat, toWorld } from '../src/geo';
import { FAR, MapFile, MIDDLE, SMALL, STYLES, TUNNEL } from '../src/network';
import { Vector3 } from 'three';
import { build, type MarkStyle } from '../src/build';
import { Mesher } from '../src/mesher';
import { Ride } from '../src/ride';
import { nearly, normalise, SearchIndex } from '../src/search';
import { Tile, undelta } from '../src/tilefile';

describe('coordinates (task 1.5)', () => {
  it('matches the Python pipeline to within a millimetre', () => {
    for (const p of points) {
      const w = toWorld(p.lon, p.lat);
      expect(Math.hypot(w.x - p.x, w.z - p.z), p.name).toBeLessThan(0.001);
    }
  });
  it('comes back to the same place', () => {
    for (const p of points) {
      const l = toLonLat(p.x, p.z);
      const w = toWorld(l.lon, l.lat);
      expect(Math.hypot(w.x - p.x, w.z - p.z), p.name).toBeLessThan(0.01);
      expect(Math.abs(l.lon - p.lon) + Math.abs(l.lat - p.lat)).toBeLessThan(2e-8);
    }
  });
});

describe('tiles (task 1.6)', () => {
  it('puts the two test stops in the right tiles', () => {
    expect(tileOf(-156.9, -6952.5)).toBe('59_73');
    expect(tileOf(-1905.2, -1797.5)).toBe('56_63');
  });
  it('gives a corner that belongs to the tile', () => {
    const c = tileCorner('59_73');
    expect(tileOf(c.x + 1, c.z + 1)).toBe('59_73');
    expect(tileOf(c.x + 499, c.z + 499)).toBe('59_73');
    expect(tileOf(c.x - 1, c.z + 1)).toBe('58_73');
  });
  it('has 16 pilot tiles', () => expect(preview.pilot).toHaveLength(16));
});

describe('search (task 1.25)', () => {
  const roads = [...new Set(preview.stops.map((s) => s[2] as string))];
  const index = new SearchIndex(roads.map((r) => ({ label: r, item: r })));
  it('expands short forms', () => {
    expect(normalise('Jln Bt Merah')).toBe('jalan bukit merah');
    expect(normalise('AMK Ave 3')).toBe('ang mo kio avenue 3');
  });
  it('finds a road by its short and long name', () => {
    for (const q of ['Jln Bt Merah', 'Jalan Bukit Merah', 'jalan bukit mera', 'jaln bukit merah']) {
      expect(normalise(index.find(q)[0]?.label ?? ''), q).toBe('jalan bukit merah');
    }
  });
  it('finds every road in the data by its own name', () => {
    const lost = roads.filter((r) => normalise(index.find(r, 1)[0]?.label ?? '') !== normalise(r));
    expect(lost).toEqual([]);
  });
  it('allows one slip but not a different word', () => {
    expect(nearly('bishan', 'bihsan')).toBe(true);
    expect(nearly('bishan', 'bedok')).toBe(false);
    expect(nearly('st', 'rd')).toBe(false);
  });
  it('returns nothing for nonsense', () => expect(index.find('zzzzqqq')).toEqual([]));
});

describe('map file (tasks 1.7 and 1.14)', () => {
  const file = new MapFile(new Uint8Array(gunzipSync(readFileSync(new URL('../../shared/sample_map.bin', import.meta.url)))));
  const blocks = file.header.blocks.map((_, i) => file.read(i));
  const parts = blocks.flatMap((b) =>
    Array.from(b.name, (n, k) => ({
      name: n ? file.header.names[n - 1] : null, group: b.group, style: b.kind[k * 2], flags: b.kind[k * 2 + 1],
      a: [b.x + b.seg[k * 4]! * 0.2, b.z - b.seg[k * 4 + 1]! * 0.2], b: [b.x + b.seg[k * 4 + 2]! * 0.2, b.z - b.seg[k * 4 + 3]! * 0.2],
    })),
  );
  const long = (p: (typeof parts)[number]) => Math.hypot(p.b[0]! - p.a[0]!, p.b[1]! - p.a[1]!);
  it('puts lines back in the right place, across blocks', () => {
    const e = parts.filter((p) => p.name === 'Sample Expressway');
    expect(e.length).toBeGreaterThanOrEqual(3);
    expect(e.every((p) => p.group === FAR && p.style === 0)).toBe(true);
    expect(e.reduce((s, p) => s + long(p), 0)).toBeCloseTo(13000.06, 0);
    expect(Math.min(...e.flatMap((p) => [p.a[0]!, p.b[0]!]))).toBeCloseTo(-6000, 0);
    const s = parts.filter((p) => p.name === 'Sample Street');
    expect(s.every((p) => p.group === MIDDLE)).toBe(true);
    expect(s.reduce((n, p) => n + long(p), 0)).toBeCloseTo(150, 0);
  });
  it('keeps unnamed roads and tunnels', () => {
    const u = parts.filter((p) => p.name === null);
    expect(u).toHaveLength(1);
    expect(u[0]).toMatchObject({ group: SMALL, style: 7, flags: TUNNEL });
  });
  it('refuses a damaged file', () => expect(() => new MapFile(new Uint8Array(20))).toThrow());
  it('has a style for every number the pipeline can write', () => {
    for (const n of [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30]) expect(STYLES[n], String(n)).toBeDefined();
  });
});

describe('detailed tiles (tasks 1.13 and 1.24)', () => {
  const tile = new Tile('59_73', new Uint8Array(gunzipSync(readFileSync(new URL('../../shared/sample_tile.bin', import.meta.url)))));
  const marks = JSON.parse(readFileSync(new URL('../../shared/sample_marks.json', import.meta.url), 'utf8')) as MarkStyle[];
  const show = { roads: true, paths: true, tracks: true, lanes: true };
  const made = build(tile, true, marks, show);
  it('undoes the stored differences', () => expect([...undelta(new Int16Array([5, 100, 3, -100, 32000, 1000]), 2)]).toEqual([5, 100, 8, 0, 32008, 1000]));
  it('reads a real tile of Bishan', () => {
    expect(tile.get('ground')).toHaveLength(51 * 51);
    expect(tile.get('road').length).toBeGreaterThan(300);
    expect(tile.get('houseBase').length).toBeGreaterThan(20);
    expect(tile.names.some((n) => /Bishan/.test(n))).toBe(true);
  });
  it('makes clean triangles', () => {
    for (const [name, m] of Object.entries(made)) {
      if (!(m instanceof Mesher)) continue;
      for (let i = 0; i < m.n * 3; i++) if (!Number.isFinite(m.pos[i]!)) throw new Error(`${name} has a broken corner`);
      for (let i = 0; i < m.ni; i++) if (m.index[i]! >= m.n) throw new Error(`${name} points at a corner that does not exist`);
    }
    expect(made.solid.ni / 3).toBeGreaterThan(3000);
  });
  it('faces every triangle the way its normal points', () => {
    for (const m of [made.solid, made.houses, made.under]) {
      let wrong = 0;
      for (let i = 0; i < m.ni; i += 3) {
        const [a, b, c] = [m.index[i]! * 3, m.index[i + 1]! * 3, m.index[i + 2]! * 3];
        const u = [0, 1, 2].map((k) => m.pos[b + k]! - m.pos[a + k]!) as [number, number, number];
        const v = [0, 1, 2].map((k) => m.pos[c + k]! - m.pos[a + k]!) as [number, number, number];
        const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
        const size = Math.hypot(...n);
        const dot = n[0]! * m.nor[a]! + n[1]! * m.nor[a + 1]! + n[2]! * m.nor[a + 2]!;
        if (size > 0.02 && dot < -0.2 * size * 127) wrong++;
      }
      expect(wrong / Math.max(1, m.ni / 3)).toBeLessThan(0.004);
    }
  });
  it('makes less when a tile is far away', () => expect(build(tile, false, marks, show).solid.ni).toBeLessThan(made.solid.ni));
});

describe('riding along (task 1.17)', () => {
  const ride = new Ride('Test', new Float32Array([0, 0, 0, 100, 0, 0, 100, 0, -50]), 2, 10);
  it('knows how long the line is', () => expect(ride.length).toBeCloseTo(150, 3));
  it('finds its place and stops at the end', () => {
    expect(ride.place(125, new Vector3()).toArray()).toEqual([100, 0, -25]);
    expect(ride.nearest(99, -20)).toBe(100);
    const [eye, look] = [new Vector3(), new Vector3()];
    expect(ride.step(2, eye, look)).toBe(true);
    expect(look.x).toBeGreaterThan(eye.x);
    expect(ride.step(100, eye, look)).toBe(false);
  });
});
