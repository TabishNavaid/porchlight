/**
 * City Pop. Bright electric piano, major sevenths, and the most tune of any of them.
 *
 * The most melodic of the fourteen, so the melody fader goes up rather than a
 * different voice being chosen. This is the one style where the tune is the
 * point. Glassy FM in a high register is the chorused electric piano.
 */

import { FM_WOODY, REAL_ELECTRIC_BASS, REAL_ELECTRIC_PIANO } from "@/engine/voices";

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
    /**
     * The tine electric piano, which is the instrument the blurb promises.
     *
     * This was `FM_GLASS`, whose partials are tuned to the square root of two
     * so that nothing lines up with anything. That is a fine sound for one
     * note. Under five-note ninth chords it is ten clashing overtones, and it
     * is what made this station sound out of tune once its chords were real
     * ones.
     */
    keys: REAL_ELECTRIC_PIANO,
    // A rounder FM voice for the tune, an octave of harmonics and no more.
    melody: FM_WOODY,
    bass: REAL_ELECTRIC_BASS,
  },

  voicing: "close",
  register: "high",
  fxId: "room",

  moodIds: ["two-sugars", "late-library"],
  arc: "gentle",
  mix: { melody: 66, keys: 78 },
  /** Set from the pack sheet, averaged over four seeds, to put it on the -22 dB target. */
  trimDb: 0.8,
};
