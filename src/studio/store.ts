/**
 * Studio state.
 *
 * The spec is the only state that matters — everything visible is derived from
 * it, and it is exactly what gets shared in a URL and written into a sidecar.
 * Playback position deliberately lives outside this store: it changes sixty
 * times a second and would re-render the whole page.
 */

import { create } from "zustand";

import { getMood } from "@/engine/moods";
import { parseSeed } from "@/engine/rng";
import {
  DEFAULT_SPEC, normalizeSpec, specFromParams, specToQuery,
  type ArcIntensity, type MixKey, type TrackSpec,
} from "@/engine/spec";
import type { Key } from "@/engine/theory";
import type { MoodId } from "@/engine/moods";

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
  setSeed: (seed: number | string) => void;
  rollSeed: () => void;
  loadFromQuery: (query: string) => void;
  shareQuery: () => string;
}

export const useStudio = create<StudioState>((set, get) => ({
  spec: DEFAULT_SPEC,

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
