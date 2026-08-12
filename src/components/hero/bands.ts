/**
 * Band energies: the only thing the hero's visuals actually consume.
 *
 * This is shared verbatim between the browser and `scripts/hero-timeline.ts`,
 * for the same reason `graph.ts` is shared between the studio and the renderer:
 * a timeline generated ahead of time and one measured live have to be the same
 * numbers, and two copies of an FFT are two chances for them not to be.
 *
 * Nothing here touches the DOM or React, so the generator can import it under
 * Node without pulling a client component in with it.
 */

export const BAND_COUNT = 6;

export const BAND_EDGES: [number, number][] = [
  [30, 120], [120, 300], [300, 800], [800, 2000], [2000, 5000], [5000, 11000],
];

/**
 * How much of a passage the visuals are driven from.
 *
 * The rendered audio is thrown away — only these numbers survive — so this is a
 * question about how long the visual loop runs before it repeats, not about
 * hearing a join. Four bars is about fourteen seconds.
 */
export const PREVIEW_BARS = 4;

/** One bar at a time, with a yield between, so no single task blocks input. */
export const PREVIEW_CHUNK_BARS = 1;

export const PREVIEW_RATE = 22050;
export const FRAMES_PER_SECOND = 30;
export const FFT_SIZE = 1024;

export interface BandTimeline {
  frames: Float32Array;
  count: number;
}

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
 * Band energies over time, measured once from a rendered passage.
 *
 * Doing the analysis up front rather than per frame means the reading loop
 * costs an array index and a lerp, which is what lets this run on the landing
 * page without showing up in the performance trace.
 */
export function measure(channel: Float32Array, sampleRate: number): BandTimeline {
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

/* ------------------------------------------------------- shipping a timeline */

/**
 * The packed form.
 *
 * A byte per band per frame, scaled by the loudest value in the passage. Four
 * bars is about 420 frames, so the whole thing is around 2.5 kB of base64 —
 * small enough to sit in the bundle and be there on the first frame, which is
 * the entire point of precomputing it. A byte is far more resolution than a
 * gradient stop moving at thirty frames a second can show.
 */
export interface PackedTimeline {
  /** Base64 of one unsigned byte per band per frame, frame-major. */
  data: string;
  count: number;
  /** What a byte of 255 means, so the floats come back on their own scale. */
  scale: number;
}

export function packTimeline(timeline: BandTimeline): PackedTimeline {
  let scale = 0;
  for (const value of timeline.frames) if (value > scale) scale = value;
  if (scale <= 0) scale = 1;

  const bytes = new Uint8Array(timeline.count * BAND_COUNT);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = Math.max(0, Math.min(255, Math.round((timeline.frames[i] / scale) * 255)));
  }

  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);

  return {
    // `btoa` in the browser, `Buffer` under Node. Both ship this file.
    data: typeof btoa === "function" ? btoa(binary) : Buffer.from(bytes).toString("base64"),
    count: timeline.count,
    scale,
  };
}

export function unpackTimeline(packed: PackedTimeline): BandTimeline {
  const binary = atob(packed.data);
  const frames = new Float32Array(packed.count * BAND_COUNT);
  for (let i = 0; i < frames.length; i++) {
    frames[i] = (binary.charCodeAt(i) / 255) * packed.scale;
  }
  return { frames, count: packed.count };
}
