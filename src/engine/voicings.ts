/**
 * Six ways to lay out the same chord.
 *
 * There was one: an ascending spread with the root omitted, drop-2, voice-led
 * from the previous bar. It is a good algorithm and it was the reason every
 * mood shared a harmonic fingerprint — fourteen new synth voices playing the
 * same shapes still sound like one record, because the shape of a chord is
 * heard before the timbre of it.
 *
 * Register is half of this and is easy to underrate. The same six strategies
 * between MIDI 55 and 79 and between 36 and 60 are different music before any
 * instrument is chosen, so a range travels with the strategy rather than being
 * a global constant.
 *
 * Every strategy takes the same inputs and returns MIDI notes, so a pack picks
 * one by name. `spread` is the original, unchanged, so nothing that existed
 * before moves unless a pack asks it to.
 */

import { chance, type Rng } from "./rng";
import { QUALITY_TONES, chordRootPc, spreadVoicing, type ChordSymbol } from "./theory";

export type VoicingStrategy =
  | "close" | "spread" | "open" | "arpeggiated" | "quartal" | "cluster";

export const VOICING_STRATEGIES: VoicingStrategy[] = [
  "close", "spread", "open", "arpeggiated", "quartal", "cluster",
];

/**
 * What each layout is called where a person can see it.
 *
 * Said as a shape rather than as a technique, because the shape is what someone
 * hears: "stacked fourths" is jargon, "nothing resolves" is the sound of it. The
 * glossary carries the second half of each of these.
 */
export const VOICING_LABELS: Record<VoicingStrategy, string> = {
  close: "Close together",
  spread: "Spread out",
  open: "Wide open",
  arpeggiated: "One note at a time",
  quartal: "Stacked fourths",
  cluster: "Clustered",
};

/** Where a pack's chords live, in MIDI. */
export interface RegisterRange {
  readonly low: number;
  readonly high: number;
}

export const DEFAULT_REGISTER: RegisterRange = { low: 48, high: 84 };

/**
 * Named registers, so a spec can carry one in a URL without four numbers.
 *
 * The two ends are the point. `low` is chords under the melody, close to where
 * the bass is working; `high` is chords above it, thin and glassy. VOICES.md §6
 * puts it plainly: 55–79 and 36–60 are different music before timbre enters.
 */
export type RegisterId = "low" | "mid" | "high";

export const REGISTER_IDS: RegisterId[] = ["low", "mid", "high"];

/** Where the chords sit against the rest of the track, in words. */
export const REGISTER_LABELS: Record<RegisterId, string> = {
  low: "Under the melody",
  mid: "In the middle",
  high: "Above the melody",
};

/**
 * Two octaves each, and the three centres pulled apart.
 *
 * The first attempt was 36–60, 48–84, 55–91, which measured only 20 semitones
 * of centre separation between low and high — not enough for Felt Piano's
 * wide-open low chords and City Pop's close mid ones to read as different
 * instruments. The reason was `mid` spanning three octaves: a shape that
 * already fits inside a range is never moved, so the middle register did not
 * constrain anything. Narrower ranges, further apart, give 30 semitones.
 */
const REGISTERS: Record<RegisterId, RegisterRange> = {
  low: { low: 33, high: 57 },
  mid: { low: 50, high: 74 },
  high: { low: 65, high: 89 },
};

export function getRegister(id: RegisterId): RegisterRange {
  return REGISTERS[id];
}

export function isRegisterId(value: unknown): value is RegisterId {
  return typeof value === "string" && (REGISTER_IDS as string[]).includes(value);
}

export function isVoicingStrategy(value: unknown): value is VoicingStrategy {
  return typeof value === "string" && (VOICING_STRATEGIES as string[]).includes(value);
}

export interface VoicingRequest {
  chord: ChordSymbol;
  key: string;
  rng: Rng;
  register: RegisterRange;
  /** Previous bar's voicing, for voice leading. */
  previous?: readonly number[];
  voices?: number;
}

/**
 * Whether a strategy wants its notes struck together or played across the bar.
 *
 * Arpeggiation is not a different set of pitches, it is a different way of
 * putting the same ones into time, so it has to be a property the composer can
 * read rather than something baked into the note list.
 */
export function isSequential(strategy: VoicingStrategy): boolean {
  return strategy === "arpeggiated";
}

/** Fold a note into the register, by octaves, without changing its pitch class. */
function intoRange(midi: number, register: RegisterRange): number {
  let value = midi;
  while (value > register.high) value -= 12;
  while (value < register.low) value += 12;
  return value;
}

/** Place a whole shape inside the register, moving it as one. */
function fit(notes: number[], register: RegisterRange): number[] {
  if (notes.length === 0) return notes;
  const out = [...notes];
  while (Math.max(...out) > register.high) for (let i = 0; i < out.length; i++) out[i] -= 12;
  while (Math.min(...out) < register.low) for (let i = 0; i < out.length; i++) out[i] += 12;
  return out;
}

/**
 * Sit the shape near the previous voicing, in whole octaves.
 *
 * Voice leading matters more than the strategy does for whether a progression
 * hangs together, so every strategy gets it rather than only the original.
 */
function lead(notes: number[], request: VoicingRequest): number[] {
  if (!request.previous || request.previous.length === 0) return fit(notes, request.register);
  const anchor = request.previous.reduce((a, b) => a + b, 0) / request.previous.length;
  const out = [...notes];
  const mean = () => out.reduce((a, b) => a + b, 0) / out.length;
  const shift = Math.round((anchor - mean()) / 12) * 12;
  for (let i = 0; i < out.length; i++) out[i] += shift;
  return fit(out, request.register);
}

/** The chord's tones as pitch classes, root first. */
function tonesOf(chord: ChordSymbol, key: string): number[] {
  const root = chordRootPc(chord, key);
  return QUALITY_TONES[chord.q].map((i) => (root + i) % 12);
}

/* --------------------------------------------------------------- strategies */

/**
 * Close: everything inside one octave, root included.
 *
 * The sound of a hand not moving. Dense in the middle, no air between the
 * voices, and it puts the chord's colour where a vocal would be — which is why
 * it belongs to City Pop and Soul rather than to anything that wants space.
 */
function close(request: VoicingRequest): number[] {
  const pcs = tonesOf(request.chord, request.key);
  const base = Math.round((request.register.low + request.register.high) / 2);
  const bottom = intoRange(Math.round(base / 12) * 12 + pcs[0], request.register);
  const notes = pcs.map((pc) => {
    let note = Math.round(bottom / 12) * 12 + pc;
    while (note < bottom) note += 12;
    while (note >= bottom + 12) note -= 12;
    return note;
  });
  notes.sort((a, b) => a - b);
  return lead(notes, request);
}

/**
 * Open: root and fifth low, the colour tones two octaves above them.
 *
 * The gap in the middle is the instrument. Nothing occupies the low mids, so
 * the chord reads as large and unhurried however few notes are in it — a felt
 * piano with the sustain down, rather than a band.
 */
function open(request: VoicingRequest): number[] {
  const root = chordRootPc(request.chord, request.key);
  const intervals = QUALITY_TONES[request.chord.q];
  const fifth = intervals.includes(7) ? 7 : (intervals[2] ?? 7);

  const low = request.register.low;
  const foundation = [
    intoRange(Math.round(low / 12) * 12 + root, request.register),
  ];
  foundation.push(foundation[0] + fifth);

  // Everything above the fifth, lifted two octaves clear of it.
  const colour = intervals
    .filter((i) => i !== 0 && i !== fifth)
    .map((i) => foundation[0] + 24 + (i % 12));

  const notes = [...foundation, ...colour].sort((a, b) => a - b);
  return fit(notes, { low: request.register.low, high: request.register.high + 12 });
}

/**
 * Quartal: stacked fourths from a chord tone.
 *
 * Fourths do not say major or minor, so the harmony stops committing. Three or
 * four of them is the whole modal-jazz and Afro-lofi sound, and the reason it
 * works over a drone is precisely that it refuses to resolve.
 */
function quartal(request: VoicingRequest): number[] {
  const pcs = tonesOf(request.chord, request.key);
  // Start from the third or the seventh where there is one: starting from the
  // root makes fourths sound like a suspension resolving rather than a colour.
  const startPc = pcs.length > 1 ? pcs[chance(request.rng, 0.6) ? 1 : pcs.length - 1] : pcs[0];
  const base = intoRange(
    Math.round(((request.register.low + request.register.high) / 2) / 12) * 12 + startPc,
    request.register,
  );
  const count = request.voices ?? 4;
  const notes: number[] = [base];
  for (let i = 1; i < count; i++) notes.push(notes[i - 1] + 5);
  return lead(notes, request);
}

/**
 * Cluster: adjacent tones, deliberately dense.
 *
 * Seconds rather than thirds. It is nearly unusable as harmony and exactly
 * right as texture, which is what Haze and Drone want — a chord that behaves
 * like a pad rather than like a statement.
 */
function cluster(request: VoicingRequest): number[] {
  const pcs = tonesOf(request.chord, request.key);
  const centre = Math.round((request.register.low + request.register.high) / 2);
  const base = intoRange(Math.round(centre / 12) * 12 + pcs[0], request.register);

  /**
   * Seconds, not compression.
   *
   * Folding a chord's own tones into one octave is not a cluster — it is close
   * position, which is a different strategy in this file, and the two measured
   * almost identically when this did that: 9.3 semitones of span against 10.0,
   * mean gaps 2.3 against 2.5. A cluster has to contain intervals the chord
   * does not, so each tone brings the note a whole step above it and the pair
   * is packed adjacent. That is what makes it a texture rather than a chord.
   */
  const anchors = [pcs[0], pcs[1] ?? pcs[0], pcs[pcs.length - 1]];
  const wanted = new Set<number>();
  for (const pc of anchors) {
    wanted.add(pc % 12);
    wanted.add((pc + 2) % 12);
  }

  const notes: number[] = [];
  for (const pc of wanted) {
    let note = Math.round(base / 12) * 12 + pc;
    while (note < base) note += 12;
    while (note >= base + 8) note -= 12;
    if (note < base) note += 12;
    notes.push(note);
  }
  notes.sort((a, b) => a - b);
  return lead([...new Set(notes)], request);
}

/**
 * Arpeggiated: the same pitches as a spread, sequenced by the composer.
 *
 * The note list is deliberately ordinary — what makes it an arpeggio is
 * `isSequential`, which the keys part reads to lay these out across the bar
 * instead of striking them together. Building a different pitch set here as
 * well would make the two decisions impossible to change independently.
 */
function arpeggiated(request: VoicingRequest): number[] {
  return spreadVoicing(request.chord, request.key, request.rng, {
    center: Math.round((request.register.low + request.register.high) / 2),
    voices: request.voices,
    previous: request.previous,
  }).map((note) => intoRange(note, request.register));
}

/**
 * Voice a chord by strategy.
 *
 * The register is applied here, for every strategy, rather than trusted to each
 * one. `spreadVoicing` takes a `center` and ignores it — asked for 48, 66 and
 * 73 it returns the same four notes every time, because its own anchor and its
 * hard-coded 48–84 clamp between them decide the octave. That is fine for what
 * it was written for and useless as a register control, and since it is the
 * original algorithm and other callers depend on its placement, the fix belongs
 * here: whatever a strategy returns is folded into the requested range.
 */
export function voiceChord(strategy: VoicingStrategy, request: VoicingRequest): number[] {
  switch (strategy) {
    case "close": return fit(close(request), request.register);
    case "open": return open(request);
    case "quartal": return fit(quartal(request), request.register);
    case "cluster": return fit(cluster(request), request.register);
    case "arpeggiated": return fit(arpeggiated(request), request.register);
    case "spread":
    default:
      return fit(
        spreadVoicing(request.chord, request.key, request.rng, {
          center: Math.round((request.register.low + request.register.high) / 2),
          voices: request.voices,
          previous: request.previous,
        }),
        request.register,
      );
  }
}
