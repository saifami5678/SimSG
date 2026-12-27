/** Reads the tile files made by pipeline/tilefile.py. */
import { ORIGIN_E, ORIGIN_N } from './geo';

export const UNIT = 0.02;
type Numbers = Int16Array | Uint16Array | Uint8Array | Int32Array | Uint32Array;
const TYPES = { i2: Int16Array, u2: Uint16Array, u1: Uint8Array, i4: Int32Array, u4: Uint32Array, i1: Int8Array } as const;

/** Undo "stored as the difference from the number `step` places earlier". The array type wraps round by itself. */
export function undelta<T extends Numbers>(a: T, step: number): T {
  for (let i = step; i < a.length; i++) a[i] = a[i]! + a[i - step]!;
  return a;
}

export class Tile {
  readonly names: string[];
  /** Everything else in the header. */
  readonly meta: Record<string, unknown>;
  /** World position of the south-west corner. */
  readonly x: number;
  readonly z: number;
  private readonly arrays = new Map<string, Numbers>();

  constructor(readonly key: string, bytes: Uint8Array) {
    const [e, n] = key.split('_').map(Number) as [number, number];
    this.x = e * 500 - ORIGIN_E;
    this.z = ORIGIN_N - n * 500;
    const size = new DataView(bytes.buffer, bytes.byteOffset).getUint32(0, true);
    const head = JSON.parse(new TextDecoder().decode(bytes.subarray(4, 4 + size))) as { names: string[]; arrays: [string, keyof typeof TYPES, number, number, number][] };
    this.names = head.names ?? [];
    this.meta = head;
    for (const [name, kind, start, count, step] of head.arrays) {
      const Type = TYPES[kind];
      const at = bytes.byteOffset + 4 + size + start;
      const a = new Type(bytes.buffer.slice(at, at + count * Type.BYTES_PER_ELEMENT) as ArrayBuffer) as Numbers;
      this.arrays.set(name, step ? undelta(a, step) : a);
    }
  }

  /** An array, or an empty one when this tile has nothing of the kind. */
  get(name: string): Numbers {
    return this.arrays.get(name) ?? EMPTY;
  }

  text(number: number): string {
    return number ? (this.names[number - 1] ?? '') : '';
  }
}
const EMPTY = new Int16Array(0);

export async function unzip(bytes: Uint8Array): Promise<Uint8Array> {
  const out = new Response(new Blob([bytes as BlobPart]).stream().pipeThrough(new DecompressionStream('gzip')));
  return new Uint8Array(await out.arrayBuffer());
}

export function fromBase64(text: string): Uint8Array {
  const raw = atob(text);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

/** Packs are small scripts, because a page opened with a double click may load scripts but not data files. */
export class Packs {
  private readonly waiting = new Map<string, { promise: Promise<Record<string, string> | null>; done: (tiles: Record<string, string> | null) => void }>();
  missing = 0;
  loaded = 0;

  /** `call` is the function that the pack files hand their tiles to. */
  constructor(private readonly folder: string, call = 'sgPack') {
    (globalThis as unknown as Record<string, (name: string, tiles: Record<string, string>) => void>)[call] = (name, tiles) => {
      this.loaded++;
      this.waiting.get(name)?.done(tiles);
    };
  }

  async tile(key: string): Promise<Tile | null> {
    const [x, y] = key.split('_').map(Number) as [number, number];
    const tiles = await this.pack(`${Math.floor(x / 10)}_${Math.floor(y / 10)}`);
    const text = tiles?.[key];
    return text ? new Tile(key, await unzip(fromBase64(text))) : null;
  }

  private pack(name: string): Promise<Record<string, string> | null> {
    const known = this.waiting.get(name);
    if (known) return known.promise;
    let done!: (tiles: Record<string, string> | null) => void;
    const promise = new Promise<Record<string, string> | null>((ok) => (done = ok));
    this.waiting.set(name, { promise, done });
    const s = document.createElement('script');
    s.src = `${this.folder}/${name}.js`;
    s.onerror = () => {
      this.missing++;
      done(null);
    };
    s.onload = () => s.remove();
    document.head.append(s);
    return promise;
  }
}
