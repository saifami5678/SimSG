/** Furniture for the rooms of plan.ts. Everything is made of a few boxes, and nothing is put where it would block a door or stick out of the building. */
import type { Mesher } from '../mesher';
import { luck, pick } from '../sim/core';
import { type Box, grow, over, type Plan, type RoomBox, type Storey } from './plan';

/** right, front, half wide, half deep, bottom, height, colour */
type Part = [number, number, number, number, number, number, number];
export interface Sitter { x: number; y: number; z: number; turn: number; pose: 'sit' | 'idle' | 'phone' | 'talk'; seed: number }
export interface Kit { m: Mesher; people: Sitter[]; solid(u0: number, u1: number, v0: number, v1: number, y: number, high: number): void; use(u: number, v: number, label: string, act: string): void }

const WOOD = [0xb98a5a, 0x8a6a4a, 0xa9876a, 0xc8a878, 0x7a5a3c];
const CLOTH = [0x4d6c65, 0x4a7a88, 0x8a5866, 0x6b6f7f, 0xa9785a, 0x5a7a72, 0x7d6b8a];
const GOODS = [0xc8432f, 0xe0b52a, 0x3f7f57, 0x2a6fb8, 0xf0ede2, 0x7a4a8a, 0xe07a3a, 0x4fb3cf];
const LEAF = [0x4f7a3c, 0x3d6632, 0x5f8a49];

export class Furnisher {
  private readonly taken: Box[] = [];
  /** Places that must stay free: in front of doors, lifts and stairs. */
  private readonly keep: Box[] = [];
  private readonly turn: number;
  private readonly y: number;
  private readonly ways: Uint8Array;
  constructor(private readonly plan: Plan, storey: Storey, private readonly out: Kit) {
    this.turn = Math.atan2(plan.uz, plan.ux);
    this.y = plan.floorY[storey.k]!;
    this.ways = plan.ways(storey);
    for (const w of storey.walls) for (const d of w.doors) {
      const h = d.w / 2 + 0.1;
      this.keep.push(w.on === 'u' ? { u0: w.at - 0.85, u1: w.at + 0.85, v0: d.at - h, v1: d.at + h } : { u0: d.at - h, u1: d.at + h, v0: w.at - 0.85, v1: w.at + 0.85 });
    }
    if (plan.door?.storey === storey.k) {
      const d = plan.door;
      this.keep.push({ u0: d.u - 1.7, u1: d.u + 1.7, v0: d.v - 1.7, v1: d.v + 1.7 });
      if (plan.ramp) this.keep.push(grow(plan.ramp, 0.5));
    }
    const s = plan.stairs;
    if (s) {
      this.taken.push(grow(s, 0.1));
      const [a, b] = [plan.stairAt(-1.3, 0), plan.stairAt(0, s.wide * 2 + 0.1)];
      this.keep.push({ u0: Math.min(a[0], b[0]), u1: Math.max(a[0], b[0]), v0: Math.min(a[1], b[1]), v1: Math.max(a[1], b[1]) });
    }
    for (const c of plan.cores) this.taken.push(grow(c, 0.1));
    for (const l of plan.lifts) {
      if (s) this.taken.push(grow(l, 0.1));
      this.keep.push({ u0: l.fu - 0.9, u1: l.fu + 0.9, v0: l.fv - 0.9, v1: l.fv + 0.9 });
    }
  }

  /** Put a thing with its front to `rot`: 0 +v, 1 +u, 2 -v, 3 -u. Returns whether there was room. */
  put(u: number, v: number, rot: number, half: [number, number], parts: Part[], o: { solid?: boolean; clear?: number; free?: boolean } = {}): boolean {
    const swap = rot % 2 === 1;
    const [hu, hv] = swap ? [half[1], half[0]] : half;
    const box = { u0: u - hu, u1: u + hu, v0: v - hv, v1: v + hv };
    if (!o.free) {
      if (!this.plan.fits(box, 0.02)) return false;
      const wide = grow(box, o.clear ?? 0);
      if ((o.solid !== false && this.onWay(box)) || this.keep.some((q) => over(q, box)) || this.taken.some((q) => over(q, wide))) return false;
      this.taken.push(box);
    }
    if (this.view && Math.hypot(u - this.view.u, v - this.view.v) > this.view.far) return true;
    for (const [a, f, ha, hf, y, h, c] of parts) {
      const [du, dv] = rot === 0 ? [a, f] : rot === 1 ? [f, -a] : rot === 2 ? [-a, -f] : [-f, a];
      this.out.m.box(this.plan.toX(u + du, v + dv), this.y + y, this.plan.toZ(u + du, v + dv), swap ? hf : ha, swap ? ha : hf, h, this.turn, c, y > 0.3 && y < 2.4);
    }
    if (o.solid !== false) this.out.solid(box.u0, box.u1, box.v0, box.v1, this.y, Math.max(0.5, ...parts.map((p) => p[4] + p[5])));
    return true;
  }
  /** Would this stand where people walk? */
  private onWay(q: Box): boolean {
    const { cell, nu, nv, bounds: b } = this.plan;
    const by = 0.34 - Math.min(0.12, cell * 0.2);
    const [i0, i1, j0, j1] = [Math.max(0, Math.ceil((q.u0 - by - b.u0) / cell - 0.5)), Math.min(nu - 1, Math.floor((q.u1 + by - b.u0) / cell - 0.5)), Math.max(0, Math.ceil((q.v0 - by - b.v0) / cell - 0.5)), Math.min(nv - 1, Math.floor((q.v1 + by - b.v0) / cell - 0.5))];
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) if (this.ways[j * nu + i]) return true;
    return false;
  }
  /** Somebody at a place, looking to `rot`. */
  body(u: number, v: number, rot: number, pose: Sitter['pose'], seed: number): void {
    if (this.out.people.length > 60 || (this.view && Math.hypot(u - this.view.u, v - this.view.v) > this.view.far)) return;
    const [du, dv] = [[0, 1], [1, 0], [0, -1], [-1, 0]][rot]!;
    const { ux, uz } = this.plan;
    this.out.people.push({ x: this.plan.toX(u, v), y: this.y, z: this.plan.toZ(u, v), turn: Math.atan2(du! * ux - dv! * uz, -(du! * uz + dv! * ux)), pose, seed });
  }
  /** Put a thing with its back to one of the walls of a room, wherever it fits. */
  private wall(r: RoomBox, half: [number, number], parts: Part[], salt: number, o: { solid?: boolean; sides?: number[]; seat?: boolean } = {}): [number, number, number] | null {
    const sides = o.sides ?? [0, 1, 2, 3].map((i) => (i + Math.floor(luck(r.seed, salt) * 4)) % 4);
    for (const rot of sides) for (const off of [0.16, 0.6, 1.2]) for (const at of [0.5, 0.2, 0.8, 0.35, 0.65]) {
      const [ha, hf] = half;
      const long = rot % 2 ? r.v1 - r.v0 : r.u1 - r.u0;
      if (long < ha * 2 + 0.3) continue;
      const a = (rot % 2 ? r.v0 : r.u0) + 0.16 + ha + (long - 0.32 - ha * 2) * at;
      const [u, v] = rot === 0 ? [a, r.v0 + off + hf] : rot === 2 ? [a, r.v1 - off - hf] : rot === 1 ? [r.u0 + off + hf, a] : [r.u1 - off - hf, a];
      if (u < r.u0 || u > r.u1 || v < r.v0 || v > r.v1) continue;
      if (this.put(u, v, rot, half, parts, o)) return [u, v, rot];
    }
    return null;
  }
  private middle(r: RoomBox, half: [number, number], parts: Part[], clear: number, rot = 0): [number, number] | null {
    for (const [a, b] of [[0.5, 0.5], [0.35, 0.5], [0.65, 0.5], [0.5, 0.35], [0.5, 0.65]]) {
      const [u, v] = [r.u0 + (r.u1 - r.u0) * a!, r.v0 + (r.v1 - r.v0) * b!];
      const [hu, hv] = rot % 2 ? [half[1], half[0]] : half;
      if (u - hu < r.u0 + 0.7 || u + hu > r.u1 - 0.7 || v - hv < r.v0 + 0.7 || v + hv > r.v1 - 0.7) continue;
      if (this.put(u, v, rot, half, parts, { clear })) return [u, v];
    }
    return null;
  }
  /** A regular pattern of things over a whole room. */
  private grid(r: RoomBox, du: number, dv: number, edge: number, each: (u: number, v: number, i: number, j: number) => void): void {
    const [nu, nv] = [Math.floor((r.u1 - r.u0 - edge * 2) / du), Math.floor((r.v1 - r.v0 - edge * 2) / dv)];
    const [su, sv] = [(r.u0 + r.u1) / 2 - ((nu - 1) * du) / 2, (r.v0 + r.v1) / 2 - ((nv - 1) * dv) / 2];
    for (let i = 0; i < nu && i < 80; i++) for (let j = 0; j < nv && j < 80; j++) each(su + i * du, sv + j * dv, i, j);
  }
  private plant(r: RoomBox, salt: number): void {
    const c = pick(LEAF, luck(r.seed, salt, 1));
    this.wall(r, [0.22, 0.22], [[0, 0, 0.17, 0.17, 0, 0.34, 0xa9593f], [0, 0, 0.05, 0.05, 0.34, 0.3, 0x6b4d30], [0, 0, 0.24, 0.24, 0.6, 0.42, c], [0.05, 0.03, 0.16, 0.16, 1.0, 0.28, c]], salt);
  }
  private picture(r: RoomBox, salt: number): void {
    this.wall(r, [0.42, 0.02], [[0, 0, 0.42, 0.015, 1.35, 0.56, 0x3a4144], [0, 0.012, 0.38, 0.01, 1.39, 0.48, pick([0x9fc0c8, 0xd9b48a, 0x8fae7a, 0xc9a0a0], luck(r.seed, salt, 2))]], salt, { solid: false });
  }

  room(r: RoomBox): void {
    const s = r.seed;
    const L = (n: number) => luck(s, n);
    const wood = pick(WOOD, L(1));
    const cloth = pick(CLOTH, L(2));
    const area = (r.u1 - r.u0) * (r.v1 - r.v0);
    switch (r.kind) {
      case 'living': {
        const sofa: Part[] = [[0, 0, 0.98, 0.42, 0.1, 0.32, cloth], [0, -0.33, 0.98, 0.1, 0.42, 0.42, cloth], [-0.9, 0.05, 0.09, 0.38, 0.42, 0.2, cloth], [0.9, 0.05, 0.09, 0.38, 0.42, 0.2, cloth]];
        const a = this.wall(r, [1.0, 0.44], sofa, 3);
        this.wall(r, [0.85, 0.22], [[0, 0, 0.85, 0.2, 0, 0.42, wood], [0, -0.05, 0.62, 0.03, 0.55, 0.72, 0x15191b], [0, -0.05, 0.12, 0.08, 0.42, 0.13, 0x15191b]], 4, a ? { sides: [(a[2] + 2) % 4, (a[2] + 1) % 4, (a[2] + 3) % 4] } : {});
        if (a && L(9) < 0.45) this.body(a[0], a[1], a[2], 'sit', s + 1);
        if (area > 13) this.middle(r, [0.5, 0.3], [[0, 0, 0.5, 0.3, 0.34, 0.05, wood], [0, 0, 0.4, 0.22, 0, 0.34, 0x5d6b6e]], 0.6);
        if (area > 18) this.dining(r, s + 5);
        this.plant(r, 6);
        this.picture(r, 7);
        break;
      }
      case 'dining': this.dining(r, s); this.wall(r, [0.6, 0.22], [[0, 0, 0.6, 0.2, 0, 0.85, wood], [0.3, 0, 0.1, 0.1, 0.85, 0.25, 0xe9e6df]], 3); this.picture(r, 4); break;
      case 'kitchen': {
        const long = Math.min(1.9, Math.max(r.u1 - r.u0, r.v1 - r.v0) / 2 - 0.4);
        if (long > 0.5) this.wall(r, [long, 0.3], [[0, 0, long, 0.3, 0, 0.86, 0xe6e4dc], [0, 0.01, long, 0.31, 0.86, 0.04, 0x4a4f52], [-long * 0.5, 0, 0.27, 0.2, 0.9, 0.02, 0x15191b], [long * 0.45, 0, 0.24, 0.18, 0.895, 0.02, 0xc3cacb], [0, -0.13, long, 0.16, 1.45, 0.62, 0xd9d2c0]], 3);
        this.wall(r, [0.32, 0.33], [[0, 0, 0.32, 0.32, 0, 1.68, 0xdfe3e3], [0.24, 0.33, 0.015, 0.015, 0.7, 0.5, 0x8f999c]], 5);
        if (area > 12) this.dining(r, s + 9);
        break;
      }
      case 'bed': case 'guest': {
        const big = area > 9 || r.kind === 'guest';
        const w = big ? 0.78 : 0.48;
        const bed = this.wall(r, [w + 0.03, 1.03], [[0, 0, w, 1.0, 0.08, 0.26, wood], [0, 0.02, w - 0.02, 0.96, 0.34, 0.18, 0xf0eee8], [0, 0.28, w + 0.005, 0.7, 0.36, 0.2, r.kind === 'guest' ? 0xe9e2d2 : cloth], [big ? -0.36 : 0, -0.72, 0.28, 0.18, 0.52, 0.1, 0xfafaf6], ...(big ? ([[0.36, -0.72, 0.28, 0.18, 0.52, 0.1, 0xfafaf6]] as Part[]) : []), [0, -1.0, w, 0.03, 0.3, 0.6, wood]], 3);
        if (bed) this.wall(r, [0.22, 0.2], [[0, 0, 0.22, 0.2, 0, 0.48, wood], [0, 0, 0.05, 0.05, 0.48, 0.2, 0x8f999c], [0, 0, 0.1, 0.1, 0.66, 0.16, 0xfff2d0]], 4, { sides: [bed[2]] });
        this.wall(r, [0.62, 0.3], [[0, 0, 0.62, 0.29, 0, 2.0, r.kind === 'guest' ? wood : pick(WOOD, L(5))], [0, 0.295, 0.008, 0.008, 0.1, 1.8, 0x3a3226]], 5);
        if (area > 8) {
          const d = this.wall(r, [0.55, 0.28], [[0, 0, 0.55, 0.27, 0.7, 0.04, wood], [-0.5, 0, 0.03, 0.25, 0, 0.7, wood], [0.5, 0, 0.03, 0.25, 0, 0.7, wood], [0, -0.12, 0.28, 0.02, 0.78, 0.34, 0x1f2527]], 6);
          if (d && L(8) < 0.35) this.chair(d[0], d[1], d[2], 0.55, s, true);
          else if (d) this.chair(d[0], d[1], d[2], 0.55, s, false);
        }
        break;
      }
      case 'bath':
        this.wall(r, [0.2, 0.33], [[0, 0.05, 0.18, 0.24, 0, 0.38, 0xf7f8f6], [0, -0.24, 0.2, 0.09, 0.3, 0.45, 0xf7f8f6]], 3);
        this.wall(r, [0.3, 0.23], [[0, 0, 0.3, 0.22, 0.72, 0.13, 0xf7f8f6], [0, -0.05, 0.06, 0.06, 0, 0.72, 0xe3e6e6], [0, -0.2, 0.3, 0.015, 1.15, 0.7, 0xb9d0d6]], 4);
        this.wall(r, [0.42, 0.42], [[0, 0, 0.42, 0.42, 0, 0.06, 0xdfe6e6], [0, -0.39, 0.03, 0.03, 0.9, 1.15, 0xb9c1c3], [0, -0.33, 0.1, 0.09, 2.02, 0.03, 0xc9d0d2]], 5, { solid: false });
        break;
      case 'hall':
        for (let i = 0, n = Math.floor((r.u1 - r.u0) / 7); i < n; i++) {
          const u = r.u0 + ((i + 0.5) * (r.u1 - r.u0)) / n;
          const side = L(i + 20) < 0.5;
          if (L(i + 30) < 0.4) this.put(u, side ? r.v0 + 0.24 : r.v1 - 0.24, side ? 0 : 2, [0.3, 0.16], pick<Part[]>([[[0, 0, 0.3, 0.14, 0, 0.75, wood], [-0.1, 0, 0.09, 0.1, 0.75, 0.05, 0x33393b]], [[0, 0, 0.16, 0.16, 0, 0.32, 0xa9593f], [0, 0, 0.22, 0.2, 0.32, 0.5, 0x4f7a3c]]], L(i + 50)));
          if (L(i + 70) < 0.14) this.body(u + 1.2, (r.v0 + r.v1) / 2, L(i) < 0.5 ? 1 : 3, L(i + 90) < 0.5 ? 'phone' : 'idle', s + i);
        }
        break;
      case 'lobby': case 'counter': {
        const n = r.kind === 'lobby' ? 1.6 : 1.2;
        const c = this.wall(r, [n, 0.75], [[0, 0.35, n, 0.32, 0, 1.08, wood], [0, 0.35, n + 0.05, 0.37, 1.08, 0.05, 0xe6e2d8], [-0.5, 0.25, 0.25, 0.02, 1.13, 0.3, 0x15191b], [0, -0.72, n, 0.02, 1.3, 0.9, pick([0x2f6b52, 0x22454f, 0x7a5a1f, 0x5a2f4a], L(3))]], 3, { sides: r.from ? [r.from > 0 ? 1 : 3, 0, 2] : undefined });
        if (c) {
          this.body(c[0] - [0, 1, 0, -1][c[2]]! * 0.3, c[1] - [1, 0, -1, 0][c[2]]! * 0.3, c[2], 'idle', s + 3);
        }
        for (let i = 0; i < Math.min(5, area / 45); i++) {
          const f = this.wall(r, [0.95, 0.4], [[0, 0, 0.95, 0.38, 0.12, 0.28, cloth], [0, -0.3, 0.95, 0.09, 0.4, 0.38, cloth], [-0.8, 0, 0.05, 0.3, 0, 0.12, 0x33393b], [0.8, 0, 0.05, 0.3, 0, 0.12, 0x33393b]], 10 + i);
          if (f && L(40 + i) < 0.5) this.body(f[0], f[1], f[2], 'sit', s + 10 + i);
          this.plant(r, 20 + i);
        }
        this.pillars(r, 9);
        if (r.kind === 'counter') this.shelves(r, 2, 3.2);
        else this.grid(r, 7.5, 7, 1.5, (u, v, i, j) => {
          const k = luck(s, i, j, 5);
          if (k < 0.5) {
            // seats round a low table on a carpet
            if (!this.put(u, v, 0, [0.45, 0.45], [[0, 0, 1.7, 1.5, 0.004, 0.012, pick([0x7b8a8f, 0x9a8570, 0x6f7f70], k * 2)], [0, 0, 0.45, 0.45, 0.32, 0.05, wood], [0, 0, 0.08, 0.08, 0, 0.32, 0x3a4144]], { clear: 1.3 })) return;
            for (const rot of [0, 1, 2, 3]) if (luck(s, i, j, rot) < 0.75) {
              const [du, dv] = [[0, -1.05], [-1.05, 0], [0, 1.05], [1.05, 0]][rot]!;
              this.put(u + du!, v + dv!, rot, [0.38, 0.38], [[0, 0, 0.38, 0.36, 0.14, 0.26, cloth], [0, -0.3, 0.38, 0.08, 0.4, 0.36, cloth], [0, 0, 0.3, 0.3, 0, 0.14, 0x33393b]]);
              if (luck(s, i, j, rot + 9) < 0.35) this.body(u + du!, v + dv!, rot, 'sit', s + i * 90 + j * 7 + rot);
            }
          } else if (k < 0.8) this.put(u, v, 0, [1.1, 0.35], [[0, 0, 1.1, 0.35, 0, 0.5, 0xe0dcd2], ...[-0.75, -0.25, 0.25, 0.75].map((a, n): Part => [a, 0, 0.22, 0.24, 0.5, 0.45 + luck(s, i, j, n) * 0.5, pick(LEAF, luck(s, i, n))])], { clear: 1.2 });
          else this.put(u, v, k < 0.9 ? 0 : 1, [0.55, 0.12], [[0, 0, 0.5, 0.08, 0.15, 1.75, 0x22282b], [0, 0.085, 0.44, 0.005, 0.9, 0.9, pick([0x2f7d8a, 0x8a4f2f, 0x3f6f4a], luck(s, i, j, 7))], [0, 0, 0.55, 0.12, 0, 0.15, 0x3a4144]], { clear: 1.2 });
        });
        for (let i = 0; i < Math.min(6, area / 90); i++) this.stander(r, 60 + i);
        break;
      }
      case 'desks':
        this.grid(r, 2.0, 1.9, 1.0, (u, v, i, j) => {
          if (j % 3 === 2) return; // a way between the rows
          const rot = j % 3 ? 2 : 0;
          if (this.put(u, v + (rot ? -0.12 : 0.12), rot, [0.78, 0.4], [[0, 0, 0.78, 0.38, 0.7, 0.035, 0xd9cdb6], [-0.72, 0, 0.03, 0.34, 0, 0.7, 0x8f999c], [0.72, 0, 0.03, 0.34, 0, 0.7, 0x8f999c], [0, -0.37, 0.78, 0.015, 0.74, 0.36, cloth], [0.05, -0.16, 0.29, 0.02, 0.84, 0.32, 0x1a1f21], [0.05, -0.16, 0.05, 0.05, 0.735, 0.12, 0x1a1f21], [0.05, 0.1, 0.2, 0.07, 0.735, 0.02, 0x33393b]], { clear: 0 })) this.chair(u, v + (rot ? -0.12 : 0.12), rot, 0.62, s + i * 50 + j, luck(s, i, j) < 0.4);
        });
        this.plant(r, 5);
        this.plant(r, 6);
        this.pillars(r, 8);
        this.wall(r, [0.9, 0.22], [[0, 0, 0.9, 0.2, 0, 1.1, 0xb9c1c3], [-0.5, 0, 0.2, 0.15, 1.1, 0.3, 0xe9e6df]], 7);
        break;
      case 'meeting': {
        const along = r.u1 - r.u0 > r.v1 - r.v0;
        const long = Math.min(1.6, Math.max(r.u1 - r.u0, r.v1 - r.v0) / 2 - 1.2);
        if (long > 0.5) {
          const c = this.middle(r, [long, 0.5], [[0, 0, long, 0.5, 0.7, 0.05, wood], [0, 0, long * 0.6, 0.12, 0, 0.7, 0x6d777a]], 0.75, along ? 0 : 1);
          if (c) for (const side of [-1, 1]) for (let k = -1; k <= 1; k++) if (Math.abs(k) * 0.75 < long) {
            const [u, v] = along ? [c[0] + k * 0.75, c[1] + side * 0.78] : [c[0] + side * 0.78, c[1] + k * 0.75];
            this.seat(u, v, along ? (side > 0 ? 2 : 0) : side > 0 ? 3 : 1, s + k + side * 7, L(12) < 0.4);
          }
        }
        this.wall(r, [0.8, 0.03], [[0, 0, 0.8, 0.025, 1.0, 0.9, 0x15191b]], 4, { solid: false });
        break;
      }
      case 'shop': {
        const kind = L(3);
        const c = this.wall(r, [0.9, 0.3], [[0, 0, 0.9, 0.3, 0, 0.98, wood], [0.3, 0, 0.16, 0.14, 0.98, 0.26, 0x2a2f31]], 3, { sides: r.from ? [r.from > 0 ? 2 : 0, 1, 3] : undefined });
        if (c) {
          this.body(c[0] - [0, 1, 0, -1][c[2]]! * 0.55, c[1] - [1, 0, -1, 0][c[2]]! * 0.55, c[2], 'idle', s + 4);
          this.out.use(c[0] + [0, 1, 0, -1][c[2]]! * 0.9, c[1] + [1, 0, -1, 0][c[2]]! * 0.9, 'Buy something', kind < 0.35 ? 'clothes' : kind < 0.7 ? 'convenience' : 'electronics');
        }
        if (kind < 0.35) this.grid(r, 1.9, 1.7, 1.1, (u, v, i, j) => this.put(u, v, 0, [0.55, 0.26], [[0, 0, 0.55, 0.02, 1.4, 0.03, 0x9aa3a8], [-0.53, 0, 0.02, 0.2, 0, 1.4, 0x9aa3a8], [0.53, 0, 0.02, 0.2, 0, 1.4, 0x9aa3a8], ...Array.from({ length: 6 }, (_, k): Part => [-0.42 + k * 0.17, 0, 0.03, 0.22, 0.66, 0.72, pick([...GOODS, 0x22282b], luck(s, i, j, k))])], { clear: 0.35 }));
        else this.shelves(r, 5, 2.1);
        for (let i = 0; i < 2; i++) this.stander(r, 60 + i);
        break;
      }
      case 'stock': this.shelves(r, 9, 3, 2.6); this.crates(r); this.pillars(r, 10); break;
      case 'work':
        this.grid(r, 4.2, 3.6, 1.6, (u, v, i, j) => {
          const k = luck(s, i, j);
          if (k < 0.35) this.put(u, v, 0, [1.1, 0.6], [[0, 0, 1.1, 0.6, 0, 0.9, 0x5d7f78], [0.3, 0, 0.5, 0.45, 0.9, 0.8, 0x7f9a94], [-0.7, 0.2, 0.2, 0.2, 0.9, 0.35, 0xd9b23c]], { clear: 0.8 });
          else if (k < 0.75) {
            if (this.put(u, v, 0, [1.2, 0.45], [[0, 0, 1.2, 0.45, 0.82, 0.06, 0xa9876a], [-1.1, 0, 0.05, 0.4, 0, 0.82, 0x6d777a], [1.1, 0, 0.05, 0.4, 0, 0.82, 0x6d777a], [0.3, 0, 0.25, 0.2, 0.88, 0.2, pick(GOODS, k)]], { clear: 0.8 }) && k < 0.55) this.body(u, v + 0.85, 2, 'idle', s + i * 40 + j);
          }
        });
        this.crates(r);
        this.pillars(r, 10);
        break;
      case 'class': {
        const board = r.from >= 0 ? r.u0 : r.u1; // the board hangs at the end wall
        const dir = board === r.u0 ? 1 : 3;
        this.put(board + (dir === 1 ? 0.2 : -0.2), (r.v0 + r.v1) / 2, dir, [Math.min(1.7, (r.v1 - r.v0) / 2 - 0.5), 0.03], [[0, 0, Math.min(1.7, (r.v1 - r.v0) / 2 - 0.5), 0.025, 0.95, 1.15, 0xf4f6f4], [0, 0.03, 1.2, 0.03, 0.9, 0.04, 0x8f999c]], { solid: false });
        this.put(board + (dir === 1 ? 1.4 : -1.4), (r.v0 + r.v1) / 2 + 0.8, dir, [0.7, 0.32], [[0, 0, 0.7, 0.32, 0.72, 0.04, wood], [-0.62, 0, 0.03, 0.28, 0, 0.72, 0x6d777a], [0.62, 0, 0.03, 0.28, 0, 0.72, 0x6d777a]]);
        const busy = L(8) < 0.6;
        this.grid({ ...r, u0: dir === 1 ? r.u0 + 2.4 : r.u0, u1: dir === 1 ? r.u1 : r.u1 - 2.4 }, 1.35, 1.25, 0.6, (u, v, i, j) => {
          const rot = dir === 1 ? 1 : 3;
          if (this.put(u, v, rot, [0.33, 0.24], [[0, 0, 0.33, 0.23, 0.68, 0.03, 0xd9c7a0], [-0.3, 0, 0.015, 0.2, 0, 0.68, 0x7f888b], [0.3, 0, 0.015, 0.2, 0, 0.68, 0x7f888b]])) this.seat(u + (rot === 1 ? 0.45 : -0.45), v, rot === 1 ? 3 : 1, s + i * 40 + j, busy && luck(s, i, j) < 0.7);
        });
        break;
      }
      case 'pews': {
        const front = r.from > 0 ? r.u0 : r.u1;
        const dir = r.from > 0 ? 3 : 1;
        this.put(front + (dir === 3 ? 1.6 : -1.6), (r.v0 + r.v1) / 2, (dir + 2) % 4, [0.9, 0.35], [[0, 0, 0.9, 0.35, 0, 0.95, wood], [0, 0, 0.95, 0.4, 0.95, 0.05, 0xf4f0e6]]);
        this.grid({ ...r, u0: r.u0 + (dir === 3 ? 3.2 : 1.2), u1: r.u1 - (dir === 1 ? 3.2 : 1.2) }, 1.25, 4.2, 0.8, (u, v, i, j) => {
          if (this.put(u, v, dir, [1.6, 0.26], [[0, 0.03, 1.6, 0.2, 0.36, 0.05, wood], [0, -0.2, 1.6, 0.03, 0.41, 0.45, wood], [-1.5, 0, 0.04, 0.22, 0, 0.36, wood], [1.5, 0, 0.04, 0.22, 0, 0.36, wood]]) && luck(s, i, j) < 0.25) this.body(u, v + 0.4, dir, 'sit', s + i * 30 + j);
        });
        this.pillars(r, 8);
        break;
      }
      case 'aisle':
        this.grid({ ...r, v0: (r.v0 + r.v1) / 2 - 1.4, v1: (r.v0 + r.v1) / 2 + 1.4 }, 7, 2.6, 0.1, (u, v, i) => {
          if (i % 2) this.put(u, v, 0, [0.35, 0.35], [[0, 0, 0.32, 0.32, 0, 0.5, 0xe6e2d8], [0, 0, 0.3, 0.3, 0.5, 0.75, pick(LEAF, luck(s, i))]], { clear: 0.5 });
          else if (this.put(u, v, i % 4 ? 0 : 2, [0.9, 0.25], [[0, 0, 0.9, 0.24, 0.36, 0.08, wood], [-0.7, 0, 0.06, 0.2, 0, 0.36, 0x6d777a], [0.7, 0, 0.06, 0.2, 0, 0.36, 0x6d777a]], { clear: 0.5 }) && luck(s, i, 3) < 0.6) this.body(u + 0.3, v, i % 4 ? 0 : 2, 'sit', s + i);
        });
        for (let i = 0; i < Math.min(14, area / 45); i++) this.stander(r, 60 + i);
        this.pillars(r, 9);
        break;
      case 'parking': {
        const paint = [0xd7dadb, 0x9ca3a7, 0x3b4043, 0x17191b, 0xa3221e, 0x23406b, 0xf2f2f0, 0x3f6f8f];
        const deep = 5;
        for (let v = r.v0 + deep / 2 + 0.4, row = 0; v < r.v1 - 2; v += row % 2 ? deep + 6 : deep + (row ? 0 : 6), row++) for (let u = r.u0 + 1.8; u < r.u1 - 1.5; u += 2.5) {
          const box = { u0: u - 1.15, u1: u + 1.15, v0: v - 2.4, v1: v + 2.4 };
          if (!this.plan.fits(box, 0) || this.keep.some((q) => over(q, box)) || this.taken.some((q) => over(q, box))) continue;
          for (const e of [-1.2, 1.2]) this.put(u + e, v, 0, [0.05, 2.35], [[0, 0, 0.05, 2.35, 0.006, 0.004, 0xf2f2ec]], { free: true, solid: false });
          if (luck(s, Math.round(u), row) < 0.62) {
            const c = pick(paint, luck(s, Math.round(u * 3), row, 2));
            const [w, h] = [0.86, luck(s, u * 7, row) < 0.4 ? 1.62 : 1.44];
            this.put(u, v, luck(s, u, row) < 0.6 ? 0 : 2, [0.92, 2.2], [[0, 0, w, 2.15, 0.28, 0.42, c], [0, 0.05, w - 0.01, 2.0, 0.7, 0.2, c], [0, -0.25, w - 0.08, 1.15, 0.9, h - 0.98, 0x1c2a33], [0, -0.28, w - 0.12, 0.85, h - 0.08, 0.07, c], ...([-1, 1].flatMap((a) => [-1.3, 1.3].map((f): Part => [a * (w - 0.08), f, 0.1, 0.32, 0, 0.62, 0x1a1c1d]))), [-0.6, 2.15, 0.16, 0.02, 0.55, 0.12, 0xf6f4e6], [0.6, 2.15, 0.16, 0.02, 0.55, 0.12, 0xf6f4e6], [-0.6, -2.15, 0.14, 0.02, 0.6, 0.12, 0xb3261d], [0.6, -2.15, 0.14, 0.02, 0.6, 0.12, 0xb3261d]]);
          }
        }
        this.pillars(r, 8);
        break;
      }
      case 'plain': this.crates(r); this.plant(r, 3); break;
    }
  }
  private dining(r: RoomBox, s: number): void {
    const wood = pick(WOOD, luck(s, 1));
    const rot = r.u1 - r.u0 > r.v1 - r.v0 ? 0 : 1;
    const c = this.middle(r, [0.7, 0.42], [[0, 0, 0.7, 0.42, 0.7, 0.05, wood], [-0.6, 0, 0.04, 0.34, 0, 0.7, wood], [0.6, 0, 0.04, 0.34, 0, 0.7, wood], [0.1, 0, 0.12, 0.12, 0.75, 0.1, 0xe9e6df]], 0.45, rot);
    if (c) for (const side of [-1, 1]) for (const k of [-0.33, 0.33]) this.seat(...(rot ? ([c[0] + side * 0.66, c[1] + k] as const) : ([c[0] + k, c[1] + side * 0.66] as const)), rot ? (side > 0 ? 3 : 1) : side > 0 ? 2 : 0, s + Math.round(k * 9) + side, luck(s, side, k * 10) < 0.2);
  }
  /** A chair in front of a desk whose front looks to `rot`. */
  private chair(u: number, v: number, rot: number, away: number, seed: number, busy: boolean): void {
    const [du, dv] = [[0, 1], [1, 0], [0, -1], [-1, 0]][rot]!;
    this.seat(u + du! * away, v + dv! * away, (rot + 2) % 4, seed, busy);
  }
  private seat(u: number, v: number, rot: number, seed: number, busy: boolean): void {
    if (!this.plan.has(u, v)) return;
    this.put(u, v, rot, [0.2, 0.2], [[0, 0, 0.2, 0.2, 0.4, 0.05, 0x3a4144], [0, -0.19, 0.2, 0.02, 0.5, 0.42, 0x3a4144], [0, 0, 0.03, 0.03, 0, 0.4, 0x7f888b]], { free: true, solid: false });
    if (busy) this.body(u, v, rot, 'sit', seed);
  }
  private stander(r: RoomBox, salt: number): void {
    const [u, v] = [r.u0 + 1 + luck(r.seed, salt, 1) * (r.u1 - r.u0 - 2), r.v0 + 1 + luck(r.seed, salt, 2) * (r.v1 - r.v0 - 2)];
    const box = { u0: u - 0.3, u1: u + 0.3, v0: v - 0.3, v1: v + 0.3 };
    if (this.plan.fits(box, 0) && !this.taken.some((q) => over(q, box))) this.body(u, v, Math.floor(luck(r.seed, salt, 3) * 4), luck(r.seed, salt, 4) < 0.5 ? 'phone' : 'talk', r.seed + salt);
  }
  private shelves(r: RoomBox, salt: number, gap: number, high = 1.7): void {
    const s = r.seed + salt;
    this.grid(r, gap, 3.4, 0.9, (u, v, i, j) => {
      const parts: Part[] = [[0, 0, 0.3, 1.2, 0, high, high > 2 ? 0x55707f : 0xdfe2df]];
      const step = high > 2 ? 0.62 : 0.42;
      for (let y = 0.2; y < high - 0.2; y += step) for (const e of [-1, 1]) for (let k = -1.05; k < 1.1; k += high > 2 ? 0.55 : 0.3) parts.push([e * 0.27, k, 0.06, high > 2 ? 0.22 : 0.12, y, step * (0.5 + luck(s, k * 20, y * 20, e) * 0.35), high > 2 ? pick([0xb9966a, 0xa9876a, 0xc8a878], luck(s, i, k * 9, y * 9)) : pick(GOODS, luck(s, i * 9 + j, k * 20, y * 20, e))]);
      this.put(u, v, 0, [0.34, 1.22], parts, { clear: 0.3 });
    });
  }
  private crates(r: RoomBox): void {
    for (let i = 0; i < 5; i++) {
      const [w, h] = [0.35 + luck(r.seed, i, 1) * 0.3, 0.4 + luck(r.seed, i, 2) * 0.7];
      this.wall(r, [w, w], [[0, 0, w, w, 0.1, h, pick([0xb9966a, 0xa9876a, 0x8f999c, 0x3f7f57], luck(r.seed, i))], [0, 0, w + 0.04, w + 0.04, 0, 0.1, 0x8a6a4a]], 30 + i);
    }
  }
  /** Columns that carry wide floors. */
  private pillars(r: RoomBox, gap: number): void {
    if (r.u1 - r.u0 < gap * 1.3 && r.v1 - r.v0 < gap * 1.3) return;
    const high = this.high;
    this.grid(r, gap, gap, gap * 0.3, (u, v) => this.put(u, v, 0, [0.28, 0.28], [[0, 0, 0.26, 0.26, 0, high, 0xd9d6cc]]));
  }
  /** Height of the room below the ceiling. */
  high = 2.6;
  /** Things farther away than this from the player are planned but not drawn: in a big hall they come as you walk on. */
  view: { u: number; v: number; far: number } | null = null;
}
