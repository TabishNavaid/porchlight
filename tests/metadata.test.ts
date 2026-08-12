/**
 * The text that leaves the product.
 *
 * A description block and a chapter list are not audio, so nothing about them is
 * hard — which is exactly why they are worth pinning. The failure mode is not a
 * crash, it is twenty files that look right and are silently ignored by the site
 * they were written for, or a licence sentence that has drifted from the one in
 * the guide. Both are invisible until somebody uses them.
 */

import { describe, expect, it } from "vitest";

import { GLOSSARY_BY_ID } from "@/content/glossary";
import { getArrangement } from "@/engine/sections";
import { buildSidecar, normalizeSpec, type Sidecar, type TrackSpec } from "@/engine/spec";
import {
  CHAPTER_RULES, chapterProblems, chapters, chapterText,
  describeTrack, metadataFileName, styleName, timestamp, trackMetadataText,
} from "@/render/metadata";
import { CHILLHOP } from "@/styles/packs/chillhop";
import { packToSpec } from "@/styles";

const SEED = 0x3f2a91c;

function sidecarFor(spec: TrackSpec, name = "test-track"): Sidecar {
  const arrangement = getArrangement(spec);
  return buildSidecar({
    name,
    spec,
    renderedAt: "2026-08-12T12:00:00.000Z",
    durationSeconds: arrangement.totalSeconds,
    integratedLufs: -14.02,
    truePeakDb: -1.11,
    gainAppliedDb: 6.4,
    targetLufs: -14,
    origin: "https://porchlight.audio",
  });
}

describe("timestamps", () => {
  it("writes the first field with no leading zero, and hours only past an hour", () => {
    expect(timestamp(0)).toBe("0:00");
    expect(timestamp(7)).toBe("0:07");
    expect(timestamp(277)).toBe("4:37");
    expect(timestamp(3600)).toBe("1:00:00");
    expect(timestamp(3735)).toBe("1:02:15");
  });

  it("never produces a negative or fractional time", () => {
    expect(timestamp(-4)).toBe("0:00");
    expect(timestamp(59.9)).toBe("0:59");
  });
});

describe("chapters", () => {
  const spec = packToSpec(CHILLHOP, SEED, { minutes: 60 });

  it("starts at 0:00, which is the rule the whole list depends on", () => {
    // YouTube ignores every marker in a list whose first is not the start of
    // the video, and says nothing about it.
    expect(chapterText(spec).split("\n")[0].startsWith(CHAPTER_RULES.firstAtZero)).toBe(true);
  });

  it("marks one boundary per section, in order, with a label on each", () => {
    const list = chapters(spec);
    expect(list.length).toBe(getArrangement(spec).sections.length);
    for (let i = 1; i < list.length; i++) {
      expect(list[i].seconds).toBeGreaterThan(list[i - 1].seconds);
    }
    for (const chapter of list) expect(chapter.label.length).toBeGreaterThan(0);
  });

  /**
   * The first version of this labelled every chapter with its chord bank, and a
   * gentle arc never changes bank — so an hour came out as seven consecutive
   * chapters all reading "Late Library". Distinct labels are the property; the
   * part number is how it is met.
   */
  it("gives every chapter a label distinct from its neighbour", () => {
    const list = chapters(spec);
    expect(list.length).toBeGreaterThan(2);
    expect(new Set(list.map((chapter) => chapter.label)).size).toBe(list.length);
    expect(list[0].label).toContain("Late Library");
  });

  it("says a resting section has no drums", () => {
    // Restless rests about one section in three, so a long track has one.
    const restless = normalizeSpec({ ...spec, arc: "restless", minutes: 90 });
    const arrangement = getArrangement(restless);
    const resting = arrangement.sections.filter((section) => section.rest);
    if (resting.length === 0) return;
    const list = chapters(restless);
    for (const section of resting) {
      const chapter = list.find((candidate) => candidate.seconds === section.startTime);
      expect(chapter?.label, `section at ${section.startTime}s`).toContain("no drums");
    }
  });

  /**
   * A three-minute track has one section, so it has one chapter, and one chapter
   * is not a chapter list. The point is that this is *said* rather than written
   * out as a list that will be quietly ignored.
   */
  it("reports when the list is too short to be shown at all", () => {
    const short = packToSpec(CHILLHOP, SEED, { minutes: 3 });
    const problems = chapterProblems(chapters(short));
    expect(problems.join(" ")).toContain(`fewer than ${CHAPTER_RULES.minimum}`);
    expect(trackMetadataText(sidecarFor(short))).toContain("will not show these as chapters");
  });

  it("is happy with a long track", () => {
    expect(chapterProblems(chapters(spec))).toEqual([]);
    expect(trackMetadataText(sidecarFor(spec))).not.toContain("will not show these");
  });
});

describe("the description block", () => {
  const spec = packToSpec(CHILLHOP, SEED, { minutes: 60 });
  const sidecar = sidecarFor(spec, "chillhop-3f2a91c");

  it("names the style pack rather than guessing at the chord bank", () => {
    expect(styleName(spec)).toBe("Chillhop");
    expect(describeTrack(sidecar)).toContain("Chillhop");
  });

  it("falls back to the chord bank for a spec that belongs to no pack", () => {
    const handmade = normalizeSpec({ seed: SEED, moodId: "night-bus" });
    expect(handmade.packId).toBeUndefined();
    expect(styleName(handmade)).toBe("Night Bus");
  });

  it("carries the seed, the key, the tempo, the length and a way back", () => {
    const text = describeTrack(sidecar);
    expect(text).toContain("3f2a91c");
    expect(text).toContain(`${spec.key} · ${spec.bpm} bpm`);
    expect(text).toContain("1 hour");
    expect(text).toContain(sidecar.shareUrl);
  });

  /**
   * SPEC-V2 §6 asks for the licence in the same words in the guide, the README
   * and this block. The only way three copies stay identical is for there to be
   * one, so this asserts the block quotes the glossary rather than paraphrasing
   * it — a paraphrase is how three sources of truth start.
   */
  it("quotes the glossary's licence sentence rather than restating it", () => {
    expect(describeTrack(sidecar)).toContain(GLOSSARY_BY_ID.licence.short);
  });

  it("says so when the track loops", () => {
    const looped = packToSpec(CHILLHOP, SEED, { minutes: 60, loopSafe: true });
    expect(describeTrack(sidecarFor(looped))).toContain("loops seamlessly");
    expect(describeTrack(sidecar)).not.toContain("loops seamlessly");
  });
});

describe("the file beside the wav", () => {
  it("is the track's name with a .txt on it", () => {
    expect(metadataFileName("chillhop-3f2a91c")).toBe("chillhop-3f2a91c.txt");
  });

  it("holds the description and the chapters, in that order", () => {
    const spec = packToSpec(CHILLHOP, SEED, { minutes: 60 });
    const text = trackMetadataText(sidecarFor(spec));
    expect(text.indexOf("Chillhop")).toBeLessThan(text.indexOf("--- chapters ---"));
    expect(text).toContain("\n0:00 ");
    expect(text.endsWith("\n")).toBe(true);
  });
});
