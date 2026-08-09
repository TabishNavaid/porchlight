import { describe, expect, it } from "vitest";

import { composeBar } from "@/engine/compose";
import { melodyDensityAt, phrasesIn, phraseStateAt } from "@/engine/phrases";
import { getArrangement } from "@/engine/sections";
import { DEFAULT_SPEC, type TrackSpec } from "@/engine/spec";

const spec: TrackSpec = { ...DEFAULT_SPEC, minutes: 30, arc: "wandering" };

describe("phrases", () => {
  it("tiles every section with no gaps or overlaps", () => {
    const arrangement = getArrangement(spec);
    for (const section of arrangement.sections) {
      const phrases = phrasesIn(spec, section);
      expect(phrases[0].startBar).toBe(section.startBar);
      expect(phrases[phrases.length - 1].endBar).toBe(section.endBar);
      for (let i = 1; i < phrases.length; i++) {
        expect(phrases[i].startBar).toBe(phrases[i - 1].endBar);
      }
    }
  });

  it("keeps phrases to the four-to-eight bar range a listener notices", () => {
    const arrangement = getArrangement(spec);
    for (const section of arrangement.sections) {
      const phrases = phrasesIn(spec, section);
      for (const phrase of phrases.slice(0, -1)) {
        const bars = phrase.endBar - phrase.startBar;
        expect(bars).toBeGreaterThanOrEqual(4);
        expect(bars).toBeLessThanOrEqual(8);
      }
      // Only the last one is allowed to be a stub, and not much of one.
      const last = phrases[phrases.length - 1];
      expect(last.endBar - last.startBar).toBeGreaterThanOrEqual(3);
    }
  });

  it("never drops the drums twice running, or on a section's first phrase", () => {
    for (let seed = 0; seed < 25; seed++) {
      const arrangement = getArrangement({ ...spec, seed });
      for (const section of arrangement.sections) {
        const phrases = phrasesIn({ ...spec, seed }, section);
        expect(phrases[0].dropout).toBe(false);
        for (let i = 1; i < phrases.length; i++) {
          expect(phrases[i].dropout && phrases[i - 1].dropout).toBe(false);
        }
      }
    }
  });

  it("puts fills on the last bar of a phrase and nowhere else", () => {
    for (let bar = 0; bar < 300; bar++) {
      const state = phraseStateAt(spec, bar);
      if (state.fill > 0) {
        expect(state.isLastBar).toBe(true);
        expect(state.phrase.dropout).toBe(false);
      }
    }
  });

  it("makes fills sound like fills: the last beat clears and rebuilds", () => {
    const arrangement = getArrangement(spec);
    let checked = 0;
    for (let bar = 0; bar < 400 && checked < 6; bar++) {
      const events = composeBar(spec, bar, arrangement);
      if (events.phrase.fill <= 0.6 || events.section.rest) continue;
      checked++;

      const tail = events.drums.filter((hit) => hit.step >= 8);
      // A big fill takes over the second half of the bar: no hats or kicks left
      // in it, and a run of snare-family hits instead.
      expect(tail.every((hit) => hit.kind === "snare" || hit.kind === "ghost" || hit.kind === "openhat")).toBe(true);
      expect(tail.filter((hit) => hit.kind === "snare" || hit.kind === "ghost").length).toBeGreaterThanOrEqual(3);

      // And it builds: the back half is louder than the front of the fill.
      const run = tail.filter((h) => h.kind === "snare" || h.kind === "ghost").sort((a, b) => a.step - b.step);
      const first = run[0].vel;
      const last = run[run.length - 1].vel;
      expect(last).toBeGreaterThan(first);
    }
    expect(checked).toBeGreaterThan(0);
  });

  it("drifts the melody over tens of bars rather than per bar", () => {
    const values: number[] = [];
    for (let bar = 0; bar < 256; bar++) values.push(melodyDensityAt(spec, bar));

    // The whole point is that it moves slowly, so neighbouring bars barely
    // differ while distant ones differ a lot.
    let biggestStep = 0;
    for (let i = 1; i < values.length; i++) {
      biggestStep = Math.max(biggestStep, Math.abs(values[i] - values[i - 1]));
    }
    expect(biggestStep).toBeLessThan(0.12);
    expect(Math.max(...values) - Math.min(...values)).toBeGreaterThan(0.4);
    expect(Math.min(...values)).toBeGreaterThan(0);
  });

  it("moves the filter across phrases without lurching", () => {
    const arrangement = getArrangement(spec);
    for (const section of arrangement.sections) {
      const phrases = phrasesIn(spec, section);
      for (const phrase of phrases) {
        expect(phrase.brightness).toBeGreaterThanOrEqual(0.7);
        expect(phrase.brightness).toBeLessThanOrEqual(1.35);
      }
      for (let i = 1; i < phrases.length; i++) {
        expect(Math.abs(phrases[i].brightness - phrases[i - 1].brightness)).toBeLessThanOrEqual(0.23);
      }
    }
  });

  it("is a pure function of the spec, reached cold or in sequence", () => {
    const cold = phraseStateAt(spec, 617);
    for (let bar = 600; bar < 617; bar++) phraseStateAt(spec, bar);
    expect(JSON.stringify(phraseStateAt(spec, 617))).toBe(JSON.stringify(cold));
  });

  it("actually varies a long stretch instead of repeating it", () => {
    // The complaint that started this: twenty minutes that never changed. Over
    // 300 bars there should be a decent spread of fills, some dropouts, and a
    // melody that is genuinely busier in some places than others.
    let fills = 0;
    let dropoutBars = 0;
    let melodyBars = 0;
    const arrangement = getArrangement(spec);
    for (let bar = 0; bar < 300; bar++) {
      const events = composeBar(spec, bar, arrangement);
      if (events.phrase.fill > 0) fills++;
      if (events.phrase.phrase.dropout) dropoutBars++;
      if (events.melody.length > 0) melodyBars++;
    }
    expect(fills).toBeGreaterThan(20);
    expect(dropoutBars).toBeGreaterThan(8);
    expect(dropoutBars).toBeLessThan(90);
    expect(melodyBars).toBeGreaterThan(60);
    expect(melodyBars).toBeLessThan(260);
  });
});
