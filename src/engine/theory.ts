/**
 * Chord qualities, voicing, key maths and chord labelling.
 *
 * Chords are stored in the mood banks as a semitone offset from the key root
 * plus a quality, so a whole bank transposes to any key for free.
 */

import { chance, pick, randInt, randRange, type Rng } from "./rng";

/* ------------------------------------------------------------------- notes */

const SHARP_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"] as const;
const FLAT_NAMES = ["C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"] as const;

/** The keys offered in the UI. */
export const KEYS = ["C", "Db", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"] as const;
export type Key = (typeof KEYS)[number];

const PC_BY_NAME: Record<string, number> = {
  C: 0, "B#": 0, "C#": 1, Db: 1, D: 2, "D#": 3, Eb: 3, E: 4, Fb: 4,
  F: 5, "E#": 5, "F#": 6, Gb: 6, G: 7, "G#": 8, Ab: 8, A: 9, "A#": 10, Bb: 10, B: 11, Cb: 11,
};

/** Keys that read better with flats. Purely cosmetic: affects labels only. */
const FLAT_KEYS = new Set(["F", "Bb", "Eb", "Ab", "Db", "Gb", "Cb"]);

export function keyRootPc(key: string): number {
  const pc = PC_BY_NAME[key.trim()];
  return pc === undefined ? 0 : pc;
}

export function usesFlats(key: string): boolean {
  return FLAT_KEYS.has(key.trim());
}

export function pcName(pc: number, flats: boolean): string {
  const i = ((pc % 12) + 12) % 12;
  return flats ? FLAT_NAMES[i] : SHARP_NAMES[i];
}

/** MIDI number → "A#3". Middle C (60) is C4. */
export function midiToName(midi: number, flats = false): string {
  return `${pcName(midi % 12, flats)}${Math.floor(midi / 12) - 1}`;
}

const NAME_RE = /^([A-Ga-g][#b]?)(-?\d+)$/;

export function nameToMidi(name: string): number {
  const m = NAME_RE.exec(name.trim());
  if (!m) throw new Error(`bad note name: ${name}`);
  const pc = PC_BY_NAME[m[1][0].toUpperCase() + m[1].slice(1)];
  return pc + (Number(m[2]) + 1) * 12;
}

export function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

/* --------------------------------------------------------------- qualities */

export type Quality =
  | "maj7" | "maj9" | "maj69" | "maj7s11" | "add9"
  | "min7" | "min9" | "min11" | "min6" | "minMaj7"
  | "dom7" | "dom9" | "dom7s11" | "dom7b9" | "dom13"
  | "halfdim" | "dim7"
  | "sus2" | "sus4" | "sus9"
  | "quartal";

/** Intervals in semitones above the chord root, root first. */
export const QUALITY_TONES: Record<Quality, readonly number[]> = {
  maj7: [0, 4, 7, 11],
  maj9: [0, 4, 7, 11, 14],
  maj69: [0, 4, 7, 9, 14],
  maj7s11: [0, 4, 7, 11, 18],
  add9: [0, 4, 7, 14],
  min7: [0, 3, 7, 10],
  min9: [0, 3, 7, 10, 14],
  min11: [0, 3, 7, 10, 17],
  min6: [0, 3, 7, 9],
  minMaj7: [0, 3, 7, 11],
  dom7: [0, 4, 7, 10],
  dom9: [0, 4, 7, 10, 14],
  dom7s11: [0, 4, 7, 10, 18],
  dom7b9: [0, 4, 7, 10, 13],
  dom13: [0, 4, 7, 10, 21],
  halfdim: [0, 3, 6, 10],
  dim7: [0, 3, 6, 9],
  sus2: [0, 2, 7, 14],
  sus4: [0, 5, 7, 10],
  sus9: [0, 5, 7, 10, 14],
  quartal: [0, 5, 10, 15],
};

const QUALITY_SUFFIX: Record<Quality, string> = {
  maj7: "maj7", maj9: "maj9", maj69: "6/9", maj7s11: "maj7#11", add9: "add9",
  min7: "m7", min9: "m9", min11: "m11", min6: "m6", minMaj7: "mMaj7",
  dom7: "7", dom9: "9", dom7s11: "7#11", dom7b9: "7b9", dom13: "13",
  halfdim: "m7b5", dim7: "dim7",
  sus2: "sus2", sus4: "7sus4", sus9: "9sus4", quartal: "quartal",
};

/**
 * The scale a melody should draw from over each quality. Chosen so the melody
 * never fights the chord: dorian over minor, lydian over major sevenths, and so
 * on. Intervals are relative to the *chord* root.
 */
const QUALITY_SCALE: Record<Quality, readonly number[]> = {
  maj7: [0, 2, 4, 7, 9, 11],
  maj9: [0, 2, 4, 7, 9, 11],
  maj69: [0, 2, 4, 7, 9, 11],
  maj7s11: [0, 2, 4, 6, 7, 9, 11],
  add9: [0, 2, 4, 7, 9, 11],
  min7: [0, 2, 3, 5, 7, 9, 10],
  min9: [0, 2, 3, 5, 7, 9, 10],
  min11: [0, 2, 3, 5, 7, 9, 10],
  min6: [0, 2, 3, 5, 7, 9, 11],
  minMaj7: [0, 2, 3, 5, 7, 9, 11],
  dom7: [0, 2, 4, 5, 7, 9, 10],
  dom9: [0, 2, 4, 5, 7, 9, 10],
  dom7s11: [0, 2, 4, 6, 7, 9, 10],
  dom7b9: [0, 1, 4, 6, 7, 9, 10],
  dom13: [0, 2, 4, 5, 7, 9, 10],
  halfdim: [0, 2, 3, 5, 6, 8, 10],
  dim7: [0, 2, 3, 5, 6, 8, 9, 11],
  sus2: [0, 2, 4, 7, 9, 11],
  sus4: [0, 2, 5, 7, 9, 10],
  sus9: [0, 2, 5, 7, 9, 10],
  quartal: [0, 2, 5, 7, 10],
};

/** A chord as written in a mood bank: semitones above the key root + a quality. */
export interface ChordSymbol {
  readonly deg: number;
  readonly q: Quality;
  /**
   * Optional bass override, in semitones above the key root. Used for pedal
   * points and slash chords, where the bass holds still while the harmony above
   * it moves.
   */
  readonly bass?: number;
}

/** Human-readable chord name in the given key, e.g. "Fmaj7#11" or "Cmaj9/A". */
export function chordLabel(chord: ChordSymbol, key: string): string {
  const flats = usesFlats(key);
  const pc = (keyRootPc(key) + chord.deg) % 12;
  const name = pcName(pc, flats) + QUALITY_SUFFIX[chord.q];
  if (chord.bass === undefined || chord.bass === chord.deg) return name;
  return `${name}/${pcName((keyRootPc(key) + chord.bass) % 12, flats)}`;
}

/** Absolute pitch class of a chord's root in a given key. */
export function chordRootPc(chord: ChordSymbol, key: string): number {
  return (((keyRootPc(key) + chord.deg) % 12) + 12) % 12;
}

/** The key's major scale, as pitch classes. Every chord bank lives inside it. */
export function keyScalePcs(key: string): number[] {
  const root = keyRootPc(key);
  return [0, 2, 4, 5, 7, 9, 11].map((i) => (root + i) % 12);
}

/**
 * The key's pentatonic scale: the major scale with its two half steps taken
 * out. Five notes with no semitone between any of them, which is why a melody
 * made from it can be played over every chord in the key and sound deliberate.
 * It is the scale most lofi melodies and nearly every tongue drum are in.
 */
export function keyPentatonicPcs(key: string): number[] {
  const root = keyRootPc(key);
  return [0, 2, 4, 7, 9].map((i) => (root + i) % 12);
}

/** Pitch classes contained in the chord. */
export function chordPcs(chord: ChordSymbol, key: string): number[] {
  const root = chordRootPc(chord, key);
  return QUALITY_TONES[chord.q].map((i) => (root + i) % 12);
}

/** Notes a melody may use over this chord, as pitch classes. */
export function melodyPcs(chord: ChordSymbol, key: string): number[] {
  const root = chordRootPc(chord, key);
  return QUALITY_SCALE[chord.q].map((i) => (root + i) % 12);
}

/** Whether a pitch class is a chord tone (used to weight strong beats). */
export function isChordTone(pc: number, chord: ChordSymbol, key: string): boolean {
  return chordPcs(chord, key).includes(((pc % 12) + 12) % 12);
}

/* ----------------------------------------------------------------- voicing */

export interface VoicingOptions {
  /** Roughly where the voicing sits. Default C4. */
  center?: number;
  /** How many notes. Default 4. */
  voices?: number;
  /** Previous voicing to lead from. */
  previous?: readonly number[];
}

const LOW = 48; // C3. Below this the spread voicing turns to mud.
const HIGH = 84; // C6

/**
 * A spread voicing with the root omitted. The bass covers the root, so
 * doubling it in the keys only thickens the low mids.
 *
 * The shape is built as an ascending stack of the chord's colour tones, then
 * "dropped": the second voice from the top moves down an octave, which is the
 * standard way of opening a close chord out. That is what makes it sound like
 * two hands rather than a block. The finished shape is then transposed as a
 * whole to sit closest to the previous voicing, so the chord changes without
 * the ear following any one line jumping.
 */
export function spreadVoicing(
  chord: ChordSymbol,
  key: string,
  rng: Rng,
  opts: VoicingOptions = {},
): number[] {
  const center = opts.center ?? 60;
  const wanted = opts.voices ?? 4;
  const root = chordRootPc(chord, key);
  const tones = QUALITY_TONES[chord.q];

  // Drop the root; keep the colour tones. If there are more available than we
  // want, prefer the ones that define the quality (3rd/7th) plus an extension.
  const upper = tones.slice(1);
  let chosen: number[];
  if (upper.length <= wanted) {
    chosen = [...upper];
  } else {
    const essential: number[] = upper.filter((i) => i === 3 || i === 4 || i === 10 || i === 11 || i === 6);
    const optional: number[] = upper.filter((i) => !essential.includes(i));
    chosen = [...essential];
    while (chosen.length < wanted && optional.length > 0) {
      const idx = Math.floor(rng() * optional.length);
      chosen.push(optional.splice(idx, 1)[0]);
    }
    chosen = chosen.slice(0, wanted);
  }
  chosen.sort((a, b) => a - b);

  // Ascending stack, opened out so no two voices are closer than a minor third.
  const notes: number[] = [chosen[0]];
  for (let i = 1; i < chosen.length; i++) {
    let next = chosen[i];
    while (next - notes[notes.length - 1] < 3) next += 12;
    notes.push(next);
  }

  // Drop-2: take the second voice from the top down an octave. Only when it
  // leaves the shape legible; otherwise the chord loses its middle.
  if (notes.length >= 3 && chance(rng, 0.72)) {
    const dropped = notes[notes.length - 2] - 12;
    if (dropped < notes[0] - 2) {
      notes.splice(notes.length - 2, 1);
      notes.unshift(dropped);
    }
  }

  // Position the whole shape: nearest to the previous voicing if there is one,
  // otherwise around the requested centre.
  const anchor = opts.previous && opts.previous.length > 0
    ? opts.previous.reduce((a, b) => a + b, 0) / opts.previous.length
    : center;
  const mean = notes.reduce((a, b) => a + b, 0) / notes.length;
  const shift = Math.round((anchor - mean) / 12) * 12 + root;
  for (let i = 0; i < notes.length; i++) notes[i] += shift;
  while (notes.reduce((a, b) => a + b, 0) / notes.length > anchor + 6) {
    for (let i = 0; i < notes.length; i++) notes[i] -= 12;
  }
  while (notes.reduce((a, b) => a + b, 0) / notes.length < anchor - 6) {
    for (let i = 0; i < notes.length; i++) notes[i] += 12;
  }

  // Keep it playable.
  while (notes[notes.length - 1] > HIGH) for (let i = 0; i < notes.length; i++) notes[i] -= 12;
  while (notes[0] < LOW) for (let i = 0; i < notes.length; i++) notes[i] += 12;

  return notes;
}

function nearestMidi(pc: number, anchor: number): number {
  const base = Math.round(anchor / 12) * 12 + (((pc % 12) + 12) % 12);
  let best = base;
  let bestDist = Math.abs(base - anchor);
  for (const cand of [base - 12, base + 12]) {
    const d = Math.abs(cand - anchor);
    if (d < bestDist) {
      best = cand;
      bestDist = d;
    }
  }
  return best;
}

/** Bass note for a chord: the root (or the pedal override), placed low. */
export function bassMidi(chord: ChordSymbol, key: string, low = 36, high = 48): number {
  const deg = chord.bass ?? chord.deg;
  const pc = (((keyRootPc(key) + deg) % 12) + 12) % 12;
  let n = low + (((pc - low) % 12) + 12) % 12;
  if (n > high) n -= 12;
  if (n < low) n += 12;
  return n;
}

/**
 * Pick a melody note near a target register, weighted towards chord tones on
 * strong beats and away from them elsewhere so the line has some tension, and
 * away from anything a semitone above what the other parts are holding.
 */
export function melodyNote(
  chord: ChordSymbol,
  key: string,
  rng: Rng,
  target: number,
  strong: boolean,
  under: readonly number[] = [],
): number {
  const pcs = melodyPcs(chord, key);
  const candidates: number[] = [];
  const weights: number[] = [];
  for (const pc of pcs) {
    for (const oct of [-1, 0, 1]) {
      const midi = nearestMidi(pc, target) + oct * 12;
      if (midi < 55 || midi > 88) continue;
      const distance = Math.abs(midi - target);
      const tone = isChordTone(pc, chord, key);
      let w = Math.exp(-distance / 5);
      w *= strong ? (tone ? 3 : 0.5) : tone ? 1 : 1.4;
      /**
       * Not a semitone away from anything already sounding.
       *
       * `under` is what the keys and the bass are holding in this bar. A
       * melody note a minor second or a minor ninth above one of those is the
       * interval that reads as a wrong note: the root sung over a major
       * seventh chord, the fourth over a dominant. The scale allows both and
       * the ear does not, so they are made unlikely rather than forbidden; a
       * line that can never brush a neighbour is a line with no tension in it.
       * The same interval the other way up is a major seventh, which is mild
       * by comparison and only discouraged.
       */
      for (const held of under) {
        const gap = (((midi - held) % 12) + 12) % 12;
        if (gap === 1) w *= 0.04;
        else if (gap === 11 && held > midi) w *= 0.3;
      }
      candidates.push(midi);
      weights.push(w);
    }
  }
  if (candidates.length === 0) return target;
  let total = 0;
  for (const w of weights) total += w;
  let r = rng() * total;
  for (let i = 0; i < candidates.length; i++) {
    r -= weights[i];
    if (r <= 0) return candidates[i];
  }
  return candidates[candidates.length - 1];
}

/* --------------------------------------------------------------- utilities */

export { pick, randInt, randRange };
