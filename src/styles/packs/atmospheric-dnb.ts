/**
 * Atmospheric DnB. A fast break under a slow chord. It feels half the speed it is.
 *
 * Every element is on the fast grid and the perception is halftime, which is
 * the trick the genre is built on. The pad is doing the slow half; the break is
 * doing the fast one. Open voicing keeps the middle clear so the sub has
 * somewhere to be.
 */

import { BASS_VOICE, KEYS_FM_VOICE, PAD_GLASS } from "@/engine/voices";

import type { StylePack } from "../pack";

export const ATMOSPHERIC_DNB: StylePack = {
  id: "atmospheric-dnb",
  name: "Atmospheric DnB",
  blurb: "A fast break under a slow chord. It feels half the speed it is.",

  tempo: { min: 165, max: 175, default: 172 },
  swingDefault: 6,
  feel: "breakbeat",

  kitId: "sub808",

  instruments: {
    keys: PAD_GLASS,
    melody: KEYS_FM_VOICE,
    bass: BASS_VOICE,
  },

  voicing: "open",
  register: "low",
  fxId: "hall",

  moodIds: ["night-bus", "paper-cranes"],
  arc: "gentle",
  mix: { space: 62, drums: 60 },
};
