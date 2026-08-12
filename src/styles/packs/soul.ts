/**
 * Soul. Organ, gospel spacing, and chords with more in them than they need.
 *
 * Shares Chillhop's grammar and swing on purpose — Soul is not a rhythmic
 * departure, it is a harmonic one. What changes is the organ, the open spacing
 * and the wandering arc, which is where gospel voice-leading lives.
 */

import { BASS_VOICE, FM_HOLLOW, MELODY_VOICE } from "@/engine/voices";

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
    melody: MELODY_VOICE,
    bass: BASS_VOICE,
  },

  voicing: "open",
  register: "mid",
  fxId: "room",

  moodIds: ["two-sugars", "late-library"],
  arc: "wandering",
  mix: { keys: 76 },
  /** Measured −25.17 dB RMS on the pack sheet; this puts it on the −22 target. */
  trimDb: 3.2,
};
