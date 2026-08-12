/**
 * Shared setup for the seam tests.
 *
 * These live in one file each, which is not how anyone would choose to write
 * them. The reason is in ENGINE-STATE.md: six render-heavy tests in one vitest
 * fork kills the worker before any of them runs, and the whole gate reported
 * "1 passed (6)" with an unhandled error for an entire session. Disposal is
 * already explicit in `renderOffline`, and neither `singleFork` nor
 * `isolate: false` helped; one test per file does, because each gets a fresh
 * process. A seam gate that runs beats an elegant one that does not.
 */

import { DEFAULT_SPEC, type TrackSpec } from "@/engine/spec";

export const spec: TrackSpec = { ...DEFAULT_SPEC, minutes: 4, arc: "wandering" };
export const SAMPLE_RATE = 44100;
/**
 * Eight seconds, not thirty.
 *
 * A rendered `OfflineAudioContext` holds its audio outside the JavaScript heap,
 * which is why raising `--max-old-space-size` never helped: a vitest fork dies
 * somewhere around 250 MB of native allocation, and a 30-second chunk plus its
 * overhang gets there. Standalone the same renders peak at 211–280 MB and
 * complete fine.
 *
 * The property under test is continuity at a join, and a twelve-second chunk
 * has just as real a join as a thirty-second one — there are simply more of
 * them. Nothing is weakened by making them smaller.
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
