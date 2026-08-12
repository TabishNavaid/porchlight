/**
 * Chillhop. The default, and the first pack built.
 *
 * Chosen first deliberately: it is the closest thing to what the engine already
 * did, so anything that regresses is obvious against a year of listening rather
 * than against a new sound nobody has heard. SPEC-V2 §3 gives it 70–85 bpm,
 * swung sixteenths, "Rhodes, upright bass, dusty boom bap".
 *
 * Everything here is a field with an implementation behind it. What Chillhop
 * cannot say yet, and would want to:
 *
 *  - `feel: "swung16"` — approximated by `swingDefault: 60`. For this style the
 *    approximation is close, because swung sixteenths *are* mostly a swing
 *    number. It will not be close for Bossa or Halftime.
 *  - `density` — the drums here are whatever `composeDrums` draws. A dusty boom
 *    bap pattern wants fewer hats and more ghosts than a Lo-fi House one, and
 *    that is not expressible.
 */

import { KEYS_FM_VOICE, BASS_VOICE, MELODY_VOICE } from "@/engine/voices";

import type { StylePack } from "../pack";

export const CHILLHOP: StylePack = {
  id: "chillhop",
  name: "Chillhop",
  blurb: "Dusty drums, electric piano and a walking low end. The one that sounds like the genre.",

  tempo: { min: 70, max: 85, default: 75 },
  swingDefault: 60,

  // Boom bap: 60 Hz kick falling three octaves in 25 ms, hard saturation, a
  // noise hat. The dusty part is the kit, not an effect over the top of it.
  kitId: "boomBap",

  instruments: {
    // The tine rather than the additive piano: FM is what makes a Rhodes a
    // Rhodes, and harmonicity 3.2 is the tine that was already measured good.
    keys: KEYS_FM_VOICE,
    melody: MELODY_VOICE,
    bass: BASS_VOICE,
  },

  // Spread is the original algorithm and SPEC-V2 §6 assigns it to Chillhop.
  // Mid register: chords above the bass and under the melody.
  voicing: "spread",
  register: "mid",

  // `room` is what the engine has always done. Any other profile here would
  // make a regression against the old sound impossible to read.
  fxId: "room",

  moodIds: ["late-library", "two-sugars", "night-bus", "overcast"],
  arc: "gentle",
};
