/** Interiors. Each kind of room is built from a plan with a few numbers that differ from place to place. */
import { CanvasTexture, DoubleSide, Group, Mesh, MeshBasicMaterial, MeshLambertMaterial, PlaneGeometry, SRGBColorSpace } from 'three';
import { Mesher } from '../mesher';
import { luck, pick } from '../sim/core';
import { goodsFor, shopName } from '../sim/goods';
import { hall } from './halls';
import type { Wall } from './surface';

export interface Use { x: number; z: number; r: number; label: string; act: string; arg?: string }
export interface Standing { x: number; y: number; z: number; turn: number; pose: 'idle' | 'sit' | 'talk' | 'phone'; role: string; chance: number }
export interface Room { kind: string; title: string; w: number; d: number; h: number; group: Group; walls: Wall[]; uses: Use[]; people: Standing[]; entry: { x: number; z: number; turn: number }; open: boolean }

const cabin = new MeshLambertMaterial({ vertexColors: true, side: DoubleSide });
const boards = new Map<string, MeshBasicMaterial>();
/** Words on a sign. Bright, so they can be read at night too. */
export function board(text: string, bg = '#1f4d43', fg = '#ffffff', wide = 4): MeshBasicMaterial {
  const key = `${text}|${bg}|${fg}|${wide}`;
  let m = boards.get(key);
  if (!m) {
    const k = document.createElement('canvas');
    k.height = 96;
    k.width = Math.min(1024, Math.round(96 * wide));
    const g = k.getContext('2d')!;
    g.fillStyle = bg;
    g.fillRect(0, 0, k.width, k.height);
    const lines = text.split('\n');
    const size = Math.min(62, 78 / lines.length);
    g.fillStyle = fg;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    lines.forEach((l, i) => {
      let s = size;
      do g.font = `600 ${s}px "Segoe UI", "Noto Sans", system-ui, sans-serif`;
      while (g.measureText(l).width > k.width * 0.94 && (s -= 2) > 10);
      g.fillText(l, k.width / 2, 50 + (i - (lines.length - 1) / 2) * size * 1.12);
    });
    const t = new CanvasTexture(k);
    t.colorSpace = SRGBColorSpace;
    t.anisotropy = 4;
    m = new MeshBasicMaterial({ map: t, toneMapped: false });
    boards.set(key, m);
  }
  return m;
}
export function sign(to: Group, text: string, x: number, y: number, z: number, turn: number, w: number, h: number, bg?: string, fg?: string): void {
  const m = new Mesh(new PlaneGeometry(w, h), board(text, bg, fg, w / h));
  m.position.set(x, y, z);
  m.rotation.y = turn;
  to.add(m);
}

export class Builder {
  readonly m = new Mesher();
  readonly walls: Wall[] = [];
  readonly uses: Use[] = [];
  readonly people: Standing[] = [];
  readonly group = new Group();
  constructor(readonly w: number, readonly d: number, readonly h: number, floor: number, wall: number, roof: number, readonly open = false) {
    const [a, b] = [w / 2, d / 2];
    // floor tiles
    const step = 1.2;
    for (let x = -a; x < a - 0.01; x += step) for (let z = -b; z < b - 0.01; z += step) {
      const c = (Math.round((x + a) / step) + Math.round((z + b) / step)) % 2 ? floor : floor - 0x050505;
      this.m.quad([x, 0, z + Math.min(step, b - z), Math.min(a, x + step), 0, z + Math.min(step, b - z), Math.min(a, x + step), 0, z, x, 0, z], 0, 1, 0, c);
    }
    this.m.quad([-a, h, -b, a, h, -b, a, h, b, -a, h, b], 0, -1, 0, roof);
    if (!open) for (const [x0, z0, x1, z1] of [[-a, -b, a, -b], [a, -b, a, b], [a, b, -a, b], [-a, b, -a, -b]]) this.wall(x0, z0, x1, z1, 0, h, wall);
    else for (const [x0, z0, x1, z1] of [[-a, -b, a, -b], [a, -b, a, b], [a, b, -a, b], [-a, b, -a, -b]]) this.block(x0, z0, x1, z1);
    for (let x = -a + 2; x < a - 1; x += 4) for (let z = -b + 2; z < b - 1; z += 4) this.m.box(x, h - 0.06, z, 0.12, 0.9, 0.05, 0, 0xffffff, true);
  }
  block(x0: number, z0: number, x1: number, z1: number, low = 0, high = 3): void {
    this.walls.push({ x0, z0, x1, z1, low, high });
  }
  wall(x0: number, z0: number, x1: number, z1: number, low: number, high: number, colour: number): void {
    const l = Math.hypot(x1 - x0, z1 - z0) || 1;
    this.m.wall(x0, z0, x1, z1, low, low, high, high, -(z1 - z0) / l, (x1 - x0) / l, colour);
    this.block(x0, z0, x1, z1, low, high);
  }
  /** A solid box that people walk around. */
  box(x: number, z: number, hw: number, hl: number, y: number, high: number, colour: number, solid = true): void {
    this.m.box(x, y, z, hw, hl, high, 0, colour, true);
    if (solid && y < 1.2) for (const [a, b, c, d] of [[-hw, -hl, hw, -hl], [hw, -hl, hw, hl], [hw, hl, -hw, hl], [-hw, hl, -hw, -hl]]) this.block(x + a, z + b, x + c, z + d, y, y + high);
  }
  use(x: number, z: number, label: string, act: string, arg?: string, r = 1.5): void {
    this.uses.push({ x, z, r, label, act, arg });
  }
  at(x: number, z: number, turn: number, pose: Standing['pose'], role = '', chance = 1, y = 0): void {
    this.people.push({ x, y, z, turn, pose, role, chance });
  }
  sign(text: string, x: number, y: number, z: number, turn: number, w: number, h: number, bg?: string, fg?: string): void {
    sign(this.group, text, x, y, z, turn, w, h, bg, fg);
  }
  table(x: number, z: number, colour = 0xd8d2c2, chance = 0.5, seats = 4): void {
    this.m.box(x, 0.72, z, 0.45, 0.45, 0.05, 0, colour, true);
    this.m.box(x, 0, z, 0.05, 0.05, 0.72, 0, 0x7f888b);
    for (const [a, b, c, d] of [[-0.45, -0.45, 0.45, -0.45], [0.45, -0.45, 0.45, 0.45], [0.45, 0.45, -0.45, 0.45], [-0.45, 0.45, -0.45, -0.45]]) this.block(x + a, z + b, x + c, z + d);
    [[0, -0.75, Math.PI], [0, 0.75, 0], [-0.75, 0, Math.PI / 2], [0.75, 0, -Math.PI / 2]].slice(0, seats).forEach(([dx, dz, t]) => {
      this.m.box(x + dx, 0, z + dz, 0.05, 0.05, 0.42, 0, 0x7f888b);
      this.m.box(x + dx, 0.42, z + dz, 0.19, 0.19, 0.05, 0, 0xc8653a, true);
      this.at(x + dx, z + dz, t, 'sit', '', chance);
    });
  }
  shelf(x: number, z: number, hl: number, seed: number): void {
    this.box(x, z, 0.35, hl, 0, 1.75, 0xdfe2df);
    for (let y = 0.25; y < 1.7; y += 0.42) for (const s of [-1, 1]) for (let k = -hl + 0.12; k < hl - 0.05; k += 0.2) {
      const c = pick([0xc8432f, 0xe0b52a, 0x3f7f57, 0x2a6fb8, 0xf0ede2, 0x7a4a8a, 0xe07a3a, 0x4fb3cf], luck(seed, Math.round(k * 100), Math.round(y * 100), s));
      this.m.box(x + s * 0.27, y, z + k, 0.09, 0.075, 0.14 + luck(seed, k * 77, y * 13) * 0.16, 0, c);
    }
  }
  plant(x: number, z: number): void {
    this.box(x, z, 0.18, 0.18, 0, 0.35, 0xa9593f);
    for (let i = 0; i < 9; i++) {
      const a = i * 2.4;
      const [c, s] = [Math.cos(a), Math.sin(a)];
      const t = 0.75 + (i % 3) * 0.2;
      this.m.quad([x + c * 0.03, 0.32, z + s * 0.03, x + s * 0.09 + c * 0.2, t * 0.75, z - c * 0.09 + s * 0.2, x + c * 0.42, t, z + s * 0.42, x - s * 0.09 + c * 0.2, t * 0.75, z + c * 0.09 + s * 0.2], c * 0.3, 0.9, s * 0.3, i % 2 ? 0x4f7a3c : 0x3d6632);
    }
  }
  done(kind: string, title: string, entry: Room['entry']): Room {
    const mesh = new Mesh(this.m.geometry()!, cabin);
    mesh.receiveShadow = false;
    this.group.add(mesh);
    return { kind, title, w: this.w, d: this.d, h: this.h, group: this.group, walls: this.walls, uses: this.uses, people: this.people, entry, open: this.open };
  }
}

export const doorWay = (b: Builder, act = 'leave', label = 'Leave') => {
  const z = b.d / 2;
  b.m.box(0, 0, z - 0.03, 0.85, 0.03, 2.25, 0, 0x8a6a4a);
  b.m.box(0, 0.05, z - 0.07, 0.72, 0.02, 2.05, 0, 0xa9c4cc);
  b.use(0, z - 0.4, label, act);
  return { x: 0, z: z - 1.1, turn: 0 };
};

/** Goods, shop counters and the person behind them. */
function shop(kind: string, id: number, name: string): Room {
  const small = kind === 'convenience' || kind === 'pharmacy' || kind === 'bakery' || kind === 'petrol';
  const [w, d] = small ? [8, 9] : kind === 'supermarket' ? [18, 16] : [11, 10];
  const b = new Builder(w, d, 3, 0xdcdad2, 0xf1efe8, 0xf3f3ef);
  const entry = doorWay(b);
  const rows = kind === 'supermarket' ? 5 : small ? 2 : 3;
  for (let i = 0; i < rows; i++) {
    const x = -w / 2 + 2 + ((w - 5) * i) / Math.max(1, rows - 1);
    if (kind === 'clothes') {
      for (let k = -2; k <= 2; k++) b.m.box(x + k * 0.18, 0.75, -1, 0.02, 0.24, 0.72, 0, pick([0x2a6fb8, 0xc8432f, 0xf0ede2, 0x3b4043, 0xd9a13a], luck(id, i, k)), true);
      b.box(x, -1, 0.55, 0.05, 1.5, 0.04, 0x9aa3a8, false);
      b.block(x - 0.5, -1, x + 0.5, -1);
    } else b.shelf(x, -0.8, d / 2 - 2.6, id + i);
    b.use(x + 0.9, -0.5, 'Look at the shelves', 'shop', kind, 1.4);
    b.at(x + 0.75, -2 + luck(id, i) * 3, -Math.PI / 2, luck(id, i, 4) < 0.5 ? 'idle' : 'phone', '', 0.45);
  }
  b.box(w / 2 - 1.3, d / 2 - 2.4, 0.4, 1.1, 0, 0.95, 0xb98a5a);
  b.m.box(w / 2 - 1.3, 0.95, d / 2 - 2.6, 0.16, 0.16, 0.28, 0, 0x2a2f31, true);
  b.at(w / 2 - 0.55, d / 2 - 2.4, -Math.PI / 2, 'idle', 'casual');
  b.use(w / 2 - 2.1, d / 2 - 2.4, `Buy something`, 'shop', kind, 1.3);
  b.sign(name, 0, 2.4, -d / 2 + 0.05, 0, 5, 0.75, '#22454f');
  return b.done(kind, name, entry);
}

export interface RoomInfo { kind: string; id: number; name: string; kinds?: string[]; extra?: { /** Words on the boards of an airport or a ferry terminal. */ lines?: string[]; code?: string; country?: 'malaysia' | 'japan' | 'singapore'; solid?: number; at?: { x: number; y: number; z: number }; exits?: string[]; platforms?: { id: number; label: string; colour: string }[]; floor?: number; flat?: boolean } }

export function makeRoom(o: RoomInfo): Room {
  const { kind, id } = o;
  const L = (k: number) => luck(id, k);
  const name = o.name || shopName(kind, id);
  switch (kind) {
    case 'home': {
      const flat = o.extra?.flat;
      const [w, d] = flat ? [9, 8] : [4.6, 5];
      const b = new Builder(w, d, 2.7, 0xb9a283, 0xf0eadd, 0xf7f6f1, true);
      const [a, c] = [w / 2, d / 2];
      // three plain walls, and one with a big window that looks over the real city (north side)
      for (const [x0, z0, x1, z1] of [[a, -c, a, c], [a, c, -a, c], [-a, c, -a, -c]]) b.m.wall(x0, z0, x1, z1, 0, 0, 2.7, 2.7, -(z1 - z0) / Math.hypot(x1 - x0, z1 - z0), (x1 - x0) / Math.hypot(x1 - x0, z1 - z0), 0xf0eadd);
      const [l, r] = [-Math.min(1.6, a - 0.6), Math.min(1.6, a - 0.6)];
      for (const [x0, x1, y0, y1] of [[-a, l, 0, 2.7], [r, a, 0, 2.7], [l, r, 0, 0.95], [l, r, 2.25, 2.7]]) b.m.wall(x0, -c, x1, -c, y0, y0, y1, y1, 0, 1, 0xf0eadd);
      for (const x of [l, (l + r) / 2, r]) b.m.box(x, 0.95, -c + 0.02, 0.025, 0.03, 1.3, 0, 0xc9cfd0);
      b.m.box((l + r) / 2, 0.93, -c + 0.1, (r - l) / 2, 0.12, 0.04, 0, 0xe4dfd2, true);
      // bed, desk, wardrobe
      b.box(-a + 0.6, -c + 1.25, 0.5, 1.0, 0, 0.38, 0x8a6a4a);
      b.m.box(-a + 0.6, 0.38, -c + 1.25, 0.5, 1.0, 0.16, 0, 0xe9e6df, true);
      b.m.box(-a + 0.6, 0.54, -c + 1.5, 0.51, 0.72, 0.05, 0, 0x4a7a88, true);
      b.m.box(-a + 0.6, 0.54, -c + 0.5, 0.34, 0.2, 0.12, 0, 0xf7f7f4, true);
      b.use(-a + 1.4, -c + 1.3, 'Sleep', 'sleep', undefined, 1.2);
      b.box(a - 0.4, -c + 1.1, 0.35, 0.7, 0.7, 0.05, 0xb98a5a);
      b.block(a - 0.75, -c + 0.4, a - 0.75, -c + 1.8);
      b.m.box(a - 0.35, 0.75, -c + 1.1, 0.03, 0.32, 0.42, 0, 0x22282b, true);
      b.m.box(a - 1.05, 0.42, -c + 1.1, 0.2, 0.2, 0.05, 0, 0x3a4144, true);
      b.use(a - 1.2, -c + 1.1, 'Use the computer', 'computer', undefined, 1.1);
      b.box(-a + 0.35, c - 1.1, 0.3, 0.6, 0, 2, 0xa9876a);
      b.use(-a + 1, c - 1.1, 'Change clothes', 'wardrobe', undefined, 1);
      // kitchen corner
      const kx = flat ? 1.8 : a - 0.35;
      const kz = flat ? c - 0.35 : c - 1.6;
      b.box(kx, kz, flat ? 1.3 : 0.3, flat ? 0.3 : 0.7, 0, 0.88, 0xd8d6ce);
      b.m.box(kx, 0.89, kz, 0.2, 0.2, 0.03, 0, 0x22282b, true);
      b.use(kx - (flat ? 0 : 0.9), kz - (flat ? 0.9 : 0), 'Cook', 'cook', undefined, 1.1);
      b.box(flat ? 3.7 : a - 0.35, flat ? c - 0.4 : c - 0.45, 0.32, 0.32, 0, 1.6, 0xe3e6e6);
      if (flat) {
        b.box(-0.8, 0.6, 0.9, 0.4, 0, 0.42, 0x5a7a72);
        b.m.box(-0.8, 0.42, 0.95, 0.9, 0.1, 0.42, 0, 0x4d6c65, true);
        b.table(2.4, -0.4, 0xb98a5a, 0);
        b.plant(a - 0.5, 0.8);
      } else b.plant(-a + 0.35, c - 2.1);
      b.m.box(-0.9, 0, c - 0.03, 0.4, 0.02, 2.05, 0, 0xd9d2c0);
      b.use(-0.95, c - 0.5, 'Take a shower', 'shower', undefined, 0.8);
      b.m.box(0.6, 0, c - 0.03, 0.45, 0.03, 2.1, 0, 0x8a5a3c);
      b.use(0.6, c - 0.5, 'Go out', 'leave', undefined, 0.9);
      return b.done('home', name, { x: 0.6, z: c - 1, turn: 0 });
    }
    case 'hawker': case 'kopitiam': {
      const big = kind === 'hawker';
      const [w, d] = big ? [30, 24] : [16, 13];
      const b = new Builder(w, d, big ? 4.6 : 3.6, 0xc9c4b6, 0xe8e2d2, 0xd9dbd6);
      const entry = doorWay(b);
      const items = goodsFor(kind, id, 0);
      const n = big ? 9 : 5;
      for (let i = 0; i < n; i++) {
        const x = -w / 2 + 1.7 + ((w - 3.4) * i) / (n - 1);
        b.box(x, -d / 2 + 1.7, 1.35, 0.35, 0, 1.05, 0xb9bfbf);
        b.m.box(x, 1.05, -d / 2 + 1.55, 1.3, 0.2, 0.4, 0, 0xa9c4cc, true);
        const dish = items[Math.floor(luck(id, i, 2) * items.length)] ?? items[0];
        const names = big ? dish.name.split(' (')[0] : pick(['Drinks', 'Toast', 'Noodles', 'Rice', 'Mixed dishes'], (i + 0.5) / n);
        b.sign(names, x, 2.45, -d / 2 + 1.3, 0, 2.5, 0.6, pick(['#b5402f', '#22454f', '#7a5a1f', '#2f5a45', '#5a2f4a'], luck(id, i)), '#fff6e0');
        b.at(x, -d / 2 + 0.75, Math.PI, 'idle', 'cook');
        b.use(x, -d / 2 + 2.5, `Order: ${names}`, 'shop', kind, 1.2);
        for (let q = 0; q < 2; q++) b.at(x + (q ? 0.2 : -0.15), -d / 2 + 2.9 + q * 0.75, 0, q ? 'phone' : 'idle', '', 0.55 - q * 0.25);
      }
      for (let x = -w / 2 + 2.6; x < w / 2 - 1.6; x += 2.9) for (let z = -d / 2 + 6; z < d / 2 - 2.6; z += 2.7) {
        b.table(x, z, 0xe3ddcc, 0.42);
        if (luck(id, x * 9, z * 7) < 0.18) b.m.box(x + 0.15, 0.77, z - 0.1, 0.05, 0.035, 0.025, 0, 0x9fd0e6, true); // a tissue packet keeps the table
        if (luck(id, x * 5, z * 3) < 0.4) b.m.box(x - 0.12, 0.77, z + 0.12, 0.17, 0.12, 0.02, 0, 0xb5402f, true);
      }
      b.box(-w / 2 + 0.6, d / 2 - 3, 0.45, 1.2, 0, 1.5, 0x8f999c);
      b.sign('Tray return', -w / 2 + 1.08, 1.9, d / 2 - 3, Math.PI / 2, 1.6, 0.4, '#2f6b4f');
      b.use(-w / 2 + 1.5, d / 2 - 3, 'Return your tray', 'tray', undefined, 1.4);
      for (const x of [-w / 4, w / 4]) { b.m.box(x, b.h - 0.55, 0, 0.9, 0.05, 0.03, 0, 0xd7dadb, true); b.m.box(x, b.h - 0.55, 0, 0.05, 0.9, 0.03, 0, 0xd7dadb, true); }
      return b.done(kind, name, entry);
    }
    case 'food': case 'cafe': case 'bar': {
      const b = new Builder(11, 10, 3.2, kind === 'cafe' ? 0xb9a283 : 0x9a8468, kind === 'bar' ? 0x4a4038 : 0xe9dfcc, 0xf0ece2);
      const entry = doorWay(b);
      b.box(0, -3.9, 3, 0.45, 0, 1.1, 0x7a5a3c);
      b.m.box(-1.6, 1.1, -3.9, 0.4, 0.25, 0.45, 0, 0x9aa3a8, true);
      b.at(0.6, -4.55, Math.PI, 'idle', 'cook');
      b.use(0, -3.1, 'Order', 'shop', kind, 1.6);
      b.sign(name, 0, 2.45, -4.94, 0, 4.4, 0.7, pick(['#5a3a24', '#22454f', '#2f5a45'], L(3)), '#fff6e0');
      for (const x of [-4, -1.4, 1.4, 4]) for (const z of [-0.9, 1.8]) b.table(x, z, 0xb98a5a, 0.5, 2);
      b.plant(-5, 4.3);
      b.plant(5, 4.3);
      return b.done(kind, name, entry);
    }
    case 'mall': {
      const kinds = o.kinds?.length ? o.kinds : ['clothes', 'cafe', 'electronics', 'food'];
      const n = Math.max(6, Math.min(14, kinds.length * 2));
      const d = (n / 2) * 6 + 4;
      const b = new Builder(18, d, 5.4, 0xe6e2d8, 0xf4f2ec, 0xffffff);
      const entry = doorWay(b);
      for (let i = 0; i < n; i++) {
        const s = i % 2 ? 1 : -1;
        const z = d / 2 - 5 - Math.floor(i / 2) * 6;
        const k = kinds[i % kinds.length];
        const t = shopName(k, id * 31 + i);
        b.m.box(s * 8.95, 0.05, z, 0.04, 2.6, 2.9, 0, 0xa9c4cc, true);
        b.m.box(s * 8.9, 0, z, 0.05, 0.75, 2.4, 0, 0x33393b, true);
        b.sign(t, s * 8.84, 3.45, z, s > 0 ? -Math.PI / 2 : Math.PI / 2, 4.6, 0.75, pick(['#b5402f', '#22454f', '#7a5a1f', '#2f5a45', '#5a2f4a', '#33393b'], luck(id, i)), '#ffffff');
        b.use(s * 8, z, `Enter ${t}`, 'inner', `${k}|${id * 31 + i}|${t}`, 1.7);
        b.at(s * (5 + luck(id, i, 3) * 2), z + 2, luck(id, i, 4) * 6, luck(id, i, 5) < 0.5 ? 'phone' : 'talk', '', 0.6);
      }
      for (let z = -d / 2 + 5; z < d / 2 - 5; z += 6) {
        b.box(0, z, 0.35, 1, 0, 0.45, 0xb98a5a);
        b.plant(0, z + 1.6);
        b.at(-0.1, z - 0.4, -Math.PI / 2, 'sit', '', 0.4);
        b.at(0.1, z + 0.4, Math.PI / 2, 'sit', '', 0.4);
      }
      b.box(-3.6, -d / 2 + 1.2, 0.35, 0.3, 0, 1.6, 0x2a6fb8);
      b.use(-3.6, -d / 2 + 2, 'Cash machine', 'atm');
      b.m.box(3.6, 0, -d / 2 + 0.05, 0.8, 0.03, 2.2, 0, 0xd9d2c0);
      b.use(3.6, -d / 2 + 0.8, 'Toilets', 'toilet');
      b.sign(name, 0, 4.6, -d / 2 + 0.06, 0, 9, 0.9, '#22454f');
      return b.done('mall', name, entry);
    }
    case 'cinema': {
      const b = new Builder(16, 14, 4.6, 0x3a2f35, 0x4a3a42, 0x2a2428);
      const entry = doorWay(b);
      b.sign('Now showing\nThe Last Durian  ·  Platform Nine-ish  ·  Otters!', 0, 3.1, -6.94, 0, 9, 1.6, '#111315', '#ffd98a');
      b.box(0, -4.6, 3, 0.45, 0, 1.1, 0x7a2f3a);
      b.at(0, -5.4, Math.PI, 'idle', 'casual');
      b.use(0, -3.7, 'Buy a ticket and watch a film ($13.50)', 'film', undefined, 2);
      for (const x of [-6, 6]) for (const z of [-1, 2]) { b.box(x, z, 0.5, 1.2, 0, 0.45, 0x8a3a48); b.at(x, z, x > 0 ? -Math.PI / 2 : Math.PI / 2, 'sit', '', 0.6); }
      return b.done('cinema', name, entry);
    }
    case 'clinic': case 'hospital': {
      const b = new Builder(10, 9, 2.9, 0xd9e0de, 0xf2f5f3, 0xffffff);
      const entry = doorWay(b);
      b.box(-2.6, -3.2, 1.6, 0.4, 0, 1.1, 0xdfe6e4);
      b.at(-2.6, -3.95, Math.PI, 'idle', 'office');
      b.use(-2.6, -2.4, 'See the doctor ($38)', 'doctor', undefined, 1.6);
      b.sign('Registration  挂号  Pendaftaran  பதிவு', -2.6, 2.3, -4.44, 0, 3.6, 0.45, '#2f6b6b');
      for (let i = 0; i < 5; i++) { b.box(4.4, -2.4 + i * 1.1, 0.25, 0.4, 0.4, 0.06, 0x4a8a88, false); b.at(4.35, -2.4 + i * 1.1, -Math.PI / 2, i % 2 ? 'sit' : 'sit', '', 0.5); }
      b.plant(-4.5, 3.8);
      return b.done(kind, name, entry);
    }
    case 'office': {
      const b = new Builder(16, 13, 2.9, 0x8f999c, 0xeceff0, 0xf6f7f7);
      const entry = doorWay(b);
      for (const x of [-5.5, -1.8, 1.8, 5.5]) for (const z of [-4, -0.6, 2.6]) {
        b.box(x, z, 0.8, 0.4, 0.7, 0.05, 0xcdb898);
        b.block(x - 0.8, z, x + 0.8, z);
        b.m.box(x, 0.75, z - 0.2, 0.3, 0.02, 0.4, 0, 0x22282b, true);
        b.m.box(x, 0.42, z + 0.75, 0.22, 0.22, 0.05, 0, 0x33393b, true);
        const mine = x === -1.8 && z === 2.6;
        if (mine) b.use(x, z + 0.9, 'Start work', 'work', 'office', 1.2);
        else b.at(x, z + 0.7, 0, 'sit', 'office', 0.75);
      }
      b.box(-7, 5.2, 0.4, 0.4, 0, 1.2, 0x3a4144);
      b.use(-6.2, 5, 'Coffee machine', 'coffee');
      b.plant(7.3, 5.8);
      b.sign(name, 0, 2.3, -6.44, 0, 4, 0.5, '#22454f');
      return b.done('office', name, entry);
    }
    case 'gym': case 'sports': case 'community': {
      const b = new Builder(16, 13, 4, 0x55676d, 0xe4e7e6, 0xf1f2f1);
      const entry = doorWay(b);
      if (kind === 'gym') {
        for (let i = 0; i < 5; i++) { b.box(-5.6 + i * 2.2, -4.6, 0.45, 0.9, 0, 0.25, 0x2a2f31); b.m.box(-5.6 + i * 2.2, 0.25, -5.4, 0.45, 0.05, 1, 0, 0x3a4144, true); b.at(-5.6 + i * 2.2, -4.5, 0, 'idle', 'sport', 0.4, 0.25); }
        for (let i = 0; i < 4; i++) b.box(-5 + i * 3.2, 1.2, 0.3, 0.8, 0, 0.45, 0x8a3a3a);
        b.use(0, -2.8, 'Work out for an hour ($8)', 'gym', undefined, 3);
      } else {
        for (const x of [-7, 0, 7]) b.m.box(x, 0.005, 0, 0.03, 6, 0.004, 0, 0xffffff);
        b.m.box(0, 0.8, 0, 6.8, 0.02, 0.75, 0, 0xe9e6df, true);
        b.use(0, 2.5, 'Play badminton for an hour ($6)', 'gym', 'badminton', 3);
        b.at(-3, -3, 0, 'talk', 'sport', 0.7);
        b.at(3, -3.5, 1, 'idle', 'sport', 0.7);
        b.sign('Notice board\nLine dancing Tue  ·  Repair café Sat  ·  Free health checks', -7.94, 2, 2, Math.PI / 2, 4, 1.3, '#f0ede2', '#22343a');
      }
      b.sign(name, 0, 3.2, -6.44, 0, 6, 0.7, '#7a3a2a');
      return b.done(kind, name, entry);
    }
    case 'library': case 'museum': {
      const b = new Builder(18, 14, 3.4, 0xb9a283, 0xf0ece2, 0xffffff);
      const entry = doorWay(b);
      for (let i = 0; i < 5; i++) b.shelf(-7 + i * 2.6, -2.5, 3, id + i);
      b.use(-1, 1.4, kind === 'library' ? 'Read a book (free)' : 'Look around ($5)', 'read', kind, 3);
      for (const x of [-6, -3, 0, 3]) b.table(x, 4, 0xc8a878, 0.55, 2);
      b.box(7, 4, 0.5, 1.4, 0, 1, 0x7a5a3c);
      b.at(7.9, 4, -Math.PI / 2, 'idle', 'office');
      b.sign(name, 0, 2.7, -6.94, 0, 7, 0.7, '#3a4a6a');
      return b.done(kind, name, entry);
    }
    case 'hotel': case 'police': case 'worship': case 'school': case 'salon': case 'attraction': {
      const b = new Builder(12, 10, 3.6, 0xd8d2c4, 0xefeadf, 0xf8f7f3);
      const entry = doorWay(b);
      b.box(0, -3.4, 2, 0.4, 0, 1.1, 0x7a5a3c);
      b.at(0, -4.1, Math.PI, 'idle', kind === 'police' ? 'staff' : 'office');
      b.use(0, -2.6, kind === 'police' ? 'Ask for help' : kind === 'salon' ? 'Haircut ($18)' : kind === 'worship' ? 'Sit quietly for a while' : 'Talk to the front desk', kind === 'salon' ? 'salon' : kind === 'worship' ? 'quiet' : 'desk', kind, 1.8);
      for (const x of [-4.5, 4.5]) { b.box(x, 0.5, 0.5, 1.3, 0, 0.45, 0x5a7a72); b.at(x, 0.4, x > 0 ? -Math.PI / 2 : Math.PI / 2, 'sit', '', 0.5); b.plant(x, 3.5); }
      b.sign(name, 0, 2.8, -4.94, 0, 5, 0.6, '#33454f');
      return b.done(kind, name, entry);
    }
    case 'station': {
      const e = o.extra!;
      const n = Math.max(1, e.platforms!.length);
      const w = Math.max(24, n * 5 + 6);
      const b = new Builder(w, 22, 3.6, 0xcfcdc6, 0xe9ebe8, 0xf4f5f3);
      // exits to the street at the south wall, a row of gates, escalators at the north wall
      const exits = e.exits!.length ? e.exits! : ['A'];
      exits.slice(0, 8).forEach((x, i, all) => {
        const at = -w / 2 + ((i + 0.5) * w) / all.length;
        b.m.box(at, 0, 10.95, 1.3, 0.04, 2.6, 0, 0x5d6b6e);
        for (let q = 0; q < 6; q++) b.m.box(at, 0.1 + q * 0.32, 10.8 - q * 0.02, 1.1, 0.06, 0.05, 0, 0x9aa3a8, true);
        b.sign(`Exit ${x}`, at, 2.85, 10.88, Math.PI, 1.8, 0.42, '#f0c43c', '#1a1c1d');
        b.use(at, 10.1, `Go up to the street, Exit ${x}`, 'exit', String(i), 1.5);
      });
      const gates = Math.min(12, Math.floor(w / 2.6));
      for (let i = 0; i <= gates; i++) {
        const x = -((gates * 1.1) / 2) + i * 1.1;
        b.box(x, 1.5, 0.12, 0.8, 0, 1.0, 0x8f999c);
        b.m.box(x, 1, 1.9, 0.09, 0.12, 0.03, 0, i % 2 ? 0x3fae6a : 0x2a6fb8, true);
      }
      const half = (gates * 1.1) / 2;
      b.wall(-w / 2, 1.5, -half, 1.5, 0, 1.15, 0xa9c4cc);
      b.wall(half, 1.5, w / 2, 1.5, 0, 1.15, 0xa9c4cc);
      b.block(-half, 1.5, half, 1.5); // opened by tapping
      b.use(0, 2.8, 'Tap in', 'tapin', undefined, half);
      b.use(0, 0.2, 'Tap out', 'tapout', undefined, half);
      // counter and machines
      b.box(w / 2 - 2.2, 6, 0.35, 0.8, 0, 1.75, 0x2a6fb8);
      b.sign('Top up', w / 2 - 2.6, 1.3, 6, -Math.PI / 2, 1.2, 0.35, '#0f2a44');
      b.use(w / 2 - 3.3, 6, 'Top up your card', 'topup', undefined, 1.5);
      b.box(-w / 2 + 2.4, 5, 1.2, 0.8, 0, 1.1, 0x33454f);
      b.at(-w / 2 + 2.4, 3.9, Math.PI, 'idle', 'staff');
      b.use(-w / 2 + 2.4, 6.4, 'Ask the station staff', 'staff', undefined, 1.6);
      b.sign('Passenger service', -w / 2 + 2.4, 2.5, 5.85, 0, 2.6, 0.4, '#22454f');
      b.m.box(-w / 2 + 0.05, 0, 8, 0.03, 0.8, 2.2, 0, 0xd9d2c0);
      b.use(-w / 2 + 0.9, 8, 'Toilets', 'toilet', undefined, 1.2);
      e.platforms!.forEach((p, i) => {
        const x = -w / 2 + ((i + 0.5) * w) / n;
        b.m.box(x, 0, -10.9, 1.3, 0.05, 2.5, 0, 0x3a4144);
        for (let q = 0; q < 8; q++) b.m.box(x, 0.06 + q * 0.22, -10.7 + q * 0.02, 1.1, 0.08, 0.04, 0, q % 2 ? 0x9aa3a8 : 0x7d8689, true);
        b.sign(p.label, x, 2.9, -10.8, 0, 3.6, 0.62, p.colour);
        b.use(x, -9.8, `Escalator: ${p.label.replace('\n', ', ')}`, 'platform', String(p.id), 1.7);
        for (let q = 0; q < 2; q++) b.at(x + (q - 0.5) * 1.5, -7 + luck(id, i, q) * 5, luck(id, i, q + 5) * 6, q ? 'phone' : 'idle', '', 0.6);
      });
      for (let i = 0; i < 6; i++) b.at(-w / 3 + (i * w) / 7, 4 + luck(id, i, 9) * 4, luck(id, i, 8) * 6, luck(id, i, 7) < 0.5 ? 'phone' : 'talk', '', 0.5);
      b.sign(name, 0, 3.05, 1.45, 0, 7, 0.6, '#1f2c33');
      b.sign(name, 0, 3.05, 1.55, Math.PI, 7, 0.6, '#1f2c33');
      return b.done('station', name, { x: 0, z: 8.6, turn: 0 });
    }
    case 'lobby': {
      const b = new Builder(7, 6, 2.9, 0xc9c4b6, 0xe9e2d2, 0xf2f0ea);
      const entry = doorWay(b);
      b.m.box(-1.6, 0, -2.95, 0.6, 0.04, 2.1, 0, 0x9aa3a8);
      b.m.box(1.6, 0, -2.95, 0.6, 0.04, 2.1, 0, 0x9aa3a8);
      b.use(0, -2.3, 'Take the lift', 'lift', undefined, 2.2);
      for (let i = 0; i < 8; i++) b.m.box(3.42, 0.7 + (i % 4) * 0.3, -1 + Math.floor(i / 4) * 0.5, 0.04, 0.22, 0.26, 0, 0xb9bfbf, true);
      b.at(-2.4, 0.4, 1.2, 'phone', '', 0.5);
      return b.done('lobby', name, entry);
    }
    case 'terminal': case 'airside': case 'lounge': case 'arrivals': case 'abroad': case 'pier': return hall(o);
    default: return shop(kind, id, name);
  }
}
