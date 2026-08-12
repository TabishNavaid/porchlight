/**
 * A chunked passage matches the same passage rendered in one piece.
 *
 * One test per file. See `tests/seams/shared.ts` for why.
 */

import { describe, expect, it } from "vitest";

import { planChunks, renderBars, renderChunk } from "@/render/offline";

import { CHUNK_SECONDS, SAMPLE_RATE, spec } from "./shared";

describe("chunk seams", () => {
  it("matches the same passage rendered in one piece", async () => {
    const plan = planChunks(spec, { chunkSeconds: CHUNK_SECONDS });
    const boundary = plan.chunks[1];

    // One continuous render covering the second segment, started early enough
    // that its own tails are established well before the region we compare.
    const continuous = await renderBars(spec, boundary.fromBar, boundary.endBar, SAMPLE_RATE, 0);
    const chunked = await renderChunk(spec, boundary, SAMPLE_RATE);

    // Compare the two seconds after the join. That is where a missing reverb
    // tail, a reset LFO or a lost bar of musical state would show up: the
    // chunked render has to arrive there carrying everything the continuous one
    // accumulated on the way.
    const offset = boundary.discardSamples;
    const from = offset;
    const to = Math.min(continuous[0].length, offset + 2 * SAMPLE_RATE);

    for (let c = 0; c < 2; c++) {
      let worst = 0;
      let energy = 0;
      for (let i = from; i < to; i++) {
        const a = continuous[c][i];
        const b = chunked[c][i - offset];
        worst = Math.max(worst, Math.abs(a - b));
        energy = Math.max(energy, Math.abs(a));
      }
      // Anything audible would be orders of magnitude larger than this.
      expect(worst).toBeLessThan(Math.max(1e-4, energy * 1e-3));
    }
  });
});
