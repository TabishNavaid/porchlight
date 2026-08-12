/**
 * Halftime. The second pack, chosen because it shares almost nothing with the
 * first.
 *
 * Different grammar (one snare on 3, not a backbeat), different kit (808 sub,
 * not boom bap), different room (hall, not room), different chord layout (open,
 * not spread). If this and Chillhop are not obviously different pieces of music
 * from the same seed, the pack layer is decoration.
 *
 * **Tempo is the compromise here, and it is visible rather than silent.**
 * SPEC-V2 §3 gives Halftime 130–150 bpm. The engine's `BPM_RANGE` is 56–92, so
 * 140 would be clamped to 92 with nothing said — five of the fourteen styles
 * are entirely outside that range and four more are clipped. Rather than
 * declare a tempo the pack cannot have, this asks for 90, which a halftime
 * grammar reads as 45 and is musically the same idea. Widening `BPM_RANGE` is
 * its own change: it moves the studio slider, the glossary text and the
 * clamping of every existing spec.
 */

import { BASS_VOICE, KEYS_FM_VOICE, PAD_WARM } from "@/engine/voices";

import type { StylePack } from "../pack";

export const HALFTIME: StylePack = {
  id: "halftime",
  name: "Halftime",
  blurb: "A deep sub kick, one snare a long way after it, and a lot of air in between.",

  tempo: { min: 84, max: 92, default: 90 },
  swingDefault: 20,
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
};
