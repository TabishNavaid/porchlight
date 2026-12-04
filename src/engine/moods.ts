/**
 * The chord banks.
 *
 * Design principle: every chord in every bank is built from the notes of one
 * major scale, the one on the track's key. That is how the music this imitates
 * is written. Lofi took its harmony from jazz records: the two-five-one, the
 * one-six-two-five, the four-three-two-one walking down, played as sevenths
 * and ninths. Those progressions never leave the key, which is why a melody
 * drawn from the same scale sits over all of them, and why nothing in them
 * sounds like a wrong note.
 *
 * An earlier set of banks avoided those progressions on purpose, to be less
 * familiar. They were less familiar. They also moved between unrelated
 * scales from bar to bar, so the melody, the bass and a tuned drum each had a
 * different idea of what key the bar was in, and the result was heard as
 * clashing rather than as character. Familiar is what the genre is.
 *
 * Each bank keeps one character: which chord feels like home (the one for a
 * bright bank, the six for a grey one), and how the bass moves. `tests/
 * engine.test.ts` holds the rule: a chord that reaches outside the key's major
 * scale fails the build.
 *
 * Degrees are semitones above the key root, so every bank transposes anywhere.
 * In C: 0 is C major, 2 is D minor, 4 is E minor, 5 is F major, 7 is G
 * dominant, 9 is A minor.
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
   * The two-five-one. The cadence lofi inherited from jazz, and the default
   * for a reason: each chord leans into the next, and the last one lets go.
   */
  "late-library": {
    id: "late-library",
    label: "Late Library",
    blurb: "Warm and unhurried. Each chord leans into the next, and the third one is home.",
    idea: "The jazz two-five-one in sevenths and ninths, with the six chord to turn it round.",
    bpm: [62, 74],
    brightness: 0.45,
    density: 0.4,
    progressions: [
      [{ deg: 2, q: "min9" }, { deg: 7, q: "dom13" }, { deg: 0, q: "maj9" }, { deg: 9, q: "min7" }],
      [{ deg: 2, q: "min9" }, { deg: 7, q: "dom9" }, { deg: 0, q: "maj9" }, { deg: 0, q: "maj69" }],
      [{ deg: 9, q: "min9" }, { deg: 2, q: "min9" }, { deg: 7, q: "dom13" }, { deg: 0, q: "maj9" }],
    ],
  },

  /**
   * Home is the six chord, the relative minor, and the dominant is softened to
   * a suspension so nothing ever pushes. Minor without being a sad song.
   */
  overcast: {
    id: "overcast",
    label: "Overcast",
    blurb: "Grey and low. Minor, but never sad enough to be dramatic about it.",
    idea: "Centred on the relative minor, falling to the four and the one, with the five left suspended.",
    bpm: [60, 70],
    brightness: 0.28,
    density: 0.35,
    progressions: [
      [{ deg: 9, q: "min9" }, { deg: 5, q: "maj9" }, { deg: 0, q: "maj9" }, { deg: 7, q: "sus9" }],
      [{ deg: 9, q: "min9" }, { deg: 2, q: "min9" }, { deg: 5, q: "maj7" }, { deg: 4, q: "min7" }],
      [{ deg: 9, q: "min9" }, { deg: 4, q: "min7" }, { deg: 5, q: "maj9" }, { deg: 5, q: "maj69" }],
    ],
  },

  /**
   * The bright ones: one-six-two-five, one-six-four-five, and the
   * four-five-three-six that Japanese pop made famous. Home is the one chord
   * and every bar steps away from it and back.
   */
  "two-sugars": {
    id: "two-sugars",
    label: "Two Sugars",
    blurb: "Warm and slightly sweet. Each change lifts a little without going anywhere obvious.",
    idea: "Major-key turnarounds: one-six-two-five, one-six-four-five and four-five-three-six.",
    bpm: [68, 80],
    brightness: 0.7,
    density: 0.55,
    progressions: [
      [{ deg: 0, q: "maj9" }, { deg: 9, q: "min9" }, { deg: 2, q: "min9" }, { deg: 7, q: "dom13" }],
      [{ deg: 0, q: "maj9" }, { deg: 9, q: "min7" }, { deg: 5, q: "maj9" }, { deg: 7, q: "sus9" }],
      [{ deg: 5, q: "maj9" }, { deg: 7, q: "dom9" }, { deg: 4, q: "min7" }, { deg: 9, q: "min9" }],
    ],
  },

  /**
   * The bass walks down the scale a step at a time. Four-three-two-one is the
   * other progression every lofi record has, and its whole character is that
   * descent.
   */
  "night-bus": {
    id: "night-bus",
    label: "Night Bus",
    blurb: "Moving, a bit noir. The low notes step downwards the whole way.",
    idea: "Descending bass lines through the key: four-three-two-one and six-five-four-three.",
    bpm: [66, 76],
    brightness: 0.33,
    density: 0.5,
    progressions: [
      [{ deg: 5, q: "maj9" }, { deg: 4, q: "min7" }, { deg: 2, q: "min9" }, { deg: 0, q: "maj9" }],
      [{ deg: 9, q: "min9" }, { deg: 7, q: "dom9" }, { deg: 5, q: "maj9" }, { deg: 4, q: "min7" }],
      [{ deg: 5, q: "maj9" }, { deg: 4, q: "min7" }, { deg: 2, q: "min9" }, { deg: 7, q: "dom13" }],
    ],
  },

  /**
   * Chords with their deciding note left out or doubled by a neighbour:
   * suspended and added-ninth shapes on the one, four and five. Nothing says
   * major or minor very loudly, so it floats.
   */
  "paper-cranes": {
    id: "paper-cranes",
    label: "Paper Cranes",
    blurb: "Light and weightless. Neither happy nor sad, and in no hurry to decide.",
    idea: "Suspended and added-ninth chords on the one, four and five, with the third mostly left out.",
    bpm: [64, 74],
    brightness: 0.62,
    density: 0.3,
    progressions: [
      [{ deg: 0, q: "add9" }, { deg: 5, q: "add9" }, { deg: 9, q: "min11" }, { deg: 7, q: "sus9" }],
      [{ deg: 0, q: "sus2" }, { deg: 7, q: "sus4" }, { deg: 5, q: "add9" }, { deg: 5, q: "maj69" }],
      [{ deg: 5, q: "add9" }, { deg: 0, q: "add9" }, { deg: 7, q: "sus9" }, { deg: 9, q: "min11" }],
    ],
  },

  /**
   * Two chords, back and forth. A vamp is the smoothest thing harmony can do:
   * there is no progression to follow, only a slow rocking between two rooms.
   */
  "slow-elevator": {
    id: "slow-elevator",
    label: "Slow Elevator",
    blurb: "Smooth, faintly lounge. Two chords rocking back and forth, going nowhere pleasantly.",
    idea: "Two-chord vamps: one and four, two and five, each held for a bar and repeated.",
    bpm: [70, 82],
    brightness: 0.55,
    density: 0.6,
    progressions: [
      [{ deg: 0, q: "maj9" }, { deg: 5, q: "maj9" }, { deg: 0, q: "maj9" }, { deg: 5, q: "maj7s11" }],
      [{ deg: 2, q: "min9" }, { deg: 7, q: "dom13" }, { deg: 2, q: "min9" }, { deg: 7, q: "dom9" }],
      [{ deg: 0, q: "maj69" }, { deg: 2, q: "min9" }, { deg: 0, q: "maj69" }, { deg: 2, q: "min11" }],
    ],
  },

  /**
   * Home is the four chord, which is the Lydian sound: the key's brightest
   * chord treated as the place to rest. The changes are small and keep
   * returning to it, so they barely register.
   */
  "chalk-dust": {
    id: "chalk-dust",
    label: "Chalk Dust",
    blurb: "Hazy and wide. The changes barely register, and it never quite lands.",
    idea: "Centred on the four chord with its raised fourth, drifting to the one and three and back.",
    bpm: [58, 68],
    brightness: 0.6,
    density: 0.25,
    progressions: [
      [{ deg: 5, q: "maj7s11" }, { deg: 0, q: "maj9" }, { deg: 5, q: "maj9" }, { deg: 0, q: "maj69" }],
      [{ deg: 5, q: "maj9" }, { deg: 4, q: "min7" }, { deg: 5, q: "maj7s11" }, { deg: 7, q: "sus9" }],
      [{ deg: 5, q: "maj9" }, { deg: 9, q: "min9" }, { deg: 5, q: "maj7s11" }, { deg: 0, q: "maj9" }],
    ],
  },

  /**
   * A pedal: the bass holds the six while the chords above it change. Every
   * chord here contains or sits a sixth above that note, so the held bass
   * never rubs against what is moving over it.
   */
  "wet-pavement": {
    id: "wet-pavement",
    label: "Wet Pavement",
    blurb: "Still and dark underneath, with something slowly changing above it.",
    idea: "The bass holds the relative minor's root while the four, one and two chords pass over it.",
    bpm: [60, 70],
    brightness: 0.35,
    density: 0.45,
    progressions: [
      [{ deg: 9, q: "min9" }, { deg: 5, q: "maj7", bass: 9 }, { deg: 0, q: "maj9", bass: 9 }, { deg: 2, q: "min7", bass: 9 }],
      [{ deg: 9, q: "min9" }, { deg: 0, q: "maj9", bass: 9 }, { deg: 5, q: "maj7", bass: 9 }, { deg: 9, q: "min11" }],
      [{ deg: 9, q: "min11" }, { deg: 2, q: "min7", bass: 9 }, { deg: 0, q: "maj9", bass: 9 }, { deg: 5, q: "maj9", bass: 9 }],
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
