import { describe, expect, it } from "vitest";

import { getArrangement, timeAtBar } from "@/engine/sections";
import { DEFAULT_SPEC, type TrackSpec } from "@/engine/spec";
import { planChunks, renderBars, renderChunk } from "@/render/offline";

/**
 * The claim being tested is that a listener cannot hear where one rendered
 * segment ends and the next begins.
 *
 * Two independent checks, because either alone could pass on a broken render:
 *
 *  1. Continuity. A join with missing reverb tail, or with the musical state
 *     reset, shows up as a step in the waveform. We compare the sample-to-
 *     sample jump exactly at the seam against the jumps either side of it.
 *  2. Correctness. The chunked audio is compared against the same passage
 *     rendered in one go. Pre-roll is supposed to make these the same piece of
 *     music with the same tails, so they should agree closely everywhere, not
 *     just at the join.
 */

const spec: TrackSpec = { ...DEFAULT_SPEC, minutes: 6, arc: "wandering" };
const SAMPLE_RATE = 44100;

function concat(a: Float32Array[], b: Float32Array[]): Float32Array[] {
  return a.map((channel, c) => {
    const out = new Float32Array(channel.length + b[c].length);
    out.set(channel, 0);
    out.set(b[c], channel.length);
    return out;
  });
}

describe("chunk seams", () => {
  it.each([1, 2, 3])("joins segment %i without a step in the waveform", async (index) => {
    const plan = planChunks(spec, { chunkSeconds: 30 });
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
  it("puts the tape wow in the same place however long the lead-in was", async () => {
    const arrangement = getArrangement(spec);
    const target = 40;
    const short = await renderBars(spec, target - 6, target + 2, SAMPLE_RATE, 0);
    const long = await renderBars(spec, target - 24, target + 2, SAMPLE_RATE, 0);

    // Line the two up on a bar rather than on their lengths, which are rounded
    // from different subtractions and can differ by a sample.
    const indexIn = (fromBar: number) => Math.round(
      (timeAtBar(arrangement, target) - timeAtBar(arrangement, fromBar)) * SAMPLE_RATE,
    );
    const shortStart = indexIn(target - 6);
    const longStart = indexIn(target - 24);
    const frames = Math.min(short[0].length - shortStart, long[0].length - longStart) - 1;

    for (let c = 0; c < 2; c++) {
      let worst = 0;
      for (let i = 0; i < frames; i++) {
        worst = Math.max(worst, Math.abs(short[c][shortStart + i] - long[c][longStart + i]));
      }
      expect(worst).toBeLessThan(1e-3);
    }
  });

  it("matches the same passage rendered in one piece", async () => {
    const plan = planChunks(spec, { chunkSeconds: 30 });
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

  it("produces a file the exact length the plan promised", () => {
    const plan = planChunks({ ...spec, minutes: 20 });
    let total = 0;
    for (const chunk of plan.chunks) total += chunk.endSample - chunk.startSample;
    expect(total).toBe(plan.totalSamples);
    // Twenty minutes of music plus the tail, and no more.
    expect(plan.totalSeconds).toBeGreaterThan(20 * 60);
    expect(plan.totalSeconds).toBeLessThan(20 * 60 + 30);
  });
});
