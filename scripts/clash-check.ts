/**
 * Where the notes rub.
 *
 * Nobody running this can be asked to listen to fourteen stations for an hour
 * each, so this reads the score instead. For every style pack, every chord bank
 * the pack owns, a handful of seeds and a few minutes of bars, it asks the
 * composer for the notes and finds every pair that sounds at once a minor
 * second or minor ninth apart: the interval that reads as a wrong note rather
 * than as colour. A major seventh the other way up is left alone, because a
 * root under its own major seventh is half of what a major seventh chord is.
 *
 * It also counts bass notes that are not in the chord they are under, and for
 * how long, since a held chromatic bass note is the other way a bar sounds
 * wrong.
 *
 * The number that matters is seconds of clash per minute of music. It is not
 * zero in good music and should not be: a passing note that rubs for a
 * sixteenth is a passing note. It is a way to compare one build of the
 * composer with another, and to find which bank and which interval is
 * responsible.
 *
 *   npx tsx scripts/clash-check.ts            every pack
 *   npx tsx scripts/clash-check.ts --varied   the tracks the radio plays
 */

import { composeBar, type NoteEvent } from "@/engine/compose";
import { LOG_DRUM_DEGREES } from "@/engine/kits";
import { getArrangement } from "@/engine/sections";
import { chordPcs, keyRootPc } from "@/engine/theory";
import { PACKS, packToSpec, stationSpec } from "@/styles";

const SEEDS = [0x3f2a91c, 0x9b4ea28f, 0x51c0de, 0xa11ce, 0xbeef01, 0x7e57ab];
const BARS = 96;

/** Overlaps shorter than this are passing notes, and passing notes are fine. */
const PASSING = 0.09;

/** How long a log drum note is heard for. It is a struck thing; it does not sustain. */
const LOG_SECONDS = 0.22;

interface Sounding { part: string; midi: number; t: number; end: number }

interface Tally { music: number; rub: number; offKey: number; by: Map<string, number> }

function tally(): Tally {
  return { music: 0, rub: 0, offKey: 0, by: new Map() };
}

function measure(varied: boolean): Map<string, Tally> {
  const out = new Map<string, Tally>();

  for (const pack of PACKS) {
    for (const moodId of varied ? [null] : pack.moodIds) {
      const name = `${pack.id}${moodId ? ` / ${moodId}` : ""}`;
      const sum = tally();
      out.set(name, sum);

      for (const seed of SEEDS) {
        const spec = moodId
          ? packToSpec(pack, seed, { moodId, minutes: 12 })
          : stationSpec(pack, seed, { minutes: 12 });
        const arrangement = getArrangement(spec);
        // The log drum is tuned so its five notes are the key's pentatonic.
        const logRoot = 57 + ((keyRootPc(spec.key) + 18) % 12) - 6;

        for (let bar = 0; bar < BARS; bar++) {
          const events = composeBar(spec, bar, arrangement);
          sum.music += events.barSeconds;

          const part = (label: string, notes: NoteEvent[]): Sounding[] =>
            notes.map((note) => ({ part: label, midi: note.midi, t: note.t, end: note.t + note.dur }));
          const sounding: Sounding[] = [
            ...part("keys", events.keys),
            ...part("bass", events.bass),
            ...part("melody", events.melody),
            ...events.drums
              .filter((hit) => hit.kind === "logdrum")
              .map((hit) => ({
                part: "log",
                midi: logRoot + LOG_DRUM_DEGREES[(hit.variant ?? 0) % LOG_DRUM_DEGREES.length],
                t: hit.t,
                end: hit.t + LOG_SECONDS,
              })),
          ];

          for (let i = 0; i < sounding.length; i++) {
            for (let j = i + 1; j < sounding.length; j++) {
              const [a, b] = [sounding[i], sounding[j]];
              if (a.part === b.part) continue;
              const overlap = Math.min(a.end, b.end) - Math.max(a.t, b.t);
              if (overlap < PASSING) continue;
              const [lo, hi] = a.midi <= b.midi ? [a, b] : [b, a];
              if ((hi.midi - lo.midi) % 12 !== 1) continue;
              sum.rub += overlap;
              const key = `${hi.part} a semitone over ${lo.part}  [${events.chord.q}]`;
              sum.by.set(key, (sum.by.get(key) ?? 0) + overlap);
            }
          }

          const inChord = new Set(chordPcs(events.chord, spec.key));
          if (events.chord.bass !== undefined) inChord.add((keyRootPc(spec.key) + events.chord.bass) % 12);
          for (const note of events.bass) {
            if (!inChord.has(((note.midi % 12) + 12) % 12) && note.dur >= PASSING) sum.offKey += note.dur;
          }
        }
      }
    }
  }
  return out;
}

const varied = process.argv.includes("--varied");
const results = measure(varied);

console.log(`\nseconds per minute of music, ${varied ? "as the radio plays it" : "every chord bank"}\n`);
console.log(`${"pack / bank".padEnd(36)} ${"rub".padStart(6)} ${"bass off chord".padStart(15)}`);

const all = tally();
for (const [name, sum] of results) {
  const perMinute = (seconds: number) => ((seconds / sum.music) * 60).toFixed(2);
  console.log(`${name.padEnd(36)} ${perMinute(sum.rub).padStart(6)} ${perMinute(sum.offKey).padStart(15)}`);
  all.music += sum.music;
  all.rub += sum.rub;
  all.offKey += sum.offKey;
  for (const [key, seconds] of sum.by) all.by.set(key, (all.by.get(key) ?? 0) + seconds);
}

console.log(
  `\n${"everything".padEnd(36)} ${((all.rub / all.music) * 60).toFixed(2).padStart(6)} `
  + `${((all.offKey / all.music) * 60).toFixed(2).padStart(15)}`,
);

console.log("\nwhat is rubbing, by share of the total\n");
for (const [key, seconds] of [...all.by].sort((a, b) => b[1] - a[1]).slice(0, 14)) {
  console.log(`${((seconds / all.rub) * 100).toFixed(1).padStart(5)}%  ${key}`);
}
