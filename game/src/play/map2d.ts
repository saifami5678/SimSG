/** The flat map on the phone and in the corner of the screen, drawn from the same map data as the city. */
import { mapFile } from '../data';
import { ORIGIN_E, ORIGIN_N } from '../geo';
import { type Block, FUTURE, STYLES, TUNNEL } from '../network';
import type { Play } from '../sim/setup';
import { LINE_COLOUR, LINE_NAME } from '../sim/transit';

export interface MapView { x: number; z: number; /** Metres for one pixel. */ scale: number; turn?: number }
const blocks = new Map<number, Block>();
const size = mapFile.header.block;
const block = (i: number): Block => {
  let b = blocks.get(i);
  if (!b) {
    if (blocks.size > 40) blocks.delete(blocks.keys().next().value!);
    blocks.set(i, (b = mapFile.read(i)));
  }
  return b;
};
const hex = (c: number) => `#${c.toString(16).padStart(6, '0')}`;

export function drawMap(g: CanvasRenderingContext2D, w: number, h: number, v: MapView, play: Play, o: { dark?: boolean; route?: Float32Array[]; me?: { x: number; z: number; h: number }; pins?: { x: number; z: number; colour: string; text?: string }[]; small?: boolean } = {}): void {
  const dark = !!o.dark;
  g.save();
  g.fillStyle = dark ? '#1f2a2f' : '#eceae2';
  g.fillRect(0, 0, w, h);
  g.translate(w / 2, h / 2);
  if (v.turn) g.rotate(-v.turn);
  const reach = (Math.hypot(w, h) / 2) * v.scale;
  const X = (x: number) => (x - v.x) / v.scale;
  const Y = (z: number) => (z - v.z) / v.scale;
  // water
  g.fillStyle = dark ? '#1b3946' : '#a9cfdc';
  for (const body of mapFile.header.water ?? []) {
    const ring = body[0] as unknown as number[];
    if (Math.abs(ring[0] - v.x) > reach + 6000 || Math.abs(ring[1] - v.z) > reach + 6000) continue;
    g.beginPath();
    for (const r of body as unknown as number[][]) for (let i = 0; i < r.length; i += 2) (i ? g.lineTo(X(r[i]), Y(r[i + 1])) : g.moveTo(X(r[i]), Y(r[i + 1])));
    g.fill('evenodd');
  }
  // roads and paths, thin ones only when close
  const list = mapFile.header.blocks;
  const passes: { b: Block; k: number }[][] = [[], [], [], []];
  const order = [3, 2, 0, 1]; // paths first, then small roads, then the bigger ones on top
  for (let i = 0; i < list.length; i++) {
    const [bx, by, group] = list[i];
    if ((group === 2 && v.scale > 5) || (group === 3 && v.scale > 7) || (group === 1 && v.scale > 16)) continue;
    const [cx, cz] = [(bx + 0.5) * size - ORIGIN_E, ORIGIN_N - (by + 0.5) * size];
    if (Math.abs(cx - v.x) > reach + size / 2 || Math.abs(cz - v.z) > reach + size / 2) continue;
    passes[order[group]].push({ b: block(i), k: i });
  }
  g.lineCap = 'round';
  for (const pass of passes) for (const { b } of pass) {
    const paths = new Map<number, Path2D>();
    const lim = reach + 60;
    for (let k = 0; k < b.name.length; k++) {
      const flags = b.kind[k * 2 + 1];
      if (flags & FUTURE) continue;
      const [x0, z0, x1, z1] = [b.x + b.seg[k * 4] * 0.2, b.z - b.seg[k * 4 + 1] * 0.2, b.x + b.seg[k * 4 + 2] * 0.2, b.z - b.seg[k * 4 + 3] * 0.2];
      if (Math.min(x0, x1) > v.x + lim || Math.max(x0, x1) < v.x - lim || Math.min(z0, z1) > v.z + lim || Math.max(z0, z1) < v.z - lim) continue;
      const key = b.kind[k * 2] + (flags & TUNNEL ? 100 : 0);
      let p = paths.get(key);
      if (!p) paths.set(key, (p = new Path2D()));
      p.moveTo(X(x0), Y(z0));
      p.lineTo(X(x1), Y(z1));
    }
    for (const [key, p] of [...paths].sort((a, c) => (STYLES[a[0] % 100]?.rank ?? 0) - (STYLES[c[0] % 100]?.rank ?? 0))) {
      const st = STYLES[key % 100];
      if (!st) continue;
      const rail = key % 100 >= 20;
      const wide = Math.max(rail ? 1.6 : 0.7, ((rail ? 2 : st.half) * 2) / v.scale);
      if (!rail && key % 100 < 8 && wide > 3 && !dark) {
        g.strokeStyle = '#c4c0b4';
        g.lineWidth = wide + 1.6;
        g.stroke(p);
      }
      g.globalAlpha = key >= 100 ? (rail ? 0.55 : 0.3) : 1;
      g.strokeStyle = rail ? hex(st.colour) : key % 100 < 2 ? (dark ? '#c98a3a' : '#f0a64a') : key % 100 < 4 ? (dark ? '#8a7a4a' : '#fbd67a') : key % 100 < 8 ? (dark ? '#46555c' : '#ffffff') : dark ? '#3a4a40' : '#c9d6b4';
      g.lineWidth = wide;
      g.stroke(p);
      g.globalAlpha = 1;
    }
  }
  if (o.route) {
    for (const [c, l] of [['#ffffff', 7], ['#2a6fb8', 4]] as const) {
      g.strokeStyle = c;
      g.lineWidth = o.small ? l * 0.7 : l;
      for (const r of o.route) {
        g.beginPath();
        for (let i = 0; i < r.length; i += 3) (i ? g.lineTo(X(r[i]), Y(r[i + 2])) : g.moveTo(X(r[i]), Y(r[i + 2])));
        g.stroke();
      }
    }
  }
  const upright = (x: number, y: number, draw: () => void) => {
    g.save();
    g.translate(x, y);
    if (v.turn) g.rotate(v.turn);
    draw();
    g.restore();
  };
  if (v.scale < 4) for (const s of play.stops) {
    if (Math.abs(s.x - v.x) > reach || Math.abs(s.z - v.z) > reach) continue;
    g.fillStyle = '#2c6e49';
    g.beginPath();
    g.arc(X(s.x), Y(s.z), o.small ? 2.2 : 3.4, 0, 7);
    g.fill();
  }
  if (v.scale < 60) for (const s of play.stations) {
    if (!s.open || Math.abs(s.x - v.x) > reach || Math.abs(s.z - v.z) > reach) continue;
    upright(X(s.x), Y(s.z), () => {
      g.fillStyle = '#ffffff';
      g.strokeStyle = '#22343a';
      g.lineWidth = 2;
      g.beginPath();
      g.arc(0, 0, o.small ? 4 : 5.5, 0, 7);
      g.fill();
      g.stroke();
      if (v.scale < 22 || o.small) {
        g.font = `600 ${o.small ? 9 : 11.5}px system-ui, sans-serif`;
        g.textAlign = 'center';
        g.lineWidth = 3;
        g.strokeStyle = dark ? '#1f2a2f' : '#ffffff';
        g.fillStyle = dark ? '#e6ecec' : '#1b2a30';
        g.strokeText(s.name, 0, -9);
        g.fillText(s.name, 0, -9);
      }
    });
  }
  for (const p of o.pins ?? []) upright(X(p.x), Y(p.z), () => {
    g.fillStyle = p.colour;
    g.strokeStyle = '#ffffff';
    g.lineWidth = 2;
    g.beginPath();
    g.arc(0, -11, 7, Math.PI * 0.86, Math.PI * 0.14);
    g.lineTo(0, 0);
    g.closePath();
    g.fill();
    g.stroke();
    if (p.text) {
      g.font = '600 11.5px system-ui, sans-serif';
      g.textAlign = 'center';
      g.lineWidth = 3;
      g.strokeStyle = dark ? '#1f2a2f' : '#ffffff';
      g.fillStyle = dark ? '#e6ecec' : '#1b2a30';
      g.strokeText(p.text, 0, -23);
      g.fillText(p.text, 0, -23);
    }
  });
  if (o.me) {
    g.save();
    g.translate(X(o.me.x), Y(o.me.z));
    g.rotate(o.me.h);
    g.fillStyle = 'rgba(42,111,184,.2)';
    g.beginPath();
    g.arc(0, 0, 13, 0, 7);
    g.fill();
    g.fillStyle = '#2a6fb8';
    g.strokeStyle = '#ffffff';
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(0, -9);
    g.lineTo(6, 6);
    g.lineTo(0, 3);
    g.lineTo(-6, 6);
    g.closePath();
    g.fill();
    g.stroke();
    g.restore();
  }
  g.restore();
}
export { LINE_COLOUR, LINE_NAME };
