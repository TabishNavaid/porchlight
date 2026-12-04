/**
 * Six ways to lay out the same chord.
 *
 * The shape of a chord is heard before its timbre. With a single voicing
 * algorithm every mood shares one harmonic fingerprint, and fourteen different
 * synth voices playing the same shapes still sound like one record. These six
 * strategies give a style pack a shape to choose.
 *
 * Register is half of the same decision and is easy to underrate. The same six
 * strategies between MIDI 55 and 79 and between 36 and 60 are different music
 * before any instrument is chosen, so a range travels with the strategy rather
 * than sitting in a global constant.
 *
 * Every strategy takes the same inputs and returns MIDI notes, so a style pack
 * picks one by name. `spread` is the original algorithm and other callers
 * depend on its placement, so it is left unchanged.
 */

import type { Rng } from "./rng";
import { QUALITY_TONES, chordRootPc, keyScalePcs, spreadVoicing, type ChordSymbol } from "./theory";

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
 * The two ends carry the decision. `low` is chords under the melody, close to
 * where the bass is working; `high` is chords above it, thin and glassy. MIDI
 * 55 to 79 and MIDI 36 to 60 are different music before timbre enters.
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
 * Ranges of 36 to 60, 48 to 84 and 55 to 91 measure only 20 semitones of centre
 * separation between low and high, which is too little for Felt Piano's
 * wide-open low chords and City Pop's close mid ones to read as different
 * instruments. The cause is a `mid` spanning three octaves: a shape that
 * already fits inside a range is never moved, so a wide middle register
 * constrains nothing. The narrower ranges below, further apart, give 30
 * semitones.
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
 * Arpeggiation puts the same pitches into time differently rather than choosing
 * different pitches, so it has to be a property the composer can read rather
 * than something baked into the note list.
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
 * voices, and it puts the chord's colour where a vocal would be, which is why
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
 * the chord reads as large and unhurried however few notes are in it: a felt
 * piano with the sustain down, rather than a band.
 */
/** The highest an open chord's colour tones go: the D two octaves over middle C. */
const OPEN_CEILING = 86;

function open(request: VoicingRequest): number[] {
  const root = chordRootPc(request.chord, request.key);
  const intervals = QUALITY_TONES[request.chord.q];
  const fifth = intervals.includes(7) ? 7 : (intervals[2] ?? 7);

  const low = request.register.low;
  const foundation = [
    intoRange(Math.round(low / 12) * 12 + root, request.register),
  ];
  foundation.push(foundation[0] + fifth);

  // Everything above the fifth, lifted two octaves clear of it, unless that
  // puts it in the top octave of a piano. From a middle register two octaves
  // up is past C7, where an organ or a pad stops being a chord and becomes a
  // whistle over one, so anything above the ceiling comes down an octave.
  const ceiling = Math.min(request.register.high + 22, OPEN_CEILING);
  const colour = intervals
    .filter((i) => i !== 0 && i !== fifth)
    .map((i) => {
      let note = foundation[0] + 24 + (i % 12);
      while (note > ceiling && note - 12 > foundation[1]) note -= 12;
      return note;
    });

  const notes = [...foundation, ...colour].sort((a, b) => a - b);
  // Not folded back into the register as one shape: the shape is taller than
  // any register by design, and folding it down then up again is how it used
  // to end up an octave higher than it was built.
  return notes;
}

/**
 * The notes a layout may reach for beyond the chord's own.
 *
 * Quartal and cluster voicings both add notes the chord does not name, and a
 * note added by counting semitones lands wherever the count lands: a whole
 * step above the ninth of A minor is D flat, and three fourths up from F is A
 * flat, neither of which has any business in the chord it was added to. The
 * key's scale is what says which neighbours belong, so both strategies ask
 * it. One further limit: a scale tone a semitone either side of a chord tone
 * is left out, because next to the note it leans on it is heard as that note
 * played wrong.
 */
function coloursOf(chord: ChordSymbol, key: string): Set<number> {
  const tones = tonesOf(chord, key);
  const allowed = new Set(tones);
  for (const pc of keyScalePcs(key)) {
    const rubs = tones.some((tone) => {
      const gap = (((pc - tone) % 12) + 12) % 12;
      return gap === 1 || gap === 11;
    });
    if (!rubs) allowed.add(pc);
  }
  return allowed;
}

/**
 * Quartal: fourths stacked from a chord tone, inside the chord's scale.
 *
 * Fourths do not say major or minor, so the harmony stops committing. Three or
 * four of them is the whole modal-jazz and Afro-lofi sound, and the reason it
 * works over a drone is precisely that it refuses to resolve.
 *
 * The stack starts from whichever chord tone lets the most perfect fourths
 * stay in the scale, and a fourth that would leave it becomes the nearest
 * interval that does not. Stacking five semitones blindly is in key for two
 * steps and out of it by the third: from the third of D minor it reaches E
 * flat and A flat.
 */
function quartal(request: VoicingRequest): number[] {
  const pcs = tonesOf(request.chord, request.key);
  const scale = coloursOf(request.chord, request.key);
  const count = request.voices ?? 4;

  const reach = (pc: number) => {
    let fourths = 0;
    while (fourths < count - 1 && scale.has((pc + 5 * (fourths + 1)) % 12)) fourths++;
    return fourths;
  };
  // Anything but the root where there is a choice: starting from the root
  // makes fourths sound like a suspension resolving rather than a colour.
  const others = pcs.length > 1 ? pcs.slice(1) : pcs;
  const best = Math.max(...others.map(reach));
  let starts = others.filter((pc) => reach(pc) === best);
  if (reach(pcs[0]) > best) starts = [pcs[0]];
  const startPc = starts[Math.min(starts.length - 1, Math.floor(request.rng() * starts.length))];

  const base = intoRange(
    Math.round(((request.register.low + request.register.high) / 2) / 12) * 12 + startPc,
    request.register,
  );
  const notes: number[] = [base];
  for (let i = 1; i < count; i++) {
    const from = notes[i - 1];
    // A perfect fourth if the scale has it; otherwise the nearest thing to one.
    const step = [5, 6, 4, 7].find((interval) => scale.has((from + interval) % 12)) ?? 5;
    notes.push(from + step);
  }
  return lead(notes, request);
}
/**
 * Cluster: neighbouring notes, deliberately dense.
 *
 * Seconds rather than thirds. It is nearly unusable as harmony and exactly
 * right as texture, which is what Haze and Drone want: a chord that behaves
 * like a pad rather than like a statement.
 *
 * The notes are the chord's own plus the scale tones that sit between them,
 * taken in order upward from the root until the handful is full or the span
 * passes a sixth. Folding only the chord's tones into one octave gives close
 * position, which is a separate strategy in this file; a cluster has to hold
 * intervals the chord does not, and the scale is where those come from.
 */
function cluster(request: VoicingRequest): number[] {
  const pcs = tonesOf(request.chord, request.key);
  const root = pcs[0];
  const centre = Math.round((request.register.low + request.register.high) / 2);
  const base = intoRange(Math.round(centre / 12) * 12 + root, request.register);

  const rungs = [...coloursOf(request.chord, request.key)]
    .map((pc) => (((pc - root) % 12) + 12) % 12)
    .sort((a, b) => a - b);
  const notes: number[] = [];
  for (const rung of rungs) {
    if (notes.length >= 5 || rung > 9) break;
    notes.push(base + rung);
  }
  return lead(notes, request);
}
/**
 * Arpeggiated: the same pitches as a spread, sequenced by the composer.
 *
 * The note list is deliberately ordinary. `isSequential` is what makes it an
 * arpeggio: the keys part reads that flag and lays these out across the bar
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
 * one. `spreadVoicing` takes a `center` and ignores it: asked for 48, 66 and 73
 * it returns the same four notes every time, because its own anchor and its
 * hard-coded 48 to 84 clamp decide the octave between them. That is adequate
 * for its own callers and useless as a register control, and those callers
 * depend on its placement, so the correction lives here. Whatever a strategy
 * returns is folded into the requested range.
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
