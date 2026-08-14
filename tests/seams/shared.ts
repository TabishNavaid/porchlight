/**
 * Shared setup for the seam tests.
 *
 * Each seam test lives in its own file. Six render-heavy tests in one vitest
 * fork kill the worker before any of them runs, and the run then reports
 * "1 passed (6)" with an unhandled error. Disposal is already explicit in
 * `renderOffline`, and neither `singleFork` nor `isolate: false` avoids it. One
 * test per file does, because each file gets a fresh process, which is why
 * `npm run test:seams` invokes vitest once per file.
 */

import { DEFAULT_SPEC, type TrackSpec } from "@/engine/spec";

export const spec: TrackSpec = { ...DEFAULT_SPEC, minutes: 4, arc: "wandering" };
export const SAMPLE_RATE = 44100;
/**
 * Eight seconds per chunk rather than thirty.
 *
 * A rendered `OfflineAudioContext` holds its audio outside the JavaScript heap,
 * so raising `--max-old-space-size` does not help: a vitest fork dies at roughly
 * 250 MB of native allocation, and a 30-second chunk plus its overhang reaches
 * that. Standalone, the same renders peak at 211 to 280 MB and complete.
 *
 * The property under test is continuity at a join, and a short chunk has as real
 * a join as a long one. Shrinking the chunk only produces more joins.
 */
export const CHUNK_SECONDS = 8;

export function concat(a: Float32Array[], b: Float32Array[]): Float32Array[] {
  return a.map((channel, c) => {
    const out = new Float32Array(channel.length + b[c].length);
    out.set(channel, 0);
    out.set(b[c], channel.length);
    return out;
  });
}
