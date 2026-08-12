/**
 * Segment join 3: no step in the waveform.
 *
 * One join per file. Six render-heavy tests in one vitest fork kill the worker
 * before any of them runs — see `tests/seams/shared.ts`.
 */

import { describe, expect, it } from "vitest";

import { planChunks, renderChunk } from "@/render/offline";

import { CHUNK_SECONDS, SAMPLE_RATE, concat, spec } from "./shared";

describe("chunk seams", () => {
  it("joins segment 3 without a step in the waveform", async () => {
    const index = 3;
    const plan = planChunks(spec, { chunkSeconds: CHUNK_SECONDS });
    const first = await renderChunk(spec, plan.chunks[index - 1]);
    const second = await renderChunk(spec, plan.chunks[index]);
    const joined = concat(first, second);
    const seam = first[0].length;

    for (let c = 0; c < 2; c++) {
      const channel = joined[c];
      const jumpAtSeam = Math.abs(channel[seam] - channel[seam - 1]);

      // The largest sample-to-sample jump anywhere in the second either side of
      // the seam. A discontinuity would stand out well above this.
      let neighbourhood = 0;
      const window = SAMPLE_RATE;
      for (let i = seam - window; i < seam + window; i++) {
        if (i === seam || i <= 0 || i >= channel.length) continue;
        neighbourhood = Math.max(neighbourhood, Math.abs(channel[i] - channel[i - 1]));
      }

      expect(jumpAtSeam).toBeLessThanOrEqual(neighbourhood);
    }
  });

  /**
   * The modulators have to be where a free-running LFO would be, not where they
   * would be if they had just started. This is the check that would have caught
   * an inverted phase: it is invisible in any single render and audible at
   * every join.
   */
});
