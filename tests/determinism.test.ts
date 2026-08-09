import { describe, expect, it } from "vitest";

import { DEFAULT_SPEC, type TrackSpec } from "@/engine/spec";
import { MIN_PRE_ROLL_BARS, planChunks, PRE_ROLL_SECONDS, renderBars, renderChunk } from "@/render/offline";

const spec: TrackSpec = { ...DEFAULT_SPEC, minutes: 30, arc: "wandering" };

function checksum(channels: Float32Array[]): string {
  // Sum the raw bit patterns, so a single differing sample changes the result.
  let h = 0x811c9dc5;
  const view = new DataView(new ArrayBuffer(4));
  for (const channel of channels) {
    for (let i = 0; i < channel.length; i++) {
      view.setFloat32(0, channel[i]);
      h ^= view.getUint32(0);
      h = Math.imul(h, 0x01000193);
    }
  }
  return (h >>> 0).toString(16);
}

describe("bit-identical rendering", () => {
  it("renders bar 500 identically from two cold starts", async () => {
    const first = await renderBars(spec, 500, 502);
    const firstSum = checksum(first);
    const firstCopy = first.map((c) => Float32Array.from(c));

    const second = await renderBars(spec, 500, 502);

    expect(checksum(second)).toBe(firstSum);
    for (let c = 0; c < 2; c++) {
      expect(second[c].length).toBe(firstCopy[c].length);
      for (let i = 0; i < second[c].length; i++) {
        if (second[c][i] !== firstCopy[c][i]) {
          throw new Error(`channel ${c} differs at sample ${i}: ${firstCopy[c][i]} vs ${second[c][i]}`);
        }
      }
    }
  });

  it("produces audio at all", async () => {
    const [left, right] = await renderBars(spec, 500, 502);
    let peak = 0;
    for (let i = 0; i < left.length; i++) {
      peak = Math.max(peak, Math.abs(left[i]), Math.abs(right[i]));
    }
    expect(peak).toBeGreaterThan(0.01);
    expect(peak).toBeLessThanOrEqual(1);
  });

  it("gives a different track for a different seed", async () => {
    const a = await renderBars(spec, 500, 501);
    const b = await renderBars({ ...spec, seed: spec.seed + 1 }, 500, 501);
    expect(checksum(b)).not.toBe(checksum(a));
  });
});

describe("chunk planning", () => {
  it("tiles the track with no gaps or overlaps", () => {
    for (const arc of ["flat", "restless"] as const) {
      const plan = planChunks({ ...spec, arc, minutes: 60 });
      expect(plan.chunks[0].startSample).toBe(0);
      for (let i = 1; i < plan.chunks.length; i++) {
        expect(plan.chunks[i].startSample).toBe(plan.chunks[i - 1].endSample);
        expect(plan.chunks[i].startBar).toBe(plan.chunks[i - 1].endBar);
      }
      const last = plan.chunks[plan.chunks.length - 1];
      expect(last.endBar).toBe(plan.totalBars);
      expect(last.endSample).toBe(plan.totalSamples);
    }
  });

  it("gives every chunk after the first enough pre-roll to outlast the tails", () => {
    const plan = planChunks({ ...spec, minutes: 60 });
    expect(plan.chunks.length).toBeGreaterThan(20);
    expect(plan.chunks[0].fromBar).toBe(0);
    expect(plan.chunks[0].discardSamples).toBe(0);
    for (let i = 1; i < plan.chunks.length; i++) {
      const chunk = plan.chunks[i];
      expect(chunk.startBar - chunk.fromBar).toBeGreaterThanOrEqual(MIN_PRE_ROLL_BARS);
      // The discarded head has to be longer than the longest tail in the graph.
      expect(chunk.discardSamples / 44100).toBeGreaterThanOrEqual(PRE_ROLL_SECONDS);
    }
  });

  it("only puts the tail on the last chunk", () => {
    const plan = planChunks({ ...spec, minutes: 20 });
    for (const chunk of plan.chunks) {
      const keep = chunk.endSample - chunk.startSample;
      expect(chunk.renderSamples).toBe(keep + chunk.discardSamples);
      expect(chunk.isLast).toBe(chunk.index === plan.chunks.length - 1);
    }
  });

  it("returns each chunk at exactly its planned length", async () => {
    const plan = planChunks({ ...spec, minutes: 6 }, { chunkSeconds: 60 });
    const chunk = plan.chunks[1];
    const channels = await renderChunk(spec, chunk);
    expect(channels[0].length).toBe(chunk.endSample - chunk.startSample);
    expect(channels[1].length).toBe(chunk.endSample - chunk.startSample);
  });
});
