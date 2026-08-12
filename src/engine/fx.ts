/**
 * The space a pack plays in.
 *
 * Every pack currently shares one FX chain, which is the last place the engine
 * makes everything sound like one record. A felt piano in a large room and a
 * Rhodes in a small dead one are different worlds playing the same notes, and
 * no amount of new synthesis reaches that — the room is not a property of the
 * instrument.
 *
 * These are the *character* settings, not the user's controls. The studio's
 * space, warmth and wobble faders still do what they did; a profile decides
 * what those faders are moving through. So `space` at 45 means one thing in a
 * small dead room and another in a hall, which is the point.
 */

export type FxProfileId = "room" | "hall" | "close" | "tape";

export const FX_PROFILE_IDS: FxProfileId[] = ["room", "hall", "close", "tape"];

export interface FxProfile {
  id: FxProfileId;
  label: string;

  /**
   * Reverb size, as the impulse's decay in seconds, and how long before it
   * starts.
   *
   * Pre-delay is the parameter people underrate: it is the gap between the
   * sound and the first reflection, and it is what tells the ear how far away
   * the walls are. A long decay with no pre-delay is a wash; the same decay
   * with 40 ms in front of it is a large room with the instrument close by.
   */
  reverbSeconds: number;
  reverbPreDelay: number;

  /**
   * Tape saturation on the melodic bus, 0–1.
   *
   * Zero is a true bypass — the curve is the identity — so a profile that wants
   * nothing here costs nothing and cannot colour the sound by accident.
   */
  saturation: number;

  /**
   * Multiplier on the cutoff the warmth fader and the mood between them ask
   * for, and the slope of that filter.
   *
   * Slope is the half that is not a volume control. At −12 dB/octave the filter
   * is a tilt and the top is still present; at −48 it is a wall, and the same
   * cutoff frequency becomes a completely different instrument.
   */
  filterScale: number;
  filterSlope: -12 | -24 | -48;

  /** Multipliers on the depth the wobble fader asks for. Tape age. */
  wowDepthScale: number;
  flutterDepthScale: number;
}

const PROFILES: Record<FxProfileId, FxProfile> = {
  /** What the engine has always done. The default, so nothing existing moves. */
  room: {
    id: "room",
    label: "Room",
    reverbSeconds: 2.9,
    reverbPreDelay: 0.022,
    saturation: 0,
    filterScale: 1,
    filterSlope: -12,
    wowDepthScale: 1,
    flutterDepthScale: 1,
  },

  /** Large and far off. Long tail, and enough pre-delay to hear the distance. */
  hall: {
    id: "hall",
    label: "Hall",
    reverbSeconds: 5.4,
    reverbPreDelay: 0.055,
    saturation: 0.12,
    filterScale: 0.86,
    filterSlope: -24,
    wowDepthScale: 0.7,
    flutterDepthScale: 0.6,
  },

  /** Small, dead, dry. A rehearsal room with carpet, not a studio. */
  close: {
    id: "close",
    label: "Close",
    reverbSeconds: 0.9,
    reverbPreDelay: 0.006,
    saturation: 0.2,
    filterScale: 1.15,
    filterSlope: -12,
    wowDepthScale: 1.3,
    flutterDepthScale: 1.4,
  },

  /** Worn tape: heavily driven, dull, and wobbling. */
  tape: {
    id: "tape",
    label: "Tape",
    reverbSeconds: 2.2,
    reverbPreDelay: 0.03,
    saturation: 0.62,
    filterScale: 0.72,
    filterSlope: -48,
    wowDepthScale: 2.2,
    flutterDepthScale: 2.6,
  },
};

export const DEFAULT_FX_ID: FxProfileId = "room";

export function getFxProfile(id: FxProfileId): FxProfile {
  return PROFILES[id];
}

export function isFxProfileId(value: unknown): value is FxProfileId {
  return typeof value === "string" && (FX_PROFILE_IDS as string[]).includes(value);
}

/**
 * A tanh saturation curve, blended with the identity by `amount`.
 *
 * At zero this is exactly `y = x`, so bypass is real rather than approximate.
 * Normalised by `tanh(drive)` so driving harder fattens the sound instead of
 * simply turning it down, which is what makes it read as tape rather than as a
 * gain stage.
 */
export function saturationCurve(amount: number, samples = 1024): Float32Array {
  const curve = new Float32Array(samples);
  const drive = 1 + amount * 9;
  const norm = Math.tanh(drive);
  for (let i = 0; i < samples; i++) {
    const x = (i / (samples - 1)) * 2 - 1;
    curve[i] = x * (1 - amount) + (Math.tanh(x * drive) / norm) * amount;
  }
  return curve;
}
