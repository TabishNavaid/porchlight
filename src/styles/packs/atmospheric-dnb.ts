/**
 * Atmospheric DnB. A fast break under a slow chord. It feels half the speed it is.
 *
 * Every element is on the fast grid and the perception is halftime, which is
 * the trick the genre is built on. The pad is doing the slow half; the break is
 * doing the fast one. Open voicing keeps the middle clear so the sub has
 * somewhere to be.
 *
 * **It was Halftime.** Measured across the fourteen-pack sheet the two came out
 * the closest pair in the set: same kit, same register, same room, both dark and
 * both empty. On paper 172 bpm breakbeat against 140 bpm halftime; in the ear
 * both perceive around 70–85, and once the sub dominates the tempo difference
 * stops being audible. What separates the two genres is not speed, it is that a
 * break is *busy* and a halftime bar is not, so this pack now says so in three
 * places: its own kit (`breaks` — short, high-tuned, no sub of its own), a
 * grammar with three times halftime's ghost budget and near-continuous hats, and
 * a bass that is a sustaining instrument rather than a sine under the kick.
 */

import { FM_HOLLOW, KEYS_FM_VOICE, PAD_GLASS } from "@/engine/voices";

import type { StylePack } from "../pack";

export const ATMOSPHERIC_DNB: StylePack = {
  id: "atmospheric-dnb",
  name: "Atmospheric DnB",
  blurb: "A fast break under a slow chord. It feels half the speed it is.",

  tempo: { min: 165, max: 175, default: 172 },
  swingDefault: 6,
  feel: "breakbeat",

  // Not the 808. The 808's tail is Halftime's instrument, and two styles cannot
  // both be built on it: `breaks` is 0.14 s to −40 dB against the 808's 1.2, and
  // makes nothing at all below 58 Hz.
  kitId: "breaks",

  instruments: {
    keys: PAD_GLASS,
    melody: KEYS_FM_VOICE,
    // Harmonicity 1 at index 3, sustaining at half: sidebands on the
    // fundamental rather than a near-sine, which is what puts the bass *above*
    // the kick instead of under it. Every other pack in the set uses the
    // wavetable bass; this is the one that cannot.
    bass: FM_HOLLOW,
  },

  voicing: "open",
  // `mid`, not `low`. The pad was down at MIDI 33 — 55 Hz — where it added a
  // sustained tone to the one band this pack is trying to give away, and a
  // sustained tone in the loudest band is also what was holding the spectral
  // flux down. Atmosphere in this genre is high and wide, not subterranean.
  register: "mid",
  fxId: "hall",

  moodIds: ["night-bus", "paper-cranes"],
  arc: "gentle",
  // Drums up and space down from where this started. A break has to be heard as
  // a pattern — at 62 the hall was washing the sixteenths into each other, which
  // is exactly the thing that made this read as atmosphere with no rhythm in it.
  mix: { space: 48, drums: 74 },
  /** Measured −21.77 dB RMS on the pack sheet; this puts it on the −22 target. */
  trimDb: -0.2,
};
