/** Map positions <-> game positions. Must agree with pipeline/geo.py (shared/geo_points.json tests both). */
export const ORIGIN_E = 30000;
export const ORIGIN_N = 30000;
export const TILE_M = 500;

// SVY21 (EPSG:3414): transverse Mercator on the WGS84 ellipsoid.
const A = 6378137;
const F = 1 / 298.257223563;
const LAT0 = ((1 + 22 / 60) * Math.PI) / 180;
const LON0 = ((103 + 50 / 60) * Math.PI) / 180;
const FALSE_E = 28001.642;
const FALSE_N = 38744.572;

const n = F / (2 - F);
const e = Math.sqrt(F * (2 - F));
const R = (A / (1 + n)) * (1 + n ** 2 / 4 + n ** 4 / 64);
// Krüger series, third order: accurate to well under a millimetre at this distance.
const alpha = [n / 2 - (2 / 3) * n ** 2 + (5 / 16) * n ** 3, (13 / 48) * n ** 2 - (3 / 5) * n ** 3, (61 / 240) * n ** 3];
const beta = [n / 2 - (2 / 3) * n ** 2 + (37 / 96) * n ** 3, (1 / 48) * n ** 2 + (1 / 15) * n ** 3, (17 / 480) * n ** 3];

const conformal = (lat: number): number => {
  const s = Math.sin(lat);
  return Math.sinh(Math.atanh(s) - e * Math.atanh(e * s));
};
const meridian = (lat: number): number => {
  const xi = Math.atan(conformal(lat));
  return R * alpha.reduce((sum, a, i) => sum + a * Math.sin(2 * (i + 1) * xi), xi);
};
const M0 = meridian(LAT0);

export interface XZ {
  x: number;
  z: number;
}

export function toWorld(lonDeg: number, latDeg: number): XZ {
  const lat = (latDeg * Math.PI) / 180;
  const dl = (lonDeg * Math.PI) / 180 - LON0;
  const t = conformal(lat);
  const xi0 = Math.atan2(t, Math.cos(dl));
  const eta0 = Math.asinh(Math.sin(dl) / Math.hypot(t, Math.cos(dl)));
  let xi = xi0;
  let eta = eta0;
  alpha.forEach((a, i) => {
    const k = 2 * (i + 1);
    xi += a * Math.sin(k * xi0) * Math.cosh(k * eta0);
    eta += a * Math.cos(k * xi0) * Math.sinh(k * eta0);
  });
  return { x: FALSE_E + R * eta - ORIGIN_E, z: -(FALSE_N + R * xi - M0 - ORIGIN_N) };
}

export function toLonLat(x: number, z: number): { lon: number; lat: number } {
  const xi1 = (ORIGIN_N - z - FALSE_N + M0) / R;
  const eta1 = (x + ORIGIN_E - FALSE_E) / R;
  let xi = xi1;
  let eta = eta1;
  beta.forEach((b, i) => {
    const k = 2 * (i + 1);
    xi -= b * Math.sin(k * xi1) * Math.cosh(k * eta1);
    eta -= b * Math.cos(k * xi1) * Math.sinh(k * eta1);
  });
  const chi = Math.asin(Math.sin(xi) / Math.cosh(eta));
  const target = Math.tan(chi);
  let lat = chi;
  for (let i = 0; i < 6; i++) {
    const f = conformal(lat) - target;
    lat -= f / ((conformal(lat + 1e-6) - conformal(lat - 1e-6)) / 2e-6);
  }
  const lon = LON0 + Math.atan2(Math.sinh(eta), Math.cos(xi));
  return { lon: (lon * 180) / Math.PI, lat: (lat * 180) / Math.PI };
}

export type TileKey = string;

export function tileOf(x: number, z: number): TileKey {
  return `${Math.floor((x + ORIGIN_E) / TILE_M)}_${Math.floor((ORIGIN_N - z) / TILE_M)}`;
}

/** The tile's north-west corner in world metres (x grows east, z grows south). */
export function tileCorner(key: TileKey): XZ {
  const [tx = 0, ty = 0] = key.split('_').map(Number);
  return { x: tx * TILE_M - ORIGIN_E, z: ORIGIN_N - (ty + 1) * TILE_M };
}
