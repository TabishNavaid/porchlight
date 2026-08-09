/**
 * The chord banks.
 *
 * Design principle: none of these use the progression every lofi generator
 * reaches for (Imaj7 - vi7 - ii7 - V7, or the descending IVmaj7 - iii7 - ii7 -
 * Imaj7 run). Each bank instead commits to one harmonic idea and stays with it,
 * because a 60-minute track built on a single convincing idea wears better than
 * one built on four familiar chords.
 *
 * Degrees are semitones above the key root, so every bank transposes anywhere.
 */

import type { ChordSymbol } from "./theory";

export type MoodId =
  | "late-library"
  | "overcast"
  | "two-sugars"
  | "night-bus"
  | "paper-cranes"
  | "slow-elevator"
  | "chalk-dust"
  | "wet-pavement";

export interface Mood {
  readonly id: MoodId;
  readonly label: string;
  /** Plain-language description. Mirrored into the glossary. */
  readonly blurb: string;
  /** The harmonic idea, in one sentence, for the guide. */
  readonly idea: string;
  /** Sensible tempo window in bpm. */
  readonly bpm: readonly [number, number];
  /** 0 = dark and closed, 1 = open and bright. Biases the tone control. */
  readonly brightness: number;
  /** 0 = very sparse melody, 1 = busy. */
  readonly density: number;
  /** Each progression is one chord per bar and loops. */
  readonly progressions: readonly (readonly ChordSymbol[])[];
}

export const MOODS: Record<MoodId, Mood> = {
  /**
   * Quartal harmony and modal planing. Chords stacked in fourths have no third,
   * so they refuse to say major or minor; sliding them around the Dorian mode
   * moves without ever resolving. There is no dominant chord anywhere in the
   * bank, which is why it never sounds like it is going somewhere.
   */
  "late-library": {
    id: "late-library",
    label: "Late Library",
    blurb: "Open, unhurried, slightly hollow. Nothing resolves, so nothing demands attention.",
    idea: "Fourth-stacked chords planed through Dorian, with no dominant chord to pull anywhere.",
    bpm: [62, 74],
    brightness: 0.45,
    density: 0.4,
    progressions: [
      [{ deg: 0, q: "min11" }, { deg: 10, q: "maj7s11" }, { deg: 5, q: "min9" }, { deg: 3, q: "maj69" }],
      [{ deg: 0, q: "quartal" }, { deg: 5, q: "quartal" }, { deg: 7, q: "quartal" }, { deg: 3, q: "quartal" }],
      [{ deg: 0, q: "min9" }, { deg: 2, q: "min7" }, { deg: 10, q: "maj9" }, { deg: 5, q: "min11" }],
    ],
  },

  /**
   * Aeolian with the flat sixth and flat seventh doing all the work, plus a
   * minor-major seventh that sits there unresolved. The fifth degree is absent
   * from the bank entirely, so the music has no cadence available to it.
   */
  overcast: {
    id: "overcast",
    label: "Overcast",
    blurb: "Grey and low. Minor, but never sad enough to be dramatic about it.",
    idea: "Natural minor leaning on bVI and bVII, with the dominant chord removed so it cannot cadence.",
    bpm: [60, 70],
    brightness: 0.28,
    density: 0.35,
    progressions: [
      [{ deg: 0, q: "min9" }, { deg: 8, q: "maj7" }, { deg: 10, q: "maj7" }, { deg: 0, q: "minMaj7" }],
      [{ deg: 0, q: "min7" }, { deg: 5, q: "min7" }, { deg: 8, q: "maj9" }, { deg: 3, q: "maj7" }],
      [{ deg: 8, q: "maj7" }, { deg: 10, q: "dom7s11" }, { deg: 0, q: "min9" }, { deg: 0, q: "min6" }],
    ],
  },

  /**
   * Chromatic mediants: roots a major third apart. Two such chords share a note
   * or two but belong to different keys, so the shift is warm and slightly
   * surprising rather than functional. Nothing here is a ii-V.
   */
  "two-sugars": {
    id: "two-sugars",
    label: "Two Sugars",
    blurb: "Warm and slightly sweet. Each change lifts a little without going anywhere obvious.",
    idea: "Chromatic mediants — roots a major third apart — so every move is a colour change, not a cadence.",
    bpm: [68, 80],
    brightness: 0.7,
    density: 0.55,
    progressions: [
      [{ deg: 0, q: "maj9" }, { deg: 8, q: "maj9" }, { deg: 4, q: "maj7" }, { deg: 0, q: "maj69" }],
      [{ deg: 0, q: "maj69" }, { deg: 9, q: "min9" }, { deg: 5, q: "maj7s11" }, { deg: 8, q: "maj9" }],
      [{ deg: 0, q: "maj7" }, { deg: 3, q: "maj7" }, { deg: 8, q: "maj9" }, { deg: 1, q: "maj7s11" }],
    ],
  },

  /**
   * A bass line walking down by semitone under upper structures that keep
   * changing quality. The ear follows the descending line and accepts almost
   * any chord placed on top of it, which is what makes it feel like motion.
   */
  "night-bus": {
    id: "night-bus",
    label: "Night Bus",
    blurb: "Moving, a bit noir. The low notes step downwards the whole way.",
    idea: "A chromatically descending bass line with shifting chord qualities stacked over it.",
    bpm: [66, 76],
    brightness: 0.33,
    density: 0.5,
    progressions: [
      [{ deg: 0, q: "min9" }, { deg: 11, q: "maj7s11" }, { deg: 10, q: "dom9" }, { deg: 9, q: "halfdim" }],
      [{ deg: 0, q: "min7" }, { deg: 11, q: "dom7b9" }, { deg: 10, q: "maj7" }, { deg: 9, q: "min7" }],
      [{ deg: 0, q: "minMaj7" }, { deg: 11, q: "maj7" }, { deg: 10, q: "min9" }, { deg: 8, q: "maj9" }],
    ],
  },

  /**
   * Suspended chords moved in parallel. With the third removed there is nothing
   * to tell you whether you are in a major or a minor key, so the progression
   * reads as pure shape. Parallel motion is normally a mistake; here it is the
   * whole point.
   */
  "paper-cranes": {
    id: "paper-cranes",
    label: "Paper Cranes",
    blurb: "Light and weightless. Neither happy nor sad — the notes that would decide are missing.",
    idea: "Parallel suspended chords with no thirds, so the harmony never commits to major or minor.",
    bpm: [64, 74],
    brightness: 0.62,
    density: 0.3,
    progressions: [
      [{ deg: 0, q: "sus2" }, { deg: 5, q: "sus2" }, { deg: 7, q: "sus2" }, { deg: 2, q: "sus2" }],
      [{ deg: 0, q: "sus9" }, { deg: 10, q: "sus2" }, { deg: 5, q: "sus4" }, { deg: 3, q: "sus2" }],
      [{ deg: 0, q: "sus2" }, { deg: 2, q: "sus2" }, { deg: 7, q: "sus9" }, { deg: 5, q: "sus2" }],
    ],
  },

  /**
   * Bossa-adjacent, except every dominant chord has been swapped for the chord
   * a tritone away. The two share their third and seventh, so the harmony still
   * works, but the roots now slide down by a semitone instead of leaping a
   * fifth — which is the sound of a lounge rather than a jazz standard.
   */
  "slow-elevator": {
    id: "slow-elevator",
    label: "Slow Elevator",
    blurb: "Smooth, faintly lounge. It keeps sliding sideways by the smallest possible step.",
    idea: "Tritone substitutions everywhere, so dominant chords fall by a semitone instead of a fifth.",
    bpm: [70, 82],
    brightness: 0.55,
    density: 0.6,
    progressions: [
      [{ deg: 2, q: "min9" }, { deg: 8, q: "dom7s11" }, { deg: 0, q: "maj69" }, { deg: 6, q: "dom7s11" }],
      [{ deg: 0, q: "maj7" }, { deg: 6, q: "dom7s11" }, { deg: 5, q: "min9" }, { deg: 1, q: "dom7s11" }],
      [{ deg: 9, q: "min9" }, { deg: 3, q: "dom7s11" }, { deg: 2, q: "min7" }, { deg: 8, q: "dom7s11" }],
    ],
  },

  /**
   * Two major-seventh-sharp-eleven chords a whole tone apart share six of their
   * seven notes, so moving between them changes the light without changing the
   * room. The bank drifts along the whole-tone scale and deliberately never
   * lands on a chord with a perfect fourth in it.
   */
  "chalk-dust": {
    id: "chalk-dust",
    label: "Chalk Dust",
    blurb: "Hazy and wide. The changes are so close together they read as one long chord.",
    idea: "Lydian chords drifting by whole tones, sharing almost every note, so harmony becomes texture.",
    bpm: [58, 68],
    brightness: 0.6,
    density: 0.25,
    progressions: [
      [{ deg: 0, q: "maj7s11" }, { deg: 2, q: "maj7s11" }, { deg: 0, q: "maj7s11" }, { deg: 10, q: "maj7s11" }],
      [{ deg: 0, q: "maj7s11" }, { deg: 2, q: "maj69" }, { deg: 4, q: "min9" }, { deg: 2, q: "maj7s11" }],
      [{ deg: 0, q: "maj9" }, { deg: 2, q: "maj7s11" }, { deg: 7, q: "sus2" }, { deg: 10, q: "maj7s11" }],
    ],
  },

  /**
   * A pedal point: the bass holds the tonic through the whole progression while
   * unrelated chords walk over the top. Because the low note never moves, the
   * upper harmony is heard as colour rather than as a change of key, and quite
   * distant chords become usable.
   */
  "wet-pavement": {
    id: "wet-pavement",
    label: "Wet Pavement",
    blurb: "Still and dark, with something shifting above it. The low note barely moves.",
    idea: "A tonic pedal in the bass with unrelated chords walking over it, so motion becomes colour.",
    bpm: [60, 70],
    brightness: 0.35,
    density: 0.45,
    progressions: [
      [{ deg: 0, q: "min9" }, { deg: 5, q: "maj69", bass: 0 }, { deg: 10, q: "maj7s11", bass: 0 }, { deg: 3, q: "maj9", bass: 0 }],
      [{ deg: 0, q: "min11" }, { deg: 7, q: "min7", bass: 0 }, { deg: 8, q: "maj7", bass: 0 }, { deg: 0, q: "min6" }],
      [{ deg: 0, q: "min9" }, { deg: 2, q: "min7", bass: 0 }, { deg: 5, q: "maj9", bass: 0 }, { deg: 10, q: "dom9", bass: 0 }],
    ],
  },
};

export const MOOD_IDS = Object.keys(MOODS) as MoodId[];

export function isMoodId(value: string): value is MoodId {
  return Object.prototype.hasOwnProperty.call(MOODS, value);
}

export function getMood(id: string): Mood {
  return isMoodId(id) ? MOODS[id] : MOODS["late-library"];
}
