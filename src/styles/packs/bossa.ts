/**
 * Bossa. Nylon guitar and a rim clave, played gently and never quite on the beat.
 *
 * The clave is a two-bar figure and the snare is a rim throughout — a bossa
 * played with a backbeat is not a bossa. Nylon guitar is the muted pluck: a
 * thumb near the bridge rather than a fingernail, which is most of the
 * difference between this and a harp.
 */

import { BASS_VOICE, MELODY_VOICE, PLUCK_MUTED } from "@/engine/voices";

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
    keys: PLUCK_MUTED,
    melody: MELODY_VOICE,
    bass: BASS_VOICE,
  },

  voicing: "close",
  register: "mid",
  fxId: "close",

  moodIds: ["two-sugars", "slow-elevator"],
  arc: "gentle",
  /** Measured −22.44 dB RMS on the pack sheet; this puts it on the −22 target. */
  trimDb: 0.4,
};
