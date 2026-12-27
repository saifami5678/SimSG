/** Everything on a tile that has letters: street name signs, block numbers, bus stop poles, and words painted on the road. */
import { BufferAttribute, BufferGeometry, CanvasTexture, LinearMipmapLinearFilter, Mesh, MeshLambertMaterial, SRGBColorSpace } from 'three';
import { thing } from './look';
import { type Tile, UNIT } from './tilefile';

const CELL_H = 48;
const WIDE = 1024;

interface Cell {
  u0: number;
  u1: number;
  row: number;
  /** Width divided by height. */
  shape: number;
}

class Atlas {
  private readonly jobs: { text: string; back: string | null; ink: string; x: number; row: number; w: number }[] = [];
  private readonly known = new Map<string, Cell>();
  private x = 0;
  private row = 0;
  private static pen?: CanvasRenderingContext2D;

  private static get ruler(): CanvasRenderingContext2D {
    return (Atlas.pen ??= document.createElement('canvas').getContext('2d')!);
  }

  /** `back` is a colour, null for see-through, or 'ring' and 'stop' for the two round road signs. */
  cell(text: string, back: string | null, ink: string): Cell {
    const key = `${back}${ink}${text}`;
    const have = this.known.get(key);
    if (have) return have;
    Atlas.ruler.font = FONT;
    const round = back === 'ring' || back === 'stop';
    const w = round ? CELL_H : Math.min(WIDE, Math.ceil(Atlas.ruler.measureText(text).width) + 24);
    if (this.x + w > WIDE) {
      this.x = 0;
      this.row++;
    }
    const c = { u0: this.x / WIDE, u1: (this.x + w) / WIDE, row: this.row, shape: w / CELL_H };
    this.jobs.push({ text, back, ink, x: this.x, row: this.row, w });
    this.x += w + 2;
    this.known.set(key, c);
    return c;
  }

  get rows(): number {
    return this.row + 1;
  }

  draw(): CanvasTexture {
    const c = document.createElement('canvas');
    c.width = WIDE;
    c.height = this.rows * CELL_H;
    const g = c.getContext('2d')!;
    g.font = FONT;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    for (const j of this.jobs) {
      const y = j.row * CELL_H;
      if (j.back === 'ring' || j.back === 'stop') {
        const [cx, cy, r] = [j.x + CELL_H / 2, y + CELL_H / 2, CELL_H / 2 - 1];
        const disc = (colour: string, size: number) => {
          g.fillStyle = colour;
          g.beginPath();
          g.arc(cx, cy, size, 0, Math.PI * 2);
          g.fill();
        };
        disc('#c0272d', r);
        if (j.back === 'ring') disc('#ffffff', r - 6);
        else {
          g.fillStyle = '#ffffff';
          g.fillRect(cx - r + 6, cy - 5, r * 2 - 12, 10);
          continue;
        }
        g.font = '700 22px "Segoe UI", system-ui, sans-serif';
        g.fillStyle = j.ink;
        g.fillText(j.text, cx, cy + 1, r * 1.5);
        g.font = FONT;
        continue;
      }
      if (j.back) {
        g.fillStyle = j.back;
        g.fillRect(j.x, y, j.w, CELL_H);
      }
      g.fillStyle = j.ink;
      g.fillText(j.text, j.x + j.w / 2, y + CELL_H / 2 + 2, j.w - 12);
    }
    const t = new CanvasTexture(c);
    t.colorSpace = SRGBColorSpace;
    t.minFilter = LinearMipmapLinearFilter;
    t.anisotropy = 4;
    return t;
  }
}
const FONT = '700 32px "Segoe UI", system-ui, sans-serif';

const NOT_WORDS = new Set(['TRIANGLE', 'LOOK LEFT RIGHT ARROW', 'FOOTPRINTS', 'CYCLE LOGO', 'PYRAMID STRIPS', '']);

/** Builds one mesh with all the lettering of a tile, or null when there is none. */
export function signs(t: Tile): Mesh | null {
  const atlas = new Atlas();
  const quads: { cell: Cell; p: number[]; n: [number, number, number] }[] = [];
  const upright = (cell: Cell, x: number, y: number, z: number, turn: number, wide: number, high: number, off = 0.03): void => {
    // `turn` is the direction the sign faces, in radians from north, clockwise
    const [fx, fz] = [Math.sin(turn), -Math.cos(turn)];
    const [rx, rz] = [fz, -fx]; // to the right, for somebody who reads it
    const [cx, cz] = [x + fx * off, z + fz * off];
    const h = wide / 2;
    quads.push({ cell, n: [fx, 0, fz], p: [cx + rx * h * -1, y, cz + rz * h * -1, cx + rx * h, y, cz + rz * h, cx + rx * h, y + high, cz + rz * h, cx - rx * h, y + high, cz - rz * h] });
  };

  const [at, kind, turn, text] = [t.get('thing'), t.get('thingKind'), t.get('thingTurn'), t.get('thingText')];
  const [SIGN, STOP, WORD, STATION, SPEED, ENTRY] = [thing('name sign'), thing('bus stop'), thing('word'), thing('station sign'), thing('speed sign'), thing('no entry')];
  for (let i = 0; i < kind.length; i++) {
    const k = kind[i]!;
    if (k !== SIGN && k !== STOP && k !== WORD && k !== STATION && k !== SPEED && k !== ENTRY) continue;
    const words = t.text(text[i]!);
    const [x, y, z] = [at[i * 3]! * UNIT, at[i * 3 + 2]! * UNIT, -at[i * 3 + 1]! * UNIT];
    const a = (turn[i]! / 128) * Math.PI;
    if (k === SIGN) {
      const c = atlas.cell(words, '#1f6b46', '#ffffff');
      const high = 0.42;
      for (const s of [Math.PI / 2, -Math.PI / 2]) upright(c, x, y + 2.35, z, a + s, high * c.shape, high);
    } else if (k === SPEED || k === ENTRY) {
      upright(atlas.cell(words, k === SPEED ? 'ring' : 'stop', '#1b1b1b'), x, y + 1.95, z, a, 0.6, 0.6, 0.05);
    } else if (k === STATION) {
      const c = atlas.cell(words, '#22292c', '#ffffff');
      for (const s of [Math.PI / 2, -Math.PI / 2]) upright(c, x, y, z, a + s, 0.4 * c.shape, 0.4);
    } else if (k === STOP) {
      const c = atlas.cell(words, '#26415c', '#ffffff');
      for (const s of [0, Math.PI]) upright(c, x + Math.sin(a) * 3.4, y + 2.7, z - Math.cos(a) * 3.4, a + s, 0.34 * c.shape, 0.34);
    } else if (!NOT_WORDS.has(words)) {
      const c = atlas.cell(words, null, '#f4f4ee');
      const [fx, fz] = [Math.sin(a), -Math.cos(a)];
      const [rx, rz] = [-fz, fx];
      const [w, l] = [Math.min(1.35, c.shape * 0.5), 1.5]; // stretched, so a driver can read it
      const b = y + 0.04;
      quads.push({ cell: c, n: [0, 1, 0], p: [x - rx * w - fx * l, b, z - rz * w - fz * l, x + rx * w - fx * l, b, z + rz * w - fz * l, x + rx * w + fx * l, b, z + rz * w + fz * l, x - rx * w + fx * l, b, z - rz * w + fz * l] });
    }
  }
  blocks(t, atlas, upright);
  if (!quads.length) return null;

  const [pos, nor, uv, index] = [new Float32Array(quads.length * 12), new Int8Array(quads.length * 12), new Float32Array(quads.length * 8), new Uint32Array(quads.length * 6)];
  quads.forEach((q, i) => {
    pos.set(q.p, i * 12);
    for (let k = 0; k < 4; k++) nor.set(q.n.map((v) => v * 127), i * 12 + k * 3);
    const [v0, v1] = [1 - (q.cell.row + 1) / atlas.rows, 1 - q.cell.row / atlas.rows];
    uv.set([q.cell.u0, v0, q.cell.u1, v0, q.cell.u1, v1, q.cell.u0, v1], i * 8);
    index.set([0, 1, 2, 0, 2, 3].map((v) => v + i * 4), i * 6);
  });
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(pos, 3));
  g.setAttribute('normal', new BufferAttribute(nor, 3, true));
  g.setAttribute('uv', new BufferAttribute(uv, 2));
  g.setIndex(new BufferAttribute(index, 1));
  return new Mesh(g, new MeshLambertMaterial({ map: atlas.draw(), alphaTest: 0.25, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 }));
}

/** Block numbers on the two longest walls of every HDB block. */
function blocks(t: Tile, atlas: Atlas, put: (cell: Cell, x: number, y: number, z: number, turn: number, wide: number, high: number, off?: number) => void): void {
  const [p, size, of, base, high, style, text] = [t.get('house'), t.get('houseRing'), t.get('houseRingOf'), t.get('houseBase'), t.get('houseHigh'), t.get('houseStyle'), t.get('houseText')];
  let at = 0;
  let done = -1;
  for (let i = 0; i < size.length; at += size[i++]!) {
    const b = of[i]!;
    if (b === done || style[b]! > 1 || !text[b * 2]) continue;
    done = b;
    const n = size[i]!;
    const walls: { len: number; x: number; z: number; turn: number }[] = [];
    let area = 0;
    for (let k = 0; k < n; k++) {
      const j = (k + 1) % n;
      const [x0, n0, x1, n1] = [p[(at + k) * 2]! * UNIT, p[(at + k) * 2 + 1]! * UNIT, p[(at + j) * 2]! * UNIT, p[(at + j) * 2 + 1]! * UNIT];
      area += x0 * n1 - x1 * n0;
      const len = Math.hypot(x1 - x0, n1 - n0);
      walls.push({ len, x: (x0 + x1) / 2, z: -(n0 + n1) / 2, turn: Math.atan2(n1 - n0, -(x1 - x0)) });
    }
    walls.sort((a, c) => c.len - a.len);
    const cell = atlas.cell(t.text(text[b * 2]!), null, '#7a3b2e');
    const tall = high[b]! / 10;
    for (const w of walls.slice(0, 2)) {
      const h = Math.min(3.4, w.len / cell.shape * 0.8);
      if (h < 0.8) continue;
      put(cell, w.x, base[b]! * UNIT + tall - h - 2.2, w.z, area > 0 ? w.turn : w.turn + Math.PI, h * cell.shape, h, 0.06);
    }
  }
}
