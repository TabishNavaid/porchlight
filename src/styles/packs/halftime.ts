/**
 * Halftime. A deep sub kick, one snare a long way after it, and air between.
 *
 * It shares almost nothing with Chillhop: one snare on beat 3 instead of a
 * backbeat, an 808 instead of boom bap, a hall instead of a room, and open
 * chords instead of spread ones.
 *
 * The tempo is load-bearing. A halftime grammar at 140 bpm reads as 70 to the
 * ear, which is what the style is built on, and it is a different piece of
 * music from the same grammar written at 90.
 */

import { BASS_VOICE, PAD_WARM, REAL_ELECTRIC_PIANO } from "@/engine/voices";

import type { StylePack } from "../pack";

export const HALFTIME: StylePack = {
  id: "halftime",
  name: "Halftime",
  blurb: "A deep sub kick, one snare a long way after it, and a lot of air in between.",

  tempo: { min: 130, max: 150, default: 140 },
  swingDefault: 12,
  feel: "halftime",

  // The 808: 45 Hz, two octaves in 60 ms, ringing for 1.2 s. The kit carries
  // the genre. A boom bap kick under this grammar reads as slow boom bap.
  kitId: "sub808",

  instruments: {
    keys: PAD_WARM,
    melody: REAL_ELECTRIC_PIANO,
    bass: BASS_VOICE,
  },

  // Open voicing leaves a hole in the middle, and the hall's 5.4 s tail with
  // 55 ms of pre-delay puts the walls a long way off. The middle register,
  // because the bottom octave belongs to the 808 and the bass: a pad's root
  // down there with them is three things on one note.
  voicing: "open",
  register: "mid",
  fxId: "hall",

  moodIds: ["overcast", "night-bus"],
  arc: "gentle",
  /** Set from the pack sheet, averaged over four seeds, to put it on the -22 dB target. */
  trimDb: -1.6,
};
