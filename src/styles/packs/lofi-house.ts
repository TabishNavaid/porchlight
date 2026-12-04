/**
 * Lo-fi House. Four on the floor, filtered chords and a shuffling hat. Nothing sings.
 *
 * The kick is the metronome and never skips, which is why `straight` draws
 * nothing for it. Melody is muted rather than absent. The style has no lead,
 * and a fader at zero is how a pack says that until density is a real field.
 * Cluster voicing is the filtered stab: adjacent tones, dense, with no melody in
 * them to fight the ones that are not there.
 */

import { BASS_VOICE, MELODY_VOICE, REAL_UPRIGHT } from "@/engine/voices";

import type { StylePack } from "../pack";

export const LOFI_HOUSE: StylePack = {
  id: "lofi-house",
  name: "Lo-fi House",
  blurb: "Four on the floor, filtered chords and a shuffling hat. Nothing sings.",

  tempo: { min: 110, max: 122, default: 118 },
  swingDefault: 8,
  feel: "straight",

  kitId: "house",

  instruments: {
    keys: REAL_UPRIGHT,
    melody: MELODY_VOICE,
    bass: BASS_VOICE,
  },

  voicing: "cluster",
  register: "mid",
  fxId: "close",

  moodIds: ["night-bus", "overcast"],
  arc: "flat",
  mix: { melody: 0, drums: 72, warmth: 38 },
  /** Set from the pack sheet, averaged over four seeds, to put it on the -22 dB target. */
  trimDb: -2.3,
};
