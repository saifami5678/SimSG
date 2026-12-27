/** Sit at the front of a train or bus and look out while the camera follows the line. */
import { Vector3 } from 'three';

export class Ride {
  private readonly at: Float32Array;
  /** Metres from the start. */
  metres = 0;
  playing = true;
  /** Side to side and up and down look, in radians. */
  turn = 0;
  nod = -0.05;
  readonly length: number;

  /** `line` is x, y, z, x, y, z ... and `eye` how high the seat is above it. */
  constructor(readonly name: string, private readonly line: Float32Array, private readonly eye: number, public speed: number) {
    const n = line.length / 3;
    this.at = new Float32Array(n);
    for (let i = 1; i < n; i++) this.at[i] = this.at[i - 1]! + Math.hypot(line[i * 3]! - line[i * 3 - 3]!, line[i * 3 + 2]! - line[i * 3 - 1]!);
    this.length = this.at[n - 1]!;
  }

  place(d: number, out: Vector3): Vector3 {
    const t = Math.max(0, Math.min(this.length, d));
    let [a, b] = [0, this.at.length - 1];
    while (b - a > 1) {
      const m = (a + b) >> 1;
      if (this.at[m]! <= t) a = m;
      else b = m;
    }
    const k = (t - this.at[a]!) / Math.max(1e-6, this.at[b]! - this.at[a]!);
    const v = (i: number) => this.line[a * 3 + i]! + (this.line[b * 3 + i]! - this.line[a * 3 + i]!) * k;
    return out.set(v(0), v(1), v(2));
  }

  /** Move on by `seconds` and put the camera in the seat. Returns false at the end of the line. */
  step(seconds: number, eye: Vector3, look: Vector3): boolean {
    if (this.playing) this.metres = Math.min(this.length, this.metres + this.speed * seconds);
    // looking at a point a little ahead smooths the corners of the line
    const [a, b] = [new Vector3(), new Vector3()];
    this.place(this.metres - 4, a);
    this.place(this.metres + 18, b);
    this.place(this.metres, eye).add(a).add(this.place(this.metres + 4, new Vector3())).divideScalar(3);
    const dir = b.sub(a);
    const heading = Math.atan2(dir.x, -dir.z) + this.turn;
    const tilt = Math.atan2(dir.y, Math.hypot(dir.x, dir.z)) + this.nod;
    eye.y += this.eye;
    look.set(eye.x + Math.sin(heading) * Math.cos(tilt) * 10, eye.y + Math.sin(tilt) * 10, eye.z - Math.cos(heading) * Math.cos(tilt) * 10);
    return this.metres < this.length;
  }

  /** The point on the line nearest to a place on the map, in metres from the start. */
  nearest(x: number, z: number): number {
    let [best, at] = [Infinity, 0];
    for (let i = 0; i < this.at.length; i++) {
      const d = Math.hypot(this.line[i * 3]! - x, this.line[i * 3 + 2]! - z);
      if (d < best) [best, at] = [d, this.at[i]!];
    }
    return at;
  }
}
