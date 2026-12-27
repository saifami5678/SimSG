/** The open ground floor of an HDB block: where its columns and lift cores stand. The picture and the walls one bumps into both come from here. */
export interface Deck { posts: [number, number, number][]; cores: [number, number, number][] }
export const POST = [0.24, 0.42] as const; // half width across and along the wall
export const CORE = [3.1, 1.5] as const; // half length and half depth of a lift core
export type Corners = ArrayLike<number>;

/** `rings` hold x and z of each corner. The first ring is the outside. */
export function deck(rings: Corners[]): Deck {
  const out: Deck = { posts: [], cores: [] };
  const inside = (x: number, z: number): boolean => {
    let odd = false;
    for (const r of rings) for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2)
      if (r[i + 1] > z !== r[j + 1] > z && x < ((r[j] - r[i]) * (z - r[i + 1])) / (r[j + 1] - r[i + 1]) + r[i]) odd = !odd;
    return odd;
  };
  let [long, turn] = [0, 0];
  let [cx, cz, all] = [0, 0, 0];
  for (const [k, r] of rings.entries()) for (let i = 0; i < r.length; i += 2) {
    const j = (i + 2) % r.length;
    const [dx, dz] = [r[j] - r[i], r[j + 1] - r[i + 1]];
    const l = Math.hypot(dx, dz);
    if (k === 0) {
      cx += ((r[i] + r[j]) / 2) * l;
      cz += ((r[i + 1] + r[j + 1]) / 2) * l;
      all += l;
      if (l > long) [long, turn] = [l, Math.atan2(dx, -dz)];
    }
    if (l < 1.6) continue;
    const n = Math.max(1, Math.round(l / 6));
    const [ux, uz] = [dx / l, dz / l];
    for (let s = 0; s < n; s++) {
      const at = ((s + 0.5) / n) * l;
      for (const side of [1, -1]) {
        const [x, z] = [r[i] + ux * at - uz * side * 0.45, r[i + 1] + uz * at + ux * side * 0.45];
        if (inside(x, z)) {
          out.posts.push([x, z, Math.atan2(ux, -uz)]);
          break;
        }
      }
    }
  }
  if (!all) return out;
  cx /= all;
  cz /= all;
  // lift cores along the middle of the block, where they fit
  const [ux, uz] = [Math.sin(turn), -Math.cos(turn)];
  const fits = (x: number, z: number): boolean => [[-1, -1], [1, -1], [1, 1], [-1, 1], [0, 0]].every(([a, b]) => inside(x + ux * a * (CORE[0] + 0.4) - uz * b * (CORE[1] + 0.9), z + uz * a * (CORE[0] + 0.4) + ux * b * (CORE[1] + 0.9)));
  const count = Math.max(1, Math.min(6, Math.round(long / 34)));
  for (let k = 0; k < count; k++) {
    const along = (k - (count - 1) / 2) * 34;
    for (const [a, b] of [[0, 0], [0, 2], [0, -2], [4, 0], [-4, 0], [4, 3], [-4, -3], [0, 5], [0, -5]]) {
      const [x, z] = [cx + ux * (along + a) - uz * b, cz + uz * (along + a) + ux * b];
      if (fits(x, z)) {
        out.cores.push([x, z, turn]);
        break;
      }
    }
  }
  out.posts = out.posts.filter(([x, z]) => out.cores.every((c) => Math.hypot(c[0] - x, c[1] - z) > 3.6));
  return out;
}
