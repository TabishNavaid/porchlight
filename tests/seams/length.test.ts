/**
 * The plan promises the exact file length it delivers.
 *
 * One test per file. See `tests/seams/shared.ts` for why.
 */

import { describe, expect, it } from "vitest";

import { planChunks } from "@/render/offline";

import { spec } from "./shared";

describe("chunk seams", () => {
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
