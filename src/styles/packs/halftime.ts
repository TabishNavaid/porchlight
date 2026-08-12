/**
 * Halftime. The second pack, chosen because it shares almost nothing with the
 * first.
 *
 * Different grammar (one snare on 3, not a backbeat), different kit (808 sub,
 * not boom bap), different room (hall, not room), different chord layout (open,
 * not spread). If this and Chillhop are not obviously different pieces of music
 * from the same seed, the pack layer is decoration.
 *
 * Tempo is SPEC-V2's, now that it can be: 130–150, default 140. A halftime
 * grammar at 140 reads as 70 to the ear, which is the trick the style is built
 * on — and it is a genuinely different thing from the same grammar at 90, which
 * is what this pack had to settle for while `BPM_RANGE` stopped at 92.
 */

import { BASS_VOICE, KEYS_FM_VOICE, PAD_WARM } from "@/engine/voices";

import type { StylePack } from "../pack";

export const HALFTIME: StylePack = {
  id: "halftime",
  name: "Halftime",
  blurb: "A deep sub kick, one snare a long way after it, and a lot of air in between.",

  tempo: { min: 130, max: 150, default: 140 },
  swingDefault: 12,
  feel: "halftime",

  // The 808: 45 Hz, two octaves in 60 ms, ringing for 1.2 s. The kit is the
  // genre — a boom bap kick under this grammar is just a slow boom bap.
  kitId: "sub808",

  instruments: {
    keys: PAD_WARM,
    melody: KEYS_FM_VOICE,
    bass: BASS_VOICE,
  },

  // Wide space: open voicing leaves a hole in the middle for the sub, and the
  // hall's 5.4 s tail with 55 ms of pre-delay puts the walls a long way off.
  voicing: "open",
  register: "low",
  fxId: "hall",

  moodIds: ["overcast", "night-bus"],
  arc: "gentle",
  /** Measured −21.78 dB RMS on the pack sheet; this puts it on the −22 target. */
  trimDb: -0.2,
};
