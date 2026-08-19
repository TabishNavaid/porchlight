/**
 * Six bands off the destination.
 *
 * Adapted from the 21st.dev player's `getBandEnergy`, which sums a bin range
 * and divides. Two changes: the ranges are in hertz rather than bin indices, so
 * they mean the same thing whatever the FFT size is, and the values come from a
 * `Tone.Analyser` on `Tone.getDestination()` rather than from
 * `createMediaElementSource`. There is no media element in this product to
 * attach one to, and that call can only be made once per element anyway.
 */

export const BAND_COUNT = 6;

export const BAND_EDGES: readonly [number, number][] = [
  [30, 120], [120, 300], [300, 800], [800, 2000], [2000, 5000], [5000, 11000],
];

export interface BandSource {
  getValue(): Float32Array | Float32Array[];
}

/**
 * Ease this frame's levels toward the last ones, in place.
 *
 * Attack and release differ on purpose. A meter that falls as fast as it rises
 * flickers; one that rises as slowly as it falls misses the kick.
 *
 * Separate from `readBands` because the landing page has a second source — a
 * passage measured ahead of time, for the seconds before a gesture has let any
 * audio start — and the two have to move the same way, or the switch from one
 * to the other is a visible jump.
 */
export function smoothBands(out: Float32Array, smoothed: Float32Array): void {
  for (let b = 0; b < BAND_COUNT; b++) {
    smoothed[b] += (out[b] - smoothed[b]) * (out[b] > smoothed[b] ? 0.45 : 0.12);
    out[b] = smoothed[b];
  }
}

/**
 * Fill `out` with 0-1 energies. Allocates nothing: this runs every frame.
 */
export function readBands(
  source: BandSource | null,
  out: Float32Array,
  smoothed: Float32Array,
  sampleRate = 44100,
): void {
  if (!source) {
    out.fill(0);
  } else {
    const raw = source.getValue();
    const value = (ArrayBuffer.isView(raw) ? raw : raw[0]) as Float32Array;
    const size = value.length;
    for (let b = 0; b < BAND_COUNT; b++) {
      const [lo, hi] = BAND_EDGES[b];
      const from = Math.min(size - 1, Math.round((lo * size * 2) / sampleRate));
      const to = Math.min(size - 1, Math.round((hi * size * 2) / sampleRate));
      let sum = 0;
      for (let k = from; k <= to; k++) sum += Math.pow(10, value[k] / 20);
      out[b] = Math.min(1, (sum / Math.max(1, to - from + 1)) * 14);
    }
  }

  smoothBands(out, smoothed);
}
