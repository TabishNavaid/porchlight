import { describe, expect, it } from "vitest";

import { chordAt, composeBar, progressionAt, swungTime } from "@/engine/compose";
import { MOODS, MOOD_IDS } from "@/engine/moods";
import { barRng, barSeed, mulberry32, parseSeed, seedToHex, Stream } from "@/engine/rng";
import { barSecondsAtBpm, buildArrangement, getArrangement, sectionAtBar, timeAtBar } from "@/engine/sections";
import {
  BPM_RANGE, DEFAULT_SPEC, normalizeSpec, specFromParams, specToParams, type TrackSpec,
} from "@/engine/spec";
import {
  bassMidi, chordLabel, chordPcs, KEYS, midiToName, nameToMidi, QUALITY_TONES, spreadVoicing,
} from "@/engine/theory";

const spec: TrackSpec = { ...DEFAULT_SPEC, minutes: 30 };

describe("rng", () => {
  it("is a pure function of the bar", () => {
    const a = Array.from({ length: 8 }, () => barRng(spec.seed, 500)());
    const b = Array.from({ length: 8 }, () => barRng(spec.seed, 500)());
    expect(a).toEqual(b);
    // Each call returns a *fresh* stream, so all eight draws are the same number.
    expect(new Set(a).size).toBe(1);
  });

  it("uses the seed derivation from the spec", () => {
    expect(barSeed(0x3f2a91c, 846)).toBe((0x3f2a91c ^ Math.imul(847, 2654435761)) >>> 0);
  });

  it("gives different bars different streams", () => {
    const draws = new Set<number>();
    for (let bar = 0; bar < 64; bar++) draws.add(barRng(spec.seed, bar)());
    expect(draws.size).toBeGreaterThan(60);
  });

  it("keeps named streams independent", () => {
    const drums = barRng(spec.seed, 12, Stream.DRUMS)();
    const melody = barRng(spec.seed, 12, Stream.MELODY)();
    expect(drums).not.toBe(melody);
  });

  it("stays inside [0, 1)", () => {
    const rng = mulberry32(1);
    for (let i = 0; i < 20_000; i++) {
      const v = rng();
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });

  it("round-trips seeds through hex", () => {
    for (const seed of [0, 1, 0x3f2a91c, 0xffffffff]) {
      expect(parseSeed(seedToHex(seed))).toBe(seed >>> 0);
    }
  });

  it("hashes a phrase to a stable seed", () => {
    expect(parseSeed("rainy tuesday")).toBe(parseSeed("rainy tuesday"));
    expect(parseSeed("rainy tuesday")).not.toBe(parseSeed("rainy wednesday"));
  });
});

describe("note names", () => {
  it("round-trips", () => {
    for (let midi = 21; midi <= 108; midi++) {
      expect(nameToMidi(midiToName(midi))).toBe(midi);
    }
  });

  it("puts middle C at 60", () => {
    expect(nameToMidi("C4")).toBe(60);
    expect(nameToMidi("A4")).toBe(69);
  });
});

describe("chord labelling", () => {
  it("names chords in the key", () => {
    expect(chordLabel({ deg: 0, q: "maj7" }, "C")).toBe("Cmaj7");
    expect(chordLabel({ deg: 0, q: "min9" }, "A")).toBe("Am9");
    expect(chordLabel({ deg: 2, q: "min7" }, "C")).toBe("Dm7");
    expect(chordLabel({ deg: 5, q: "maj7s11" }, "C")).toBe("Fmaj7#11");
    expect(chordLabel({ deg: 7, q: "dom7" }, "C")).toBe("G7");
    expect(chordLabel({ deg: 9, q: "halfdim" }, "C")).toBe("Am7b5");
  });

  it("spells flat keys with flats", () => {
    expect(chordLabel({ deg: 0, q: "maj7" }, "Eb")).toBe("Ebmaj7");
    expect(chordLabel({ deg: 5, q: "min7" }, "Eb")).toBe("Abm7");
    expect(chordLabel({ deg: 0, q: "maj7" }, "E")).toBe("Emaj7");
    expect(chordLabel({ deg: 1, q: "maj7" }, "E")).toBe("Fmaj7");
  });

  it("shows a slash when the bass is pedalled", () => {
    expect(chordLabel({ deg: 5, q: "maj69", bass: 0 }, "C")).toBe("F6/9/C");
    expect(chordLabel({ deg: 0, q: "min9", bass: 0 }, "C")).toBe("Cm9");
  });
});

describe("voicing", () => {
  const allChords = MOOD_IDS.flatMap((id) => MOODS[id].progressions.flat());

  it("omits the root, which the bass covers", () => {
    for (const key of KEYS) {
      for (const chord of allChords) {
        const voicing = spreadVoicing(chord, key, mulberry32(7));
        const rootPc = chordPcs(chord, key)[0];
        expect(voicing.map((n) => n % 12)).not.toContain(rootPc);
      }
    }
  });

  it("only uses notes from the chord", () => {
    for (const chord of allChords) {
      const pcs = new Set(chordPcs(chord, "A"));
      for (const note of spreadVoicing(chord, "A", mulberry32(3))) {
        expect(pcs.has(note % 12)).toBe(true);
      }
    }
  });

  it("keeps voices at least a minor third apart", () => {
    for (const chord of allChords) {
      for (let s = 0; s < 12; s++) {
        const voicing = spreadVoicing(chord, "F", mulberry32(s));
        for (let i = 1; i < voicing.length; i++) {
          expect(voicing[i] - voicing[i - 1]).toBeGreaterThanOrEqual(3);
        }
      }
    }
  });

  it("stays in a playable register", () => {
    for (const chord of allChords) {
      for (let s = 0; s < 8; s++) {
        const voicing = spreadVoicing(chord, "Bb", mulberry32(s));
        expect(voicing[0]).toBeGreaterThanOrEqual(40);
        expect(voicing[voicing.length - 1]).toBeLessThanOrEqual(96);
      }
    }
  });

  it("voice-leads: the second chord moves less when led from the first", () => {
    const a = { deg: 0, q: "maj9" } as const;
    const b = { deg: 8, q: "maj9" } as const;
    const first = spreadVoicing(a, "C", mulberry32(1));
    const led = spreadVoicing(b, "C", mulberry32(2), { previous: first });
    const cold = spreadVoicing(b, "C", mulberry32(2));
    const travel = (v: number[]) => v.reduce((sum, n, i) => sum + Math.abs(n - first[Math.min(i, first.length - 1)]), 0);
    expect(travel(led)).toBeLessThanOrEqual(travel(cold));
  });

  it("puts the bass on the root, or on the pedal when one is given", () => {
    expect(bassMidi({ deg: 0, q: "min9" }, "A") % 12).toBe(9);
    expect(bassMidi({ deg: 5, q: "maj69", bass: 0 }, "A") % 12).toBe(9);
    expect(bassMidi({ deg: 5, q: "maj69" }, "A") % 12).toBe(2);
  });
});

describe("mood banks", () => {
  it("has eight banks, each with a documented idea", () => {
    expect(MOOD_IDS).toHaveLength(8);
    for (const id of MOOD_IDS) {
      expect(MOODS[id].idea.length).toBeGreaterThan(20);
      expect(MOODS[id].blurb.length).toBeGreaterThan(20);
      expect(MOODS[id].progressions.length).toBeGreaterThanOrEqual(3);
    }
  });

  it("only uses qualities the engine can voice", () => {
    for (const id of MOOD_IDS) {
      for (const chord of MOODS[id].progressions.flat()) {
        expect(QUALITY_TONES[chord.q]).toBeDefined();
        expect(chord.deg).toBeGreaterThanOrEqual(0);
        expect(chord.deg).toBeLessThan(12);
      }
    }
  });

  /**
   * Every chord in every bank is made of notes from the key's major scale.
   *
   * This is the rule that stops the parts disagreeing about what key a bar is
   * in. The melody, the bass and the tuned drums all draw from that one scale,
   * so a chord that reaches outside it is the only way a wrong note can get
   * into the harmony, and this is where it is refused.
   */
  it("keeps every chord inside the key", () => {
    const major = new Set([0, 2, 4, 5, 7, 9, 11]);
    for (const id of MOOD_IDS) {
      for (const chord of MOODS[id].progressions.flat()) {
        for (const interval of QUALITY_TONES[chord.q]) {
          expect(major.has((chord.deg + interval) % 12), `${id}: ${chord.deg} ${chord.q}`).toBe(true);
        }
        if (chord.bass !== undefined) expect(major.has(chord.bass % 12)).toBe(true);
      }
    }
  });
});

describe("swing", () => {
  it("leaves even sixteenths alone and delays odd ones", () => {
    const sixteenth = 0.25;
    for (const swing of [0, 25, 58, 100]) {
      for (let step = 0; step < 16; step += 2) {
        expect(swungTime(step, sixteenth, swing)).toBeCloseTo(step * sixteenth, 10);
      }
    }
    expect(swungTime(1, sixteenth, 0)).toBeCloseTo(0.25, 10);
    expect(swungTime(1, sixteenth, 100)).toBeCloseTo(0.25 + 0.125, 10);
    expect(swungTime(3, sixteenth, 58)).toBeCloseTo(0.75 + 0.58 * 0.125, 10);
  });
});

describe("arrangement", () => {
  it("covers at least the requested length", () => {
    for (const arc of ["flat", "gentle", "wandering", "restless"] as const) {
      const arrangement = buildArrangement({ ...spec, arc, minutes: 60 });
      expect(arrangement.totalSeconds).toBeGreaterThanOrEqual(60 * 60 - 1);
      expect(arrangement.totalSeconds).toBeLessThan(60 * 60 + 12 * 60);
    }
  });

  it("makes flat tracks a single unchanging section", () => {
    const arrangement = buildArrangement({ ...spec, arc: "flat", minutes: 60 });
    expect(arrangement.sections).toHaveLength(1);
    expect(arrangement.sections[0].bpm).toBe(spec.bpm);
    expect(arrangement.sections[0].rest).toBe(false);
  });

  it("keeps tempo nudges within three bpm", () => {
    for (let seed = 0; seed < 40; seed++) {
      const arrangement = buildArrangement({ ...spec, seed, arc: "restless", minutes: 90 });
      for (const section of arrangement.sections) {
        expect(Math.abs(section.bpm - spec.bpm)).toBeLessThanOrEqual(3);
      }
    }
  });

  it("never starts on a rest and never rests twice in a row", () => {
    for (let seed = 0; seed < 40; seed++) {
      const arrangement = buildArrangement({ ...spec, seed, arc: "restless", minutes: 90 });
      expect(arrangement.sections[0].rest).toBe(false);
      for (let i = 1; i < arrangement.sections.length; i++) {
        expect(arrangement.sections[i].rest && arrangement.sections[i - 1].rest).toBe(false);
      }
    }
  });

  it("maps bars to time consistently with each section's tempo", () => {
    const arrangement = buildArrangement({ ...spec, arc: "restless", minutes: 45 });
    for (const section of arrangement.sections) {
      const bar = section.startBar + 3;
      if (bar >= section.endBar) continue;
      expect(timeAtBar(arrangement, bar)).toBeCloseTo(
        section.startTime + 3 * barSecondsAtBpm(section.bpm),
        6,
      );
      expect(sectionAtBar(arrangement, bar).index).toBe(section.index);
    }
  });

  it("is a pure function of the spec", () => {
    const a = buildArrangement({ ...spec, arc: "restless", minutes: 60 });
    const b = buildArrangement({ ...spec, arc: "restless", minutes: 60 });
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });
});

describe("composition determinism", () => {
  it("produces identical events for a bar reached cold or in sequence", () => {
    const cold = composeBar(spec, 847);
    for (let bar = 840; bar < 847; bar++) composeBar(spec, bar);
    const warm = composeBar(spec, 847);
    expect(JSON.stringify(warm)).toBe(JSON.stringify(cold));
  });

  it("changes when the seed changes", () => {
    const a = composeBar(spec, 100);
    const b = composeBar({ ...spec, seed: spec.seed + 1 }, 100);
    expect(JSON.stringify(a.drums)).not.toBe(JSON.stringify(b.drums));
  });

  it("always puts a kick on the downbeat when the drums are playing", () => {
    let dropoutBars = 0;
    for (let bar = 0; bar < 200; bar++) {
      const events = composeBar(spec, bar);
      // Two ways the drums can be absent: a section-long rest, or a phrase
      // dropout of four to eight bars. A dropout's last bar is the exception:
      // it plays the fill that brings the kit back, and nothing else.
      if (events.section.rest || events.phrase.phrase.dropout) {
        if (events.phrase.phrase.dropout && events.phrase.isLastBar) {
          expect(events.drums.every((d) => d.step >= 12)).toBe(true);
        } else {
          expect(events.drums).toHaveLength(0);
        }
        dropoutBars++;
        continue;
      }
      expect(events.drums.some((d) => d.kind === "kick" && d.step === 0)).toBe(true);
    }
    // Sanity check: dropouts stay a minority of the bars.
    expect(dropoutBars).toBeLessThan(60);
  });

  it("keeps every event inside its bar", () => {
    for (let bar = 0; bar < 120; bar++) {
      const events = composeBar(spec, bar);
      for (const hit of events.drums) {
        expect(hit.t).toBeGreaterThanOrEqual(0);
        expect(hit.t).toBeLessThan(events.barSeconds);
      }
      for (const note of [...events.melody, ...events.bass]) {
        expect(note.t).toBeGreaterThanOrEqual(-0.05);
        expect(note.t).toBeLessThan(events.barSeconds);
      }
      for (const click of events.crackle) {
        expect(click.t).toBeGreaterThanOrEqual(0);
        expect(click.t).toBeLessThan(events.barSeconds);
      }
    }
  });

  it("loops the progression within a section", () => {
    const arrangement = getArrangement(spec);
    const section = arrangement.sections[0];
    const { progression } = progressionAt(spec, section.startBar);
    for (let i = 0; i < 12; i++) {
      const bar = section.startBar + i;
      if (bar >= section.endBar) break;
      expect(chordAt(spec, bar)).toEqual(progression[i % progression.length]);
    }
  });
});

describe("spec round-tripping", () => {
  it("survives a trip through URL params", () => {
    const original: TrackSpec = normalizeSpec({
      ...DEFAULT_SPEC,
      seed: 0xabcdef,
      moodId: "night-bus",
      key: "Eb",
      bpm: 71,
      swing: 63,
      minutes: 45,
      arc: "restless",
      mix: { ...DEFAULT_SPEC.mix, rain: 40, warmth: 80 },
      title: "test track",
    });
    expect(specFromParams(specToParams(original))).toEqual(original);
  });

  it("keeps a default track's link short and readable", () => {
    const params = specToParams(DEFAULT_SPEC);
    expect(params.toString()).toBe("seed=3f2a91c&mood=late-library&key=A&bpm=68&swing=58");
  });

  it("falls back to defaults on nonsense", () => {
    const parsed = specFromParams(new URLSearchParams("mood=banana&key=H&bpm=9000&swing=-4"));
    expect(parsed.moodId).toBe(DEFAULT_SPEC.moodId);
    expect(parsed.key).toBe(DEFAULT_SPEC.key);
    // Checked against `BPM_RANGE` rather than a literal, so widening the range
    // for faster styles does not turn this into a false failure.
    expect(parsed.bpm).toBeLessThanOrEqual(BPM_RANGE[1]);
    expect(parsed.bpm).toBeGreaterThanOrEqual(BPM_RANGE[0]);
    expect(parsed.swing).toBe(0);
  });
});
