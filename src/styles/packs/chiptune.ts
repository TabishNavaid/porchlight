/**
 * Chiptune. Square waves and an arpeggio, put through the same worn tape as everything else.
 *
 * Arpeggiated is the sound: a chip has one voice for chords and plays them one
 * note at a time because it has to. Harmonicity 1 is the hollow, square-ish FM.
 * The tape profile is what keeps it lofi rather than merely retro: heavy
 * saturation, a -48 dB/octave wall and the most wobble of any pack.
 */

import { BASS_VOICE, FM_HOLLOW, MELODY_VOICE } from "@/engine/voices";

import type { StylePack } from "../pack";

export const CHIPTUNE: StylePack = {
  id: "chiptune",
  name: "Chiptune",
  blurb: "Square waves and an arpeggio, put through the same worn tape as everything else.",

  tempo: { min: 80, max: 95, default: 88 },
  swingDefault: 0,
  feel: "straight",

  kitId: "house",

  instruments: {
    keys: FM_HOLLOW,
    melody: MELODY_VOICE,
    bass: BASS_VOICE,
  },

  voicing: "arpeggiated",
  register: "high",
  fxId: "tape",

  moodIds: ["night-bus", "two-sugars"],
  arc: "gentle",
  mix: { warmth: 44 },
  /** Set from the pack sheet, averaged over four seeds, to put it on the -22 dB target. */
  trimDb: -10.2,
};
