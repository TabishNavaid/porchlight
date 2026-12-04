/**
 * The tape wow lands in the same place however long the lead-in was.
 *
 * One test per file. See `tests/seams/shared.ts` for why.
 */

import { describe, expect, it } from "vitest";

import { getArrangement, timeAtBar } from "@/engine/sections";
import { renderBars } from "@/render/offline";

import { SAMPLE_RATE, spec } from "./shared";

describe("chunk seams", () => {
  it("puts the tape wow in the same place however long the lead-in was", async () => {
    const arrangement = getArrangement(spec);
    const target = 40;
    // Six bars of lead-in against fourteen. The property is that the wow's
    // phase does not depend on how much came before it, and eight bars of
    // difference demonstrates that while keeping the longer render inside the
    // native memory a vitest fork survives.
    const short = await renderBars(spec, target - 6, target + 2, SAMPLE_RATE, 0);
    const long = await renderBars(spec, target - 14, target + 2, SAMPLE_RATE, 0);

    // Line the two up on a bar rather than on their lengths, which are rounded
    // from different subtractions and can differ by a sample. Each render
    // starts on a whole sample of the track, so a bar's place in one is the
    // difference of two rounded positions; rounding the difference instead is
    // a sample out whenever a bar is not a whole number of samples long.
    const sampleAt = (bar: number) => Math.round(timeAtBar(arrangement, bar) * SAMPLE_RATE);
    const indexIn = (fromBar: number) => sampleAt(target) - sampleAt(fromBar);
    const shortStart = indexIn(target - 6);
    const longStart = indexIn(target - 14);
    const frames = Math.min(short[0].length - shortStart, long[0].length - longStart) - 1;

    for (let c = 0; c < 2; c++) {
      let worst = 0;
      for (let i = 0; i < frames; i++) {
        worst = Math.max(worst, Math.abs(short[c][shortStart + i] - long[c][longStart + i]));
      }
      expect(worst).toBeLessThan(1e-3);
    }
  });
});
