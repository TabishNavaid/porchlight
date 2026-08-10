import { describe, expect, it } from "vitest";

import { composeBar } from "@/engine/compose";
import { FILL_CLEARS_ABOVE, melodyDensityAt, phrasesIn, phraseStateAt } from "@/engine/phrases";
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
      if (state.fill > 0) expect(state.isLastBar).toBe(true);
    }
  });

  it("keeps a fill inside the last beat, and leaves the rest of the bar playing", () => {
    let checked = 0;
    for (let seed = 0; seed < 8 && checked < 40; seed++) {
      const local = { ...spec, seed };
      const arrangement = getArrangement(local);
      for (let bar = 0; bar < 400 && checked < 40; bar++) {
        const events = composeBar(local, bar, arrangement);
        if (events.phrase.fill <= FILL_CLEARS_ABOVE || events.section.rest) continue;
        if (events.phrase.phrase.dropout) continue; // nothing to clear; covered below
        checked++;

        // The window is one beat. Everything before it is the groove, untouched:
        // a fill that eats the second half of the bar is a hole, not a fill.
        const before = events.drums.filter((hit) => hit.step < 12);
        expect(before.length).toBeGreaterThan(0);
        expect(before.some((hit) => hit.kind === "kick")).toBe(true);
        expect(before.some((hit) => hit.kind === "hat" || hit.kind === "openhat")).toBe(true);

        // Inside it, a run of snare-family hits, optionally over a kick holding
        // the bottom down, and nothing else.
        const window = events.drums.filter((hit) => hit.step >= 12);
        expect(window.every((hit) => hit.kind !== "hat" && hit.kind !== "rim")).toBe(true);
        const run = window
          .filter((hit) => hit.kind === "snare" || hit.kind === "ghost")
          .sort((a, b) => a.t - b.t);
        expect(run.length).toBeGreaterThanOrEqual(2);
        // And it builds, which is most of why it feels like it is going somewhere.
        expect(run[run.length - 1].vel).toBeGreaterThan(run[0].vel);
      }
    }
    expect(checked).toBeGreaterThan(20);
  });

  it("adds rather than clears when the fill is a small one", () => {
    let checked = 0;
    for (let seed = 0; seed < 8 && checked < 20; seed++) {
      const local = { ...spec, seed };
      const arrangement = getArrangement(local);
      for (let bar = 0; bar < 400 && checked < 20; bar++) {
        const events = composeBar(local, bar, arrangement);
        const { fill } = events.phrase;
        if (fill <= 0 || fill > FILL_CLEARS_ABOVE || events.section.rest) continue;
        checked++;
        // A small fill is an open hat or one extra kick. The groove keeps going
        // underneath it, so the last beat still has its hats.
        const window = events.drums.filter((hit) => hit.step >= 12);
        expect(window.some((hit) => hit.kind === "openhat" || hit.kind === "kick")).toBe(true);
      }
    }
    expect(checked).toBeGreaterThan(10);
  });

  it("brings the drums back out of a dropout with a beat of warning", () => {
    let checked = 0;
    for (let seed = 0; seed < 8 && checked < 12; seed++) {
      const local = { ...spec, seed };
      const arrangement = getArrangement(local);
      for (const section of arrangement.sections) {
        if (section.rest) continue;
        for (const phrase of phrasesIn(local, section)) {
          if (!phrase.dropout) continue;
          checked++;
          for (let bar = phrase.startBar; bar < phrase.endBar - 1; bar++) {
            expect(composeBar(local, bar, arrangement).drums).toEqual([]);
          }
          // The last bar is the exception, and only its last beat.
          const last = composeBar(local, phrase.endBar - 1, arrangement).drums;
          expect(last.length).toBeGreaterThan(0);
          expect(last.every((hit) => hit.step >= 12)).toBe(true);
        }
      }
    }
    expect(checked).toBeGreaterThan(5);
  });

  it("rations the big fills and leans on the small ones", () => {
    let small = 0;
    let big = 0;
    for (let seed = 0; seed < 10; seed++) {
      const local = { ...spec, seed };
      for (const section of getArrangement(local).sections) {
        let previousBig = -Infinity;
        for (const phrase of phrasesIn(local, section)) {
          if (phrase.fill <= 0) continue;
          if (phrase.fill > 0.8) {
            big++;
            // A rebuilt beat every eight bars is not an event any more.
            expect(phrase.endBar - 1 - previousBig).toBeGreaterThanOrEqual(16);
            previousBig = phrase.endBar - 1;
          } else if (phrase.fill <= FILL_CLEARS_ABOVE) {
            small++;
          }
        }
      }
    }
    expect(big).toBeGreaterThan(0);
    expect(small).toBeGreaterThan(big * 2);
  });

  it("thins the melody over a fill instead of stopping it", () => {
    let fillBars = 0;
    let withMelody = 0;
    for (let seed = 0; seed < 8; seed++) {
      const local = { ...spec, seed };
      const arrangement = getArrangement(local);
      for (let bar = 0; bar < 400; bar++) {
        const events = composeBar(local, bar, arrangement);
        if (events.phrase.fill <= FILL_CLEARS_ABOVE) continue;
        fillBars++;
        if (events.melody.length > 0) withMelody++;
      }
    }
    expect(fillBars).toBeGreaterThan(30);
    // Thinned, so well short of every bar, but a drummer's fill does not stop
    // the pianist and the old code made it look as though it did.
    expect(withMelody).toBeGreaterThan(fillBars * 0.1);
    expect(withMelody).toBeLessThan(fillBars * 0.6);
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

  it("opens the filter with the melody rather than against it", () => {
    // Drawn from independent seeds these two contradicted each other about as
    // often as they agreed, and a tone opening while the melody thins reads as
    // the arrangement pulling two ways. They should now move together.
    const xs: number[] = [];
    const ys: number[] = [];
    for (let seed = 0; seed < 10; seed++) {
      const local = { ...spec, seed };
      for (const section of getArrangement(local).sections) {
        for (const phrase of phrasesIn(local, section)) {
          xs.push(melodyDensityAt(local, phrase.startBar + Math.floor((phrase.endBar - phrase.startBar) / 2)));
          ys.push(phrase.brightness);
        }
      }
    }
    const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
    const mx = mean(xs);
    const my = mean(ys);
    let cov = 0;
    let vx = 0;
    let vy = 0;
    for (let i = 0; i < xs.length; i++) {
      cov += (xs[i] - mx) * (ys[i] - my);
      vx += (xs[i] - mx) ** 2;
      vy += (ys[i] - my) ** 2;
    }
    expect(cov / Math.sqrt(vx * vy)).toBeGreaterThan(0.6);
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
