/**
 * Drone. No pulse. Two chords an age apart, and the room breathing.
 *
 * The one style with no rhythm at all. Drums are off entirely and the tempo is
 * the floor of the range, so bars pass slowly enough to stop counting them.
 * The vowel pad is the voice here, with formants drifting between oo and ee over
 * most of a minute is the only thing that changes.
 */

import { BASS_VOICE, PAD_GLASS, VOX_OO_EE } from "@/engine/voices";

import type { StylePack } from "../pack";

export const DRONE: StylePack = {
  id: "drone",
  name: "Drone",
  blurb: "No pulse. Two chords an age apart, and the room breathing.",

  tempo: { min: 50, max: 56, default: 50 },
  swingDefault: 0,
  feel: "halftime",

  kitId: "brushed",

  instruments: {
    keys: VOX_OO_EE,
    melody: PAD_GLASS,
    bass: BASS_VOICE,
  },

  voicing: "cluster",
  register: "low",
  fxId: "hall",

  moodIds: ["paper-cranes", "overcast"],
  arc: "flat",
  mix: { drums: 0, melody: 22, space: 70, warmth: 34, crackle: 40 },
  /** Measured -17.43 dB RMS on the pack sheet; this puts it on the -22 target. */
  trimDb: -4.6,
};
