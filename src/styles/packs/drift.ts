/**
 * Drift. Long pads and a soft pulse, for falling asleep to.
 *
 * The gentlest of the fourteen. A single soft pulse rather than no drums at
 * all, which is what separates it from Drone. It runs a flat arc, because
 * something meant for sleep should not develop.
 */

import { BASS_VOICE, PAD_GLASS, PAD_WARM } from "@/engine/voices";

import type { StylePack } from "../pack";

export const DRIFT: StylePack = {
  id: "drift",
  name: "Drift",
  blurb: "Long pads and a soft pulse, for falling asleep to.",

  tempo: { min: 50, max: 65, default: 56 },
  swingDefault: 30,
  feel: "halftime",

  kitId: "brushed",

  instruments: {
    keys: PAD_WARM,
    melody: PAD_GLASS,
    bass: BASS_VOICE,
  },

  voicing: "open",
  register: "low",
  fxId: "hall",

  moodIds: ["slow-elevator", "paper-cranes"],
  arc: "flat",
  mix: { drums: 26, melody: 0, space: 66, keys: 68 },
  /** Set from the pack sheet, averaged over four seeds, to put it on the -22 dB target. */
  trimDb: -2.2,
};
