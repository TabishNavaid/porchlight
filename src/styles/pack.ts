/**
 * Style packs: the layer above moods.
 *
 * A mood is a chord bank. A pack is a genre — the kit, the instruments, how
 * chords are laid out and where, the room they play in, and which chord banks
 * belong to it. SPEC-V2 §3 is the target shape.
 *
 * **This type deliberately omits two fields SPEC-V2 §3 lists, because nothing
 * implements them.** A pack field with no implementation is a knob that turns
 * and does nothing, and this codebase has now shipped that failure five times
 * (see ENGINEERING.md). They are named here rather than declared:
 *
 *  - `density: { drums, melody, texture }` — melody density exists but belongs
 *    to the *mood* (`mood.density`, read once in `composeBar`), not to a pack
 *    or a spec. Drum density is not a parameter at all: the extra-kick count,
 *    the ghost budget and the hat stride are fixed weights in `composeDrums`.
 *    Texture density does not exist. Adding this means a density term threaded
 *    into those draws, which changes every existing pattern.
 *
 *
 * `arcBehaviour` is here as `arc`, which is honest but smaller than SPEC-V2
 * intends: a pack picks one of four presets rather than describing its own.
 *
 * `tempo` is declared and now reachable — `BPM_RANGE` is 50–180, widened for
 * the five styles that were entirely outside the old 56–92. `tests/packs.test.ts`
 * asserts a pack gets the tempo it asked for, so a future narrowing fails loudly
 * instead of silently clamping.
 *
 * Everything else below is backed by an implementation and reachable from a
 * `TrackSpec`, which means a pack can be heard.
 */

import type { DrumKitId } from "@/engine/kits";
import type { FeelId } from "@/engine/feels";
import type { FxProfileId } from "@/engine/fx";
import type { MoodId } from "@/engine/moods";
import {
  DEFAULT_MIX, normalizeSpec,
  type ArcIntensity, type MixKey, type MixSpec, type TrackSpec,
} from "@/engine/spec";
import type { InstrumentSpec } from "@/engine/voices";
import type { RegisterId, VoicingStrategy } from "@/engine/voicings";

export interface StylePack {
  id: string;
  name: string;
  /** One plain sentence. No jargon — this is shown to someone choosing. */
  blurb: string;

  tempo: { min: number; max: number; default: number };
  /** 0 rigid, 100 off-beats half a step late. Applied on top of the feel. */
  swingDefault: number;
  /** The rhythm grammar. Six generators; see `feels.ts`. */
  feel: FeelId;

  /** Which drum kit plays the pattern. */
  kitId: DrumKitId;
  /** Which voices play chords, bass and melody. */
  instruments: InstrumentSpec;
  /** How chords are laid out, and where they sit. */
  voicing: VoicingStrategy;
  register: RegisterId;
  /** The room. */
  fxId: FxProfileId;
  /** Chord banks valid for this style. The first is the default. */
  moodIds: readonly MoodId[];
  /** How sections evolve. One of four presets, not a description. */
  arc: ArcIntensity;
  /**
   * Fader positions this style needs, merged over the defaults.
   *
   * Not a mixing desk for packs — it is here because several styles are defined
   * by what they leave out. Felt Piano is "piano and room tone only" and Drone
   * has no pulse at all; without this they would be Chillhop with a quiet kit.
   * The user's own faders still win afterwards, because this only seeds the
   * spec.
   */
  mix?: Partial<MixSpec>;
  /**
   * Measured level offset for this pack, in dB. Negative is quieter.
   *
   * The third layer of level calibration, after voices (`voices.ts`) and kits
   * (`samples.ts`), and needed for the same reason both of those were: the
   * fourteen packs rendered thirteen decibels apart. Haze and Chiptune came in
   * at −12.9 dB RMS and Chillhop at −26.0, which is not a mixing preference, it
   * is the same music arriving at two different jobs — the loudness pass then
   * has to find +13 dB of makeup gain for one pack and −1 for another, and at
   * +13 the true-peak limiter is shaping transients on half the set and idling
   * on the rest.
   *
   * So each pack is measured and trimmed onto one target. The number here is
   * that measurement, from `scripts/pack-distance.ts` — re-run it if a pack's
   * kit, voices or faders move, because a stale trim is worse than none.
   *
   * It scales the source faders, not a master gain: there is no master on
   * `MixSpec`, and adding one would be a control with no fader for it. Space,
   * warmth, wobble and duck are left alone — they are character, not level.
   * Felt Piano keeps a deliberate 0: "piano and room tone only" is supposed to
   * be the quiet one.
   */
  trimDb?: number;
}

/** Faders that carry level rather than character. The trim scales these. */
export const TRIMMED_FADERS: MixKey[] = [
  "keys", "bass", "melody", "drums", "tapeDust", "crackle", "rain",
];

/**
 * A dB trim, as a multiplier on a fader position.
 *
 * `faderGain` in `graph.ts` is `(value / 100) ^ 1.5 * dbToGain(maxDb)`, so a
 * fader is not a decibel scale and cannot be trimmed by adding to it. Inverting
 * the exponent is the whole content of this function: a gain factor of g needs
 * the fader multiplied by g^(2/3), which is 10^(dB / 30).
 */
function faderTrim(value: number, trimDb: number): number {
  return value * Math.pow(10, trimDb / 30);
}

/**
 * A pack plus a seed is a track.
 *
 * Everything a pack owns lands on the spec except the instruments, which the
 * spec has no field for — they are passed to `buildGraph` as an option. That
 * asymmetry is worth knowing about: a shared URL carries the pack's kit,
 * voicing, register, FX and mood but *not* its voices, so a link to a pack
 * track currently reopens with the default instruments.
 */
export function packToSpec(pack: StylePack, seed: number, overrides: Partial<TrackSpec> = {}): TrackSpec {
  const mix: MixSpec = { ...DEFAULT_MIX, ...pack.mix };
  if (pack.trimDb) {
    for (const key of TRIMMED_FADERS) mix[key] = faderTrim(mix[key], pack.trimDb);
  }

  return normalizeSpec({
    seed,
    packId: pack.id,
    moodId: pack.moodIds[0],
    bpm: pack.tempo.default,
    swing: pack.swingDefault,
    kitId: pack.kitId,
    feel: pack.feel,
    voicing: pack.voicing,
    register: pack.register,
    fxId: pack.fxId,
    arc: pack.arc,
    mix,
    ...overrides,
  });
}
