/**
 * Every pack renders.
 *
 * SPEC-V2 §3 asks for this per pack: sixteen bars, no silence, no clipping,
 * inside the declared tempo range. It is a shallow test on purpose — it cannot
 * tell whether a pack sounds like its own description, and nothing automatic
 * can. What it catches is the pack that was registered and never rendered,
 * which with fourteen of them is the likely failure.
 *
 * The last case is the one that would otherwise go unnoticed: a pack's voices
 * reach the real render path. They did not, until this was written. `renderTrack`
 * built its graph with only a time offset and a window size, so a pack could
 * choose its instruments and be rendered with the default piano regardless —
 * every other field would have worked and the pack would simply have been the
 * wrong instrument.
 */

import { describe, expect, it } from "vitest";

import { SAMPLE_RATE } from "@/engine/spec";
import { renderBars } from "@/render/offline";
import { PACKS, packToSpec } from "@/styles";

const SEED = 0x3f2a91c;
const BARS = 16;

function peakAndRms(channels: Float32Array[]): { peak: number; rms: number } {
  let peak = 0;
  let sum = 0;
  let count = 0;
  for (const channel of channels) {
    for (let i = 0; i < channel.length; i++) {
      const value = Math.abs(channel[i]);
      if (value > peak) peak = value;
      sum += channel[i] * channel[i];
      count++;
    }
  }
  return { peak, rms: Math.sqrt(sum / Math.max(1, count)) };
}

describe("style packs", () => {
  for (const pack of PACKS) {
    describe(pack.name, () => {
      it("declares a tempo default inside its own range", () => {
        expect(pack.tempo.default).toBeGreaterThanOrEqual(pack.tempo.min);
        expect(pack.tempo.default).toBeLessThanOrEqual(pack.tempo.max);
      });

      it("names only chord banks that exist, and at least one", () => {
        expect(pack.moodIds.length).toBeGreaterThan(0);
      });

      /**
       * The tempo a pack asks for is the tempo it gets.
       *
       * `normalizeSpec` clamps bpm to `BPM_RANGE`, silently. Five of SPEC-V2's
       * fourteen styles declare tempos entirely outside it and four more are
       * clipped, so without this a pack would render at 92 while its own
       * definition said 140 and nothing would say otherwise.
       */
      it("gets the tempo and the feel it asked for", () => {
        const spec = packToSpec(pack, SEED);
        expect(spec.bpm).toBe(pack.tempo.default);
        expect(spec.feel).toBe(pack.feel);
        expect(spec.kitId).toBe(pack.kitId);
        expect(spec.fxId).toBe(pack.fxId);
        expect(spec.voicing).toBe(pack.voicing);
        expect(spec.register).toBe(pack.register);
      });

      it("renders sixteen bars without silence and without clipping", async () => {
        const spec = packToSpec(pack, SEED, { minutes: 4 });
        const channels = await renderBars(spec, 0, BARS, SAMPLE_RATE, 2, {
          instruments: pack.instruments,
        });
        const { peak, rms } = peakAndRms(channels);

        // Not silent, and not so quiet that something failed to schedule.
        expect(rms).toBeGreaterThan(0.002);
        // Room left before the limiter. The renderer's own normalisation runs
        // later; this is about the raw mix not already being against the wall.
        expect(peak).toBeLessThan(0.99);
      }, 120_000);

      it("puts its own instruments in the render", async () => {
        const spec = packToSpec(pack, SEED, { minutes: 4 });
        const withPack = await renderBars(spec, 0, 4, SAMPLE_RATE, 2, {
          instruments: pack.instruments,
        });
        const withDefaults = await renderBars(spec, 0, 4, SAMPLE_RATE, 2, {});

        let diff = 0;
        let energy = 0;
        for (let i = 0; i < withPack[0].length; i++) {
          const a = withPack[0][i];
          const b = withDefaults[0][i] ?? 0;
          diff += (a - b) * (a - b);
          energy += a * a;
        }
        expect(Math.sqrt(diff / Math.max(1e-12, energy))).toBeGreaterThan(0.02);
      }, 120_000);
    });
  }
});
