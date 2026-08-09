/**
 * Deterministic one-shot and texture synthesis.
 *
 * Nothing here is a recording. Every buffer is computed from arithmetic and a
 * seeded RNG, which matters for two separate reasons:
 *
 *  1. Licensing. There is no sampled material anywhere in the output, so
 *     nothing can be matched by Content ID.
 *  2. Determinism. Tone.js seeds its own noise sources and its reverb impulse
 *     with `Math.random()`, so two sessions would produce different files from
 *     the same seed. We never use them; we build our own from `mulberry32`.
 *
 * These are plain Float32Arrays. Turning them into AudioBuffers is the graph's
 * job, so this module stays testable without an audio context.
 */

import { mulberry32, type Rng } from "./rng";

/* ------------------------------------------------------------ tiny filters */

/** One-pole lowpass coefficient for a cutoff in Hz. */
function onePole(cutoffHz: number, sampleRate: number): number {
  return 1 - Math.exp((-2 * Math.PI * cutoffHz) / sampleRate);
}

function lowpassInPlace(data: Float32Array, cutoffHz: number, sampleRate: number, passes = 1): void {
  const a = onePole(cutoffHz, sampleRate);
  for (let p = 0; p < passes; p++) {
    let y = 0;
    for (let i = 0; i < data.length; i++) {
      y += (data[i] - y) * a;
      data[i] = y;
    }
  }
}

function highpassInPlace(data: Float32Array, cutoffHz: number, sampleRate: number): void {
  const a = onePole(cutoffHz, sampleRate);
  let y = 0;
  for (let i = 0; i < data.length; i++) {
    y += (data[i] - y) * a;
    data[i] -= y;
  }
}

function white(rng: Rng, length: number): Float32Array {
  const out = new Float32Array(length);
  for (let i = 0; i < length; i++) out[i] = rng() * 2 - 1;
  return out;
}

/** Normalise to a target peak. Keeps every kit piece in a predictable range. */
function normalize(data: Float32Array, peak = 1): Float32Array {
  let max = 0;
  for (let i = 0; i < data.length; i++) {
    const a = Math.abs(data[i]);
    if (a > max) max = a;
  }
  if (max > 0) {
    const g = peak / max;
    for (let i = 0; i < data.length; i++) data[i] *= g;
  }
  return data;
}

/** Short fade at the tail so a truncated buffer cannot click. */
function fadeOut(data: Float32Array, samples: number): void {
  const n = Math.min(samples, data.length);
  for (let i = 0; i < n; i++) {
    data[data.length - n + i] *= 1 - i / n;
  }
}

/* -------------------------------------------------------------- drum voices */

export type DrumVoice = "kick" | "snare" | "ghost" | "hat" | "openhat" | "rim";

/**
 * A soft, round kick: a sine whose pitch drops fast from 115 Hz to 44 Hz, with
 * a very short filtered click on the front so it reads through a phone speaker.
 */
function kick(rng: Rng, sr: number): Float32Array {
  const len = Math.floor(sr * 0.7);
  const out = new Float32Array(len);
  const f0 = 118;
  const f1 = 44;
  const pitchTau = 0.045;
  const ampTau = 0.16;
  let phase = 0;
  for (let i = 0; i < len; i++) {
    const t = i / sr;
    const f = f1 + (f0 - f1) * Math.exp(-t / pitchTau);
    phase += (2 * Math.PI * f) / sr;
    const amp = Math.exp(-t / ampTau) * (1 - Math.exp(-t / 0.002));
    out[i] = Math.sin(phase) * amp;
  }
  const click = white(rng, Math.floor(sr * 0.006));
  lowpassInPlace(click, 2600, sr);
  for (let i = 0; i < click.length; i++) {
    out[i] += click[i] * 0.35 * Math.exp(-(i / sr) / 0.0015);
  }
  fadeOut(out, Math.floor(sr * 0.02));
  return normalize(out, 0.98);
}

/**
 * Snare: a band of noise plus two quiet tones for body. Kept dry and short —
 * the room comes from the reverb send, not from the hit.
 */
function snare(rng: Rng, sr: number, dark: boolean, decay: number): Float32Array {
  const len = Math.floor(sr * (decay + 0.05));
  const noise = white(rng, len);
  highpassInPlace(noise, dark ? 220 : 320, sr);
  lowpassInPlace(noise, dark ? 3200 : 6500, sr);
  const out = new Float32Array(len);
  let p1 = 0;
  let p2 = 0;
  for (let i = 0; i < len; i++) {
    const t = i / sr;
    const env = Math.exp(-t / (decay * 0.34)) * (1 - Math.exp(-t / 0.0008));
    p1 += (2 * Math.PI * 182) / sr;
    p2 += (2 * Math.PI * 331) / sr;
    const body = (Math.sin(p1) * 0.5 + Math.sin(p2) * 0.32) * Math.exp(-t / 0.055);
    out[i] = (noise[i] * 0.9 + body * (dark ? 0.35 : 0.5)) * env;
  }
  fadeOut(out, Math.floor(sr * 0.01));
  return normalize(out, dark ? 0.85 : 0.98);
}

/** Hats: highpassed noise with a little metallic ring from ratioed sines. */
function hat(rng: Rng, sr: number, decay: number): Float32Array {
  const len = Math.floor(sr * (decay + 0.03));
  const noise = white(rng, len);
  highpassInPlace(noise, 6200, sr);
  const out = new Float32Array(len);
  const ratios = [2.0, 3.03, 4.71, 5.43, 6.79];
  const phases = new Float32Array(ratios.length);
  for (let i = 0; i < len; i++) {
    const t = i / sr;
    const env = Math.exp(-t / (decay * 0.3)) * (1 - Math.exp(-t / 0.0004));
    let metal = 0;
    for (let r = 0; r < ratios.length; r++) {
      phases[r] += (2 * Math.PI * 317 * ratios[r]) / sr;
      metal += Math.sin(phases[r]);
    }
    out[i] = (noise[i] * 0.85 + (metal / ratios.length) * 0.3) * env;
  }
  highpassInPlace(out, 5200, sr);
  fadeOut(out, Math.floor(sr * 0.008));
  return normalize(out, 0.9);
}

/** Rim: a dry wooden click. Almost all transient. */
function rim(rng: Rng, sr: number): Float32Array {
  const len = Math.floor(sr * 0.09);
  const noise = white(rng, len);
  const out = new Float32Array(len);
  let p = 0;
  for (let i = 0; i < len; i++) {
    const t = i / sr;
    const env = Math.exp(-t / 0.012);
    p += (2 * Math.PI * 1720) / sr;
    out[i] = (Math.sin(p) * 0.7 + noise[i] * 0.5) * env;
  }
  highpassInPlace(out, 700, sr);
  lowpassInPlace(out, 7000, sr);
  fadeOut(out, Math.floor(sr * 0.006));
  return normalize(out, 0.85);
}

export function buildDrumKit(seed: number, sampleRate: number): Record<DrumVoice, Float32Array> {
  const rng = mulberry32((seed ^ 0x5f3a11) >>> 0);
  return {
    kick: kick(rng, sampleRate),
    snare: snare(rng, sampleRate, false, 0.22),
    ghost: snare(rng, sampleRate, true, 0.1),
    hat: hat(rng, sampleRate, 0.055),
    openhat: hat(rng, sampleRate, 0.34),
    rim: rim(rng, sampleRate),
  };
}

/* ---------------------------------------------------------------- textures */

/**
 * Vinyl surface noise: pink-ish noise with a slow amplitude wander, so it
 * breathes instead of sitting there as a flat hiss. Looped, so it needs to be
 * long enough that the loop point is not a rhythm of its own.
 */
export function buildVinylNoise(seed: number, sampleRate: number, seconds = 8): Float32Array[] {
  const rng = mulberry32((seed ^ 0x71c2ab) >>> 0);
  const len = Math.floor(sampleRate * seconds);
  const fade = Math.floor(sampleRate * 0.05);
  const channels: Float32Array[] = [];
  for (let c = 0; c < 2; c++) {
    const data = white(rng, len + fade);
    // Leaky integration turns white into something close to pink.
    let acc = 0;
    for (let i = 0; i < data.length; i++) {
      acc = acc * 0.985 + data[i] * 0.015;
      data[i] = acc * 6 + data[i] * 0.35;
    }
    lowpassInPlace(data, 5200, sampleRate);
    highpassInPlace(data, 40, sampleRate);
    for (let i = 0; i < data.length; i++) {
      const t = i / sampleRate;
      data[i] *= 0.8 + 0.2 * Math.sin(2 * Math.PI * 0.13 * t + c);
    }
    channels.push(normalize(sealLoop(data, fade, len), 0.7));
  }
  return channels;
}

/** Rain: a wide band of noise with slow gusts. Optional, and off by default. */
export function buildRain(seed: number, sampleRate: number, seconds = 10): Float32Array[] {
  const rng = mulberry32((seed ^ 0x2ad91f) >>> 0);
  const len = Math.floor(sampleRate * seconds);
  const fade = Math.floor(sampleRate * 0.08);
  const channels: Float32Array[] = [];
  for (let c = 0; c < 2; c++) {
    const data = white(rng, len + fade);
    highpassInPlace(data, 420, sampleRate);
    lowpassInPlace(data, 7200, sampleRate, 2);
    // Sparse louder droplets on top of the wash.
    const drops = Math.floor(seconds * 26);
    for (let d = 0; d < drops; d++) {
      const at = Math.floor(rng() * (data.length - 2000));
      const amp = 0.25 + rng() * 0.5;
      const tau = 0.0016 + rng() * 0.004;
      for (let i = 0; i < 1800; i++) {
        data[at + i] += (rng() * 2 - 1) * amp * Math.exp(-(i / sampleRate) / tau);
      }
    }
    for (let i = 0; i < data.length; i++) {
      const t = i / sampleRate;
      data[i] *= 0.72 + 0.28 * Math.sin(2 * Math.PI * 0.07 * t + c * 1.7);
    }
    channels.push(normalize(sealLoop(data, fade, len), 0.75));
  }
  return channels;
}

/** A handful of crackle variants, so repeated clicks don't sound identical. */
export function buildCrackle(seed: number, sampleRate: number, count = 6): Float32Array[] {
  const rng = mulberry32((seed ^ 0x13ff07) >>> 0);
  const out: Float32Array[] = [];
  for (let v = 0; v < count; v++) {
    const ms = 3 + rng() * 11;
    const len = Math.max(8, Math.floor((sampleRate * ms) / 1000));
    const data = white(rng, len);
    const tau = (ms / 1000) * 0.22;
    for (let i = 0; i < len; i++) data[i] *= Math.exp(-(i / sampleRate) / tau);
    highpassInPlace(data, 900 + rng() * 1600, sampleRate);
    lowpassInPlace(data, 4000 + rng() * 4000, sampleRate);
    fadeOut(data, Math.min(len, 24));
    out.push(normalize(data, 0.9));
  }
  return out;
}

/**
 * Reverb impulse: exponentially decaying noise with a short predelay and a
 * progressively darker tail, which is roughly what a real room does to air.
 * Deterministic, and cheaper to build than Tone's own offline-rendered one.
 */
export function buildImpulse(
  seed: number,
  sampleRate: number,
  decaySeconds = 2.8,
  preDelaySeconds = 0.02,
): Float32Array[] {
  const rng = mulberry32((seed ^ 0x6b1de3) >>> 0);
  const pre = Math.floor(sampleRate * preDelaySeconds);
  const len = pre + Math.floor(sampleRate * decaySeconds);
  const channels: Float32Array[] = [];
  for (let c = 0; c < 2; c++) {
    const data = new Float32Array(len);
    for (let i = pre; i < len; i++) {
      const t = (i - pre) / sampleRate;
      const env = Math.exp((-6.9 * t) / decaySeconds);
      // Build-up over the first 30 ms rather than an instant wall of tail.
      const onset = 1 - Math.exp(-t / 0.03);
      data[i] = (rng() * 2 - 1) * env * onset;
    }
    lowpassInPlace(data, 3400, sampleRate);
    highpassInPlace(data, 110, sampleRate);
    // A few early reflections give the tail a sense of size.
    for (let r = 0; r < 7; r++) {
      const at = pre + Math.floor(sampleRate * (0.006 + rng() * 0.05));
      const amp = 0.35 * Math.exp(-r / 3);
      if (at < len) data[at] += (rng() < 0.5 ? -1 : 1) * amp;
    }
    fadeOut(data, Math.floor(sampleRate * 0.05));
    channels.push(normalize(data, 0.6));
  }
  return channels;
}

/**
 * Make a buffer loop without a click.
 *
 * The array is generated `fadeSamples` longer than needed; that surplus is the
 * material that would have followed the loop point, so crossfading it over the
 * head makes the last sample flow into the first. Returns the trimmed buffer.
 */
function sealLoop(data: Float32Array, fadeSamples: number, length: number): Float32Array {
  const n = Math.min(fadeSamples, Math.floor(length / 4));
  for (let i = 0; i < n; i++) {
    const x = i / n;
    data[i] = data[i] * x + data[length + i] * (1 - x);
  }
  return data.subarray(0, length);
}
