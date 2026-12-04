/**
 * Soul. Organ, gospel spacing, and chords with more in them than they need.
 *
 * Shares Chillhop's grammar and swing on purpose. Soul is not a rhythmic
 * departure, it is a harmonic one. What changes is the organ, the open spacing
 * and the wandering arc, which is where gospel voice-leading lives.
 */

import { FM_HOLLOW, REAL_ELECTRIC_BASS, REAL_ELECTRIC_PIANO } from "@/engine/voices";

import type { StylePack } from "../pack";

export const SOUL: StylePack = {
  id: "soul",
  name: "Soul",
  blurb: "Organ, gospel spacing, and chords with more in them than they need.",

  tempo: { min: 70, max: 85, default: 78 },
  swingDefault: 58,
  feel: "swung16",

  kitId: "brushed",

  instruments: {
    keys: FM_HOLLOW,
    // A tine electric piano sings over the organ, the way a second keyboard would.
    melody: REAL_ELECTRIC_PIANO,
    bass: REAL_ELECTRIC_BASS,
  },

  voicing: "open",
  register: "mid",
  fxId: "room",

  moodIds: ["two-sugars", "late-library"],
  arc: "wandering",
  mix: { keys: 76 },
  /** Set from the pack sheet, averaged over four seeds, to put it on the -22 dB target. */
  trimDb: 2.1,
};
