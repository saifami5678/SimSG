/** Shopfronts: every place you can enter has a door, a sign with its (invented) name, and light behind the glass. */
import { CanvasTexture, DoubleSide, Group, Mesh, MeshBasicMaterial, MeshLambertMaterial, PlaneGeometry } from 'three';
import { mood } from '../materials';
import { Mesher } from '../mesher';
import { luck, pick } from '../sim/core';
import { shopName } from '../sim/goods';
import type { Spot } from '../sim/setup';
import type { CityData } from './citydata';
import { sign } from './rooms';
import type { Surface } from './surface';

export interface Front { x: number; y: number; z: number; /** The way the front looks. */ turn: number; group: Group; wide: number }
const PAINT: Record<string, [string, string]> = {
  hawker: ['#b5352a', '#ffe9b8'], food: ['#8d2f23', '#fff3dc'], cafe: ['#2e4a3f', '#f3e3c3'], supermarket: ['#1f6f4a', '#ffffff'], convenience: ['#d4581a', '#ffffff'], clothes: ['#22262b', '#f1ece2'], electronics: ['#1c4f8c', '#ffffff'], pharmacy: ['#1b7d6d', '#ffffff'], clinic: ['#2c74a8', '#ffffff'], cinema: ['#5c1f4b', '#ffd56a'],
  gym: ['#1f2a30', '#c9f04d'], library: ['#7a4a86', '#ffffff'], atm: ['#16456f', '#ffffff'], hotel: ['#3a3226', '#eed9a4'], bakery: ['#c2872f', '#fff8e8'], books: ['#3f5a45', '#f8efd9'], mall: ['#e9e4d8', '#23343b'], museum: ['#efe8da', '#5a2a22'], bar: ['#23202f', '#ffb0c9'], salon: ['#b0507a', '#ffffff'], police: ['#1b3f77', '#ffffff'], hospital: ['#ffffff', '#b32020'], school: ['#efe7d2', '#2b4a63'], community: ['#d9782b', '#ffffff'], toilets: ['#38545f', '#ffffff'],
};
const PALE = [0x6f7f84, 0x8a6f55, 0x5d6f5f, 0x7a5a5a, 0x58677a];
const look = new MeshLambertMaterial({ vertexColors: true });
const glass = (() => {
  // what one sees through a shop window: shelves, lamps and shapes, a little out of focus
  const list: MeshBasicMaterial[] = [];
  for (let n = 0; n < 5; n++) {
    const k = document.createElement('canvas');
    [k.width, k.height] = [256, 160];
    const g = k.getContext('2d')!;
    const warm = n % 2 === 0;
    const back = g.createLinearGradient(0, 0, 0, 160);
    back.addColorStop(0, warm ? '#f4dcae' : '#e4edf0');
    back.addColorStop(1, warm ? '#8a6a45' : '#7d8d92');
    g.fillStyle = back;
    g.fillRect(0, 0, 256, 160);
    g.filter = 'blur(1.2px)';
    for (let s = 0; s < 4; s++) {
      const y = 44 + s * 30;
      for (let x = 6; x < 250; x += 9 + luck(n, s, x) * 8) {
        const h = 9 + luck(n, s, x, 1) * 14;
        g.fillStyle = `hsl(${Math.floor(luck(n, x, s, 2) * 360)} ${25 + luck(x, s) * 35}% ${38 + luck(x, s, 4) * 30}%)`;
        g.fillRect(x, y - h, 7, h);
      }
      g.fillStyle = warm ? '#6b4d30' : '#9aa7aa';
      g.fillRect(0, y, 256, 4);
    }
    g.fillStyle = '#fffbe8';
    for (let x = 24; x < 256; x += 52) g.fillRect(x, 6, 30, 5);
    list.push(new MeshBasicMaterial({ map: new CanvasTexture(k), side: DoubleSide }));
  }
  return list;
});
let panes: MeshBasicMaterial[] | null = null;

export class Fronts {
  readonly group = new Group();
  readonly list = new Map<Spot, Front | null>();
  constructor(private readonly surface: Surface, private readonly city: CityData) {}

  /** Build what is near, forget what is far. A few at a time, so that nothing stutters. */
  update(near: Spot[], eye: { x: number; y: number; z: number }, land: (x: number, z: number) => number): void {
    for (const [p, f] of this.list) if (Math.hypot(p.x - eye.x, p.z - eye.z) > 190) {
      f?.group.removeFromParent();
      f?.group.traverse((m) => (m as Mesh).geometry?.dispose());
      this.list.delete(p);
    }
    let made = 0;
    for (const p of near) {
      if (this.list.has(p) || p.kind === 'park' || p.kind === 'petrol' || made > 2 || !this.surface.ready(p.x, p.z)) continue;
      made++;
      this.list.set(p, this.make(p, land(p.x, p.z), eye));
    }
    panes ??= glass();
    const k = 0.5 + mood.uNight.value * 0.5;
    for (const m of panes) m.color.setScalar(k);
  }
  private make(p: Spot, ground: number, eye: { y: number }): Front | null {
    const big = /mall|hawker|supermarket|cinema|hospital|library|museum|community|hotel/.test(p.kind);
    const y0 = this.surface.floor(p.x, Math.max(ground, eye.y) + 1.2, p.z, 1.5) ?? ground;
    // inside a big building the way to its outer wall is long, elsewhere the shop is right here
    const inside = this.surface.roof(p.x, y0, p.z);
    const q = { x: 0, y: 0, z: 0 };
    // a door counts only if one can walk to it in a straight line from a footpath
    const cost = (x: number, z: number): number => {
      const n = this.city.nearestLink({ x, z }, 40, (l) => l.kind !== 5);
      if (!n) return 200;
      n.link.track.place(n.d, q);
      const free = this.surface.clear(x, y0 + 0.4, z, (q.x - x) / (n.gap || 1), (q.z - z) / (n.gap || 1), n.gap);
      return n.gap * 0.6 + (free < n.gap - 0.6 ? 100 : 0);
    };
    let w = this.surface.wallBy(p.x, y0, p.z, inside ? 60 : 12, cost);
    if (w && w.score > 90) w = null;
    const at = { x: p.x, z: p.z, turn: 0 };
    if (!w) {
      // no wall that can be reached: a stall beside the footpath, or where the place is if one can walk there
      const n = this.city.nearestLink({ x: p.x, z: p.z }, 90, (l) => l.kind !== 5 && l.kind !== 4 && l.kind !== 8);
      if (n && cost(p.x, p.z) > 12) {
        const h = n.link.track.place(n.d, q);
        const side = (p.x - q.x) * Math.cos(h) + (p.z - q.z) * Math.sin(h) > 0 ? 1 : -1;
        Object.assign(at, { x: q.x + Math.cos(h) * 2.6 * side, z: q.z + Math.sin(h) * 2.6 * side, turn: h - (Math.PI / 2) * side });
      } else if (n) {
        n.link.track.place(n.d, q);
        at.turn = Math.atan2(q.x - p.x, -(q.z - p.z));
      }
    }
    const g = new Group();
    let [x, z, turn, wide] = [at.x, at.z, at.turn, big && w ? 5.2 : p.kind === 'atm' || p.kind === 'toilets' ? 1.6 : 3.4];
    if (w) [x, z, turn, wide] = [w.x, w.z, w.turn, Math.min(wide, Math.max(1.4, w.room - 0.3))];
    const y = this.surface.floor(x + Math.sin(turn) * 0.8, y0 + 0.5, z - Math.cos(turn) * 0.8, 0.9) ?? y0;
    const [bg, fg] = PAINT[p.kind] ?? ['#3f4f55', '#ffffff'];
    const m = new Mesher();
    const name = shopName(p.kind, p.id, p.name);
    const frame = pick(PALE, luck(p.id, 3));
    panes ??= glass();
    // local: x along the front, -z towards the street
    if (w) {
      const h = 2.5;
      m.box(0, 0, 0.02, wide / 2 + 0.1, 0.07, h + 0.12, 0, frame);
      const window = new Mesh(new PlaneGeometry(Math.max(0.6, wide - 1.35), h - 0.55), panes[p.id % panes.length]);
      window.position.set(-0.6, h / 2 + 0.18, -0.062);
      window.rotation.y = Math.PI;
      const door = new Mesh(new PlaneGeometry(1.02, h - 0.2), panes[(p.id + 2) % panes.length]);
      door.position.set(wide / 2 - 0.62, h / 2 - 0.02, -0.064);
      door.rotation.y = Math.PI;
      if (wide > 2.2) g.add(window);
      g.add(door);
      m.box(wide / 2 - 0.62, 0, -0.08, 0.02, 0.015, h - 0.1, 0, 0x2a3236);
      m.box(wide / 2 - 0.36, 0.95, -0.12, 0.02, 0.03, 0.45, 0, 0xcfd6d6);
      const awning = /hawker|food|cafe|bakery|convenience|books|salon/.test(p.kind);
      if (awning) {
        const [c1, c2] = [parseInt(bg.slice(1), 16), 0xf2ece0];
        const n = Math.max(3, Math.round(wide / 0.55));
        for (let i = 0; i < n; i++) {
          const [a, b] = [-wide / 2 + (wide * i) / n, -wide / 2 + (wide * (i + 1)) / n];
          m.quad([a, 2.62, -0.06, b, 2.62, -0.06, b, 2.3, -1.05, a, 2.3, -1.05], 0, 0.95, -0.3, i % 2 ? c1 : c2);
          m.quad([b, 2.62, -0.06, a, 2.62, -0.06, a, 2.3, -1.05, b, 2.3, -1.05], 0, -0.95, 0.3, i % 2 ? c1 : c2);
          m.quad([b, 2.3, -1.05, a, 2.3, -1.05, a, 2.16, -1.05, b, 2.16, -1.05], 0, 0, -1, i % 2 ? c1 : c2);
        }
      }
      const at = -0.09;
      sign(g, name, 0, awning ? 2.98 : 2.92, at, Math.PI, wide, awning ? 0.62 : 0.66, bg, fg);
      if (p.kind === 'hawker' || p.kind === 'mall') sign(g, name, 0, 4.4, at, Math.PI, Math.min(9, wide * 1.6), 1.1, bg, fg);
    } else {
      // out in the open or under a block: a stall of its own
      m.box(0, 0, 0.3, wide / 2, 0.38, 0.95, 0, frame);
      m.box(0, 0.95, 0.3, wide / 2 + 0.06, 0.46, 0.05, 0, 0xd9d3c4);
      for (const s of [-1, 1]) m.box(s * (wide / 2 - 0.05), 0, 1.1, 0.04, 0.04, 2.5, 0, 0x8f999c);
      m.box(0, 0, 1.55, wide / 2, 0.06, 2.6, 0, 0xe6dfd0);
      m.box(0, 2.5, 0.75, wide / 2 + 0.15, 0.95, 0.08, 0, parseInt(bg.slice(1), 16), true);
      const shelf = new Mesh(new PlaneGeometry(wide - 0.3, 1.3), panes[p.id % panes.length]);
      shelf.position.set(0, 1.75, 1.47);
      shelf.rotation.y = Math.PI;
      g.add(shelf);
      sign(g, name, 0, 2.86, -0.18, Math.PI, wide, 0.6, bg, fg);
    }
    g.add(new Mesh(m.geometry()!, look));
    g.position.set(x, y, z);
    g.rotation.y = -turn;
    this.group.add(g);
    return { x: x + Math.sin(turn) * 0.9, y, z: z - Math.cos(turn) * 0.9, turn, group: g, wide };
  }
}
