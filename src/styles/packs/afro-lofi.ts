/**
 * Afro-lofi. A tuned log drum, a shaker, and harmony that refuses to settle.
 *
 * The log drum is what makes this recognisable within a bar, which is why the
 * kit carries it and the composer tunes it to a minor pentatonic. Quartal
 * voicing is the harmonic half: stacked fourths say neither major nor minor,
 * so nothing resolves. The kalimba is a thumb piano, not a mallet.
 *
 * **It was Chillhop.** Measured across the fourteen-pack sheet these two came
 * out the closest pair in the set, and the reason was that the pack was
 * assembled out of Chillhop's parts: the `afroLofi` kit was still boom bap's
 * kick and snare with a log drum bolted on — 54 Hz against boom bap's 60, the
 * same body length, the same saturation family — and the log drum was drawing a
 * fresh step and a fresh degree every bar, so it accented rather than played.
 * Both are fixed at the layer they belong to: `kits.ts` gives this kit a kick of
 * its own, 76 Hz and gone in 0.17 s, and `compose.ts` gives the log drum a line.
 * The register moves up with it, because a kalimba's range starts around C5 and
 * `mid` was holding it in Chillhop's.
 */

import { BASS_VOICE, MODAL_KALIMBA, MODAL_MARIMBA } from "@/engine/voices";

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
    // Struck wood over plucked wood, rather than Chillhop's lead wavetable. A
    // marimba above a kalimba above a log drum is one family of instrument
    // played in three registers, which is what this style actually is.
    melody: MODAL_MARIMBA,
    /**
     * The shared wavetable bass, and it stays — but not for want of trying.
     *
     * This is the last fixture in the pack, and the obvious replacement is
     * worse than the problem it solves.
     * because the obvious replacement is worse than the problem. `PLUCK_MUTED`
     * as a bass measured *further* from Chillhop than anything else tried —
     * and for a reason that is a defect, not a sound. `pluckBurst` sets a
     * note's level from the part of its excitation that survives a loop filter
     * cornered at twice the note, so at 65 Hz the divisor is the energy under
     * 130 Hz while the broadband half of the burst is untouched: the pack came
     * out 17 dB hotter than Chillhop in 3–10 kHz, from a *bass*, with 15 dB
     * less relative energy under 120 Hz. That is string noise, not a bassline,
     * and taking the distance it buys would be scoring the metric rather than
     * the music.
     *
     * The real fix is level calibration across register for the pluck, which
     * belongs with the voice and would move Bossa's keys too.
     */
    bass: BASS_VOICE,
  },

  voicing: "quartal",
  register: "high",
  /**
   * `room`, and the attempt to move it is worth recording.
   *
   * `close` is the obvious choice for struck wood — short reflections,
   * filterScale 1.15 — and it measured worse. It bought nothing against
   * Chillhop (1.92 against 1.91) and collapsed the distance to Bossa from 2.74
   * to 1.74, because Bossa is `close` too and the two already share a grammar.
   * With four FX profiles and fourteen packs there is no free room to move to;
   * what separates this pack from Chillhop has to be the kit and the parts, not
   * the reverb.
   */
  fxId: "room",

  // Paper Cranes rather than Late Library, which is Chillhop's. "The notes that
  // would decide are missing" is the same harmonic idea as quartal voicing, said
  // about the chord bank — and it is 0.62 brightness against Late Library's
  // 0.45, so the two packs stop sharing a filter setting as well as a bank.
  moodIds: ["paper-cranes", "late-library", "night-bus"],
  arc: "gentle",
  /**
   * The three faders that say this is not a dusty style.
   *
   * Drums up because the percussion *is* the style rather than a bed under it —
   * log drum, shaker and rim are three of the six parts, and at 64 they were
   * mixed as if they were Chillhop's hats. Warmth down because 55 puts the tape
   * filter around 4.2 kHz, which is Chillhop's sound and the reason a kalimba, a
   * marimba and a shaker were arriving with a Rhodes' top end; at 40 the corner
   * is near 5.9 kHz and the struck-wood attacks survive it. Dust and crackle
   * down for the same reason: surface noise is boom bap's signature, and leaving
   * it at the default put Chillhop's noise floor under every one of these
   * instruments.
   */
  mix: { drums: 74, warmth: 40, tapeDust: 18, crackle: 14 },
  /** Measured −25.17 dB RMS on the pack sheet; this puts it on the −22 target. */
  trimDb: 3.2,
};
