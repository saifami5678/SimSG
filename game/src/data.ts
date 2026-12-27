import raw from '../data/preview.json';
import mapUrl from '../data/map.bin?inline';
import { MapFile } from './network';
import { fromBase64, unzip } from './tilefile';

export interface Stop {
  code: string;
  name: string;
  road: string;
  x: number;
  z: number;
  /** How many bus services stop here. */
  services: number;
}

export const stops: Stop[] = (raw.stops as [string, string, string, number, number, number][]).map(
  ([code, name, road, x, z, services]) => ({ code, name, road, x, z, services }),
);
/** Service number -> one list of stop positions (indexes into `stops`) per direction. */
export const services = raw.services as unknown as Record<string, number[][]>;
export const credits = raw.credits as unknown as [string, string, string, string][];
export const pilot = new Set<string>(raw.pilot);
export const tiles: string[] = raw.tiles;
export const mapFile = new MapFile(await unzip(fromBase64(mapUrl.slice(mapUrl.indexOf(',') + 1))));

export const servicesAt = new Map<number, string[]>();
for (const [service, directions] of Object.entries(services)) {
  for (const i of new Set(directions.flat())) {
    const list = servicesAt.get(i);
    if (list) list.push(service);
    else servicesAt.set(i, [service]);
  }
}
const byNumber = new Intl.Collator('en', { numeric: true });
for (const list of servicesAt.values()) list.sort(byNumber.compare);
