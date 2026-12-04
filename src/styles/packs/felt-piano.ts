/**
 * Felt Piano. A piano with the felt down, in a room, and nothing else at all.
 *
 * No drums and no bass: one piano and room tone. The faders are how a pack
 * says that, and it is the reason `StylePack` carries a mix at all: without
 * it this would have been Chillhop with a quiet kit. Surface noise goes *up*,
 * because a recording this bare is mostly room.
 *
 * The tune is the same piano, quietly: a left hand rolling the chord and a
 * right hand playing a few notes over it. With the tune off, which is how
 * this began, it was a chord every bar and nothing else, and that is an
 * exercise rather than a piece.
 */

import { BASS_VOICE, REAL_UPRIGHT } from "@/engine/voices";

import type { StylePack } from "../pack";

export const FELT_PIANO: StylePack = {
  id: "felt-piano",
  name: "Felt Piano",
  blurb: "A piano with the felt down, in a room, and nothing else at all.",

  tempo: { min: 60, max: 75, default: 66 },
  swingDefault: 22,
  feel: "swung16",

  kitId: "brushed",

  instruments: {
    keys: REAL_UPRIGHT,
    melody: REAL_UPRIGHT,
    bass: BASS_VOICE,
  },

  voicing: "open",
  register: "low",
  fxId: "hall",

  moodIds: ["paper-cranes", "slow-elevator"],
  arc: "flat",
  mix: { drums: 0, bass: 0, melody: 40, space: 58, crackle: 44, tapeDust: 46 },
  /**
   * No trim, deliberately. This renders at -31.8 dB RMS, nine decibels below
   * where the other thirteen are put. Piano and room tone only is supposed to
   * be the quiet one, so it is the one exception to the level target.
   */
  trimDb: 0,
};
