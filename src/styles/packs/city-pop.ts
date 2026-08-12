/**
 * City Pop. Bright electric piano, major sevenths, and the most tune of any of them.
 *
 * The most melodic of the fourteen, so the melody fader goes up rather than a
 * different voice being chosen — this is the one style where the tune is the
 * point. Glassy FM in a high register is the chorused electric piano.
 */

import { BASS_VOICE, FM_GLASS, MELODY_VOICE } from "@/engine/voices";

import type { StylePack } from "../pack";

export const CITY_POP: StylePack = {
  id: "city-pop",
  name: "City Pop",
  blurb: "Bright electric piano, major sevenths, and the most tune of any of them.",

  tempo: { min: 85, max: 100, default: 92 },
  swingDefault: 12,
  feel: "straight",

  kitId: "house",

  instruments: {
    keys: FM_GLASS,
    melody: MELODY_VOICE,
    bass: BASS_VOICE,
  },

  voicing: "close",
  register: "high",
  fxId: "room",

  moodIds: ["two-sugars", "late-library"],
  arc: "gentle",
  mix: { melody: 66, keys: 78 },
  /** Measured −23.97 dB RMS on the pack sheet; this puts it on the −22 target. */
  trimDb: 2,
};
