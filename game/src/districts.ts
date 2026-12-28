/** What kind of town a place is, every 5 m: it decides what the pavement is made of and which lamps stand there. It follows from the buildings around it, and where there are none, from what covers the land. */
import type { Tile } from './tilefile';
import { UNIT } from './tilefile';

export const TOWN = 0, ESTATE = 1, OFFICES = 2, SHOPS = 3, OLD_TOWN = 4, PARK = 5, FACTORIES = 6, VILLAS = 7, AIRFIELD = 8;
/** By style of building, in the order of HOUSES in look.ts. 255: says nothing about its surroundings. */
const BY_STYLE = [ESTATE, ESTATE, TOWN, VILLAS, OLD_TOWN, OFFICES, SHOPS, FACTORIES, TOWN, TOWN, TOWN, SHOPS, 255, 255, 255, 255, 255, 255];
/** Grass, forest, scrub, sand, golf, wetland, cemetery, farm: numbers of COVER in look.ts. */
const GREEN = new Set([0, 1, 2, 3, 4, 10, 11, 12, 13]);
const N = 101;

export function districts(t: Tile, cover: ArrayLike<number>): Uint8Array {
  const out = new Uint8Array(N * N).fill(255);
  const far = new Uint8Array(N * N).fill(255);
  const [p, size, of, high, style] = [t.get('house'), t.get('houseRing'), t.get('houseRingOf'), t.get('houseHigh'), t.get('houseStyle')];
  for (let r = 0, at = 0, last = -1; r < size.length; at += size[r++]!) {
    const b = of[r]!;
    if (b === last) continue;
    last = b;
    let kind = BY_STYLE[style[b]!] ?? 255;
    if (kind === OFFICES && high[b]! < 250) kind = TOWN; // a low office does not make a business district
    if (kind === 255) continue;
    let [x0, x1, y0, y1] = [1e9, -1e9, 1e9, -1e9];
    for (let k = 0; k < size[r]!; k++) {
      const [x, y] = [p[(at + k) * 2]! * UNIT, p[(at + k) * 2 + 1]! * UNIT];
      [x0, x1, y0, y1] = [Math.min(x0, x), Math.max(x1, x), Math.min(y0, y), Math.max(y1, y)];
    }
    for (let i = Math.max(0, Math.floor(y0 / 5)); i <= Math.min(N - 1, Math.ceil(y1 / 5)); i++) for (let j = Math.max(0, Math.floor(x0 / 5)); j <= Math.min(N - 1, Math.ceil(x1 / 5)); j++) {
      out[i * N + j] = kind;
      far[i * N + j] = 0;
    }
  }
  // every place belongs to the building next to it, up to 60 m away
  for (let round = 0; round < 2; round++) {
    const take = (k: number, q: number): void => {
      if (far[q]! < 12 && far[q]! + 1 < far[k]!) [far[k], out[k]] = [far[q]! + 1, out[q]!];
    };
    for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
      if (j) take(i * N + j, i * N + j - 1);
      if (i) take(i * N + j, (i - 1) * N + j);
    }
    for (let i = N - 1; i >= 0; i--) for (let j = N - 1; j >= 0; j--) {
      if (j < N - 1) take(i * N + j, i * N + j + 1);
      if (i < N - 1) take(i * N + j, (i + 1) * N + j);
    }
  }
  for (let k = 0; k < N * N; k++) if (out[k] === 255 || (GREEN.has(cover[k]!) && far[k]! > 6)) out[k] = GREEN.has(cover[k]!) ? PARK : TOWN;
  return out;
}
