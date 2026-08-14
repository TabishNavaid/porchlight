/**
 * Café Jazz. Brushes, a walking low end and chords that keep moving.
 *
 * The brush is the whole style and it is why `SnareParams.brush` exists: wire
 * swirling with no transient, not a quiet stick. Shuffle puts the hats on the
 * first and third of each triplet, and a wandering arc keeps the harmony
 * moving the way a jazz set does.
 */

import { BASS_VOICE, KEYS_VOICE, MELODY_VOICE } from "@/engine/voices";

import type { StylePack } from "../pack";

export const CAFE_JAZZ: StylePack = {
  id: "cafe-jazz",
  name: "Café Jazz",
  blurb: "Brushes, a walking low end and chords that keep moving.",

  tempo: { min: 90, max: 110, default: 96 },
  swingDefault: 64,
  feel: "shuffle",

  kitId: "brushed",

  instruments: {
    keys: KEYS_VOICE,
    melody: MELODY_VOICE,
    bass: BASS_VOICE,
  },

  voicing: "close",
  register: "mid",
  fxId: "close",

  moodIds: ["two-sugars", "late-library"],
  arc: "wandering",
  mix: { drums: 58 },
  /** Measured -22.92 dB RMS on the pack sheet; this puts it on the -22 target. */
  trimDb: 0.9,
};
