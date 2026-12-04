/**
 * The arc.
 *
 * An hour of unchanging music stops being listened to after ten minutes. A
 * track is therefore cut into sections of six to ten minutes, each of which may
 * change mood bank, nudge the tempo, open or close the filter, or drop the
 * drums entirely for a rest. Section boundaries come from the seed, so the arc
 * is as reproducible as the notes.
 *
 * Because sections carry their own tempo, bars are not all the same length.
 * Everything that needs to map bars to seconds goes through the arrangement's
 * time map rather than assuming a single bar duration.
 */

import { getMood, MOOD_IDS, type MoodId } from "./moods";
import { chance, randInt, randRange, trackRng, type Rng } from "./rng";
import { clamp, type ArcIntensity, type TrackSpec } from "./spec";
import { writingFor } from "./writing";

export interface Section {
  index: number;
  /** First bar of the section. */
  startBar: number;
  /** One past the last bar. */
  endBar: number;
  startTime: number;
  endTime: number;
  bpm: number;
  moodId: MoodId;
  progressionIndex: number;
  /** Multiplier on the tone filter cutoff. 1 = whatever the fader says. */
  brightness: number;
  /** Drums drop out entirely. */
  rest: boolean;
  /** The bass sits out as well: an intro, or the quietest kind of breakdown. */
  noBass?: boolean;
  /** No tune in this part. */
  noMelody?: boolean;
  /** Bars each chord lasts. One unless the part moves at half speed. */
  chordBars?: number;
  /**
   * Which tune and bass pattern this part plays.
   *
   * Parts that are the same letter of a song share one, so when the A part
   * comes back it is recognisably the A part. Absent on a long track, where
   * every section has its own.
   */
  motif?: number;
  /** What the part is, for a person: "intro", "A", "break". */
  part?: string;
}

export interface Arrangement {
  sections: Section[];
  totalBars: number;
  totalSeconds: number;
}

interface ArcProfile {
  /** Probability a section switches to a different mood bank. */
  moodChange: number;
  /** Maximum tempo nudge in bpm. */
  bpmNudge: number;
  /** Maximum filter swing, as a +/- fraction. */
  filterSwing: number;
  /** Probability a section is a rest. */
  rest: number;
  /** If true, the whole track is one section. */
  single: boolean;
}

const ARC_PROFILES: Record<ArcIntensity, ArcProfile> = {
  flat: { moodChange: 0, bpmNudge: 0, filterSwing: 0, rest: 0, single: true },
  gentle: { moodChange: 0, bpmNudge: 1, filterSwing: 0.15, rest: 0.12, single: false },
  wandering: { moodChange: 0.4, bpmNudge: 2, filterSwing: 0.3, rest: 0.2, single: false },
  restless: { moodChange: 0.75, bpmNudge: 3, filterSwing: 0.45, rest: 0.32, single: false },
};

const SECTION_MINUTES: readonly [number, number] = [6, 10];

export function barSecondsAtBpm(bpm: number): number {
  return (60 / bpm) * 4;
}

/**
 * Build the whole arrangement up front. Pure in (spec): the same spec always
 * produces the same section list, which is what makes a render resumable.
 */
/** At or under this many minutes a track is a song rather than an hour of weather. */
const SONG_MINUTES = 10;

/**
 * The shapes a short track can take.
 *
 * Letters are the parts that carry the music; each letter has its own chords,
 * tune and bass pattern, and keeps them every time it returns. `i` is an
 * intro, `k` a breakdown, `o` an outro.
 */
const SONG_FORMS: readonly string[] = [
  "iAABAkBAo",
  "AABBkABo",
  "iABACAo",
  "iAAkBBAo",
  "ABABCkAo",
  "iABkABCAo",
];

/**
 * A short track, planned as a song.
 *
 * The long planner below thinks in sections of six to ten minutes, which is
 * right for an hour and means a four-minute track is one section: the same
 * four chords, tune and bass pattern from the first bar to the last, with
 * nothing arriving and nothing leaving. Two such tracks differ in their key
 * and their notes and are otherwise the same piece, which is exactly how it
 * sounded when somebody pressed skip.
 *
 * So a short track gets a form. The seed picks one of a handful of shapes and
 * decides which of the bank's progressions is the A part, which the B and
 * which the C. An intro is the chords alone under a closed filter; the groove
 * arrives; the tune often waits for the second time round; a breakdown takes
 * the drums away; the outro lets go of them again. One part may move at half
 * speed, a chord every two bars. All of it is drawn from the seed, so the
 * shape is as repeatable as the notes are.
 */
function buildSong(spec: TrackSpec): Arrangement {
  const rng = trackRng(spec.seed, 131);
  const mood = getMood(spec.moodId);
  const barSeconds = barSecondsAtBpm(spec.bpm);
  const targetBars = Math.max(16, Math.round((spec.minutes * 60) / barSeconds / 4) * 4);

  // A part is eight bars, or sixteen where a bar goes by in under two seconds.
  // Long enough, either way, for the part's four chords to be heard once.
  const writing = writingFor(spec.packId);
  const block = Math.max(spec.bpm >= 104 ? 16 : 8, writing.chordBars * 4);
  const forms = writing.forms ?? SONG_FORMS;
  const form = forms[Math.floor(rng() * forms.length)];

  // Which progression each letter gets: the bank's three, in a shuffled order.
  const order = mood.progressions.map((_, i) => i);
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  const letters = ["A", "B", "C"];
  // One of the letters, sometimes, holds each chord for two bars.
  const slow = chance(rng, 0.4) ? letters[Math.floor(rng() * 2) + 1] : "";
  // The tune often sits out the first time the A part is heard.
  const lateTune = chance(rng, 0.6);
  // Whether the bass stays through the breakdown.
  const breakBass = chance(rng, 0.5);

  // The middle of the form repeats until the track is full; the outro, if the
  // form has one, is always last.
  const outro = form.endsWith("o");
  const body = outro ? form.slice(0, -1) : form;
  // What to play if the form ends before the track does: the form again,
  // without its intro. Its breakdowns come round again with it, so a long
  // track keeps losing its drums and getting them back instead of settling
  // into two parts taking turns until the end.
  const again = body.replace(/^i/, "") || "A";
  const parts: string[] = [];
  let planned = 0;
  const lengthOf = (part: string) => (part === "i" || part === "o" ? block / 2 : block);
  const outroBars = outro ? lengthOf("o") : 0;
  for (let i = 0; planned + outroBars < targetBars; i++) {
    const part = i < body.length ? body[i] : again[(i - body.length) % again.length];
    if (planned + lengthOf(part) + outroBars > targetBars + block / 2) break;
    parts.push(part);
    planned += lengthOf(part);
  }
  // A breakdown straight into the outro is the drums leaving twice. The last
  // part before the end is the A part, with the band in.
  if (outro && parts[parts.length - 1] === "k") parts[parts.length - 1] = "A";
  if (outro) parts.push("o");

  const sections: Section[] = [];
  let bar = 0;
  let heardA = false;
  parts.forEach((part, index) => {
    const letter = letters.indexOf(part);
    // Intros, breakdowns and outros play the A part's chords.
    const progressionIndex = order[(letter < 0 ? 0 : letter) % order.length];
    const bars = lengthOf(part);
    const section: Section = {
      index,
      startBar: bar,
      endBar: bar + bars,
      startTime: bar * barSeconds,
      endTime: (bar + bars) * barSeconds,
      bpm: spec.bpm,
      moodId: spec.moodId,
      progressionIndex,
      brightness: 1,
      rest: false,
      motif: progressionIndex,
      // A station that already holds its chords does not also get a slow part.
      chordBars: writing.chordBars > 1 ? writing.chordBars : part === slow ? 2 : 1,
      part: part === "i" ? "intro" : part === "k" ? "break" : part === "o" ? "outro" : part,
    };
    if (part === "i") {
      Object.assign(section, { rest: true, noBass: true, noMelody: true, brightness: 0.72 });
    } else if (part === "k") {
      Object.assign(section, { rest: true, noBass: !breakBass, brightness: 0.82 });
    } else if (part === "o") {
      Object.assign(section, { rest: true, noMelody: true, brightness: 0.78 });
    } else if (part === "A" && !heardA) {
      section.noMelody = lateTune;
      heardA = true;
    } else if (part === "C") {
      // The bridge: the same band, a little darker, and no tune over it.
      Object.assign(section, { noMelody: true, brightness: 0.9 });
    }
    sections.push(section);
    bar = section.endBar;
  });

  return { sections, totalBars: bar, totalSeconds: bar * barSeconds };
}

export function buildArrangement(spec: TrackSpec): Arrangement {
  const profile = ARC_PROFILES[spec.arc];
  // A short track is a song. A flat arc asks for one unchanging section and a
  // loop-safe render needs its end to meet its start, so both keep the plan
  // below.
  // The station has a say too: house is a build and a breakdown whatever its
  // arc is set to, and a drone is one stretch however short it is.
  const song = writingFor(spec.packId).song;
  const wantsSong = song === "always" || (song === "arc" && !profile.single);
  if (spec.minutes <= SONG_MINUTES && wantsSong && !spec.loopSafe) return buildSong(spec);
  const targetSeconds = spec.minutes * 60;
  const rng = trackRng(spec.seed, 101);
  const baseMood = getMood(spec.moodId);

  const sections: Section[] = [];
  let bar = 0;
  let time = 0;
  let index = 0;
  let previousWasRest = false;

  while (time < targetSeconds) {
    const first = index === 0;
    let moodId = spec.moodId;
    let bpm = spec.bpm;
    let brightness = 1;
    let rest = false;
    let progressionIndex = 0;

    if (!profile.single) {
      if (!first && chance(rng, profile.moodChange)) {
        moodId = neighbourMood(rng, spec.moodId);
      }
      const mood = getMood(moodId);
      /**
       * A loop-safe track holds one tempo, whatever the arc says.
       *
       * The wrap crossfades the material after the loop over the material at
       * its head, and those two stretches play *simultaneously*. One bpm of
       * difference is 0.17 s of drift across four bars at 75 bpm, roughly a
       * sixteenth note, so the overlap flams against itself and no length of
       * fade repairs it. Everything else the arc does still happens: sections
       * still change mood bank, brightness and rest.
       */
      if (profile.bpmNudge > 0 && !spec.loopSafe) {
        bpm = spec.bpm + randInt(rng, -profile.bpmNudge, profile.bpmNudge);
        // Pull towards the bank's comfortable range, but never further from the
        // track tempo than the arc allows.
        bpm = clamp(clampBpm(bpm, mood), spec.bpm - profile.bpmNudge, spec.bpm + profile.bpmNudge);
      }
      brightness = 1 + randRange(rng, -profile.filterSwing, profile.filterSwing);
      rest = !first && !previousWasRest && chance(rng, profile.rest);
      if (rest) brightness = Math.min(brightness, 1) * 0.8;
      progressionIndex = randInt(rng, 0, mood.progressions.length - 1);
    } else {
      progressionIndex = randInt(rng, 0, baseMood.progressions.length - 1);
    }

    const barSeconds = barSecondsAtBpm(bpm);
    let bars: number;
    if (profile.single) {
      bars = Math.max(4, Math.ceil(targetSeconds / barSeconds));
    } else {
      const minutes = randRange(rng, SECTION_MINUTES[0], SECTION_MINUTES[1]);
      // Round to a whole number of 4-bar phrases so changes land on a downbeat.
      bars = Math.max(8, Math.round((minutes * 60) / barSeconds / 4) * 4);
      const remaining = targetSeconds - time;
      if (remaining < bars * barSeconds * 1.4) {
        bars = Math.max(8, Math.ceil(remaining / barSeconds / 4) * 4);
      }
    }

    const section: Section = {
      index,
      startBar: bar,
      endBar: bar + bars,
      startTime: time,
      endTime: time + bars * barSeconds,
      bpm,
      moodId,
      progressionIndex,
      brightness,
      rest,
    };
    sections.push(section);

    bar = section.endBar;
    time = section.endTime;
    previousWasRest = rest;
    index++;
    if (index > 200) break; // hard stop; 200 sections is far past any real length
  }

  return {
    sections,
    totalBars: bar,
    totalSeconds: time,
  };
}

function clampBpm(bpm: number, mood: { bpm: readonly [number, number] }): number {
  return Math.max(mood.bpm[0] - 4, Math.min(mood.bpm[1] + 4, bpm));
}

/** Prefer a different bank, chosen deterministically. */
function neighbourMood(rng: Rng, current: MoodId): MoodId {
  const others = MOOD_IDS.filter((m) => m !== current);
  return others[Math.floor(rng() * others.length)];
}

/* --------------------------------------------------------------- time maps */

/** The section a bar belongs to. Bars past the end clamp to the last section. */
export function sectionAtBar(arrangement: Arrangement, bar: number): Section {
  const { sections } = arrangement;
  let lo = 0;
  let hi = sections.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (bar < sections[mid].endBar) hi = mid;
    else lo = mid + 1;
  }
  return sections[lo];
}

export function sectionAtTime(arrangement: Arrangement, time: number): Section {
  const { sections } = arrangement;
  let lo = 0;
  let hi = sections.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (time < sections[mid].endTime) hi = mid;
    else lo = mid + 1;
  }
  return sections[lo];
}

/** Seconds from the start of the track to the downbeat of `bar`. */
export function timeAtBar(arrangement: Arrangement, bar: number): number {
  if (bar <= 0) return 0;
  const last = arrangement.sections[arrangement.sections.length - 1];
  if (bar >= last.endBar) {
    return last.endTime + (bar - last.endBar) * barSecondsAtBpm(last.bpm);
  }
  const section = sectionAtBar(arrangement, bar);
  return section.startTime + (bar - section.startBar) * barSecondsAtBpm(section.bpm);
}

/** Length of a single bar, in seconds. */
export function barSeconds(arrangement: Arrangement, bar: number): number {
  return barSecondsAtBpm(sectionAtBar(arrangement, bar).bpm);
}

export function barAtTime(arrangement: Arrangement, time: number): number {
  if (time <= 0) return 0;
  const section = sectionAtTime(arrangement, time);
  return section.startBar + Math.floor((time - section.startTime) / barSecondsAtBpm(section.bpm));
}

/* -------------------------------------------------------------- memoisation */

const arrangementCache = new Map<string, Arrangement>();

function arrangementKey(spec: TrackSpec): string {
  // `loopSafe` is in the key because it suppresses the per-section tempo nudge,
  // which changes every bar boundary in the track. A cache key that covers less
  // than what `buildArrangement` reads is how one spec gets another's time map.
  // The station is in it because the station decides whether a short track
  // is a song and which shapes it may take.
  return `${spec.seed}|${spec.moodId}|${spec.bpm}|${spec.minutes}|${spec.arc}|${spec.loopSafe ? "L" : ""}|${spec.packId ?? ""}`;
}

/** Cached buildArrangement. The cache key covers every input it reads. */
export function getArrangement(spec: TrackSpec): Arrangement {
  const key = arrangementKey(spec);
  const hit = arrangementCache.get(key);
  if (hit) return hit;
  const built = buildArrangement(spec);
  if (arrangementCache.size > 64) arrangementCache.clear();
  arrangementCache.set(key, built);
  return built;
}
