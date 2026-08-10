/**
 * Deterministic randomness.
 *
 * Everything the composer decides is a pure function of (seed, bar). No mutable
 * RNG state is ever carried between bars, so bar 847 sounds the same whether you
 * arrived there by playing for 45 minutes or by rendering it cold.
 */

export type Rng = () => number;

/** Mulberry32. Fast, small state, good enough distribution for musical choices. */
export function mulberry32(a: number): Rng {
  let s = a >>> 0;
  return function next(): number {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Independent streams within a single bar.
 *
 * The base derivation is the one in the spec: `seed ^ imul(bar + 1, 2654435761)`
 * (that is stream 0). Each musical voice then gets its own stream so that, say,
 * changing how many melody notes we draw cannot shift the drum pattern. Still a
 * pure function of (seed, bar) — just a wider one.
 */
export const Stream = {
  BASE: 0,
  DRUMS: 1,
  GHOST: 2,
  MELODY: 3,
  VOICING: 4,
  KEYS: 5,
  BASS: 6,
  TEXTURE: 7,
  HUMANIZE: 8,
  PHRASE: 9,
  FILL: 10,
  DRIFT: 11,
} as const;
export type StreamId = (typeof Stream)[keyof typeof Stream];

/** The seed for one bar, per the spec. */
export function barSeed(seed: number, bar: number): number {
  return (seed ^ Math.imul(bar + 1, 2654435761)) >>> 0;
}

/** A fresh RNG for one (bar, stream). Never reused, never carried forward. */
export function barRng(seed: number, bar: number, stream: StreamId = Stream.BASE): Rng {
  const base = barSeed(seed, bar);
  if (stream === Stream.BASE) return mulberry32(base);
  return mulberry32((base ^ Math.imul(stream + 1, 0x9e3779b1)) >>> 0);
}

/**
 * A stream for one note inside a bar, for voices that need noise — a plucked
 * string's excitation burst, a struck bar's exciter.
 *
 * Derived from the note's index rather than drawn in sequence, deliberately. A
 * note that the mixer discards because it anticipated the very start of a
 * render must not shift the noise every later note gets, or two renders of the
 * same bar stop matching at the one place a chunked render is most fragile.
 */
export function noteRng(seed: number, bar: number, stream: StreamId, index: number): Rng {
  const base = barSeed(seed, bar) ^ Math.imul(stream + 1, 0x9e3779b1);
  return mulberry32((base ^ Math.imul(index + 1, 0x85ebca6b)) >>> 0);
}

/** A stream tied to the whole track rather than a bar (sections, noise buffers). */
export function trackRng(seed: number, stream: StreamId | number): Rng {
  return mulberry32((Math.imul(seed >>> 0, 0x85ebca6b) ^ Math.imul(stream + 1, 0xc2b2ae35)) >>> 0);
}

/* ------------------------------------------------------------------ helpers */

/** Uniform integer in [lo, hi]. */
export function randInt(rng: Rng, lo: number, hi: number): number {
  return lo + Math.floor(rng() * (hi - lo + 1));
}

/** Uniform float in [lo, hi). */
export function randRange(rng: Rng, lo: number, hi: number): number {
  return lo + rng() * (hi - lo);
}

export function pick<T>(rng: Rng, items: readonly T[]): T {
  return items[Math.min(items.length - 1, Math.floor(rng() * items.length))];
}

/** Weighted pick. Weights need not sum to 1. */
export function pickWeighted<T>(rng: Rng, items: readonly T[], weights: readonly number[]): T {
  let total = 0;
  for (const w of weights) total += w;
  let r = rng() * total;
  for (let i = 0; i < items.length; i++) {
    r -= weights[i];
    if (r <= 0) return items[i];
  }
  return items[items.length - 1];
}

export function chance(rng: Rng, p: number): boolean {
  return rng() < p;
}

/* ------------------------------------------------------------- seed <-> text */

const HEX = /^[0-9a-f]+$/i;

/** FNV-1a, so a typed phrase can be used as a seed. */
export function hashString(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

export function seedToHex(seed: number): string {
  return (seed >>> 0).toString(16).padStart(7, "0");
}

/** Accepts hex ("3f2a91c"), decimal, or any phrase (hashed). */
export function parseSeed(input: string): number {
  const t = input.trim();
  if (t === "") return 0;
  if (HEX.test(t) && t.length <= 8) return parseInt(t, 16) >>> 0;
  if (/^\d+$/.test(t)) return Number(t) >>> 0;
  return hashString(t);
}
