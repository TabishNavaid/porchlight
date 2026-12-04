/**
 * Chillhop. The reference pack, and the default the studio opens on.
 *
 * Rhodes, upright bass and dusty boom bap at 70 to 85 bpm with swung
 * sixteenths. Every other pack is measured against this one, so a regression in
 * the shared engine shows up here first.
 *
 * The one thing it would want and cannot express: drum density. A dusty boom
 * bap pattern wants fewer hats and more ghosts than a Lo-fi House one, and the
 * hat stride and ghost budget are fixed weights in `composeDrums`.
 */

import { REAL_ELECTRIC_BASS, REAL_ELECTRIC_PIANO, REAL_UPRIGHT } from "@/engine/voices";

import type { StylePack } from "../pack";

export const CHILLHOP: StylePack = {
  id: "chillhop",
  name: "Chillhop",
  blurb: "Dusty drums, electric piano and a walking low end. The one that sounds like the genre.",

  tempo: { min: 70, max: 85, default: 75 },
  swingDefault: 60,
  feel: "swung16",

  // Boom bap: a 60 Hz kick falling three octaves in 25 ms, hard saturation and
  // a noise hat. The dust comes from the kit rather than from an effect.
  kitId: "boomBap",

  instruments: {
    // The FM tine rather than the additive piano. FM is what makes a Rhodes a
    // Rhodes, and harmonicity 3.2 is the ratio that gives the tine its bite.
    keys: REAL_ELECTRIC_PIANO,
    melody: REAL_UPRIGHT,
    bass: REAL_ELECTRIC_BASS,
  },

  // Spread, with the chords above the bass and under the melody.
  voicing: "spread",
  register: "mid",

  // `room` is the neutral profile. Every other pack's room is judged against
  // this one, so changing it here would move the reference.
  fxId: "room",

  moodIds: ["late-library", "two-sugars", "night-bus", "overcast"],
  arc: "gentle",
  /** Set from the pack sheet, averaged over four seeds, to put it on the -22 dB target. */
  trimDb: 2.8,
};
