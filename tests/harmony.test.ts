import { describe, expect, it } from "vitest";

import { chordBarsOf, composeBar, type NoteEvent } from "@/engine/compose";
import { getArrangement } from "@/engine/sections";
import { chordPcs, keyScalePcs } from "@/engine/theory";
import { WRITING } from "@/engine/writing";
import { instrumentsFor, PACKS, packToSpec, stationSpec } from "@/styles";

/**
 * The music agrees with itself.
 *
 * Whether a track sounds good is not something a test can hear. Whether its
 * parts are in the same key is, and that is most of what "it clashes" turned
 * out to mean: chord layouts that added notes by counting semitones, a bass
 * that held chromatic notes for a beat, a melody that chose from a different
 * scale every bar, and fourteen stations that were all handed one band.
 * Each of those is now a rule, and these are the rules.
 */

const SEEDS = [0x3f2a91c, 0x9b4ea28f, 0x51c0de, 0xa11ce];
const BARS = 48;

describe("harmony", () => {
  /**
   * Every pitched note in every part belongs to the key's major scale.
   *
   * Across all fourteen stations, as the radio plays them. This is the
   * strongest thing that can be said about a wrong note, and it holds by
   * construction: the chord banks are diatonic, the layouts add only scale
   * tones, the melody is the key's pentatonic and the bass walks by scale
   * step. A change that breaks any one of those fails here.
   */
  it("plays nothing outside the key, on any station", () => {
    for (const pack of PACKS) {
      for (const seed of SEEDS) {
        const spec = stationSpec(pack, seed, { minutes: 6 });
        const arrangement = getArrangement(spec);
        const scale = new Set(keyScalePcs(spec.key));
        for (let bar = 0; bar < BARS; bar++) {
          const events = composeBar(spec, bar, arrangement);
          for (const [part, notes] of [["keys", events.keys], ["bass", events.bass], ["melody", events.melody]] as const) {
            for (const note of notes) {
              expect(
                scale.has(((note.midi % 12) + 12) % 12),
                `${pack.id} seed ${seed.toString(16)} bar ${bar}: ${part} plays ${note.midi} in ${spec.key} over ${events.label}`,
              ).toBe(true);
            }
          }
        }
      }
    }
  });

  /**
   * The melody never holds a note a semitone above what is under it.
   *
   * In key is not enough on its own: the root of the key held over its own
   * major seventh chord is in key and still the sourest interval there is.
   * The melody is told what the keys and the bass are holding and stays off
   * the note above each of them, so the overlap this measures is zero rather
   * than small.
   */
  it("keeps the melody off the note a semitone above the chord", () => {
    for (const pack of PACKS) {
      for (const seed of SEEDS) {
        const spec = stationSpec(pack, seed, { minutes: 6 });
        const arrangement = getArrangement(spec);
        for (let bar = 0; bar < BARS; bar++) {
          const events = composeBar(spec, bar, arrangement);
          // Compared against the chord as struck on the downbeat, which is
          // what the melody is written against.
          const held = new Set(events.voicing.map((midi) => ((midi % 12) + 12) % 12));
          for (const note of events.melody) {
            const above = (((note.midi % 12) + 12) % 12 + 11) % 12;
            expect(
              held.has(above),
              `${pack.id} bar ${bar}: melody ${note.midi} sits a semitone over the chord ${events.label}`,
            ).toBe(false);
          }
        }
      }
    }
  });

  /**
   * A melody is a tune: the same two bars come back.
   *
   * The check is on rhythm, since the pitches are refitted to each chord: two
   * statements of the motif inside one section start their notes on the same
   * sixteenths whenever both are played in full.
   */
  it("repeats its motif rather than improvising every bar", () => {
    const pack = PACKS.find((entry) => entry.id === "chillhop")!;
    let compared = 0;
    for (const seed of SEEDS) {
      const spec = stationSpec(pack, seed, { minutes: 6 });
      const arrangement = getArrangement(spec);
      const sixteenth = (bar: number) => composeBar(spec, bar, arrangement).barSeconds / 16;
      const steps = (notes: NoteEvent[], bar: number) =>
        notes.map((note) => Math.round(note.t / sixteenth(bar))).join(",");
      for (let bar = 0; bar + 2 < 32; bar += 2) {
        const first = composeBar(spec, bar, arrangement);
        const again = composeBar(spec, bar + 2, arrangement);
        if (first.section.index !== again.section.index) continue;
        if (first.melody.length === 0 || first.melody.length !== again.melody.length) continue;
        // Swing moves odd sixteenths late, so compare to the nearest step.
        expect(steps(again.melody, bar + 2)).toBe(steps(first.melody, bar));
        compared++;
      }
    }
    expect(compared).toBeGreaterThan(3);
  });
});

describe("stations", () => {
  /**
   * A station's tracks differ from each other in more than their notes.
   *
   * Every seed used to get the pack's first chord bank, its default tempo and
   * the key of A, so a station was one piece of music with the details
   * shuffled. The seed now chooses all three.
   */
  it("gives a station's tracks different keys, tempos and chords", () => {
    for (const pack of PACKS) {
      const specs = Array.from({ length: 24 }, (_, i) => stationSpec(pack, 1000 + i * 7919));
      expect(new Set(specs.map((spec) => spec.key)).size, `${pack.id} keys`).toBeGreaterThanOrEqual(6);
      if (pack.tempo.max - pack.tempo.min >= 4) {
        expect(new Set(specs.map((spec) => spec.bpm)).size, `${pack.id} tempos`).toBeGreaterThanOrEqual(3);
      }
      if (pack.moodIds.length > 1) {
        expect(new Set(specs.map((spec) => spec.moodId)).size, `${pack.id} chord banks`).toBeGreaterThanOrEqual(2);
      }
      for (const spec of specs) {
        expect(spec.bpm).toBeGreaterThanOrEqual(pack.tempo.min);
        expect(spec.bpm).toBeLessThanOrEqual(pack.tempo.max);
        expect(pack.moodIds).toContain(spec.moodId);
      }
    }
  });

  it("gives the same seed the same track, and lets a link override it", () => {
    const pack = PACKS[0];
    expect(stationSpec(pack, 0xbeef)).toEqual(stationSpec(pack, 0xbeef));
    const pinned = stationSpec(pack, 0xbeef, { key: "Eb", bpm: pack.tempo.min });
    expect(pinned.key).toBe("Eb");
    expect(pinned.bpm).toBe(pack.tempo.min);
    // Naming the key does not change what the seed chose for the chords.
    expect(pinned.moodId).toBe(stationSpec(pack, 0xbeef).moodId);
  });

  /**
   * Every path that makes sound can find a station's own instruments.
   *
   * The spec does not carry them, and for a long time nothing in the app
   * passed them on: live playback, the radio's preview and the render queue
   * all played the default piano, lead and bass over each station's drums.
   * `instrumentsFor` is the one place that answers the question now.
   */
  it("finds each station's own instruments from its spec", () => {
    for (const pack of PACKS) {
      expect(instrumentsFor(packToSpec(pack, 1))).toBe(pack.instruments);
      expect(instrumentsFor(stationSpec(pack, 1))).toBe(pack.instruments);
    }
    expect(instrumentsFor({ packId: undefined })).toBeUndefined();
    expect(instrumentsFor({ packId: "no-such-pack" })).toBeUndefined();
  });
});

/**
 * Each station is its own piece of writing.
 *
 * Fourteen sets of instruments playing one recipe is one station fourteen
 * times, and that is what "they all sound the same" meant once the
 * instruments were fixed. These hold the differences in place: the things a
 * listener would name if asked what makes a bossa a bossa.
 */
describe("station writing", () => {
  /** The bars of a track where the whole band is in. */
  const fullBars = (packId: string, seed: number) => {
    const pack = PACKS.find((entry) => entry.id === packId)!;
    const spec = stationSpec(pack, seed, { minutes: 4 });
    const arrangement = getArrangement(spec);
    const bars = [];
    for (let bar = 0; bar < arrangement.totalBars; bar++) {
      const events = composeBar(spec, bar, arrangement);
      if (!events.section.rest && !events.section.noBass) bars.push({ spec, events });
    }
    return bars;
  };
  const stepOf = (note: NoteEvent, barSeconds: number) => Math.round((note.t / barSeconds) * 16);

  it("has a recipe for every station", () => {
    for (const pack of PACKS) expect(WRITING[pack.id], pack.id).toBeDefined();
  });

  it("gives the bossa a two-feel bass: four notes, on one, the and of two, three, the and of four", () => {
    for (const seed of SEEDS) {
      for (const { events } of fullBars("bossa", seed)) {
        expect(events.bass.map((note) => stepOf(note, events.barSeconds))).toEqual([0, 6, 8, 14]);
      }
    }
  });

  it("puts the house bass and the house chords between the kicks", () => {
    let offbeat = 0;
    let total = 0;
    for (const seed of SEEDS) {
      for (const { events } of fullBars("lofi-house", seed)) {
        for (const note of [...events.bass, ...events.keys]) {
          total++;
          if (stepOf(note, events.barSeconds) % 4 !== 0) offbeat++;
        }
      }
    }
    expect(offbeat / total).toBeGreaterThan(0.7);
  });

  it("walks the café's bass: most bars are four quarter notes", () => {
    let walking = 0;
    let total = 0;
    for (const seed of SEEDS) {
      for (const { events } of fullBars("cafe-jazz", seed)) {
        total++;
        if (events.bass.length === 4) walking++;
      }
    }
    expect(walking / total).toBeGreaterThan(0.5);
  });

  /**
   * A pad that takes two or three seconds to arrive, under chords that change
   * every second and a half, is three chords sounding at once. Every station
   * whose keys are that slow holds each chord for longer than the keys take.
   */
  it("holds a chord for longer than a slow instrument takes to speak", () => {
    for (const pack of PACKS) {
      const attack = (pack.instruments.keys as { ampAttack?: number }).ampAttack ?? 0;
      if (attack < 1) continue;
      for (const seed of SEEDS) {
        const spec = stationSpec(pack, seed, { minutes: 4 });
        const arrangement = getArrangement(spec);
        for (const section of arrangement.sections) {
          const seconds = chordBarsOf(spec, section) * (240 / section.bpm);
          expect(seconds, `${pack.id} holds a chord ${seconds.toFixed(1)} s`).toBeGreaterThan(attack * 1.5);
        }
      }
    }
  });

  /**
   * A bass note a semitone under a note of the chord, E under an F, is the
   * one way a note from the right scale sounds wrong down there. Walking
   * lines and anticipations are where it could happen.
   */
  it("never puts the bass a semitone under a note of the chord", () => {
    for (const pack of PACKS) {
      for (const seed of SEEDS) {
        const spec = stationSpec(pack, seed, { minutes: 4 });
        const arrangement = getArrangement(spec);
        for (let bar = 0; bar < Math.min(BARS, arrangement.totalBars); bar++) {
          const events = composeBar(spec, bar, arrangement);
          const tones = chordPcs(events.chord, spec.key);
          for (const note of events.bass) {
            const under = tones.some((tone) => (tone - (note.midi % 12) + 12) % 12 === 1);
            expect(under, `${pack.id} bar ${bar}: bass ${note.midi} under ${events.label}`).toBe(false);
          }
        }
      }
    }
  });

  it("keeps chords out of the whistle register and seconds out of the mud", () => {
    for (const pack of PACKS) {
      for (const seed of SEEDS) {
        const spec = stationSpec(pack, seed, { minutes: 4 });
        const arrangement = getArrangement(spec);
        let muddy = 0;
        const bars = Math.min(BARS, arrangement.totalBars);
        for (let bar = 0; bar < bars; bar++) {
          const notes = [...new Set(composeBar(spec, bar, arrangement).voicing)].sort((a, b) => a - b);
          expect(notes[notes.length - 1], `${pack.id} bar ${bar}`).toBeLessThanOrEqual(91);
          if (notes.some((midi, i) => i > 0 && midi - notes[i - 1] <= 2 && notes[i - 1] < 51)) muddy++;
        }
        expect(muddy / bars, `${pack.id}: bars with notes a tone apart low down`).toBeLessThan(0.34);
      }
    }
  });
});
