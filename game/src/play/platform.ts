/** What a platform needs besides its floor: signs, a moving board with the next trains, the way up, people waiting, and edges one cannot fall over. */
import { CanvasTexture, DoubleSide, Group, Mesh, MeshBasicMaterial, MeshLambertMaterial, PlaneGeometry, SRGBColorSpace } from 'three';
import { Mesher } from '../mesher';
import { clamp, luck } from '../sim/core';
import type { Platform, Play } from '../sim/setup';
import { LINE_COLOUR, LINE_NAME } from '../sim/transit';
import { sign, type Standing } from './rooms';
import type { Wall } from './surface';

const look = new MeshLambertMaterial({ vertexColors: true, side: DoubleSide });
export class PlatformKit {
  readonly group = new Group();
  readonly walls: Wall[] = [];
  readonly people: Standing[] = [];
  readonly up: { x: number; y: number; z: number };
  readonly start: { x: number; y: number; z: number; h: number };
  private readonly g: CanvasRenderingContext2D;
  private readonly t: CanvasTexture;

  constructor(readonly p: Platform, readonly id: number, private readonly play: Play) {
    const n = p.p.length / 3;
    const at = (i: number, side: number, y = 0) => ({ x: p.p[i * 3] + p.sx * side, y: p.y + y, z: p.p[i * 3 + 2] + p.sz * side });
    const m = new Mesher();
    const st = play.stations[p.station];
    const mid = Math.floor((n - 1) / 2);
    const [a, b] = [at(mid, 0), at(mid + 1, 0)];
    const l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    const [ux, uz] = [(b.x - a.x) / l, (b.z - a.z) / l];
    const turn = Math.atan2(ux, -uz);
    // the wide side: an island platform is shared with the other track
    const wide = p.width;
    for (let i = 0; i + 1 < n; i++) {
      const [q, r] = [at(i, 0.32), at(i + 1, 0.32)];
      this.walls.push({ x0: q.x, z0: q.z, x1: r.x, z1: r.z, low: p.y - 0.5, high: p.y + 2.5 });
      // yellow line
      const [u, v, w, x] = [at(i, 0.75, 0.012), at(i + 1, 0.75, 0.012), at(i + 1, 0.87, 0.012), at(i, 0.87, 0.012)];
      m.quad([u.x, u.y, u.z, v.x, v.y, v.z, w.x, w.y, w.z, x.x, x.y, x.z], 0, 1, 0, 0xf0c43c);
      if (p.kind === 'side') {
        const [c, d] = [at(i, wide - 0.15), at(i + 1, wide - 0.15)];
        this.walls.push({ x0: c.x, z0: c.z, x1: d.x, z1: d.z, low: p.y - 0.5, high: p.y + 2.5 });
      }
    }
    for (const i of [0, n - 1]) {
      const [q, r] = [at(i, 0), at(i, wide * (p.kind === 'side' ? 1 : 2))];
      this.walls.push({ x0: q.x, z0: q.z, x1: r.x, z1: r.z, low: p.y - 0.5, high: p.y + 2.5 });
    }
    // escalator up or down to the concourse
    const deep = p.kind === 'side' ? wide * 0.6 : wide * 0.85;
    const e = { x: (a.x + b.x) / 2 + p.sx * deep, z: (a.z + b.z) / 2 + p.sz * deep };
    for (const s of [-0.62, 0.62]) m.box(e.x + Math.cos(turn) * s, p.y, e.z + Math.sin(turn) * s, 0.06, 2.6, 1.0, turn, 0x3a4144);
    for (let k = 0; k < 8; k++) m.box(e.x + ux * (k * 0.62 - 2.2), p.y + k * 0.2, e.z + uz * (k * 0.62 - 2.2), 0.55, 0.31, 0.2, turn, k % 2 ? 0x9aa3a8 : 0x7d8689);
    this.up = { x: e.x - ux * 3.1, y: p.y, z: e.z - uz * 3.1 };
    this.start = { x: e.x - ux * 3.6, y: p.y, z: e.z - uz * 3.6, h: turn + Math.PI };
    this.group.add(new Mesh(m.geometry()!, look));
    sign(this.group, `${st.name}\nWay out  出口  Keluar  வெளியே`, e.x - ux * 2.6, p.y + 2.55, e.z - uz * 2.6, -turn, 2.4, 0.62, '#f0c43c', '#1a1c1d');
    sign(this.group, `${st.name}\nWay out  出口  Keluar  வெளியே`, e.x - ux * 2.62, p.y + 2.55, e.z - uz * 2.62, -turn + Math.PI, 2.4, 0.62, '#f0c43c', '#1a1c1d');
    sign(this.group, `${st.codes.join(' ')}   ${st.name}   ${st.zh}   ${st.ta}\n${LINE_NAME[p.line]}`, a.x + p.sx * (wide - 0.4), p.y + 2.35, a.z + p.sz * (wide - 0.4), Math.atan2(-p.sx, -p.sz), 5, 0.62, LINE_COLOUR[p.line]);
    const k = document.createElement('canvas');
    [k.width, k.height] = [512, 160];
    this.g = k.getContext('2d')!;
    this.t = new CanvasTexture(k);
    this.t.colorSpace = SRGBColorSpace;
    const screen = new MeshBasicMaterial({ map: this.t, side: DoubleSide });
    for (const i of [Math.max(0, mid - 2), Math.min(n - 1, mid + 3)]) {
      const s = new Mesh(new PlaneGeometry(1.9, 0.6), screen);
      const q = at(i, 1.5, 2.55);
      s.position.set(q.x, q.y, q.z);
      s.rotation.y = -turn;
      this.group.add(s);
    }
    // people who wait, more at busy times
    const long = Math.hypot(p.p[n * 3 - 3] - p.p[0], p.p[n * 3 - 1] - p.p[2]);
    for (let i = 0; i < 26; i++) {
      const f = luck(id, i) * (n - 1);
      const [q, r] = [at(Math.floor(f), 1.25 + luck(id, i, 2) * Math.max(0.4, wide - 2)), at(Math.min(n - 1, Math.floor(f) + 1), 1.25 + luck(id, i, 2) * Math.max(0.4, wide - 2))];
      const w = f - Math.floor(f);
      this.people.push({ x: q.x + (r.x - q.x) * w, y: p.y, z: q.z + (r.z - q.z) * w, turn: Math.atan2(-p.sx, p.sz) + (luck(id, i, 3) - 0.5) * 1.2, pose: luck(id, i, 4) < 0.55 ? 'phone' : 'idle', role: '', chance: clamp((i + 1) / 26, 0, 1) });
    }
    void long;
  }
  /** The next two trains, as the board on the platform shows them. */
  show(t: number): string[] {
    const next = this.play.transit.arrivals('train', this.p.station, t, 3, this.id);
    const g = this.g;
    g.fillStyle = '#0d1416';
    g.fillRect(0, 0, 512, 160);
    g.fillStyle = LINE_COLOUR[this.p.line];
    g.fillRect(0, 0, 14, 160);
    g.textBaseline = 'middle';
    const rows = next.slice(0, 2).map((a) => [a.service.to.replace(' (loop)', ''), a.eta < 45 ? 'Arriving' : `${Math.max(1, Math.round(a.eta / 60))} min`]);
    if (!rows.length) rows.push(['Service has ended for today', '']);
    rows.forEach(([to, when], i) => {
      g.font = '600 38px system-ui, sans-serif';
      g.fillStyle = i ? '#b9c6c8' : '#ffffff';
      g.textAlign = 'left';
      g.fillText(to, 34, 46 + i * 68, 320);
      g.textAlign = 'right';
      g.fillStyle = '#ffc94d';
      g.fillText(when, 496, 46 + i * 68);
    });
    this.t.needsUpdate = true;
    return rows.map((r) => r.join(' '));
  }
}
