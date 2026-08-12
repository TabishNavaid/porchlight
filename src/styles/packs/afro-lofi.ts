/**
 * Afro-lofi. A tuned log drum, a shaker, and harmony that refuses to settle.
 *
 * The log drum is what makes this recognisable within a bar, which is why the
 * kit carries it and the composer tunes it to a minor pentatonic. Quartal
 * voicing is the harmonic half: stacked fourths say neither major nor minor,
 * so nothing resolves. The kalimba is a thumb piano, not a mallet.
 */

import { BASS_VOICE, MELODY_VOICE, MODAL_KALIMBA } from "@/engine/voices";

import type { StylePack } from "../pack";

export const AFRO_LOFI: StylePack = {
  id: "afro-lofi",
  name: "Afro-lofi",
  blurb: "A tuned log drum, a shaker, and harmony that refuses to settle.",

  tempo: { min: 108, max: 115, default: 112 },
  swingDefault: 26,
  feel: "bossa",

  kitId: "afroLofi",

  instruments: {
    keys: MODAL_KALIMBA,
    melody: MELODY_VOICE,
    bass: BASS_VOICE,
  },

  voicing: "quartal",
  register: "mid",
  fxId: "room",

  moodIds: ["late-library", "night-bus"],
  arc: "gentle",
};
