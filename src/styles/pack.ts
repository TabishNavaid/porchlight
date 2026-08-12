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
 * `tempo` is declared but the engine clamps bpm to 56–92, which five of the
 * fourteen styles are entirely outside. `tests/packs.test.ts` asserts a pack
 * gets the tempo it asked for, so the clamp fails loudly instead of silently.
 *
 * Everything else below is backed by an implementation and reachable from a
 * `TrackSpec`, which means a pack can be heard.
 */

import type { DrumKitId } from "@/engine/kits";
import type { FeelId } from "@/engine/feels";
import type { FxProfileId } from "@/engine/fx";
import type { MoodId } from "@/engine/moods";
import { DEFAULT_MIX, normalizeSpec, type ArcIntensity, type MixSpec, type TrackSpec } from "@/engine/spec";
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
  return normalizeSpec({
    seed,
    moodId: pack.moodIds[0],
    bpm: pack.tempo.default,
    swing: pack.swingDefault,
    kitId: pack.kitId,
    feel: pack.feel,
    voicing: pack.voicing,
    register: pack.register,
    fxId: pack.fxId,
    arc: pack.arc,
    mix: { ...DEFAULT_MIX, ...pack.mix },
    ...overrides,
  });
}
