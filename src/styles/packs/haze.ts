/**
 * Haze. Detuned pads, far too much reverb, and a beat somewhere underneath.
 *
 * Shoegaze-adjacent: the pad and the room are the song and the drums are
 * furniture, so they sit ten points down. Cluster voicing in a low register
 * through a tape profile is deliberately muddy — this is the one pack where
 * that is the goal rather than a fault.
 *
 * The keys fader sits well down because of it: a sustaining pad, cluster
 * voicing and a low register put several notes a tone apart on top of each
 * other, and at 72 the raw mix peaked at 1.03 before the limiter ever saw it.
 */

import { BASS_VOICE, MELODY_VOICE, PAD_WARM } from "@/engine/voices";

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
    melody: MELODY_VOICE,
    bass: BASS_VOICE,
  },

  voicing: "cluster",
  register: "low",
  fxId: "tape",

  moodIds: ["overcast", "paper-cranes"],
  arc: "gentle",
  mix: { space: 68, warmth: 40, drums: 48, keys: 56 },
  /** Measured −12.92 dB RMS on the pack sheet; this puts it on the −22 target. */
  trimDb: -9.8,
};
