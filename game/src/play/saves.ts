/** Saves stay on the player's own device. Each one carries a version and a check number; a damaged one falls back to the one before it. */
export const VERSION = 2;
export interface Save { version: number; at: number; label: string; data: unknown; check: number }
const KEY = 'simsg-save-';
export const SLOTS = ['auto', '1', '2', '3', '4', '5'];
const sum = (s: string): number => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
};
/** Changes that older saves need, from version to version. */
const UPGRADE: Record<number, (d: Record<string, unknown>) => Record<string, unknown>> = { 1: (d) => ({ ...d, photos: d.photos ?? [] }) };

export function pack(label: string, data: unknown, at = Date.now()): string {
  const body = JSON.stringify(data);
  return JSON.stringify({ version: VERSION, at, label, check: sum(body), data: body });
}
export function unpack(text: string): Save {
  const s = JSON.parse(text) as { version: number; at: number; label: string; check: number; data: string };
  if (typeof s.data !== 'string' || sum(s.data) !== s.check) throw new Error('This save is damaged.');
  if (s.version > VERSION) throw new Error('This save is from a newer version of the game.');
  let d = JSON.parse(s.data) as Record<string, unknown>;
  for (let v = s.version; v < VERSION; v++) d = UPGRADE[v]?.(d) ?? d;
  return { version: VERSION, at: s.at, label: s.label, check: s.check, data: d };
}
export interface Store { getItem(k: string): string | null; setItem(k: string, v: string): void; removeItem(k: string): void }
export function write(store: Store, slot: string, label: string, data: unknown): boolean {
  try {
    const old = store.getItem(KEY + slot);
    const text = pack(label, data);
    if (old) {
      try {
        store.setItem(`${KEY + slot}-old`, old);
      } catch {
        store.removeItem(`${KEY + slot}-old`);
      }
    }
    store.setItem(KEY + slot, text);
    return true;
  } catch {
    return false;
  }
}
export function read(store: Store, slot: string): { save: Save; repaired: boolean } | null {
  for (const [k, repaired] of [[KEY + slot, false], [`${KEY + slot}-old`, true]] as const) {
    try {
      const text = store.getItem(k);
      if (text) return { save: unpack(text), repaired };
    } catch {
      /* try the one before */
    }
  }
  return null;
}
