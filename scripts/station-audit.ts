/**
 * What each station actually plays.
 *
 * The clash check asks whether notes rub. This asks the question before it:
 * are the fourteen stations different pieces of writing, or one piece on
 * fourteen sets of instruments? For each station it composes a few tracks the
 * way the radio would and reports what is in them: the shape of the track,
 * how long a chord lasts in seconds, how the bass and the chords are played,
 * how many notes each part plays in a bar, and where each part sits.
 *
 * Two stations whose rows read the same are the same station. It also flags
 * the things that sound wrong without being a clash: chords packed into
 * seconds low down, a chord that changes faster than its instrument can speak,
 * a part that plays nothing.
 *
 *   npx tsx scripts/station-audit.ts
 */

import { composeBar } from "@/engine/compose";
import { getArrangement } from "@/engine/sections";
import { trackRng } from "@/engine/rng";
import { weighted, writingFor } from "@/engine/writing";
import { PACKS, stationSpec } from "@/styles";

const SEEDS = [0x3f2a91c, 0x9b4ea28f, 0x51c0de, 0xa11ce, 0xbeef01, 0x7e57ab];
const NOTE = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const name = (midi: number) => `${NOTE[((midi % 12) + 12) % 12]}${Math.floor(midi / 12) - 1}`;

/** Seconds a slow voice takes to reach full level, where the voice says. */
function attackOf(voice: unknown): number {
  const attack = (voice as { ampAttack?: number } | undefined)?.ampAttack;
  return typeof attack === "number" ? attack : 0;
}

for (const pack of PACKS) {
  const writing = writingFor(pack.id);
  const forms = new Set<string>();
  const comps = new Set<string>();
  const basses = new Set<string>();
  const per = { keys: 0, bass: 0, melody: 0, drums: 0 };
  const range = {
    keys: [127, 0], bass: [127, 0], melody: [127, 0],
  } as Record<"keys" | "bass" | "melody", [number, number]>;
  let bars = 0;
  let chordSeconds = 0;
  let chords = 0;
  let lowSeconds = 0;
  let melodyBars = 0;
  let tempo = 0;

  for (const seed of SEEDS) {
    const spec = stationSpec(pack, seed, { minutes: 4 });
    const arrangement = getArrangement(spec);
    tempo += spec.bpm;
    forms.add(arrangement.sections.map((s) => (s.part ?? "·").slice(0, 1)).join(""));
    comps.add(weighted(writing.comp, trackRng(seed, 4300)()));

    let previous = "";
    for (let bar = 0; bar < arrangement.totalBars; bar++) {
      const events = composeBar(spec, bar, arrangement);
      bars++;
      per.keys += events.keys.length;
      per.bass += events.bass.length;
      per.melody += events.melody.length;
      per.drums += events.drums.length;
      if (events.melody.length) melodyBars++;
      if (events.label !== previous) chords++;
      previous = events.label;
      chordSeconds += events.barSeconds;
      basses.add(weighted(
        writing.bass,
        trackRng(seed, 4200 + (events.section.motif ?? events.section.index))(),
      ));

      for (const part of ["keys", "bass", "melody"] as const) {
        for (const note of events[part]) {
          range[part][0] = Math.min(range[part][0], note.midi);
          range[part][1] = Math.max(range[part][1], note.midi);
        }
      }
      // Two notes of one chord a whole step or less apart with the lower one
      // under the E flat below middle C, which is where arrangers stop writing
      // seconds: it is in key and it is mud.
      const notes = [...new Set(events.voicing)].sort((a, b) => a - b);
      for (let i = 1; i < notes.length; i++) {
        if (notes[i] - notes[i - 1] <= 2 && notes[i - 1] < 51) { lowSeconds += events.barSeconds; break; }
      }
    }
  }

  const span = (r: [number, number]) => (r[1] === 0 ? "silent" : `${name(r[0])}–${name(r[1])}`);
  const each = (n: number) => (n / bars).toFixed(1);
  // What the mix comes out as once the station's own levels are applied.
  const mix = stationSpec(pack, SEEDS[0]).mix as unknown as Record<string, number>;
  const perChord = chordSeconds / Math.max(1, chords);
  const keysAttack = attackOf(pack.instruments?.keys);
  const leadAttack = attackOf(pack.instruments?.melody);

  const flags: string[] = [];
  if (keysAttack > 0 && perChord < keysAttack * 1.5) {
    flags.push(`chords last ${perChord.toFixed(1)} s on keys that take ${keysAttack} s to arrive`);
  }
  if (lowSeconds / chordSeconds > 0.1) {
    flags.push(`${Math.round((lowSeconds / chordSeconds) * 100)}% of bars have notes a tone apart low down`);
  }
  if (range.keys[1] > 91) flags.push(`chords reach ${name(range.keys[1])}, which is whistle register`);
  if (per.melody === 0 && (mix.melody ?? 0) > 0) flags.push("melody is turned up and plays nothing");
  if ((mix.melody ?? 0) === 0) flags.push("melody is written and turned off");
  if ((mix.bass ?? 0) === 0) flags.push("bass is written and turned off");

  console.log(`\n${pack.name}  (${pack.id})  about ${Math.round(tempo / SEEDS.length)} bpm`);
  console.log(`  shapes   ${[...forms].join("  ")}`);
  console.log(`  chords   ${[...comps].join(", ")}; ${perChord.toFixed(1)} s each; ${each(per.keys)} notes a bar; ${span(range.keys)}`);
  console.log(`  bass     ${[...basses].join(", ")}; ${each(per.bass)} notes a bar; ${span(range.bass)}`);
  console.log(`  tune     ${writing.melody.style}; ${each(per.melody)} notes a bar, in ${Math.round((melodyBars / bars) * 100)}% of bars; ${span(range.melody)}${leadAttack ? `; lead takes ${leadAttack} s to arrive` : ""}`);
  console.log(`  drums    ${each(per.drums)} hits a bar`);
  console.log(`  levels   ${Object.entries(mix).filter(([, v]) => typeof v === "number").map(([k, v]) => `${k} ${v}`).join("  ")}  trim ${pack.trimDb ?? 0} dB`);
  for (const flag of flags) console.log(`  !        ${flag}`);
}
