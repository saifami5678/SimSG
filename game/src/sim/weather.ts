/** Weather that follows the season: sun, cloud, sudden downpours, thunderstorms and haze. The forecast is the same function, so it is right. */
import { clamp, DAY, dateOf, luck, pick } from './core';

export interface Sky { rain: number; cloud: number; haze: number; thunder: boolean; wet: number; temp: number; name: string }
/** Chance of an afternoon storm in each month; December and January are the wet monsoon. */
const WET = [0.55, 0.32, 0.45, 0.52, 0.48, 0.42, 0.45, 0.45, 0.45, 0.52, 0.65, 0.66];
interface Spell { from: number; to: number; heavy: number; thunder: boolean }
const memory = new Map<number, Spell[]>();

export function spells(day: number): Spell[] {
  let s = memory.get(day);
  if (!s) {
    s = [];
    const chance = WET[dateOf(day * DAY).getUTCMonth()];
    if (luck(day, 1) < chance) s.push({ from: 13 + luck(day, 2) * 4, to: 0, heavy: 0.45 + luck(day, 3) * 0.55, thunder: luck(day, 4) < 0.6 });
    if (luck(day, 5) < chance * 0.45) s.push({ from: 4.5 + luck(day, 6) * 4, to: 0, heavy: 0.3 + luck(day, 7) * 0.5, thunder: luck(day, 8) < 0.2 });
    if (luck(day, 9) < chance * 0.3) s.push({ from: 19 + luck(day, 10) * 4, to: 0, heavy: 0.25 + luck(day, 11) * 0.45, thunder: luck(day, 12) < 0.3 });
    s.forEach((p, i) => (p.to = p.from + 0.5 + luck(day, 20 + i) * 1.6));
    memory.set(day, s);
  }
  return s;
}
export function weather(t: number): Sky {
  const day = Math.floor(t / DAY);
  const h = (t - day * DAY) / 3600;
  let [rain, wet, cloud, thunder] = [0, 0, 0.2 + luck(day, 30) * 0.35 + 0.12 * Math.sin(h * 0.9 + day), false];
  for (const d of [day - 1, day]) for (const s of spells(d)) {
    const u = h + (day - d) * 24;
    const now = clamp(Math.min((u - s.from) / 0.12, (s.to - u) / 0.3), 0, 1) * s.heavy;
    if (now > rain) [rain, thunder] = [now, s.thunder && now > 0.3];
    if (u > s.from) wet = Math.max(wet, u < s.to ? clamp((u - s.from) / 0.15, 0, 1) : clamp(1 - (u - s.to) / (h > 8 && h < 18 ? 1 : 2.2), 0, 1));
    cloud = Math.max(cloud, clamp(Math.min((u - s.from + 0.7) / 0.7, (s.to + 1 - u) / 0.8), 0, 1) * (0.65 + s.heavy * 0.35));
  }
  const month = dateOf(t).getUTCMonth();
  const haze = month >= 7 && month <= 9 && luck(Math.floor(day / 3), 31) < 0.3 ? 0.6 : luck(day, 32) * 0.12;
  const temp = 26.3 + 4.6 * Math.sin(((clamp(h, 6, 22) - 9) / 12) * Math.PI) * (1 - cloud * 0.5) - rain * 3 + luck(day, 33) * 1.2;
  return { rain, cloud: clamp(cloud, 0, 1), haze, thunder, wet, temp, name: rain > 0.55 ? (thunder ? 'Thunderstorm' : 'Heavy rain') : rain > 0.05 ? 'Rain' : haze > 0.5 ? 'Haze' : cloud > 0.62 ? 'Cloudy' : cloud > 0.38 ? 'Partly cloudy' : 'Fair' };
}
export const smallTalk = (t: number): string => {
  const w = weather(t);
  return w.rain > 0.05 ? pick(['Wah, the rain so heavy.', 'Good thing got shelter.', 'My laundry all wet already.'], luck(t)) : w.temp > 30 ? pick(['So hot today, right?', 'Today the sun very strong.', 'I need an iced drink.'], luck(t)) : pick(['Nice weather today.', 'Not so hot today, shiok.'], luck(t));
};
