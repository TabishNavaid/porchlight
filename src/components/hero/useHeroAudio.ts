"use client";

/**
 * The engine, running on the landing page.
 *
 * The brief asks for audio-reactive visuals from a live analyser while the
 * visitor reads, muted until they ask for sound. Those two things are in
 * tension: a browser will not let an AudioContext advance before a gesture, so
 * before the visitor clicks anything there is no audio clock and an analyser
 * tapping the destination returns silence forever.
 *
 * So there are three sources and one interface.
 *
 * The opening passage's band energies are measured ahead of time, by
 * `scripts/hero-timeline.ts`, from a real render of the seed the page opens on.
 * They are the engine's own numbers — the same arithmetic in `bands.ts` that
 * measures the live ones — but they cost the tab nothing, so the hero moves on
 * its first frame instead of after a second of blocking work nobody asked for.
 * The engine is a pure function of the seed, so there is nothing to compute in
 * the tab that is not already known.
 *
 * Ask for a different seed and it renders that one here, offline, on idle — a
 * gesture is a reasonable moment to spend a thread. Press play and the numbers
 * come from a `Tone.Analyser` on the destination instead, and the music is the
 * passage that was already moving.
 *
 * Nothing here is React state. Band energies move sixty times a second and
 * belong in a ref the drawing loop reads, not in a render.
 */

import { useCallback, useEffect, useRef, useState } from "react";

import {
  BAND_COUNT, BAND_EDGES, FFT_SIZE, FRAMES_PER_SECOND,
  PREVIEW_BARS, PREVIEW_CHUNK_BARS, PREVIEW_RATE,
  measure, unpackTimeline, type BandTimeline,
} from "@/components/hero/bands";
import { HERO_SEED, HERO_TIMELINE } from "@/content/hero-timeline";

export { BAND_COUNT };

/**
 * There is no "waiting" any more. It existed for the second or two before the
 * first render finished, and the shipped timeline removed that state entirely —
 * the hero is generating and muted from the first frame.
 */
export type HeroStatus = "loading" | "silent" | "playing";

/* ------------------------------------------------------------------ hook */

export function useHeroAudio(enabled: boolean) {
  // Muted, not waiting: there is a passage to show before anything is asked of
  // the engine, so there is no state in which this page has nothing to say.
  const [status, setStatus] = useState<HeroStatus>("silent");
  const [seed, setSeed] = useState<number>(HERO_SEED);

  const bands = useRef<Float32Array>(new Float32Array(BAND_COUNT));

  /**
   * Unpacked on the first render rather than in an effect, so the very first
   * frame the drawing loop asks for already has numbers behind it — which is
   * the whole point of shipping them. Decoding 3 kB of base64 is not work worth
   * deferring, and the clock starts with it so the passage opens at its first
   * frame rather than wherever `now % count` happens to land.
   */
  const [opening] = useState(() => ({
    timeline: unpackTimeline(HERO_TIMELINE),
    started: performance.now(),
  }));

  const timeline = useRef<BandTimeline>(opening.timeline);
  const started = useRef(opening.started);
  const analyser = useRef<{ getValue(): Float32Array | Float32Array[] } | null>(null);
  const player = useRef<{ start(b?: number): Promise<void>; stop(): void; dispose(): void } | null>(null);
  const smoothed = useRef<Float32Array>(new Float32Array(BAND_COUNT));

  /* ---- a seed we have no timeline for: render one, on idle --------------- */

  useEffect(() => {
    if (!enabled) return;
    /**
     * The opening seed is already measured and shipped, so the common case —
     * someone arrives, reads, and leaves — never runs the engine at all. This
     * only runs because a visitor asked for a different track, which is both a
     * gesture and a moment where a little work is expected.
     */
    if (seed === HERO_SEED) return;

    let cancelled = false;

    const build = async () => {
      setStatus("loading");
      try {
        const [{ renderBars }, { normalizeSpec, DEFAULT_SPEC, DEFAULT_MIX }] = await Promise.all([
          import("@/render/offline"),
          import("@/engine/spec"),
        ]);
        if (cancelled) return;
        const spec = normalizeSpec({
          ...DEFAULT_SPEC,
          seed,
          minutes: 20,
          mix: { ...DEFAULT_MIX, rain: 0 },
        });

        /**
         * A bar at a time, yielding in between. The total work is the same;
         * what changes is that it arrives as several short tasks instead of one
         * long one, so a click during the render is answered rather than
         * queued behind it.
         */
        const pieces: BandTimeline[] = [];
        for (let bar = 0; bar < PREVIEW_BARS; bar += PREVIEW_CHUNK_BARS) {
          const last = bar + PREVIEW_CHUNK_BARS >= PREVIEW_BARS;
          const channels = await renderBars(
            spec,
            bar,
            Math.min(bar + PREVIEW_CHUNK_BARS, PREVIEW_BARS),
            PREVIEW_RATE,
            last ? 2 : 0,
          );
          if (cancelled) return;
          pieces.push(measure(channels[0], PREVIEW_RATE));
          await new Promise((resolve) => setTimeout(resolve, 0));
          if (cancelled) return;
        }

        const count = pieces.reduce((total, piece) => total + piece.count, 0);
        const frames = new Float32Array(count * BAND_COUNT);
        let at = 0;
        for (const piece of pieces) {
          frames.set(piece.frames, at);
          at += piece.count * BAND_COUNT;
        }

        timeline.current = { frames, count };
        started.current = performance.now();
        setStatus((s) => (s === "playing" ? s : "silent"));
      } catch (error) {
        // The page still reads without this, but a silent catch here reports
        // the same state as success and hides a broken engine, so say so.
        console.error("[porchlight] hero preview failed to render", error);
        if (!cancelled) setStatus("silent");
      }
    };

    // On idle, not on a timer. There is nothing to keep out of the way of any
    // more — the page is long since interactive by the time anyone clicks.
    const idle = window.requestIdleCallback
      ? window.requestIdleCallback(() => void build(), { timeout: 2000 })
      : window.setTimeout(() => void build(), 0);

    return () => {
      cancelled = true;
      if (window.cancelIdleCallback) window.cancelIdleCallback(idle as number);
      else window.clearTimeout(idle as number);
    };
  }, [enabled, seed]);

  useEffect(() => () => {
    player.current?.dispose();
    player.current = null;
  }, []);

  /* ---- the gesture: real audio, and the analyser moves to the graph ----- */

  const unmute = useCallback(async () => {
    const Tone = await import("tone");
    const { LivePlayer } = await import("@/studio/player");
    const { normalizeSpec, DEFAULT_SPEC, DEFAULT_MIX } = await import("@/engine/spec");

    await Tone.start();
    const node = new Tone.Analyser("fft", FFT_SIZE / 2);
    Tone.getDestination().connect(node);
    analyser.current = node;

    const spec = normalizeSpec({ ...DEFAULT_SPEC, seed, minutes: 20, mix: { ...DEFAULT_MIX, rain: 0 } });
    const live = new LivePlayer(spec);
    player.current = live;
    await live.start(0);
    setStatus("playing");
  }, [seed]);

  const mute = useCallback(() => {
    player.current?.dispose();
    player.current = null;
    analyser.current = null;
    started.current = performance.now();
    setStatus("silent");
  }, []);

  const nextSeed = useCallback(() => {
    player.current?.dispose();
    player.current = null;
    analyser.current = null;
    /**
     * The old timeline keeps running while the new one is worked out. Clearing
     * it here used to drop the hero to a flat line for the length of a render,
     * which read as the page breaking rather than as it thinking.
     */
    setStatus("loading");
    setSeed(() => (Math.floor(Math.random() * 0xfffffff) >>> 0) || 1);
  }, []);

  /**
   * Fill `bands` for this frame. Called from the drawing loop, so it allocates
   * nothing and returns nothing.
   */
  const read = useCallback((now: number) => {
    const out = bands.current;
    const live = analyser.current;

    if (live) {
      const raw = live.getValue();
      const value = (ArrayBuffer.isView(raw) ? raw : raw[0]) as Float32Array;
      const size = value.length;
      const rate = 44100;
      for (let b = 0; b < BAND_COUNT; b++) {
        const [lo, hi] = BAND_EDGES[b];
        const from = Math.min(size - 1, Math.round((lo * size * 2) / rate));
        const to = Math.min(size - 1, Math.round((hi * size * 2) / rate));
        let sum = 0;
        for (let k = from; k <= to; k++) {
          // Tone reports dBFS; a linear amplitude is what the drawing wants.
          sum += Math.pow(10, value[k] / 20);
        }
        out[b] = Math.min(1, (sum / Math.max(1, to - from + 1)) * 14);
      }
    } else {
      const line = timeline.current;
      if (!line) {
        out.fill(0);
      } else {
        const elapsed = ((now - started.current) / 1000) * FRAMES_PER_SECOND;
        const f = ((elapsed % line.count) + line.count) % line.count;
        const a = Math.floor(f);
        const b2 = (a + 1) % line.count;
        const t = f - a;
        for (let b = 0; b < BAND_COUNT; b++) {
          const lo = line.frames[a * BAND_COUNT + b];
          const hi = line.frames[b2 * BAND_COUNT + b];
          out[b] = Math.min(1, (lo + (hi - lo) * t) * 9);
        }
      }
    }

    // One shared smoothing, so a dropped frame does not read as a flicker.
    const s = smoothed.current;
    for (let b = 0; b < BAND_COUNT; b++) {
      s[b] += (out[b] - s[b]) * (out[b] > s[b] ? 0.45 : 0.12);
      out[b] = s[b];
    }
  }, []);

  return { bands, read, status, seed, unmute, mute, nextSeed };
}
