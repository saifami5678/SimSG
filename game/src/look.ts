/** Colours and shapes that several files share. The numbers match pipeline/nature.py, buildings.py and tiles3d.py. */

/** What the ground is made of: name and colour. */
export const COVER: [string, number][] = [
  ['Sea', 0x8fb6c4], ['Grass', 0x8a9f68], ['Forest', 0x5a7549], ['Scrub', 0x74904f], ['Sand', 0xdcc99a], ['Paved', 0xb9b8b0], ['Garden and yard', 0xa3ac86], ['Sports field', 0x6fa24d],
  ['Sports court', 0x4f8088], ['Running track', 0xb4604a], ['Golf course', 0x7cab52], ['Wetland', 0x6d8a57], ['Cemetery', 0x97a87b], ['Farm', 0x9aa65f], ['Construction site', 0xb79b78], ['Car park', 0x8d9092],
  ['Runway', 0x84888b], ['Playground', 0xc28a5a], ['Rock', 0xa29c90], ['Housing estate', 0xa9b092], ['Swimming pool', 0x4fb3cf], ['Airfield', 0x93a56e],
];

export interface HouseLook {
  name: string;
  walls: number[];
  roof: number;
  /** Metres per floor, metres between windows, window width share, window height share. */
  window: [number, number, number, number];
  /** 0 to 1: how much of the wall is glass that mirrors the sky. */
  glass: number;
  /** Height of an open ground floor, in metres. */
  open: number;
}
const H = (name: string, walls: number[], roof: number, window: HouseLook['window'], glass = 0, open = 0): HouseLook => ({ name, walls, roof, window, glass, open });
export const HOUSES: HouseLook[] = [
  H('HDB block', [0xe9e4d8, 0xe3d9c4, 0xdfe3e0, 0xeadfce, 0xd9dfe4, 0xe8dcd2], 0xb9b5ab, [2.8, 3.2, 0.6, 0.45], 0, 3.2),
  H('HDB point block', [0xe7e3da, 0xdde3e6, 0xeadccb, 0xe2ddcf, 0xd7dcd2], 0xb3b0a7, [2.8, 2.9, 0.55, 0.5], 0, 3.2),
  H('Private flats', [0xe6e2da, 0xd6d3cb, 0xe9e6e1, 0xcfd3d4, 0xded3c4], 0xa8a79f, [3.2, 2.6, 0.72, 0.62], 0.25),
  H('House', [0xf0eadf, 0xe9ddc9, 0xe4e4df, 0xf3efe6, 0xdcd3c5], 0x9a5641, [3.3, 3.4, 0.45, 0.45]),
  H('Shophouse', [0xe8c9a4, 0xb8d1c6, 0xe6b7a5, 0xd5dbe3, 0xefdfae, 0xc4d7b4, 0xe9e2d3], 0x9c5a45, [3.8, 1.9, 0.55, 0.6]),
  H('Offices', [0x9fb1ba, 0x8ba2ae, 0xb5bfc2, 0xa7a8a3, 0x7d959f], 0x8f9698, [4.6, 1.6, 0.9, 0.78], 0.8),
  H('Shopping mall', [0xd9d6cf, 0xc9cfd1, 0xe0d8cb, 0xbfc7c9], 0xa9aaa5, [5.0, 5.0, 0.65, 0.5], 0.35),
  H('Factory or warehouse', [0xd3d5d2, 0xc5cccd, 0xdcd9d0, 0xbcc6cb], 0xb4b8b8, [6.0, 7.0, 0.6, 0.2]),
  H('School or campus', [0xe9e1cf, 0xe3d5c0, 0xdde2dc, 0xe6cdb8], 0xb2806a, [3.8, 3.0, 0.7, 0.42]),
  H('Place of worship', [0xf0ece2, 0xeadfcb, 0xe7e7e3], 0xb5694a, [5.0, 3.6, 0.35, 0.6]),
  H('Public building', [0xdedad0, 0xd3d6d4, 0xe5ddce], 0xa9aaa4, [4.0, 2.8, 0.65, 0.5], 0.2),
  H('Hotel', [0xe2dbcf, 0xcfc8bb, 0xdadcdc], 0xa5a49c, [4.0, 2.4, 0.7, 0.6], 0.3),
  H('Car park', [0xcfcfc9, 0xc7c9c6], 0x9c9f9e, [3.0, 40, 0.97, 0.45]),
  H('Canopy', [0xc9cdcc], 0xbfc6c6, [40, 40, 0, 0]),
  H('Station', [0xcfd4d3, 0xd9d9d4], 0xa7aead, [5.0, 3.0, 0.8, 0.5], 0.4),
  H('Small building', [0xd7d4ca, 0xcbccc6], 0xa7a69d, [3.2, 3.0, 0.4, 0.35]),
  H('Protected place', [0xbdbdb6], 0xa9a9a2, [40, 40, 0, 0]),
  H('Tank', [0xdcdedb, 0xe6e6e2], 0xcfd2cf, [40, 40, 0, 0]),
];
export const HEIGHT_FROM = ['HDB storeys', 'OpenStreetMap height', 'OpenStreetMap storeys', 'the usual height for this kind of building', 'a plain shape, protected place', 'the usual height of a covered walkway', 'similar buildings, its shape and its land', 'a published list of tall buildings', 'a guess of how far the work on it is'];

export const ASPHALT = 0x55595c;
export const KERB = 0xb9b8b2;
export const CONCRETE = 0xb3b1a9;
export const DECK = 0xc4c2ba;
export const STEEL = 0x8f999c;
export const PATH_COLOUR: Record<number, number> = { 8: 0xc3b9a6, 9: 0xa56b5a, 10: 0xa98f6b, 11: 0xb2a894 };
export const PATH_HALF: Record<number, number> = { 8: 1, 9: 1.3, 10: 1.5, 11: 1.1 };
export const PAINT = [0xf2f2ec, 0xf0c43c, 0xc8432f];
/** Concrete, platform, canopy, glass, steel, pier, wall, light. */
export const BOX_COLOUR = [0xb5b3ab, 0xc9c5ba, 0xd9dcda, 0x9fc0c8, 0x87929a, 0xaeaca4, 0xcfcdc4, 0xffffff];

export const THINGS = ['lamp', 'bollard', 'control box', 'mirror', 'taxi stand', 'signal', 'bench', 'bin', 'vending', 'post box', 'hydrant', 'bicycle rack', 'flagpole', 'water cooler', 'picnic table', 'bus stop', 'name sign',
  'arrow', 'word', 'zebra', 'station sign', 'speed sign', 'no entry'] as const;
export const thing = (name: (typeof THINGS)[number]): number => THINGS.indexOf(name);
export const LINES = ['railing', 'guard rail', 'gantry', 'wall', 'hump', 'speed strip', 'fence', 'hedge', 'yard wall', 'yard rail', 'gate', 'boom', 'estate rail', 'barrier', 'net', 'bar'] as const;
/** Height in metres of the lines that stand in the way of a person. Gates and booms open by themselves. */
export const BARRIER: Partial<Record<number, number>> = { 3: 1.1, 6: 2.3, 7: 1.3, 8: 1.7, 9: 1.6, 12: 1.9, 13: 0.9, 14: 6 };
export const TREES = ['Rain tree', 'Angsana', 'Yellow flame', 'Palm', 'Tembusu', 'Forest tree', 'Shrub', 'Mangrove'];

/** The same "random" number every time for the same input. */
export function dice(n: number): number {
  let h = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
export const shade = (c: number, k: number): number => {
  const f = (v: number) => Math.max(0, Math.min(255, Math.round(v * k)));
  return (f(c >> 16) << 16) | (f((c >> 8) & 255) << 8) | f(c & 255);
};

const blend = (a: number, b: number, k: number): number => [16, 8, 0].reduce((c, q) => c | (Math.round(((a >> q) & 255) * (1 - k) + ((b >> q) & 255) * k) << q), 0);
/** A colour that somebody has mapped, from 16 bits. 0: nobody has. */
export const mapped = (c: number | undefined): number | null => (c ? ((c >> 11) << 19) | (((c >> 5) & 63) << 10) | ((c & 31) << 3) | 0x030303 : null);
/** The colour of a roof. Painted map colours are strong: clay tiles are duller. */
export function roofTint(style: number, own: number | null, luck: number, sloped: boolean): number {
  const clay = style === 3 || style === 4;
  const tile = own === null ? HOUSES[style]!.roof : clay ? blend(own, HOUSES[style]!.roof, 0.45) : own;
  return sloped || own ? shade(tile, own !== null && !clay ? 0.94 + luck * 0.1 : 0.78 + luck * 0.34) : shade(tile, 0.9 + luck * 0.2);
}
