/**
 * Studio state.
 *
 * The spec is the only state that matters — everything visible is derived from
 * it, and it is exactly what gets shared in a URL and written into a sidecar.
 * Playback position deliberately lives outside this store: it changes sixty
 * times a second and would re-render the whole page.
 */

import { create } from "zustand";

import type { FeelId } from "@/engine/feels";
import type { FxProfileId } from "@/engine/fx";
import type { DrumKitId } from "@/engine/kits";
import { getMood } from "@/engine/moods";
import { parseSeed } from "@/engine/rng";
import {
  DEFAULT_SPEC, normalizeSpec, specFromParams, specToQuery,
  type ArcIntensity, type MixKey, type TrackSpec,
} from "@/engine/spec";
import type { Key } from "@/engine/theory";
import type { MoodId } from "@/engine/moods";
import type { RegisterId, VoicingStrategy } from "@/engine/voicings";
import { defaultPack, getPack, packToSpec } from "@/styles";

interface StudioState {
  spec: TrackSpec;
  /** Bumped whenever the spec changes in a way that changes the notes. */
  setSpec: (spec: TrackSpec) => void;
  setMix: (key: MixKey, value: number) => void;
  setMood: (moodId: MoodId) => void;
  setKey: (key: Key) => void;
  setBpm: (bpm: number) => void;
  setSwing: (swing: number) => void;
  setArc: (arc: ArcIntensity) => void;
  setMinutes: (minutes: number) => void;
  setLoopSafe: (loopSafe: boolean) => void;
  /** Replace everything the pack owns, keeping the seed and the length. */
  setPack: (packId: string) => void;
  /** Reset the five composition fields to what the current pack asks for. */
  resetToPack: () => void;
  setKit: (kitId: DrumKitId) => void;
  setFeel: (feel: FeelId) => void;
  setVoicing: (voicing: VoicingStrategy) => void;
  setRegister: (register: RegisterId) => void;
  setFx: (fxId: FxProfileId) => void;
  setSeed: (seed: number | string) => void;
  rollSeed: () => void;
  loadFromQuery: (query: string) => void;
  shareQuery: () => string;
}

export const useStudio = create<StudioState>((set, get) => ({
  // The default pack rather than the bare default spec: a pack is the primary
  // creative choice now, and opening the studio on a spec that belongs to none
  // would leave the shelf showing nothing selected.
  spec: packToSpec(defaultPack(), DEFAULT_SPEC.seed),

  setSpec: (spec) => set({ spec: normalizeSpec(spec) }),

  setMix: (key, value) =>
    set((state) => ({
      spec: { ...state.spec, mix: { ...state.spec.mix, [key]: Math.round(value) } },
    })),

  setMood: (moodId) =>
    set((state) => {
      const mood = getMood(moodId);
      // Nudge the tempo into the bank's range only if it is outside it, so a
      // tempo you chose on purpose is not overwritten.
      const bpm = Math.min(Math.max(state.spec.bpm, mood.bpm[0]), mood.bpm[1]);
      return { spec: { ...state.spec, moodId, bpm } };
    }),

  setKey: (key) => set((state) => ({ spec: { ...state.spec, key } })),
  setBpm: (bpm) => set((state) => ({ spec: normalizeSpec({ ...state.spec, bpm }) })),
  setSwing: (swing) => set((state) => ({ spec: { ...state.spec, swing: Math.round(swing) } })),
  setArc: (arc) => set((state) => ({ spec: { ...state.spec, arc } })),
  setMinutes: (minutes) => set((state) => ({ spec: normalizeSpec({ ...state.spec, minutes }) })),
  setLoopSafe: (loopSafe) => set((state) => ({ spec: { ...state.spec, loopSafe } })),

  /**
   * Picking a pack replaces the music and keeps the session.
   *
   * A pack owns the kit, the voices, the layout, the room, its chord banks, its
   * tempo and its own level trim — so choosing one is not a filter over what is
   * already there, it is a different piece of music. What survives is what the
   * person put in rather than what the pack decides: the seed, so the same
   * number keeps making the comparable track, and the length and loop setting,
   * because those are delivery choices they made about a file.
   */
  setPack: (packId) =>
    set((state) => {
      const pack = getPack(packId);
      if (!pack) return state;
      return {
        spec: packToSpec(pack, state.spec.seed, {
          minutes: state.spec.minutes,
          loopSafe: state.spec.loopSafe,
        }),
      };
    }),

  resetToPack: () =>
    set((state) => {
      const pack = state.spec.packId ? getPack(state.spec.packId) : undefined;
      if (!pack) return state;
      return {
        spec: {
          ...state.spec,
          kitId: pack.kitId,
          feel: pack.feel,
          voicing: pack.voicing,
          register: pack.register,
          fxId: pack.fxId,
        },
      };
    }),

  setKit: (kitId) => set((state) => ({ spec: { ...state.spec, kitId } })),
  setFeel: (feel) => set((state) => ({ spec: { ...state.spec, feel } })),
  setVoicing: (voicing) => set((state) => ({ spec: { ...state.spec, voicing } })),
  setRegister: (register) => set((state) => ({ spec: { ...state.spec, register } })),
  setFx: (fxId) => set((state) => ({ spec: { ...state.spec, fxId } })),

  setSeed: (seed) =>
    set((state) => ({
      spec: { ...state.spec, seed: typeof seed === "string" ? parseSeed(seed) : seed >>> 0 },
    })),

  rollSeed: () =>
    set((state) => ({
      spec: { ...state.spec, seed: Math.floor(Math.random() * 0xfffffff) >>> 0 },
    })),

  loadFromQuery: (query) => {
    if (!query) return;
    set({ spec: specFromParams(new URLSearchParams(query)) });
  },

  shareQuery: () => specToQuery(get().spec),
}));
