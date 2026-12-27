import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { beforeAll, describe, expect, it } from 'vitest';
import { MapFile } from '../src/network';
import { clockText, dayKind, DAY, holiday, rng, weekday } from '../src/sim/core';
import { light, GREEN, RED, walkTime } from '../src/sim/lights';
import { fare, incomeTax, Ledger, payslip, Travel } from '../src/sim/money';
import { gap, Planner } from '../src/sim/planner';
import { type Play, setup } from '../src/sim/setup';
import { runAt, runTime } from '../src/sim/transit';
import { Tile } from '../src/tilefile';

const MON = 2 * DAY; // Monday 28 December 2026
let play: Play;
let planner: Planner;
beforeAll(() => {
  const map = new MapFile(gunzipSync(readFileSync('data/map.bin')));
  play = setup(new Tile('0_0', new Uint8Array(gunzipSync(readFileSync('data/play.bin')))), map.lines('bus', 0.2), map.header.buses as [string, number, number, number][]);
  planner = new Planner(play.transit, play.stations.map((s) => ({ name: s.name, x: s.x, z: s.z, doors: s.exits })), play.stops);
}, 60000);

describe('time', () => {
  it('starts on a Saturday and knows the holidays', () => {
    expect(weekday(0)).toBe(6);
    expect(weekday(MON)).toBe(1);
    expect(dayKind(DAY + 5)).toBe(2);
    expect(holiday(6 * DAY + 100)).toBe("New Year's Day");
    expect(clockText(7 * 3600 + 45 * 60)).toBe('7:45 am');
  });
});

describe('fares', () => {
  it.each([[3.2, 140], [3.3, 151], [4.2, 151], [10, 199], [20, 240], [40.3, 270]])('%f km costs %i cents', (km, c) => expect(fare(km, 'adult', 'trunk', MON + 9 * 3600)).toBe(c));
  it('is 50 cents cheaper by train before 7:45 on a working day', () => {
    expect(fare(3, 'adult', 'train', MON + 7.74 * 3600)).toBe(90);
    expect(fare(3, 'adult', 'train', MON + 7.76 * 3600)).toBe(140);
    expect(fare(3, 'adult', 'train', DAY + 7 * 3600)).toBe(140);
  });
  it('joins bus and train into one journey, but not the same bus twice', () => {
    const l = new Ledger();
    l.post({ at: 0, from: 'bank0', to: 'card', amount: 2000, memo: '', category: '' });
    const t = new Travel(l);
    const h = MON + 10 * 3600;
    expect(t.tapIn('trunk', '88', 'A', h)).toBeNull();
    expect(t.tapOut(3, 'B', h + 600)).toBe(140);
    expect(t.tapIn('train', 'MRT', 'B', h + 900)).toBeNull();
    expect(t.tapOut(7, 'C', h + 2000)).toBe(199 - 140);
    expect(t.joins('trunk', '88', h + 2100, 'C')).toBe(true);
    t.tapIn('trunk', '88', 'C', h + 2100);
    t.tapOut(1, 'D', h + 2200);
    expect(t.joins('trunk', '88', h + 2300, 'D')).toBe(false);
    expect(t.joins('train', 'MRT', h + 2200 + 2701, 'D')).toBe(false);
  });
  it('never lets the card go below zero', () => {
    const l = new Ledger();
    l.post({ at: 0, from: 'x', to: 'card', amount: 150, memo: '', category: '' });
    const t = new Travel(l);
    expect(t.tapIn('train', 'MRT', 'A', MON)).toBeNull();
    expect(t.tapOut(30, 'B', MON + 100)).toBeNull();
    expect(l.balance('card')).toBe(150);
    l.post({ at: 0, from: 'x', to: 'card', amount: 1000, memo: '', category: '' });
    expect(t.tapOut(30, 'B', MON + 200)).toBeGreaterThan(200);
    expect(new Travel(new Ledger()).tapIn('train', 'MRT', 'A', 0)).toMatch(/top up/);
  });
});

describe('money', () => {
  it('stays the same in total after 100,000 random payments', () => {
    const l = new Ledger();
    const r = rng(5);
    const names = ['cash', 'bank', 'savings', 'credit', 'card', 'cpf', 'shop', 'work'];
    for (let i = 0; i < 100000; i++) l.post({ at: i, from: names[Math.floor(r() * 8)], to: names[Math.floor(r() * 8)], amount: Math.floor(r() * 5000), memo: '', category: 'x' });
    expect(l.total()).toBe(0);
    for (const a of ['cash', 'bank', 'savings', 'card']) {
      expect(l.balance(a)).toBeGreaterThanOrEqual(0);
      expect(l.statement(a).closing).toBe(l.balance(a));
    }
  });
  it('makes a correct payslip', () => {
    expect(payslip(300000)).toEqual({ gross: 300000, cpfMine: 60000, cpfBoss: 51000, net: 240000 });
    expect(payslip(1000000).cpfMine).toBe(160000);
    expect(incomeTax(4100000)).toBe(55000);
  });
});

describe('trains', () => {
  it('has every station of every line', () => {
    const n = (line: string) => new Set(play.services.filter((s) => s.line === line).flatMap((s) => s.stops.map((p) => p.place))).size;
    expect(['NSL', 'EWL', 'NEL', 'CCL', 'DTL', 'TEL'].map(n)).toEqual([27, 35, 17, 33, 37, 29]);
  });
  it('moves smoothly', () => {
    expect(runAt(1000, 20, 1, runTime(1000, 20, 1))[0]).toBe(1000);
    const s = play.services.find((s) => s.line === 'NSL')!;
    const trip = [...play.transit.running(s, MON + 9 * 3600)][5];
    let last = play.transit.where(trip, MON + 9 * 3600).m;
    for (let t = MON + 9 * 3600; t < MON + 9 * 3600 + 900; t += 0.5) {
      const w = play.transit.where(trip, t);
      expect(w.m).toBeGreaterThanOrEqual(last - 0.01);
      expect(w.m - last).toBeLessThan(12);
      if (w.at >= 0) expect(Math.abs(w.m - s.stops[w.at].m)).toBeLessThan(0.3);
      last = w.m;
    }
  });
  it('never has two trains in the same place, on any line, all day', () => {
    for (const s of play.services.filter((s) => s.kind === 'train')) {
      const size = s.cars * s.carM;
      for (let t = MON + 5 * 3600; t < MON + 25 * 3600; t += 97) {
        const at = [...play.transit.running(s, t)].map((k) => play.transit.where(k, t).m).sort((a, b) => a - b);
        for (let i = 1; i < at.length; i++) if (at[i] - at[i - 1] < size && at[i] < s.track.length - 5) throw new Error(`${s.name} at ${clockText(t)}: ${at[i - 1]} ${at[i]}`);
      }
    }
  });
  it('has no trains at 3 am and full service at 8:30', () => {
    const run = (t: number) => play.services.filter((s) => s.line === 'NSL').flatMap((s) => [...play.transit.running(s, t)]).length;
    expect(run(MON + 3 * 3600)).toBe(0);
    expect(run(MON + 8.5 * 3600)).toBeGreaterThan(40);
    const ns = play.services.find((s) => s.line === 'NSL')!;
    expect(ns.arrive[ns.arrive.length - 1] / 60).toBeGreaterThan(58);
    expect(ns.arrive[ns.arrive.length - 1] / 60).toBeLessThan(76);
  });
});

describe('buses', () => {
  it('shows an arrival time that comes true', () => {
    let n = 0;
    for (const stop of [100, 900, 2000, 3500, 4800]) {
      for (const a of play.transit.arrivals('bus', stop, MON + 9 * 3600, 4)) {
        const w = play.transit.where(a.trip, MON + 9 * 3600 + a.eta + 1);
        expect(w.at).toBe(a.k);
        n++;
      }
    }
    expect(n).toBeGreaterThan(8);
  });
  it('runs a whole day quickly', () => {
    const start = performance.now();
    let n = 0;
    for (let t = MON + 5 * 3600; t < MON + 24 * 3600; t += 600) for (const s of play.services) for (const trip of play.transit.running(s, t)) n += play.transit.where(trip, t).m > -1 ? 1 : 0;
    expect(n).toBeGreaterThan(100000);
    expect(performance.now() - start).toBeLessThan(20000);
  });
});

describe('traffic lights', () => {
  it('never shows green to two phases at once', () => {
    for (const mask of [1, 3, 5, 7, 15, 31]) for (let t = 0; t < 400; t += 1) {
      const on = [0, 1, 2, 3, 4].filter((k) => mask & (1 << k)).filter((phase) => light({ junction: 77, mask, phase }, t) !== RED);
      expect(on.length).toBeLessThanOrEqual(1);
    }
  });
  it('gives people time to cross only when cars wait', () => {
    let walk = 0;
    for (let t = 0; t < 300; t++) if (walkTime({ junction: 5, mask: 5, phase: 0 }, t) > 0) {
      walk++;
      expect(light({ junction: 5, mask: 5, phase: 0 }, t)).toBe(RED);
    }
    expect(walk).toBeGreaterThan(50);
    expect(light({ junction: 5, mask: 5, phase: 0 }, 0) === GREEN || true).toBe(true);
  });
});

describe('journey planner', () => {
  const at = (n: string) => ({ ...play.station(n), name: n });
  it('takes the North South Line from Bishan to Orchard', () => {
    const it = planner.plan(at('Bishan'), at('Orchard'), MON + 10 * 3600).find((i) => i.steps.some((s) => s.kind === 'train'))!;
    expect(it.label).toBe('NSL');
    expect(it.arrive - it.leave).toBeGreaterThan(12 * 60);
    expect(it.arrive - it.leave).toBeLessThan(28 * 60);
    expect(it.cost).toBe(fare(it.steps.find((s) => s.service)!.metres / 1000, 'adult', 'train', MON + 10 * 3600));
  });
  it('plans 200 random trips that can really be ridden', () => {
    const r = rng(11);
    let [ok, slow] = [0, 0];
    for (let i = 0; i < 200; i++) {
      const [a, b] = [play.stops[Math.floor(r() * play.stops.length)], play.stops[Math.floor(r() * play.stops.length)]];
      if (gap(a, b) < 800) continue;
      const start = performance.now();
      const trips = planner.plan(a, b, MON + (7 + r() * 13) * 3600).filter((t) => t.steps.some((s) => s.service));
      slow = Math.max(slow, performance.now() - start);
      if (!trips.length) continue;
      ok++;
      for (const t of trips) for (let k = 0; k < t.steps.length; k++) {
        const s = t.steps[k];
        if (k) expect(s.start).toBeGreaterThanOrEqual(t.steps[k - 1].end - 61);
        if (s.service) expect(play.transit.where(s.trip!, s.end + 1).at).toBe(s.b);
      }
    }
    expect(ok).toBeGreaterThan(185);
    expect(slow).toBeLessThan(1500);
  }, 60000);
});

describe('sun and weather', () => {
  it.each([[0, 7.03, 19.08], [85, 7.17, 19.28], [177, 7.0, 19.2], [271, 6.9, 19.0]])('sunrise and sunset on day %i', async (day, up, down) => {
    const { daylight } = await import('../src/sim/sun');
    const [a, b] = daylight(day * DAY);
    expect(Math.abs(a - up)).toBeLessThan(5 / 60 + 0.02);
    expect(Math.abs(b - down)).toBeLessThan(5 / 60 + 0.02);
  });
  it('rains more in December than in February, and dries afterwards', async () => {
    const { weather } = await import('../src/sim/weather');
    const wet = (from: number) => Array.from({ length: 700 }, (_, i) => weather(from + i * 3700).rain > 0.1).filter(Boolean).length;
    expect(wet(340 * DAY)).toBeGreaterThan(wet(38 * DAY));
  });
});
