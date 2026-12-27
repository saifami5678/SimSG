import shortForms from '../../shared/short_forms.json';

/** Search that understands Singapore's short forms ("Jln Bt Merah") and small typing mistakes. */
const LONG: Record<string, string> = shortForms;

export function normalise(text: string): string {
  return text
    .toLowerCase()
    .replace(/[’`]/g, "'")
    .replace(/^st\.?\s/, 'saint ')
    .split(/[^a-z0-9']+/)
    .filter(Boolean)
    .map((w) => LONG[w] ?? w)
    .join(' ');
}

/** True when `a` can become `b` with at most one typing mistake (two for long words). */
export function nearly(a: string, b: string): boolean {
  if (a === b) return true;
  const limit = a.length >= 8 ? 2 : a.length >= 4 ? 1 : 0;
  if (!limit || Math.abs(a.length - b.length) > limit) return false;
  let prev2: number[] = [];
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      const same = a[i - 1] === b[j - 1];
      let d = Math.min(prev[j]! + 1, row[j - 1]! + 1, prev[j - 1]! + (same ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d = Math.min(d, prev2[j - 2]! + 1);
      row.push(d);
    }
    prev2 = prev;
    prev = row;
  }
  return prev[b.length]! <= limit;
}

export interface Entry<T> {
  /** Text shown to the player. */
  label: string;
  /** Other text that should also match, such as a stop code. */
  also?: string;
  /** Bigger comes first when the match is equally good. */
  weight?: number;
  item: T;
}

export class SearchIndex<T> {
  private readonly rows: { entry: Entry<T>; name: string; words: string[] }[];

  constructor(entries: Entry<T>[]) {
    this.rows = entries.map((entry) => {
      const name = normalise(entry.label);
      return { entry, name, words: [...name.split(' '), ...normalise(entry.also ?? '').split(' ')].filter(Boolean) };
    });
  }

  find(query: string, limit = 8): Entry<T>[] {
    const q = normalise(query);
    if (!q) return [];
    const exact = this.scan(q, false);
    // Only look for typing mistakes when nothing matches as typed.
    const hits = exact.length ? exact : this.scan(q, true);
    hits.sort((a, b) => b.score - a.score || (b.entry.weight ?? 0) - (a.entry.weight ?? 0) || a.entry.label.localeCompare(b.entry.label));
    return hits.slice(0, limit).map((h) => h.entry);
  }

  private scan(q: string, forgiving: boolean): { entry: Entry<T>; score: number }[] {
    const parts = q.split(' ');
    const hits: { entry: Entry<T>; score: number }[] = [];
    for (const { entry, name, words } of this.rows) {
      let score = name === q ? 100 : name.startsWith(q) ? 60 : 0;
      let all = true;
      for (const p of parts) {
        if (words.includes(p)) score += 12;
        else if (words.some((w) => w.startsWith(p))) score += 8;
        else if (forgiving && words.some((w) => nearly(p, w))) score += 3;
        else {
          all = false;
          break;
        }
      }
      if (all) hits.push({ entry, score: score - Math.max(0, words.length - parts.length) * 0.5 });
    }
    return hits;
  }
}
