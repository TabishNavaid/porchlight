/**
 * Loop-safe export: the wrap has to be as quiet a join as a chunk seam is.
 *
 * The chunk-seam suite compares two renders of the same moment. A wrap is not
 * that shape — it is one render joined to itself, and there is no second render
 * to compare it against — so this is its own case rather than an extension of
 * `tests/seams`. That is also the practical answer: the seam suite runs one file
 * per vitest invocation because of the native-memory ceiling documented in
 * ENGINE-STATE §7, and coupling to it would buy this nothing.
 *
 * The first measurement is the same one `scripts/analyse.ts` runs at every chunk
 * boundary: the sample-to-sample step at the join, as a fraction of the largest
 * step within a second either side of it. The file is read back through the same
 * reader a player would use, so what is measured is the delivered file rather
 * than a buffer in flight.
 *
 * **That measurement alone is not a gate, and this was proved rather than
 * assumed.** With the crossfade deliberately disabled the wrap still measured
 * 4.2% of the local maximum against 1.8% with it on — both far below the 100%
 * that would flag a click. The reason is that a loop ends on a bar line, and a
 * bar line in this music is the quietest moment in the bar: the last sample
 * before a downbeat and the first sample of a track are both near zero, so
 * cutting the two together is a small step *by luck*. What a naive cut actually
 * costs is not a click but a wrong continuation — the reverb of the loop's end
 * stops dead and the track restarts from its own beginning.
 *
 * So the second case measures the continuation directly: the head of the file
 * has to *be* the material that follows the loop point, which is what the
 * crossfade puts there. Normalised correlation over the first tenth of a second,
 * which is gain-invariant and so survives the loudness pass: 0.9993 with the
 * fold-in, 0.3096 without.
 */

import { describe, expect, it } from "vitest";

import { phraseStateAt } from "@/engine/phrases";
import { getArrangement, sectionAtBar } from "@/engine/sections";
import { normalizeSpec, SAMPLE_RATE, type TrackSpec } from "@/engine/spec";
import { planChunks, planLoopTail, renderChunk, renderTrack } from "@/render/offline";
import { CROSSFADE_BARS, planLoop } from "@/render/loop";
import { MemoryWavTarget } from "@/render/wav";

const SEED = 0x3f2a91c;

/** A minute at 140 bpm: two chunks, a four-bar fade, and quick to render. */
function loopSpec(overrides: Partial<TrackSpec> = {}): TrackSpec {
  return normalizeSpec({
    seed: SEED,
    bpm: 140,
    minutes: 1,
    feel: "halftime",
    loopSafe: true,
    ...overrides,
  });
}

describe("planLoop", () => {
  it("lands both ends of the crossfade somewhere dull", () => {
    const spec = loopSpec();
    const plan = planLoop(spec);
    const arrangement = getArrangement(spec);

    expect(plan.compromises).toEqual([]);
    for (const from of [0, plan.tailFromBar]) {
      for (let bar = from; bar < from + plan.crossfadeBars; bar++) {
        const state = phraseStateAt(spec, bar);
        expect(state.fill, `fill at bar ${bar}`).toBe(0);
        expect(state.phrase.dropout, `drop-out at bar ${bar}`).toBe(false);
        if (bar > from) {
          expect(sectionAtBar(arrangement, bar).startBar, `section change at bar ${bar}`).not.toBe(bar);
        }
      }
    }
  });

  it("crossfades a whole number of bars, never a number of seconds", () => {
    const plan = planLoop(loopSpec());
    expect(CROSSFADE_BARS as readonly number[]).toContain(plan.crossfadeBars);

    // And that many bars is what it actually asks the renderer for. A fade
    // measured in seconds would put a downbeat over a backbeat.
    const arrangement = getArrangement(loopSpec());
    const barSamples = Math.round(
      ((60 / sectionAtBar(arrangement, 0).bpm) * 4) * SAMPLE_RATE,
    );
    expect(plan.crossfadeSamples).toBeCloseTo(barSamples * plan.crossfadeBars, -2);
  });

  it("keeps the tail inside the arrangement rather than past the end of it", () => {
    const spec = loopSpec();
    const plan = planLoop(spec);
    expect(plan.tailFromBar + plan.crossfadeBars).toBeLessThanOrEqual(getArrangement(spec).totalBars);
    expect(plan.trimmedBars).toBeGreaterThanOrEqual(plan.crossfadeBars);
  });

  /**
   * The overlap plays the two ends of the track at once, so they have to be at
   * the same tempo. `buildArrangement` drops the per-section nudge for a
   * loop-safe spec; this is the case that says so, on a length long enough to
   * have several sections.
   */
  it("holds one tempo across a long arrangement, and only when looping", () => {
    // 68 rather than the 140 the render cases use: the nudge is pulled towards
    // the chord bank's own range before the arc clamps it, so at a tempo far
    // outside that range every section collapses onto the same clamped value
    // and the control below would pass for the wrong reason.
    const long = { minutes: 40, arc: "restless" as const, bpm: 68 };

    const looped = getArrangement(loopSpec(long));
    expect(looped.sections.length).toBeGreaterThan(1);
    expect(new Set(looped.sections.map((s) => s.bpm)).size).toBe(1);

    const free = getArrangement(loopSpec({ ...long, loopSafe: false }));
    expect(new Set(free.sections.map((s) => s.bpm)).size).toBeGreaterThan(1);
  });
});

describe("a loop-safe render", () => {
  it("plans a file that stops at the loop, with no tail after it", () => {
    const spec = loopSpec();
    const plan = planChunks(spec);
    const loop = plan.loop!;
    expect(loop).toBeDefined();

    const arrangement = getArrangement(spec);
    const lastBarSample = Math.round(
      (arrangement.sections[0].startTime
        + (loop.loopBars - arrangement.sections[0].startBar) * ((60 / arrangement.sections[0].bpm) * 4))
      * SAMPLE_RATE,
    );
    // Exactly the loop, not the loop plus a decaying tail: a loop's reverb
    // decays into its own head, which is what the crossfade delivers.
    expect(plan.totalSamples).toBe(lastBarSample);
    expect(plan.chunks[plan.chunks.length - 1].endBar).toBe(loop.loopBars);
  });

  it("joins its end to its start with no step, and no wrong continuation", async () => {
    const spec = loopSpec();
    const target = new MemoryWavTarget(2, SAMPLE_RATE);
    await renderTrack(spec, target, { chunkSeconds: 30 });

    const frames = target.framesWritten;
    expect(frames).toBeGreaterThan(SAMPLE_RATE * 30);

    const pcm = await target.readFrames(0, frames);
    // Left channel only, and wrapped: the sample before the first one is the
    // last one, which is the whole question being asked.
    const at = (i: number) => pcm[(((i % frames) + frames) % frames) * 2];
    const step = (i: number) => Math.abs(at(i) - at(i - 1));

    const join = step(0);
    let local = 0;
    for (let i = -SAMPLE_RATE; i <= SAMPLE_RATE; i++) {
      if (i === 0) continue;
      local = Math.max(local, step(i));
    }

    // The same reading `analyse.ts` prints for a chunk seam: anything
    // approaching 100% of the local maximum deserves a listen. This catches a
    // click and nothing else — see the header for why it cannot be the only
    // case here.
    expect(local).toBeGreaterThan(0);
    expect(join / local, `wrap step ${join} against local max ${local}`).toBeLessThan(1);

    /**
     * The case that fails when the fold-in is removed.
     *
     * The head of a loop-safe file is the material *after* the loop point, faded
     * under the track's own opening — so at the very start, where the fade has
     * barely begun, the file is that material almost exactly. Rendering it
     * separately and correlating is gain-invariant, which matters because the
     * file has been through the loudness pass and the tail has not.
     */
    const tail = await renderChunk(spec, planLoopTail(planChunks(spec)), SAMPLE_RATE);
    const window = Math.round(SAMPLE_RATE * 0.1);
    let fileEnergy = 0;
    let tailEnergy = 0;
    let product = 0;
    for (let i = 0; i < window; i++) {
      const a = at(i) / 32768;
      const b = tail[0][i];
      fileEnergy += a * a;
      tailEnergy += b * b;
      product += a * b;
    }
    const correlation = product / Math.sqrt(fileEnergy * tailEnergy);
    expect(correlation, "the head of the file is not the material after the loop point")
      .toBeGreaterThan(0.9);
  }, 180_000);
});
