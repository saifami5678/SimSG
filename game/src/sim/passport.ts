// What SimSG and its sister worlds tell each other about a traveller. The rules are written down in docs/TRAVEL.md.
import { DAY } from './core';

/** SimSG writes this before a traveller walks into the next world. */
export const OUT = 'simsg-traveller';
/** The next world writes this before it sends the traveller home. */
export const HOME = 'simsg-return';

export interface Return { seconds: number; spent: number; need: Record<string, number>; note: string }

/** Read what the other world wrote. Another page may write nonsense, so everything is checked. */
export function readReturn(text: string | null, land: string, now: number): Return | null {
  if (!text) return null;
  let d: { version?: unknown; land?: unknown; at?: unknown; spent?: unknown; need?: unknown; note?: unknown };
  try {
    d = JSON.parse(text);
  } catch {
    return null;
  }
  if (!d || typeof d !== 'object' || d.version !== 1 || d.land !== land) return null;
  const at = Number(d.at), spent = Number(d.spent ?? 0);
  // time never runs backwards, and nobody stays longer than the stamp allows
  if (!Number.isFinite(at) || at < now || at > now + 90 * DAY || !Number.isFinite(spent) || spent < 0) return null;
  const need: Record<string, number> = {};
  if (d.need && typeof d.need === 'object')
    for (const [k, v] of Object.entries(d.need)) if (typeof v === 'number' && Number.isFinite(v)) need[k] = Math.max(0, Math.min(100, v));
  return { seconds: at - now, spent: Math.round(spent), need, note: typeof d.note === 'string' ? d.note.slice(0, 200) : '' };
}

/** What everybody pays who leaves from Changi: the airport's fees, and from 1 January 2027 the levy for greener fuel (economy class). CAAS, 2024 and 2026. */
export function departure(leaves: number, land?: string): number {
  const day = Math.floor(leaves / DAY); // day 0 is 26 December 2026
  return (day < 96 ? 6520 : 7020) + (day < 6 || !land ? 0 : land === 'japan' ? 280 : 100);
}
