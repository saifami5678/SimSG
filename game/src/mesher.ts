/** Collects triangles and turns them into one mesh, so a whole tile needs only a few draw calls. */
import earcut from 'earcut';
import { BufferAttribute, BufferGeometry } from 'three';

export class Mesher {
  pos = new Float32Array(3072);
  nor = new Int8Array(3072);
  col = new Uint8Array(3072);
  /** Four extra numbers per corner. What they mean depends on the material. */
  extra: Float32Array | null;
  index = new Uint32Array(4096);
  n = 0;
  ni = 0;

  constructor(withExtra = false) {
    this.extra = withExtra ? new Float32Array(4096) : null;
  }

  vertex(x: number, y: number, z: number, nx: number, ny: number, nz: number, colour: number, a = 0, b = 0, c = 0, d = 0): number {
    const i = this.n * 3;
    if (i + 3 > this.pos.length) this.grow();
    this.pos[i] = x;
    this.pos[i + 1] = y;
    this.pos[i + 2] = z;
    this.nor[i] = nx * 127;
    this.nor[i + 1] = ny * 127;
    this.nor[i + 2] = nz * 127;
    this.col[i] = colour >> 16;
    this.col[i + 1] = (colour >> 8) & 255;
    this.col[i + 2] = colour & 255;
    if (this.extra) {
      const e = this.n * 4;
      this.extra[e] = a;
      this.extra[e + 1] = b;
      this.extra[e + 2] = c;
      this.extra[e + 3] = d;
    }
    return this.n++;
  }

  triangle(a: number, b: number, c: number): void {
    if (this.ni + 3 > this.index.length) {
      const old = this.index;
      this.index = new Uint32Array(old.length * 2);
      this.index.set(old);
    }
    this.index[this.ni++] = a;
    this.index[this.ni++] = b;
    this.index[this.ni++] = c;
  }

  /** Four corners in order, with one normal. */
  quad(p: ArrayLike<number>, nx: number, ny: number, nz: number, colour: number): void {
    const a = this.vertex(p[0]!, p[1]!, p[2]!, nx, ny, nz, colour);
    this.vertex(p[3]!, p[4]!, p[5]!, nx, ny, nz, colour);
    this.vertex(p[6]!, p[7]!, p[8]!, nx, ny, nz, colour);
    this.vertex(p[9]!, p[10]!, p[11]!, nx, ny, nz, colour);
    this.triangle(a, a + 1, a + 2);
    this.triangle(a, a + 2, a + 3);
  }

  /** An upright strip between two points. (ox, oz) points to the side it is seen from. */
  wall(x0: number, z0: number, x1: number, z1: number, low0: number, low1: number, high0: number, high1: number, ox: number, oz: number, colour: number): void {
    // seen from outside, the corners must run anticlockwise
    const flip = (x1 - x0) * oz - (z1 - z0) * ox > 0;
    this.quad(flip ? [x0, low0, z0, x1, low1, z1, x1, high1, z1, x0, high0, z0] : [x1, low1, z1, x0, low0, z0, x0, high0, z0, x1, high1, z1], ox, 0, oz, colour);
  }

  /** A box turned by `turn` radians (0 = its length points north). */
  box(x: number, y: number, z: number, halfWide: number, halfLong: number, high: number, turn: number, colour: number, bottom = false): void {
    const [s, c] = [Math.sin(turn), Math.cos(turn)];
    const p = (w: number, l: number): [number, number] => [x + w * c + l * s, z + w * s - l * c];
    const [a, b, d, e] = [p(-halfWide, -halfLong), p(halfWide, -halfLong), p(halfWide, halfLong), p(-halfWide, halfLong)];
    const t = y + high;
    this.quad([a[0], t, a[1], b[0], t, b[1], d[0], t, d[1], e[0], t, e[1]], 0, 1, 0, colour);
    if (bottom) this.quad([e[0], y, e[1], d[0], y, d[1], b[0], y, b[1], a[0], y, a[1]], 0, -1, 0, colour);
    this.wall(a[0], a[1], b[0], b[1], y, y, t, t, -s, c, colour);
    this.wall(b[0], b[1], d[0], d[1], y, y, t, t, c, s, colour);
    this.wall(d[0], d[1], e[0], e[1], y, y, t, t, s, -c, colour);
    this.wall(e[0], e[1], a[0], a[1], y, y, t, t, -c, -s, colour);
  }

  geometry(): BufferGeometry | null {
    if (!this.ni) return null;
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(this.pos.slice(0, this.n * 3), 3));
    g.setAttribute('normal', new BufferAttribute(this.nor.slice(0, this.n * 3), 3, true));
    g.setAttribute('color', new BufferAttribute(this.col.slice(0, this.n * 3), 3, true));
    if (this.extra) g.setAttribute('extra', new BufferAttribute(this.extra.slice(0, this.n * 4), 4));
    g.setIndex(new BufferAttribute(this.n > 65535 ? this.index.slice(0, this.ni) : new Uint16Array(this.index.subarray(0, this.ni)), 1));
    return g;
  }

  private grow(): void {
    const twice = <T extends Float32Array | Int8Array | Uint8Array>(a: T): T => {
      const b = new (a.constructor as new (n: number) => T)(a.length * 2);
      b.set(a);
      return b;
    };
    this.pos = twice(this.pos);
    this.nor = twice(this.nor);
    this.col = twice(this.col);
    if (this.extra) this.extra = twice(this.extra);
  }
}

/** Triangles that fill an outline with holes. `flat` is x, y, x, y, ... and `holes` are the first corners of each hole. */
export const fill = (flat: number[], holes: number[]): number[] => earcut(flat, holes.length ? holes : undefined);

/** Twice the signed area. Positive = anticlockwise when x points right and y points up. */
export function turnOf(p: ArrayLike<number>, from: number, n: number, stride: number): number {
  let sum = 0;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const [a, b] = [from + j * stride, from + i * stride];
    sum += p[a]! * p[b + 1]! - p[b]! * p[a + 1]!;
  }
  return sum;
}
