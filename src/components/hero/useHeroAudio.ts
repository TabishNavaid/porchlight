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
 * So there are two sources and one interface. Before the gesture the engine
 * renders a passage offline — which needs no gesture, is what the renderer does
 * all day, and is a real track from a real seed rather than a canned loop — and
 * the band energies are measured from it once and played back. After the
 * gesture the same numbers come from a `Tone.Analyser` on the destination, and
 * the music the visitor hears is the passage they were already watching.
 *
 * Nothing here is React state. Band energies move sixty times a second and
 * belong in a ref the drawing loop reads, not in a render.
 */

import { useCallback, useEffect, useRef, useState } from "react";

import { hashString } from "@/engine/rng";

export const BAND_COUNT = 6;
const BAND_EDGES: [number, number][] = [
  [30, 120], [120, 300], [300, 800], [800, 2000], [2000, 5000], [5000, 11000],
];

/** Cheap enough to render on idle, long enough not to hear the join. */
const PREVIEW_BARS = 8;
const PREVIEW_RATE = 22050;
const FRAMES_PER_SECOND = 30;
const FFT_SIZE = 1024;

export type HeroStatus = "waiting" | "loading" | "silent" | "playing";

/* ------------------------------------------------------------------- fft */

function fft(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wr = Math.cos(ang);
    const wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1;
      let ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const ur = re[i + k];
        const ui = im[i + k];
        const vr = re[i + k + len / 2] * cr - im[i + k + len / 2] * ci;
        const vi = re[i + k + len / 2] * ci + im[i + k + len / 2] * cr;
        re[i + k] = ur + vr;
        im[i + k] = ui + vi;
        re[i + k + len / 2] = ur - vr;
        im[i + k + len / 2] = ui - vi;
        const nr = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = nr;
      }
    }
  }
}

/**
 * Band energies over time, measured once from the rendered passage.
 *
 * Doing the analysis up front rather than per frame means the reading loop
 * costs an array index and a lerp, which is what lets this run on the landing
 * page without showing up in the performance trace.
 */
function measure(channel: Float32Array, sampleRate: number): { frames: Float32Array; count: number } {
  const hop = Math.round(sampleRate / FRAMES_PER_SECOND);
  const count = Math.max(1, Math.floor((channel.length - FFT_SIZE) / hop));
  const frames = new Float32Array(count * BAND_COUNT);
  const re = new Float64Array(FFT_SIZE);
  const im = new Float64Array(FFT_SIZE);
  const bin = (hz: number) => Math.min(FFT_SIZE / 2 - 1, Math.round((hz * FFT_SIZE) / sampleRate));

  for (let f = 0; f < count; f++) {
    const start = f * hop;
    im.fill(0);
    for (let i = 0; i < FFT_SIZE; i++) {
      const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (FFT_SIZE - 1));
      re[i] = (channel[start + i] ?? 0) * w;
    }
    fft(re, im);
    for (let b = 0; b < BAND_COUNT; b++) {
      const [lo, hi] = BAND_EDGES[b];
      let sum = 0;
      let n = 0;
      for (let k = bin(lo); k <= bin(hi); k++) {
        sum += Math.hypot(re[k], im[k]);
        n++;
      }
      // Square-rooted, the way a meter reads rather than the way a number does.
      frames[f * BAND_COUNT + b] = Math.sqrt(sum / Math.max(1, n) / (FFT_SIZE / 4));
    }
  }
  return { frames, count };
}

/* ------------------------------------------------------------------ hook */

export function useHeroAudio(enabled: boolean) {
  const [status, setStatus] = useState<HeroStatus>("waiting");
  const [seed, setSeed] = useState<number>(() => hashString("porchlight"));

  const bands = useRef<Float32Array>(new Float32Array(BAND_COUNT));
  const timeline = useRef<{ frames: Float32Array; count: number } | null>(null);
  const started = useRef(0);
  const analyser = useRef<{ getValue(): Float32Array | Float32Array[] } | null>(null);
  const player = useRef<{ start(b?: number): Promise<void>; stop(): void; dispose(): void } | null>(null);
  const smoothed = useRef<Float32Array>(new Float32Array(BAND_COUNT));

  /* ---- before the gesture: render a passage and measure it -------------- */

  useEffect(() => {
    if (!enabled) return;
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
        const channels = await renderBars(spec, 0, PREVIEW_BARS, PREVIEW_RATE, 2);
        if (cancelled) return;
        timeline.current = measure(channels[0], PREVIEW_RATE);
        started.current = performance.now();
        setStatus((s) => (s === "playing" ? s : "silent"));
      } catch (error) {
        // The page still reads without this, but a silent catch here reports
        // the same state as success and hides a broken engine, so say so.
        console.error("[porchlight] hero preview failed to render", error);
        if (!cancelled) setStatus("silent");
      }
    };

    const idle = window.requestIdleCallback
      ? window.requestIdleCallback(() => void build(), { timeout: 2500 })
      : window.setTimeout(() => void build(), 600);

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
    timeline.current = null;
    setStatus("waiting");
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
