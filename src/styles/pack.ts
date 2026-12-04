/**
 * Style packs: the layer above chord banks.
 *
 * A mood is a chord bank. A pack is a genre: the kit, the instruments, how
 * chords are laid out and where they sit, the room they play in, and which
 * chord banks belong to it.
 *
 * Every field below is backed by an implementation and reachable from a
 * `TrackSpec`, so a pack can be heard. A field with no implementation behind it
 * is a control that turns and does nothing, and it takes a render to notice.
 *
 * Two things a pack cannot express yet:
 *
 *  - **Density.** Melody density belongs to the chord bank (`mood.density`,
 *    read once in `composeBar`). Drum density is not a parameter at all: the
 *    extra-kick count, the ghost budget and the hat stride are fixed weights in
 *    `composeDrums`. Adding a pack-level density means threading a term into
 *    those draws, which changes every existing pattern.
 *  - **Its own arc.** A pack picks one of four presets in `arc` rather than
 *    describing how its own sections should evolve.
 *
 * `tempo` is honoured across the engine's full 50 to 180 bpm range, and
 * `tests/packs.test.ts` asserts a pack gets the tempo it declared. Without that
 * assertion `normalizeSpec` would clamp a pack asking for 140 down to the range
 * it was given and say nothing.
 */

import type { DrumKitId } from "@/engine/kits";
import type { FeelId } from "@/engine/feels";
import type { FxProfileId } from "@/engine/fx";
import type { MoodId } from "@/engine/moods";
import {
  DEFAULT_MIX, normalizeSpec,
  type ArcIntensity, type MixKey, type MixSpec, type TrackSpec,
} from "@/engine/spec";
import { trackRng } from "@/engine/rng";
import { KEYS } from "@/engine/theory";
import type { InstrumentSpec } from "@/engine/voices";
import type { RegisterId, VoicingStrategy } from "@/engine/voicings";

export interface StylePack {
  id: string;
  name: string;
  /** One plain sentence, shown to someone choosing. No jargon. */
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
   * This exists because several styles are defined by what they leave out. Felt
   * Piano is piano and room tone only, and Drone has no pulse at all; without
   * this they would be Chillhop with a quiet kit. It seeds the spec, so the
   * user's own faders still win afterwards.
   */
  mix?: Partial<MixSpec>;
  /**
   * Measured level offset for this pack, in dB. Negative is quieter.
   *
   * The third layer of level calibration, after voices (`voices.ts`) and kits
   * (`samples.ts`), and needed for the same reason both of those were. The
   * fourteen packs rendered thirteen decibels apart: Haze and Chiptune at
   * -12.9 dB RMS against Chillhop at -26.0. That leaves the loudness pass
   * finding +13 dB of makeup gain for one pack and -1 dB for another, and at
   * +13 the true-peak limiter shapes transients on half the set and idles on
   * the rest.
   *
   * Each pack is measured and trimmed onto one target. The number here is that
   * measurement, from `scripts/pack-distance.ts`. Re-run it if a pack's kit,
   * voices or faders move: a stale trim is worse than none, because it reads as
   * measured.
   *
   * It scales the source faders. There is no master gain on `MixSpec`, and
   * adding one would be a control with nothing in the interface to move it.
   * Space, warmth, wobble and duck are left alone, since they carry character
   * rather than level. Felt Piano keeps a deliberate 0, because piano and room
   * tone only is supposed to be the quiet one.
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
 * `faderGain` in `graph.ts` is `(value / 100) ^ 1.5 * dbToGain(maxDb)`. A
 * fader is therefore not a decibel scale and cannot be trimmed by adding to it.
 * Inverting the exponent is the whole content of this function: a gain factor
 * of g needs the fader multiplied by g^(2/3), which is 10^(dB / 30).
 */
function faderTrim(value: number, trimDb: number): number {
  return value * Math.pow(10, trimDb / 30);
}

/**
 * A pack plus a seed is a track.
 *
 * Everything a pack owns lands on the spec except the instruments. The spec has
 * no field for those; they are passed to `buildGraph` as an option. That
 * asymmetry is worth knowing about, because a shared URL carries the pack's
 * kit, voicing, register, room and chord bank without its voices, so a link to
 * a pack track reopens with the default instruments.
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

/**
 * A pack plus a seed is a track that sounds like nobody else's.
 *
 * `packToSpec` gives every seed the pack's first chord bank, its default tempo
 * and the key of A, which is right for the studio, where those are controls
 * with a starting position. It is wrong for a radio. Fourteen stations that
 * are all in A, each at one tempo on one set of chords, are fourteen tracks,
 * and a listener who has heard twenty minutes of a station has heard the
 * station.
 *
 * So the seed chooses the rest: one of the twelve keys, a tempo anywhere in
 * the pack's own range, one of the chord banks the pack owns, and a little
 * more or less swing. All of it is drawn from the seed and nothing else, so
 * the same seed and pack give the same track on any machine, and a shared
 * link does not have to carry any of it. Anything named in `overrides` wins,
 * which is how a link that does carry a key or a tempo still gets them.
 */
export function stationSpec(pack: StylePack, seed: number, overrides: Partial<TrackSpec> = {}): TrackSpec {
  const rng = trackRng(seed, STATION_STREAM);
  // Drawn in a fixed order, whether or not an override will replace them, so
  // adding an override never changes what the others come out as.
  const key = KEYS[Math.floor(rng() * KEYS.length)];
  const bpm = Math.round(pack.tempo.min + rng() * (pack.tempo.max - pack.tempo.min));
  const moodId = pack.moodIds[Math.floor(rng() * pack.moodIds.length)];
  const swing = Math.max(0, Math.min(100, Math.round(pack.swingDefault + (rng() - 0.5) * 14)));
  return packToSpec(pack, seed, { key, bpm, moodId, swing, ...overrides });
}

/** The stream the station's choices are drawn from. Any number nothing else uses. */
const STATION_STREAM = 9173;
