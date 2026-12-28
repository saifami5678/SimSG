/** The halls of a journey: departure hall, shops behind the passport check, the lounge at the gate, arrivals, a foreign airport and a ferry terminal. */
import { luck } from '../sim/core';
import { Builder, doorWay, type Room, type RoomInfo } from './rooms';

const TEAL = '#1f4d5a';
const row = (b: Builder, x: number, z: number, n: number, turn: 0 | 1, seed: number, chance = 0.5): void => {
  // a bench with n seats: the people look away from its back
  for (let i = 0; i < n; i++) {
    const o = (i - (n - 1) / 2) * 0.62;
    const [px, pz] = turn ? [x, z + o] : [x + o, z];
    b.m.box(px, 0.4, pz, 0.27, 0.25, 0.06, 0, 0x3a4c55, true);
    if (turn) b.m.box(px + 0.25, 0.44, pz, 0.03, 0.26, 0.5, 0, 0x3a4c55, true);
    else b.m.box(px, 0.44, pz + 0.25, 0.26, 0.03, 0.5, 0, 0x3a4c55, true);
    b.at(px, pz, turn ? -Math.PI / 2 : 0, luck(seed, i) < 0.7 ? 'sit' : 'sit', '', chance);
  }
  const l = (n * 0.62) / 2;
  b.m.box(x, 0.3, z, turn ? 0.05 : l, turn ? l : 0.05, 0.08, 0, 0x9aa3a8, true);
  for (const s of [-1, 1]) b.m.box(turn ? x : x + s * l * 0.8, 0, turn ? z + s * l * 0.8 : z, 0.05, 0.05, 0.32, 0, 0x9aa3a8);
  b.block(x - (turn ? 0.25 : l), z - (turn ? l : 0.25), x + (turn ? 0.25 : l), z + (turn ? l : 0.25), 0, 0.9);
};
/** A line of desks with people behind them. */
function desks(b: Builder, x0: number, z: number, n: number, gap: number, role: string, colour: number, label: string, act: string, arg = '', bg = TEAL, words = ''): void {
  for (let i = 0; i < n; i++) {
    const x = x0 + i * gap;
    b.box(x, z, 0.85, 0.35, 0, 1.08, colour);
    b.m.box(x + 0.35, 1.08, z - 0.05, 0.22, 0.03, 0.3, 0, 0x20282c, true);
    b.at(x, z - 0.85, Math.PI, 'idle', role);
    b.m.box(x, 2.62, z - 0.3, 0.9, 0.05, 0.42, 0, 0x20282c, true);
    if (words) b.sign(words, x, 2.83, z - 0.24, 0, 1.75, 0.38, bg);
    for (let q = 0; q < 3; q++) b.at(x + (luck(i, q) - 0.5) * 0.4, z + 1.5 + q * 0.85, 0, q % 2 ? 'phone' : 'idle', '', 0.55 - q * 0.15);
    b.use(x, z + 0.95, label, act, arg, 1.15);
  }
}
const screens = (b: Builder, lines: string[], x: number, y: number, z: number, turn: number, w: number, h: number): void => {
  b.m.box(x, y - h / 2 - 0.06, z - (turn ? -0.05 : 0.05), w / 2 + 0.08, 0.04, h + 0.12, 0, 0x15191b, true);
  b.sign(lines.join('\n'), x, y, z, turn, w, h, '#0e1518', '#ffdf9a');
};
/** Flags are not used: a stripe in two colours tells the countries apart. */
const COLOURS = { malaysia: [0x1c3f78, 0xe0b52a], japan: [0xb5402f, 0xf4f1ea], singapore: [0x2f6b6b, 0xe3e8e6] } as const;
const WORDS = {
  malaysia: { hello: 'Selamat datang  ·  Welcome to Malaysia', in: 'Imigresen\nImmigration', bags: 'Tuntutan bagasi\nBaggage claim', customs: 'Kastam\nCustoms', out: 'Keluar  ·  Way out', food: 'Restoran  ·  Food', change: 'Pengurup wang\nMoney changer' },
  japan: { hello: 'ようこそ日本へ  ·  Welcome to Japan', in: '入国審査\nImmigration', bags: '手荷物受取所\nBaggage claim', customs: '税関\nCustoms', out: '出口  ·  Way out', food: 'お食事  ·  Food', change: '両替\nMoney exchange' },
  singapore: { hello: 'Welcome to Singapore', in: 'Immigration', bags: 'Baggage claim', customs: 'Customs', out: 'Way out', food: 'Food', change: 'Money changer' },
} as const;

export function hall(o: RoomInfo): Room {
  const { id, kind, name } = o;
  const lines = o.extra?.lines ?? [];
  const L = (...k: number[]) => luck(id, ...k);
  switch (kind) {
    case 'terminal': {
      const b = new Builder(46, 30, 7.5, 0xcfd2cf, 0xe6e9e7, 0xf4f6f5);
      const entry = doorWay(b, 'leave', 'Go outside');
      b.m.box(0, 2.3, 14.9, 6, 0.04, 2.6, 0, 0xa9c4cc, true);
      for (let i = 0; i < 9; i++) b.m.box(-20 + i * 5, 0, 14.94, 0.08, 0.03, 7.2, 0, 0xaab3b6);
      desks(b, -18, -3, 6, 3, 'office', 0x2f5a6a, 'Check in and drop your bag', 'checkin', '', TEAL, 'Check-in');
      // machines
      for (let i = 0; i < 5; i++) {
        const x = 4 + i * 1.7;
        b.box(x, 2, 0.28, 0.22, 0, 1.35, 0xe3e8e6);
        b.m.box(x, 1.02, 2.23, 0.2, 0.01, 0.28, 0, 0x2f8fe0);
        b.use(x, 3.1, 'Check in at a machine', 'checkin', 'machine', 1);
        b.at(x, 3, 0, 'phone', '', 0.3);
      }
      screens(b, ['Departures', ...lines], 9, 4.7, 5.9, 0, 9.5, 3);
      b.m.box(9, 6.2, 5.85, 0.05, 0.05, 1.3, 0, 0x8d969b);
      screens(b, ['Departures', ...lines], -10, 4.7, 9, 0, 9.5, 3);
      b.m.box(-10, 6.2, 8.95, 0.05, 0.05, 1.3, 0, 0x8d969b);
      // passport check
      b.wall(-23, -9, 6, -9, 0, 3.4, 0x2f4650);
      b.wall(18, -9, 23, -9, 0, 3.4, 0x2f4650);
      b.sign('Departure immigration and security', 12, 3.9, -8.9, 0, 11.6, 0.8, '#8a5a1f');
      for (let i = 0; i < 6; i++) {
        const x = 7.1 + i * 1.95;
        b.box(x, -9, 0.16, 1.1, 0, 1.15, 0xd3d8da);
        b.m.box(x, 1.15, -8.2, 0.12, 0.16, 0.05, 0, i % 2 ? 0x3fae6a : 0x2a8fc4, true);
      }
      b.block(6, -9, 18, -9);
      b.at(19.4, -7.6, 2.8, 'idle', 'staff');
      b.use(12, -7.2, 'Go through immigration and security', 'depart', '', 4.6);
      b.box(-19.5, 11.5, 1.6, 0.45, 0, 1.1, 0x7a5a3c);
      b.at(-19.5, 10.6, 0, 'idle', 'cook');
      b.use(-19.5, 12.5, 'Coffee and toast', 'shop', 'kopitiam', 1.6);
      b.sign('Coffee  ·  Toast', -19.5, 2.8, 11.1, 0, 3, 0.5, '#5a3a24', '#fff6e0');
      b.box(19.5, 11.6, 1.5, 0.45, 0, 1.1, 0x33454f);
      b.at(19.5, 10.7, 0, 'idle', 'office');
      b.use(19.5, 12.6, 'Airport information', 'airinfo', '', 1.7);
      b.sign('Information', 19.5, 2.8, 11.2, 0, 2.8, 0.5);
      b.box(-22.4, 3, 0.35, 0.3, 0, 1.6, 0x2a6fb8);
      b.use(-21.4, 3, 'Cash machine', 'atm');
      for (const [x, z] of [[-6, 8], [2, 10], [15, 8.5]] as const) row(b, x, z, 5, 0, id + x, 0.55);
      for (const x of [-13, 5, 22]) b.plant(x, 13.6);
      for (let i = 0; i < 12; i++) {
        const [x, z] = [-20 + L(i, 1) * 40, 4 + L(i, 2) * 8];
        b.at(x, z, L(i, 3) * 6, L(i, 4) < 0.5 ? 'phone' : 'talk', '', 0.5);
        if (L(i, 5) < 0.7) { b.m.box(x + 0.5, 0.06, z, 0.2, 0.13, 0.62, 0, [0x2f5a6a, 0xb5402f, 0x33393b, 0xd9a13a][i % 4]!, true); b.m.box(x + 0.5, 0.66, z - 0.1, 0.12, 0.01, 0.3, 0, 0x8d969b, true); }
      }
      b.sign(name, 0, 5.9, -14.9, 0, 14, 1.2, '#22454f');
      return b.done(kind, name, entry);
    }
    case 'airside': {
      const b = new Builder(56, 24, 6.5, 0xb9a98e, 0xefece4, 0xf6f6f3);
      const shops: [string, string][] = [['cafe', 'cafe'], ['clothes', 'clothes'], ['electronics', 'electronics'], ['food', 'food'], ['books', 'books'], ['convenience', 'convenience'], ['bakery', 'bakery']];
      shops.forEach(([k], i) => {
        const x = -23.5 + i * 7.8;
        const t = ['Pandan Coffee', 'Batik & Linen', 'Mynah Gadgets', 'Straits Table', 'Reading Room', 'Quick Corner', 'Kaya Bakes'][i]!;
        b.m.box(x, 0.05, -11.93, 3, 0.04, 3, 0, 0xa9c4cc, true);
        b.m.box(x, 0, -11.88, 0.8, 0.05, 2.4, 0, 0x33393b, true);
        b.sign(t, x, 3.6, -11.82, 0, 5.4, 0.8, ['#5a3a24', '#5a2f4a', '#22454f', '#b5402f', '#3a4a6a', '#2f5a45', '#7a5a1f'][i]);
        b.use(x, -10.9, `Enter ${t}`, 'inner', `${k}|${id * 31 + i}|${t}`, 1.7);
        b.at(x + 2, -9.6, L(i) * 6, L(i, 2) < 0.5 ? 'phone' : 'talk', '', 0.6);
      });
      // an indoor garden in the middle
      for (let i = 0; i < 16; i++) b.plant(-7 + (i % 8) * 2, -1.2 + Math.floor(i / 8) * 1.5);
      b.box(0, -0.5, 8.4, 1.7, 0, 0.3, 0x8a7a5f, false);
      b.block(-8.4, -2.2, 8.4, -2.2);
      b.block(-8.4, 1.2, 8.4, 1.2);
      b.block(-8.4, -2.2, -8.4, 1.2);
      b.block(8.4, -2.2, 8.4, 1.2);
      for (const x of [-21, -14, 14, 21]) { row(b, x, 2.5, 5, 0, id + x, 0.5); row(b, x, -3.5, 5, 0, id + x + 1, 0.5); }
      screens(b, ['Your flight', ...lines], 0, 4.4, 6.2, 0, 11, 2.6);
      b.m.box(0, 5.7, 6.15, 0.05, 0.05, 0.8, 0, 0x8d969b);
      b.m.box(0, 0, 11.9, 2.6, 0.05, 2.7, 0, 0x26363e);
      b.sign('To the gates', 0, 3.15, 11.84, Math.PI, 5.2, 0.7, '#e0a83a', '#1a1c1d');
      b.use(0, 10.6, 'Walk to your gate', 'gate', '', 3);
      b.m.box(-24, 0, 11.94, 0.8, 0.03, 2.2, 0, 0xd9d2c0);
      b.use(-24, 11, 'Toilets', 'toilet');
      b.box(23, 9.5, 1.4, 0.45, 0, 1.1, 0x7a5a1f);
      b.at(23, 10.4, 0, 'idle', 'office');
      b.use(23, 8.4, 'Change money', 'exchange', '', 1.6);
      b.sign('Money changer', 23, 2.7, 9.2, 0, 3, 0.5, '#7a5a1f');
      b.use(-21, 3.6, 'Rest here for an hour', 'rest', '', 1.6);
      for (let i = 0; i < 14; i++) b.at(-25 + L(i, 11) * 50, 4 + L(i, 12) * 5, L(i, 13) * 6, L(i, 14) < 0.5 ? 'phone' : 'idle', '', 0.5);
      b.sign('Airside', 0, 5.6, -11.9, 0, 6, 0.7, '#22454f');
      return b.done(kind, name, { x: -26, z: 0, turn: Math.PI / 2 });
    }
    case 'lounge': {
      // glass on three sides, with the real apron outside. The fourth side belongs to the building
      const b = new Builder(20, 16, 4.2, 0x8a99a0, 0xe6e9e7, 0xf4f6f5, true);
      const solid = o.extra?.solid ?? 1;
      const sides: [number, number, number, number, number, number][] = [[-10, -8, 10, -8, 0, 1], [10, -8, 10, 8, -1, 0], [10, 8, -10, 8, 0, -1], [-10, 8, -10, -8, 1, 0]];
      sides.forEach(([x0, z0, x1, z1, nx, nz], k) => {
        const w = (lo: number, hi: number, c: number) => {
          b.m.wall(x0, z0, x1, z1, lo, lo, hi, hi, nx, nz, c);
          b.m.wall(x0, z0, x1, z1, lo, lo, hi, hi, -nx, -nz, c);
        };
        if (k === solid) return w(0, 4.2, 0xe6e9e7);
        w(0, 0.35, 0xc9cfcf);
        w(3.7, 4.2, 0xd9dddc);
        const n = Math.round(Math.hypot(x1 - x0, z1 - z0) / 2.5);
        for (let i = 0; i <= n; i++) b.m.box(x0 + ((x1 - x0) * i) / n + nx * 0.05, 0.35, z0 + ((z1 - z0) * i) / n + nz * 0.05, 0.045, 0.045, 3.36, 0, 0x7d888c);
        b.m.box((x0 + x1) / 2 + nx * 0.05, 1.1, (z0 + z1) / 2 + nz * 0.05, nx ? 0.03 : 10, nx ? 8 : 0.03, 0.05, 0, 0x7d888c, true);
      });
      for (const x of [-6, 0, 6]) for (const z of [-4.4, -1.6]) row(b, x, z, 6, 0, id + x + z, 0.62);
      b.box(4.5, 4.4, 1.3, 0.4, 0, 1.1, 0x2f5a6a);
      b.m.box(4.1, 1.1, 4.35, 0.2, 0.03, 0.28, 0, 0x20282c, true);
      b.at(4.2, 5.2, 0, 'idle', 'office');
      b.at(5.1, 5.2, 0, 'idle', 'office');
      b.use(4.5, 3.5, 'Show your boarding pass and board', 'board', '', 2);
      screens(b, lines, 4.5, 3, 3.6, 0, 4.4, 1.1);
      for (const s of [-1, 1]) b.m.box(4.5 + s * 1.9, 3.55, 3.55, 0.03, 0.03, 0.65, 0, 0x8d969b);
      b.use(-7.5, 4.5, 'Go back to the shops', 'airside', '', 1.8);
      b.sign('Shops  ·  Skytrain', -7.5, 2.9, solid === 0 ? -7.9 : 5.9, 0, 3.4, 0.5, '#e0a83a', '#1a1c1d');
      b.use(-2, 5, 'Wait here until boarding', 'waitgate', '', 1.6);
      for (let i = 0; i < 7; i++) b.at(1.5 + i * 0.75, 2.4 - (i % 2) * 0.2, -Math.PI / 2 + 0.2, i % 2 ? 'phone' : 'idle', '', 0.55);
      return b.done(kind, name, { x: -6, z: 4, turn: 0 });
    }
    case 'pier': {
      const b = new Builder(24, 15, 4, 0xc9c4b6, 0xe9ece8, 0xf4f6f5);
      const entry = doorWay(b, 'leave', 'Go outside');
      desks(b, -8, -2.5, 3, 3.4, 'office', 0x2f5a6a, 'Buy a ferry ticket', 'ferry', '', TEAL, 'Tickets');
      screens(b, ['Sailings', ...lines], 6, 3, -7.4, 0, 8, 1.6);
      b.m.box(6, 0, -7.44, 1.4, 0.03, 2, 0, 0x26363e);
      b.use(6, -6.2, 'Go on board', 'sail', '', 2.4);
      for (const x of [-7, 1, 8]) row(b, x, 3.5, 5, 0, id + x, 0.5);
      b.box(11.2, 1, 0.35, 0.5, 0, 1.8, 0xb5402f);
      b.use(10.2, 1, 'Snacks and drinks', 'shop', 'convenience');
      b.sign(name, -5, 3.1, -7.44, 0, 9, 0.8, '#22454f');
      return b.done(kind, name, entry);
    }
    default: {
      // arrivals, here and abroad
      const land = o.extra?.country ?? 'singapore';
      const w = WORDS[land];
      const [c0, c1] = COLOURS[land];
      const b = new Builder(44, 30, 6, land === 'japan' ? 0xd8d9d6 : 0xd2cbbb, 0xefeeea, 0xf6f7f6);
      // passport desks across the hall, then the belts, then customs and the way out
      b.wall(-22, 4.2, -13, 4.2, 0, 3, c0);
      b.wall(13, 4.2, 22, 4.2, 0, 3, c0);
      b.m.box(0, 3.5, 4.2, 22, 0.08, 0.9, 0, c0, true);
      b.sign(w.in.replace('\n', '  ·  '), 0, 3.95, 4.31, 0, 12, 0.75, `#${c0.toString(16).padStart(6, '0')}`);
      for (let i = 0; i < 8; i++) {
        const x = -11.4 + i * 3.25;
        b.box(x, 4.2, 0.5, 0.9, 0, 1.15, 0x5a6a70);
        b.m.box(x, 1.15, 4.2, 0.5, 0.05, 0.9, 0, 0xa9c4cc, true);
        b.at(x, 3, Math.PI, 'idle', 'staff');
        for (let q = 0; q < 3; q++) b.at(x + 1.6, 5.4 + q * 0.9, 0, q % 2 ? 'phone' : 'idle', '', 0.45 - q * 0.1);
      }
      b.block(-13, 4.2, 13, 4.2);
      b.use(0, 6.2, 'Show your passport', 'passport', '', 12);
      b.sign(w.hello, 0, 5.1, -14.9, 0, 20, 1.1, `#${c0.toString(16).padStart(6, '0')}`);
      b.m.box(0, 4.35, -14.93, 22, 0.02, 0.16, 0, c1, true);
      for (const x of [-14, -4]) {
        b.box(x, -2.5, 3.4, 1.3, 0, 0.55, 0x3a4144);
        b.m.box(x, 0.55, -2.5, 3.2, 1.1, 0.03, 0, 0x202527, true);
        b.m.box(x, 0.58, -2.5, 2.2, 0.35, 0.5, 0, 0x8d969b, true);
        for (let i = 0; i < 6; i++) b.m.box(x - 2.8 + i * 1.1, 0.58, -2.5 + (i % 2 ? 0.8 : -0.8), 0.3, 0.2, 0.36, 0, [0x2f5a6a, 0xb5402f, 0x33393b, 0xd9a13a, 0x5a2f4a, 0x8d969b][i]!, true);
        b.use(x, -0.4, 'Take your bag from the belt', 'bag', '', 3.4);
        for (let i = 0; i < 4; i++) b.at(x - 2.4 + i * 1.6, -0.5, 0, i % 2 ? 'phone' : 'idle', '', 0.5);
      }
      b.sign(w.bags.replace('\n', '  ·  '), -9, 3.4, -4.6, 0, 7, 0.6, '#8a5a1f');
      b.m.box(-9, 3.75, -4.65, 0.04, 0.04, 2.3, 0, 0x8d969b);
      b.box(9, -5.5, 1.5, 0.4, 0, 1.05, 0x5a6a70);
      b.at(9, -6.4, Math.PI, 'idle', 'staff');
      b.sign(w.customs.replace('\n', '  ·  '), 9, 2.7, -5.9, 0, 3.6, 0.5, '#2f6b4f');
      // the way out
      b.m.box(16, 0, -14.94, 2.4, 0.03, 2.7, 0, 0xa9c4cc);
      b.m.box(16, 0, -14.9, 0.04, 0.03, 2.7, 0, 0x5d6b6e);
      b.sign(w.out, 16, 3.15, -14.88, 0, 5.4, 0.6, '#e0a83a', '#1a1c1d');
      b.use(16, -13.6, land === 'singapore' ? 'Go out to the city' : 'Go into the city', 'city', '', 2.8);
      if (land !== 'singapore') {
        b.box(-18, -12.4, 1.8, 0.45, 0, 1.1, 0x7a5a3c);
        b.at(-18, -13.4, Math.PI, 'idle', 'cook');
        b.sign(w.food, -18, 2.9, -13, 0, 4, 0.55, '#b5402f', '#fff6e0');
        b.use(-18, -11.3, 'Order something to eat', 'shop', `food ${land}`, 1.8);
        for (const x of [-20, -17, -14]) b.table(x, -8.8, 0xd8d2c2, 0.5);
        b.box(-8, -12.4, 1.4, 0.45, 0, 1.1, 0x7a5a1f);
        b.at(-8, -13.4, Math.PI, 'idle', 'office');
        b.sign(w.change.replace('\n', '  ·  '), -8, 2.9, -13, 0, 4.4, 0.5, '#7a5a1f');
        b.use(-8, -11.3, 'Change money', 'exchange', land, 1.6);
        b.box(3, -12.4, 1.6, 0.45, 0, 1.1, 0x2f5a6a);
        b.at(3, -13.4, Math.PI, 'idle', 'office');
        b.sign('Departures  ·  Singapore', 3, 2.9, -13, 0, 4.6, 0.5, TEAL);
        b.use(3, -11.3, 'Fly home to Singapore', 'home', '', 1.8);
      } else {
        b.box(3, -12.4, 1.6, 0.45, 0, 1.1, 0x33454f);
        b.at(3, -13.4, Math.PI, 'idle', 'office');
        b.sign('Transport', 3, 2.9, -13, 0, 3, 0.5, TEAL);
        b.use(3, -11.3, 'Ask how to get home', 'gohome', '', 1.8);
      }
      if (lines.length) screens(b, lines, -13, 3.2, 13.6, Math.PI, 7, 1.4);
      for (const [x, z] of [[-21, 9], [21, 9], [21, -8], [-1.5, -13.6]] as const) b.plant(x, z);
      for (let i = 0; i < 12; i++) b.at(-20 + L(i, 1) * 40, i < 6 ? 8 + L(i, 2) * 5 : -11 + L(i, 2) * 4, L(i, 3) * 6, L(i, 4) < 0.5 ? 'phone' : 'talk', '', 0.45);
      return b.done(kind, name, { x: 0, z: 13, turn: 0 });
    }
  }
}
