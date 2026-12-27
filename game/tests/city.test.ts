import { existsSync, readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { beforeAll, describe, expect, it } from 'vitest';
import { CityData } from '../src/play/citydata';
import { rng } from '../src/sim/core';
import { Tile } from '../src/tilefile';

const FOLDER = process.env.SG_CITY ?? '../city_data';
const packs = new Map<string, Record<string, string>>();
const load = async (key: string): Promise<Tile | null> => {
  const [x, y] = key.split('_').map(Number);
  const name = `${Math.floor(x / 10)}_${Math.floor(y / 10)}`;
  if (!packs.has(name)) {
    const file = `${FOLDER}/${name}.js`;
    packs.set(name, existsSync(file) ? JSON.parse(readFileSync(file, 'utf8').replace(/^sgData\("[^"]+",/, '').replace(/\);\s*$/, '')) : {});
  }
  const text = packs.get(name)![key];
  return text ? new Tile(key, new Uint8Array(gunzipSync(Buffer.from(text, 'base64')))) : null;
};
describe.skipIf(!existsSync(FOLDER))('walking and driving network', () => {
  let city: CityData;
  beforeAll(() => {
    city = new CityData(load);
  });
  it('walks from Bishan station to the park', async () => {
    const r = await city.route({ x: -285, z: -7056 }, { x: -700, z: -8300 });
    expect(r).not.toBeNull();
    expect(r!.metres).toBeGreaterThan(1200);
    expect(r!.metres).toBeLessThan(2600);
    for (let i = 3; i < r!.p.length; i += 3) expect(Math.abs(r!.p[i + 1] - r!.p[i - 2])).toBeLessThan(25);
  });
  it('finds 200 random walks across the island', async () => {
    const r = rng(3);
    const doors: { x: number; y: number; z: number; name: string }[] = [];
    for (const k of ['59_73', '73_68', '40_70', '56_60', '66_80', '45_87', '80_65', '50_66', '35_70', '61_66']) {
      await city.tile(k);
      doors.push(...(city.cells.get(k)?.doors.slice(0, 40) ?? []));
    }
    let [ok, tried] = [0, 0];
    for (let i = 0; i < 400 && tried < 200; i++) {
      const [a, b] = [doors[Math.floor(r() * doors.length)], doors[Math.floor(r() * doors.length)]];
      if (Math.hypot(a.x - b.x, a.z - b.z) > 1500 || a === b) continue;
      tried++;
      if (await city.route(a, b)) ok++;
    }
    expect(ok / tried).toBeGreaterThan(0.97);
  }, 60000);
  it('links lanes to each other', async () => {
    await city.around({ x: -285, z: -7056 }, 900);
    let [n, dead] = [0, 0];
    for (const l of city.near('lanes', { x: -285, z: -7056 }, 400)) {
      n++;
      if (!l.to.length) dead++;
      expect(l.track.length).toBeGreaterThan(0);
    }
    expect(n).toBeGreaterThan(150);
    expect(dead / n).toBeLessThan(0.1);
  });
});
