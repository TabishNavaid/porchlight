/**
 * Bossa. Nylon guitar and a rim clave, played gently and never quite on the beat.
 *
 * The clave is a two-bar figure and the snare is a rim throughout. A bossa
 * played with a backbeat is not a bossa. Nylon guitar is the muted pluck: a
 * thumb near the bridge rather than a fingernail, which is most of the
 * difference between this and a harp.
 */

import { REAL_HARP, REAL_NYLON_GUITAR, REAL_UPRIGHT_BASS } from "@/engine/voices";

import type { StylePack } from "../pack";

export const BOSSA: StylePack = {
  id: "bossa",
  name: "Bossa",
  blurb: "Nylon guitar and a rim clave, played gently and never quite on the beat.",

  tempo: { min: 120, max: 140, default: 128 },
  swingDefault: 18,
  feel: "bossa",

  kitId: "brushed",

  instruments: {
    keys: REAL_NYLON_GUITAR,
    // A plucked string over a muted one: the tune is a nylon guitar's top line.
    melody: REAL_HARP,
    bass: REAL_UPRIGHT_BASS,
  },

  voicing: "close",
  register: "mid",
  fxId: "close",

  moodIds: ["two-sugars", "slow-elevator"],
  arc: "gentle",
  /** Set from the pack sheet, averaged over four seeds, to put it on the -22 dB target. */
  trimDb: -1.9,
};
