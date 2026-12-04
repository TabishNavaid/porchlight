/**
 * Atmospheric DnB. A fast break under a slow chord. It feels half the speed it is.
 *
 * Every element is on the fast grid and the perception is halftime, which is
 * the trick the genre is built on. The pad is doing the slow half; the break is
 * doing the fast one. Open voicing keeps the middle clear so the sub has
 * somewhere to be.
 *
 * Keeping it distinct from Halftime takes work. On paper this is 172 bpm
 * breakbeat against 140 bpm halftime, but both perceive around 70 to 85, and
 * once the sub dominates, the tempo difference stops being audible. What
 * separates the two genres is density: a break is busy and a halftime bar is
 * empty. Three things carry that here. The kit is `breaks`, which is short,
 * high-tuned and makes no sub of its own. The grammar runs three times
 * halftime's ghost budget with near-continuous hats. The bass sustains instead
 * of sitting as a sine under the kick.
 */

import { FM_HOLLOW, PAD_GLASS, REAL_ELECTRIC_PIANO } from "@/engine/voices";

import type { StylePack } from "../pack";

export const ATMOSPHERIC_DNB: StylePack = {
  id: "atmospheric-dnb",
  name: "Atmospheric DnB",
  blurb: "A fast break under a slow chord. It feels half the speed it is.",

  tempo: { min: 165, max: 175, default: 172 },
  swingDefault: 6,
  feel: "breakbeat",

  // Not the 808, whose long tail is Halftime's instrument. `breaks` decays to
  // -40 dB in 0.14 s against the 808's 1.2 s, and makes nothing below 58 Hz.
  kitId: "breaks",

  instruments: {
    keys: PAD_GLASS,
    melody: REAL_ELECTRIC_PIANO,
    // Harmonicity 1 at index 3, sustaining at half. The sidebands on the
    // fundamental put the bass above the kick rather than under it. Every other
    // pack uses the wavetable bass; this one needs the harmonics.
    bass: FM_HOLLOW,
  },

  voicing: "open",
  // `mid` rather than `low`. At `low` the pad reaches MIDI 33, which is 55 Hz,
  // adding a sustained tone to the one band this pack is trying to leave to the
  // bass. A sustained tone in the loudest band also holds the spectral flux
  // down. Atmosphere in this genre sits high and wide.
  register: "mid",
  fxId: "hall",

  moodIds: ["night-bus", "paper-cranes"],
  arc: "gentle",
  // A break has to be heard as a pattern. At space 62 the hall washes the
  // sixteenths into each other and the result reads as atmosphere with no
  // rhythm in it.
  mix: { space: 48, drums: 74 },
  /** Set from the pack sheet, averaged over four seeds, to put it on the -22 dB target. */
  trimDb: -0.4,
};
