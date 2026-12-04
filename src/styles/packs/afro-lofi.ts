/**
 * Afro-lofi. A tuned log drum, a shaker, and harmony that refuses to settle.
 *
 * The log drum is what makes this recognisable within a bar, which is why the
 * kit carries it and the composer tunes it to a minor pentatonic. Quartal
 * voicing is the harmonic half: stacked fourths say neither major nor minor, so
 * nothing resolves. The kalimba is a thumb piano rather than a mallet.
 *
 * Three things keep it away from Chillhop, and all three had to be deliberate.
 * The kit has a kick of its own (76 Hz, gone in 0.17 s) instead of boom bap's
 * with a log drum added to it. The log drum plays a repeating line rather than
 * drawing a fresh step and degree every bar. The register sits high, because a
 * kalimba's range starts around C5 and `mid` holds it in Chillhop's.
 */

import { REAL_ELECTRIC_BASS, REAL_KALIMBA, REAL_MARIMBA } from "@/engine/voices";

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
    keys: REAL_KALIMBA,
    // Struck wood over plucked wood, rather than Chillhop's lead wavetable. A
    // marimba above a kalimba above a log drum is one family of instrument
    // played in three registers, which is what this style actually is.
    melody: REAL_MARIMBA,
    /**
     * The shared wavetable bass. `PLUCK_MUTED` is the obvious alternative for
     * this style and it is currently unusable at bass register.
     *
     * `pluckBurst` sets a note's level from the part of its excitation that
     * survives a loop filter cornered at twice the note. At 65 Hz that divisor
     * is the energy under 130 Hz, while the broadband half of the burst is
     * untouched, so the pack rendered 17 dB hotter than Chillhop in 3 to 10 kHz
     * from a bass part, with 15 dB less relative energy under 120 Hz. Fixing it
     * means calibrating the pluck across register, which would move Bossa's
     * keys as well.
     */
    bass: REAL_ELECTRIC_BASS,
  },

  voicing: "quartal",
  register: "high",
  /**
   * `room`, and moving it makes things worse.
   *
   * `close` is the obvious choice for struck wood, with short reflections and
   * filterScale 1.15. Measured, it bought nothing against Chillhop (1.92
   * against 1.91) and collapsed the distance to Bossa from 2.74 to 1.74, since
   * Bossa is `close` too and the two already share a grammar. Four room
   * profiles across fourteen packs leaves nowhere free to move to. What
   * separates this pack from Chillhop is the kit and the parts.
   */
  fxId: "room",

  // Paper Cranes rather than Late Library, which is Chillhop's. A bank whose
  // deciding notes are missing is the same harmonic idea as quartal voicing,
  // said about the chords. It also carries 0.62 brightness against Late
  // Library's 0.45, so the two packs stop sharing a filter setting as well.
  moodIds: ["paper-cranes", "late-library", "night-bus"],
  arc: "gentle",
  /**
   * The three faders that say this is not a dusty style.
   *
   * Drums up because the percussion carries this style rather than sitting
   * under it: log drum, shaker and rim are three of the six parts, and at 64
   * they mix like Chillhop's hats. Warmth down because 55 puts the tape filter
   * around 4.2 kHz, which is Chillhop's sound and gives a kalimba, a marimba
   * and a shaker the top end of a Rhodes; at 40 the corner sits near 5.9 kHz
   * and the struck-wood attacks survive it. Dust and crackle down for the same
   * reason: surface noise is boom bap's signature, and the default puts
   * Chillhop's noise floor under every one of these instruments.
   */
  mix: { drums: 74, warmth: 40, tapeDust: 18, crackle: 14 },
  /** Set from the pack sheet, averaged over four seeds, to put it on the -22 dB target. */
  trimDb: 1.6,
};
