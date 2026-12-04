/**
 * The landing hero animates to a committed file, so the file has to still be true.
 *
 * `src/content/hero-timeline.ts` holds band energies measured from a real render
 * of the canonical seed. It is generated rather than written, and it is
 * committed so that a build needs no audio stack and the hero animates from its
 * first frame. Both of those are worth having, and together they create a file
 * that can quietly stop describing the engine that produced it.
 *
 * That is what happened: it went stale across six engine commits, and nothing
 * noticed. A visualisation still looks like a visualisation when the numbers
 * behind it are wrong, so there is no visible symptom at all.
 *
 * This regenerates the timeline through the same function the script calls and
 * compares it against what is committed. It is the same shape as a determinism
 * fixture: a value that must not drift, checked by recomputing it.
 *
 * When it fails, the fix is to run the generator and commit the result:
 *
 *   npm run hero:timeline
 */

import { describe, expect, it } from "vitest";

import { HERO_SEED, HERO_TIMELINE } from "@/content/hero-timeline";
import { buildHeroTimeline, CANONICAL_SEED } from "../scripts/hero-timeline";
import { loadRecordingsFromDisk } from "../scripts/lib/load-recordings";

// The picture is drawn from the track as it plays, recorded instruments and all.
loadRecordingsFromDisk();

describe("the hero timeline", () => {
  it("is the seed the generator uses", () => {
    expect(HERO_SEED).toBe(CANONICAL_SEED);
  });

  it("matches a fresh render of the same passage", async () => {
    const fresh = await buildHeroTimeline();

    expect(fresh.count, "frame count").toBe(HERO_TIMELINE.count);
    // The scale is the peak the whole passage is normalised against, so it moves
    // on any change to the engine's level. Comparing it first turns a wall of
    // base64 into a number a reader can act on.
    expect(fresh.scale, "scale factor").toBe(HERO_TIMELINE.scale);
    expect(fresh.data, "packed band energies").toBe(HERO_TIMELINE.data);
  }, 120_000);
});
