/**
 * Café Jazz. Brushes, a walking low end and chords that keep moving.
 *
 * The brush is the whole style and it is why `SnareParams.brush` exists: wire
 * swirling with no transient, not a quiet stick. Shuffle puts the hats on the
 * first and third of each triplet, and a wandering arc keeps the harmony
 * moving the way a jazz set does.
 */

import { REAL_UPRIGHT, REAL_UPRIGHT_BASS, REAL_VIBRAPHONE } from "@/engine/voices";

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
    keys: REAL_UPRIGHT,
    // Vibes take the tune, which is what a small café band has that a bedroom producer does not.
    melody: REAL_VIBRAPHONE,
    bass: REAL_UPRIGHT_BASS,
  },

  voicing: "close",
  register: "mid",
  fxId: "close",

  moodIds: ["two-sugars", "late-library"],
  arc: "wandering",
  mix: { drums: 58 },
  /** Set from the pack sheet, averaged over four seeds, to put it on the -22 dB target. */
  trimDb: -1.1,
};
