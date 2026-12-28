/** Which cars and buses drive around. The numbers are the Land Transport Authority's count of registered vehicles by make at the end of 2025 (MVP01-6 for cars, MVP01-11 for buses and goods vehicles).
 *  Makes are only words here: every body is this project's own simple shape, without badges, and which shapes a make gets is a rule of thumb. */
import type { CarKind } from './vehicles';

type Mix = Partial<Record<CarKind, number>>;
/** Make, number of cars, bodies. */
export const CAR_MAKES: [string, number, Mix][] = [
  ['Toyota', 138119, { saloon: 3, hatch: 2, suv: 2, mpv: 3 }], ['Honda', 101457, { saloon: 2, hatch: 3, suv: 4, mpv: 2 }], ['Mercedes-Benz', 78345, { saloon: 6, suv: 3, hatch: 1 }], ['BMW', 55631, { saloon: 5, suv: 4, hatch: 1 }],
  ['Mazda', 34558, { saloon: 5, suv: 3, hatch: 2 }], ['Hyundai', 32675, { saloon: 5, suv: 3, ev: 2 }], ['Nissan', 28905, { suv: 5, saloon: 2, mpv: 3 }], ['Kia', 23111, { saloon: 4, suv: 4, mpv: 2 }], ['Audi', 20149, { saloon: 6, suv: 4 }],
  ['BYD', 19739, { ev: 7, mpv: 1, saloon: 2 }], ['Volkswagen', 17632, { hatch: 5, saloon: 2, suv: 2, mpv: 1 }], ['Mitsubishi', 16102, { saloon: 5, suv: 4, hatch: 1 }], ['Subaru', 13573, { suv: 7, saloon: 3 }], ['Porsche', 9823, { suv: 6, saloon: 4 }], ['Volvo', 8937, { suv: 7, saloon: 3 }],
  ['Tesla', 8635, { ev: 1 }], ['Mini', 4803, { hatch: 1 }], ['Suzuki', 4801, { hatch: 8, suv: 2 }], ['Peugeot', 3595, { suv: 6, hatch: 4 }], ['Skoda', 3576, { saloon: 7, suv: 3 }], ['Citroen', 3204, { mpv: 6, suv: 4 }], ['Renault', 3160, { hatch: 3, mpv: 4, suv: 3 }],
  ['Land Rover', 2964, { suv: 1 }], ['Opel', 2964, { suv: 6, hatch: 4 }], ['MG', 2948, { ev: 6, hatch: 4 }], ['Jaguar', 2639, { saloon: 6, suv: 4 }],
];
/** Goods vehicles by make. */
const GOODS: [string, number][] = [['Toyota', 57093], ['Nissan', 29880], ['Mitsubishi', 22848], ['Isuzu', 13930], ['Hino', 9539]];
const HEAVY: [string, number][] = [['Isuzu', 13930], ['Hino', 9539], ['Mitsubishi', 22848]];
/** Big buses by make. Toyota has the most buses of all, 7,303, but those are minibuses. */
const SINGLE: [string, number][] = [['Mercedes-Benz', 1712], ['MAN', 1558], ['Scania', 1187]];
const DOUBLE: [string, number][] = [['Volvo', 1937], ['MAN', 1558], ['Alexander Dennis', 265]];
const ELECTRIC: [string, number][] = [['BYD', 321], ['Yutong', 611], ['Zhongtong', 308], ['Linkker', 20]];
const SMALL_BUS: [string, number][] = [['Toyota', 7303], ['Nissan', 797], ['Mitsubishi', 680], ['Isuzu', 665], ['Golden Dragon', 500]];
/** 813 of 18,788 buses are electric. Nearly all of them are public buses, of which there are about 5,800. */
export const ELECTRIC_BUSES = 813 / 5800;

function draw<T extends [string, number, ...unknown[]]>(list: T[], k: number): T {
  let left = k * list.reduce((s, r) => s + r[1], 0);
  for (const r of list) if ((left -= r[1]) < 0) return r;
  return list[list.length - 1];
}
function body(mix: Mix, k: number): CarKind {
  const all = Object.entries(mix) as [CarKind, number][];
  return draw(all, k)[0];
}
/** A private car as it is likely in Singapore: its make and its shape. `a` and `b` are lucky numbers from 0 to 1. */
export function privateCar(a: number, b: number): { make: string; kind: CarKind } {
  const [make, , mix] = draw(CAR_MAKES, a);
  return { make, kind: body(mix, b) };
}
/** The make of a car whose shape is already known. */
export function makeOf(kind: CarKind, k: number): string {
  if (kind === 'van') return draw(GOODS, k)[0];
  if (kind === 'lorry') return draw(HEAVY, k)[0];
  if (kind === 'minibus') return draw(SMALL_BUS, k)[0];
  if (kind === 'bike' || kind === 'police' || kind === 'ambulance' || kind === 'taxi') return '';
  const with_ = CAR_MAKES.map(([m, n, mix]) => [m, (n * (mix[kind] ?? 0)) / Object.values(mix).reduce((s, v) => s + v, 0)] as [string, number]);
  return draw(with_, k)[0];
}
export const BODY_NAME: Record<CarKind, string> = { saloon: 'saloon', hatch: 'hatchback', suv: 'SUV', mpv: 'family van', ev: 'electric car', taxi: 'taxi', van: 'van', lorry: 'lorry', minibus: 'minibus', bike: 'electric bike', police: 'police car', ambulance: 'ambulance' };
/** For example "Toyota hatchback". */
export const nameOf = (kind: CarKind, k: number): string => `${makeOf(kind, k)} ${BODY_NAME[kind]}`.trim();
/** What kind of bus comes: some are electric. `k` is a lucky number that belongs to the trip. */
export function busOf(double: boolean, k: number): { make: string; electric: boolean } {
  const electric = k < ELECTRIC_BUSES;
  const rest = electric ? k / ELECTRIC_BUSES : (k - ELECTRIC_BUSES) / (1 - ELECTRIC_BUSES);
  return { make: draw(electric ? ELECTRIC : double ? DOUBLE : SINGLE, rest)[0], electric };
}
