/**
 * Haze. Detuned pads, far too much reverb, and a beat somewhere underneath.
 *
 * Shoegaze-adjacent: the pad and the room are the song and the drums are
 * furniture, so they sit ten points down. The chords are clusters, notes a
 * tone apart, which is the blur the style is named for.
 *
 * They sit in the middle register. They used to sit an octave lower, on the
 * theory that mud was the point, and notes a tone apart at 110 Hz on five
 * detuned saws do not blur: they beat against each other, slowly and loudly,
 * and that reads as something being wrong. Around middle C the same chord is
 * a haze. The bass has the bottom to itself, and each chord lasts two bars
 * because the pad takes two seconds to arrive.
 */

import { BASS_VOICE, PAD_WARM, VOX_AH_OO } from "@/engine/voices";

import type { StylePack } from "../pack";

export const HAZE: StylePack = {
  id: "haze",
  name: "Haze",
  blurb: "Detuned pads, far too much reverb, and a beat somewhere underneath.",

  tempo: { min: 70, max: 80, default: 74 },
  swingDefault: 62,
  feel: "swung16",

  kitId: "brushed",

  instruments: {
    keys: PAD_WARM,
    // A voice humming, rather than the lead most other stations have. Not a
    // bell: a bell's overtones are out of tune with it by design, and over a
    // pad that reads as a wrong note.
    melody: VOX_AH_OO,
    bass: BASS_VOICE,
  },

  voicing: "cluster",
  register: "mid",
  fxId: "tape",

  moodIds: ["overcast", "paper-cranes"],
  arc: "gentle",
  mix: { space: 68, warmth: 40, drums: 48, keys: 56 },
  /** Set from the pack sheet, averaged over four seeds, to put it on the -22 dB target. */
  trimDb: -12.1,
};
