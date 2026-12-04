/**
 * The generator.
 *
 * `composeBar(spec, bar)` returns every event in one bar as plain data: no
 * audio, no Tone.js, no side effects. Both the live studio and the offline
 * renderer schedule from this same function, which is what makes the preview a
 * true prediction of the file. It is a pure function of (spec, bar): no state
 * is carried from the previous bar, so bar 847 is bar 847 however you got there.
 */

import { getMood } from "./moods";
import {
  barRng, chance, pick, pickWeighted, randInt, randRange, Stream, trackRng, type Rng,
} from "./rng";
import { FILL_CLEARS_ABOVE, phraseStateAt, type PhraseState } from "./phrases";
import {
  barSecondsAtBpm, getArrangement, sectionAtBar, type Arrangement, type Section,
} from "./sections";
import type { TrackSpec } from "./spec";
import { feelPattern, ghostProfile, ghostScale } from "./feels";
import { getDrumKit, LOG_DRUM_DEGREES } from "./kits";
import { getRegister, isSequential, voiceChord } from "./voicings";
import {
  bassMidi, chordLabel, chordPcs, keyPentatonicPcs, keyScalePcs, type ChordSymbol,
} from "./theory";
import {
  weighted, WRITING, writingFor, type BassStyle, type CompStyle, type MelodyStyle,
} from "./writing";

export type DrumKind =
  | "kick" | "snare" | "ghost" | "hat" | "openhat" | "rim" | "shaker" | "logdrum";

export interface NoteEvent {
  /** Seconds from the start of the bar. */
  t: number;
  midi: number;
  /** Seconds. */
  dur: number;
  /** 0-1. */
  vel: number;
}

export interface DrumHit {
  t: number;
  kind: DrumKind;
  vel: number;
  /** Which of the 16 steps this hit belongs to, for the UI grid. */
  step: number;
  /**
   * Which resampled copy of the voice to play, when the choice is musical
   * rather than cosmetic. The log drum uses it to pick a scale degree; every
   * other voice leaves it out and gets the usual per-step detune.
   */
  variant?: number;
}

export interface TextureEvent {
  t: number;
  vel: number;
}

export interface BarEvents {
  bar: number;
  section: Section;
  chord: ChordSymbol;
  label: string;
  /** Index of this chord within the section's looping progression. */
  chordIndex: number;
  progressionLength: number;
  barSeconds: number;
  /** Where this bar sits in its phrase, and what the phrase is doing. */
  phrase: PhraseState;
  voicing: number[];
  keys: NoteEvent[];
  bass: NoteEvent[];
  melody: NoteEvent[];
  drums: DrumHit[];
  crackle: TextureEvent[];
}

const STEPS = 16;

/* ------------------------------------------------------------------- chords */

/** The progression in force at a bar, and where in it we are. */
export function progressionAt(spec: TrackSpec, bar: number, arrangement?: Arrangement) {
  const arr = arrangement ?? getArrangement(spec);
  const section = sectionAtBar(arr, bar);
  const mood = getMood(section.moodId);
  const progression = mood.progressions[section.progressionIndex % mood.progressions.length];
  // A part at half speed holds each chord for two bars, and a station whose
  // keys are a pad holds every chord for two or four.
  const held = Math.floor((bar - section.startBar) / chordBarsOf(spec, section));
  const index = ((held % progression.length) + progression.length) % progression.length;
  return { section, mood, progression, index };
}

/** How many bars a chord lasts in a part: the part's own count, or the station's. */
export function chordBarsOf(spec: TrackSpec, section: Section): number {
  return Math.max(1, section.chordBars ?? writingFor(spec.packId).chordBars);
}

/** The chord sounding at a bar. Cheap; safe to call from render code. */
export function chordAt(spec: TrackSpec, bar: number, arrangement?: Arrangement): ChordSymbol {
  const { progression, index } = progressionAt(spec, bar, arrangement);
  return progression[index];
}

/**
 * The voicing for a bar. Voice-led from the previous bar's *canonical* voicing
 * rather than from whatever was actually played, so there is exactly one level
 * of lookback and no chain of mutable state to carry.
 */
function voicingFor(spec: TrackSpec, bar: number, arrangement: Arrangement, center: number): number[] {
  const register = getRegister(spec.register);
  // `center` comes from the drift layer, which nudges the whole track up and
  // down over a section. It moves the register rather than replacing it.
  const nudge = center - 60;
  const shifted = { low: register.low + nudge, high: register.high + nudge };

  const at = (b: number, previous?: readonly number[]) =>
    voiceChord(spec.voicing, {
      chord: chordAt(spec, b, arrangement),
      key: spec.key,
      rng: barRng(spec.seed, b, Stream.VOICING),
      register: shifted,
      previous,
    });

  if (bar <= 0) return at(0);
  return at(bar, at(bar - 1));
}

/* -------------------------------------------------------------------- swing */

/**
 * Swing delays every other sixteenth. At 100 the off-beats land half a step
 * late; at 0 the grid is rigid. Only odd steps move; even steps stay put, or
 * the whole bar would simply be late.
 */
export function swungTime(step: number, sixteenth: number, swing: number): number {
  const t = step * sixteenth;
  return step % 2 === 1 ? t + (swing / 100) * 0.5 * sixteenth : t;
}

/* ------------------------------------------------------------------- drums */

/** One note of the log drum's line: where, which degree, how hard. */
interface LogDrumNote {
  step: number;
  degree: number;
  vel: number;
}

/**
 * The log drum's line, drawn once for the track and two bars long.
 *
 * A tongue drum in this music carries the hook, so this is a line rather than
 * an accent: the same four to six notes in the same places every time round,
 * moving mostly by neighbouring degrees, because that is what makes a sequence
 * of pitches read as a melody. Redrawing one to three random hits on random
 * degrees every bar gives a listener nothing to learn, and it leaves Afro-lofi
 * and Chillhop measuring as the closest pair of the fourteen style packs. Two
 * bars long, because a one-bar figure at 112 bpm reads as a ringtone.
 *
 * Drawn from a track stream rather than a bar stream, so it is the same line in
 * bar 3 and in bar 403, and it cannot shift a single drum draw in any bar.
 */
function logDrumFigure(seed: number): LogDrumNote[][] {
  const rng = trackRng(seed, 733);
  const candidates = [0, 2, 3, 6, 8, 10, 11, 14];
  const bars: LogDrumNote[][] = [[], []];
  let degree = randInt(rng, 0, LOG_DRUM_DEGREES.length - 1);

  for (let half = 0; half < 2; half++) {
    // Four to six a bar. A part that plays on a third of the sixteenths reads
    // as a part; one that plays twice a bar reads as a sound effect.
    const count = pickWeighted(rng, [4, 5, 6], [2, 3, 2]);
    // The first bar starts on the downbeat; the second answers it somewhere
    // else, so the two halves are a phrase rather than a repeat.
    const steps = new Set<number>([half === 0 ? 0 : pick(rng, [2, 3, 6])]);
    let guard = 0;
    while (steps.size < count && guard++ < 32) steps.add(pick(rng, candidates));

    for (const step of [...steps].sort((a, b) => a - b)) {
      const move = pickWeighted(rng, [-2, -1, 0, 1, 2], [1, 3, 1.5, 3, 1]);
      degree = Math.max(0, Math.min(LOG_DRUM_DEGREES.length - 1, degree + move));
      bars[half].push({
        step,
        degree,
        vel: randRange(rng, 0.34, 0.5) * (step % 4 === 0 ? 1.15 : 1),
      });
    }
  }
  return bars;
}

function composeDrums(
  spec: TrackSpec,
  bar: number,
  section: Section,
  sixteenth: number,
  phrase: PhraseState,
): DrumHit[] {
  // A section-long rest is minutes of no drums; a phrase dropout is four to
  // eight bars of it. The second is the one you notice, because the drums come
  // back while you still remember them.
  if (section.rest) return [];

  const rng = barRng(spec.seed, bar, Stream.DRUMS);
  const ghostRng = barRng(spec.seed, bar, Stream.GHOST);
  const hits: DrumHit[] = [];
  const used = new Set<number>();

  const push = (step: number, kind: DrumKind, vel: number, drag = 0) => {
    hits.push({ t: swungTime(step, sixteenth, spec.swing) + drag, kind, vel, step });
  };

  // A dropout plays nothing but the fill on its last bar. Coming back in is a
  // twenty-decibel step in the top end, and a step that size wants a beat of
  // warning; going out is the same step in reverse and needs none, because an
  // ear forgives a drop and flinches at an entrance.
  if (phrase.phrase.dropout) {
    if (phrase.fill > 0) {
      applyFill(hits, phrase.fill, spec, bar, sixteenth, push);
      hits.sort((a, b) => a.t - b.t);
    }
    return hits;
  }

  /**
   * Placement comes from the feel; everything after it is craft.
   *
   * The grammar decides where the kick, snare, hat and rim land, through six
   * genuinely different functions rather than one pattern with knobs. Ghosts,
   * fills, the extras and the humanising drag are the same craft whatever the
   * grammar, so they stay here.
   */
  const pattern = feelPattern(spec.feel, rng, bar, phrase.density);

  for (const placement of pattern.kick) {
    used.add(placement.step);
    push(placement.step, "kick", placement.accent);
  }
  for (const placement of pattern.snare) {
    used.add(placement.step);
    push(placement.step, "snare", placement.accent, placement.drag ?? 0);
  }

  // Ghost snares: quiet, probabilistic, and never on the backbeat itself. Kept
  // sparse on purpose, because a ghost on every off-sixteenth stops being a
  // detail and becomes the pattern. Drawn whatever the grammar says, so a feel
  // that does not want them cannot shift the fill that comes after, and drawn
  // before the phrase wave scales them, so a thin phrase cannot shift the
  // numbers every later part is given. How many, and how readily, comes from
  // the grammar: see `GHOST_PROFILE`.
  const ghostProfileForFeel = ghostProfile(spec.feel);
  const drawnGhosts = pickWeighted(ghostRng, [0, 1, 2, 3], [1.5, 3, 3, 1.5]);
  const ghostBudget = Math.round(
    drawnGhosts * ghostProfileForFeel.budget * ghostScale(spec.feel, phrase.density),
  );
  let ghosts = 0;
  for (let step = 0; step < STEPS && ghosts < ghostBudget; step++) {
    if (used.has(step) || step % 4 === 0) continue;
    const odd = step % 2 === 1;
    if (chance(ghostRng, odd ? ghostProfileForFeel.odd : ghostProfileForFeel.even)) {
      if (pattern.ghosts) {
        push(step, "ghost", randRange(ghostRng, 0.1, 0.26), randRange(ghostRng, 0, 0.012));
        used.add(step);
      } else {
        randRange(ghostRng, 0.1, 0.26);
        randRange(ghostRng, 0, 0.012);
      }
      ghosts++;
    }
  }

  for (const placement of pattern.hat) {
    const open = pattern.openHatSteps.includes(placement.step);
    push(placement.step, open ? "openhat" : "hat", placement.accent);
  }

  for (const placement of pattern.rim) {
    push(placement.step, "rim", placement.accent);
  }

  /**
   * Percussion only the kits that ask for it get.
   *
   * The draws happen either way, because a kit without a shaker must not shift
   * the fill that comes after; only the pushes are gated. Same rule as the
   * kick's click and the metallic hat's unused noise.
   */
  const extras = getDrumKit(spec.kitId).extras;

  const shakerSixteenths = chance(rng, 0.55);
  if (extras.shaker) {
    // Straight through the bar, quiet, accents where the hat is not.
    for (let step = shakerSixteenths ? 0 : 2; step < STEPS; step += shakerSixteenths ? 2 : 4) {
      push(step, "shaker", step % 4 === 2 ? randRange(rng, 0.3, 0.42) : randRange(rng, 0.16, 0.26));
    }
  }

  if (extras.logDrum) {
    // The line belongs to the track rather than to the bar. All the bar decides
    // is how hard it was hit this time round, which is the difference between a
    // part being played and a part being triggered.
    for (const note of logDrumFigure(spec.seed)[bar % 2]) {
      hits.push({
        t: swungTime(note.step, sixteenth, spec.swing),
        kind: "logdrum",
        vel: note.vel * randRange(rng, 0.86, 1.06),
        step: note.step,
        // The degree is the musical part: a tongue drum plays notes, and which
        // note is what separates this from a tom.
        variant: note.degree,
      });
    }
  }

  if (phrase.fill > 0) applyFill(hits, phrase.fill, spec, bar, sixteenth, push);

  hits.sort((a, b) => a.t - b.t);
  return hits;
}

/**
 * The last beat of the bar, and never more than that. A fill that takes the
 * second half of a bar stops reading as a fill: with the kick and the hats
 * cleared out of it, two beats of snare rolls measure quieter than the groove
 * they replaced, which is a hole rather than an event.
 */
const FILL_STEPS = 4;

/**
 * Turn the last beat of a bar into a fill.
 *
 * There are two kinds. The small one adds something, an open hat where a closed
 * one was or one extra kick leaning into the next bar, and that is what a fill
 * in this music usually is. The larger one is the groove getting out of the way:
 * beat is cleared and rebuilt as a run that arrives somewhere. Clearing first
 * is what makes the second kind read as a fill rather than as the drummer
 * playing two things at once.
 */
function applyFill(
  hits: DrumHit[],
  size: number,
  spec: TrackSpec,
  bar: number,
  sixteenth: number,
  push: (step: number, kind: DrumKind, vel: number, drag?: number) => void,
): void {
  const rng = barRng(spec.seed, bar, Stream.FILL);
  const from = STEPS - FILL_STEPS;

  if (size <= FILL_CLEARS_ABOVE) {
    const step = pickWeighted(rng, [12, 14, 15], [1, 3, 2]);
    if (chance(rng, 0.55)) push(step, "openhat", randRange(rng, 0.34, 0.5));
    else push(step, "kick", randRange(rng, 0.55, 0.8));
    return;
  }

  // Everything already scheduled in the fill window goes.
  for (let i = hits.length - 1; i >= 0; i--) {
    if (hits[i].step >= from) hits.splice(i, 1);
  }

  // The kick on the beat mostly stays. Losing the bottom for a beat is the
  // single thing that makes a fill sound like the track dropping out.
  if (chance(rng, 0.7)) push(from, "kick", randRange(rng, 0.6, 0.85));

  const density = 0.55 + 0.4 * size;
  for (let step = from; step < STEPS; step++) {
    const through = (step - from + 1) / FILL_STEPS;
    // The last two sixteenths always sound. A fill has to reach the bar line;
    // one that draws its way down to a single hit reads as a missing hat.
    const certain = step >= STEPS - 2;
    if (!certain && !chance(rng, density * (0.7 + 0.5 * through))) continue;
    const kind: DrumKind = chance(rng, 0.45 - 0.3 * through) ? "ghost" : "snare";
    // Velocity rises through the fill, which is most of why it feels like it
    // is going somewhere.
    push(step, kind, (0.34 + 0.46 * through) * (0.7 + 0.3 * size), randRange(rng, 0, 0.01));
  }

  // The biggest ones double up on the last sixteenth and hand over with an
  // open hat, so the fill ends louder than the groove it interrupted.
  if (size > 0.8) {
    push(STEPS - 1, "snare", randRange(rng, 0.6, 0.8), sixteenth * 0.5);
    if (chance(rng, 0.75)) push(STEPS - 1, "openhat", randRange(rng, 0.45, 0.62));
  }
}

/* -------------------------------------------------------------------- keys */

/** Where the stabs fall when the chords are played between the beats. */
const OFFBEAT_STABS: readonly (readonly number[])[] = [
  [2, 6, 10, 14],
  [2, 6, 10],
  [3, 6, 11, 14],
  [2, 6, 11, 14],
];

/** The bossa comp is a two-bar figure; these are its two halves. */
const BOSSA_COMP: readonly (readonly number[])[] = [
  [0, 3, 6, 10, 13],
  [0, 3, 6, 11, 14],
];

function composeKeys(
  spec: TrackSpec,
  bar: number,
  voicing: number[],
  barLength: number,
  sixteenth: number,
  /** Whether the chord changed on this bar, or is carrying on from the last. */
  fresh: boolean,
): NoteEvent[] {
  const rng = barRng(spec.seed, bar, Stream.KEYS);
  const events: NoteEvent[] = [];

  // The chord usually lands on the downbeat, sometimes a sixteenth early. That
  // anticipation is most of what makes a comp feel unhurried.
  const anticipate = chance(rng, 0.22);
  const start = anticipate ? -sixteenth * (spec.swing > 50 ? 1 : 0.5) : 0;
  const spread = randRange(rng, 0.008, 0.032); // a slight roll, low note first
  const held = barLength * randRange(rng, 0.62, 0.95);
  const baseVel = randRange(rng, 0.34, 0.5);

  /**
   * Struck together, or laid out across the bar.
   *
   * Arpeggiation is the one voicing strategy that is a decision about time
   * rather than about pitch, so it lives here rather than in the note list. The
   * same voicing played as a chord and played as an arpeggio is the difference
   * between Chillhop and Bossa with nothing else changed.
   */
  if (isSequential(spec.voicing)) {
    // Sixteenths, wrapping if the chord has fewer notes than the pattern needs,
    // so the figure keeps moving instead of stopping halfway through the bar.
    const stepsPerNote = pick(rng, [2, 2, 3, 4]);
    const count = Math.max(voicing.length, Math.floor(STEPS / stepsPerNote));
    for (let i = 0; i < count; i++) {
      const step = i * stepsPerNote;
      if (step >= STEPS) break;
      // Up, or up then back down, decided once for the bar.
      const order = i % (voicing.length * 2 - 2 || 1);
      const index = order < voicing.length ? order : voicing.length * 2 - 2 - order;
      events.push({
        t: swungTime(step, sixteenth, spec.swing),
        midi: voicing[Math.max(0, Math.min(voicing.length - 1, index))],
        dur: sixteenth * stepsPerNote * randRange(rng, 1.1, 1.9),
        vel: baseVel * randRange(rng, 0.78, 1) * (step % 4 === 0 ? 1 : 0.86),
      });
    }
    return events;
  }

  /**
   * How the chords are played, chosen once for the track.
   *
   * A chord struck on the downbeat and left to ring is one way to comp, and
   * with only that every track has the same pulse whatever its notes are. So
   * there are eight ways, and each station has its own odds of each: see
   * `writing.ts`. A track that belongs to no station draws from the reference
   * four, and keeps a pad or a wide-open piano to the two that suit it,
   * because a cluster pulsing in quarters is a different instrument.
   */
  const sustained = spec.voicing === "cluster" || spec.voicing === "open";
  const ownStation = spec.packId !== undefined && WRITING[spec.packId] !== undefined;
  const style = weighted<CompStyle>(
    !ownStation && sustained ? { held: 3, charleston: 2 } : writingFor(spec.packId).comp,
    trackRng(spec.seed, 4300)(),
  );
  const strike = (t: number, dur: number, level: number, notes: readonly number[] = voicing, roll = spread) => {
    notes.forEach((midi, i) => {
      events.push({ t: t + i * roll, midi, dur: Math.max(0.05, dur - i * roll), vel: baseVel * level * (1 - i * 0.04) });
    });
  };
  const stepAt = (step: number) => swungTime(step, sixteenth, spec.swing);

  if (style === "swell") {
    // A pad. One chord for the whole bar and a little into the next, so there
    // is no gap for the slow attack to fall into, and nothing early or rolled:
    // a sound that takes two seconds to arrive has no use for a sixteenth of
    // anticipation. Every bar plays its own chord rather than one note being
    // held across four, so a bar is still everything that sounds in it and a
    // render can start anywhere.
    strike(0, barLength * 1.04, fresh ? 0.94 : 0.8, voicing, 0);
    return events;
  }
  if (style === "rolled") {
    // A quiet piano: the chord from the bottom up, a note at a time, and the
    // top of it touched again in the second half of the bar.
    const roll = sixteenth * randRange(rng, 0.45, 0.95);
    strike(Math.max(0, start), barLength * 0.97, 0.92, voicing, roll);
    if (chance(rng, 0.55)) {
      const top = voicing.slice(-2);
      strike(stepAt(pick(rng, [8, 10, 12])), barLength * 0.3, 0.6, top, sixteenth * 0.5);
    }
    return events;
  }
  if (style === "offbeat") {
    // Stabs between the kicks. The pattern belongs to the track, and what the
    // bar decides is only how hard each one was hit.
    const stabs = pick(trackRng(spec.seed, 4301), OFFBEAT_STABS);
    for (const step of stabs) {
      strike(stepAt(step), sixteenth * randRange(rng, 1.3, 1.9), randRange(rng, 0.78, 0.96), voicing, 0.004);
    }
    return events;
  }
  if (style === "bossa") {
    const figure = BOSSA_COMP[((bar % 2) + 2) % 2];
    figure.forEach((step, i) => {
      const last = i === figure.length - 1;
      strike(
        step === 0 ? Math.max(0, start) : stepAt(step),
        sixteenth * (last ? 2.6 : randRange(rng, 1.5, 2.2)),
        step === 0 ? 0.95 : randRange(rng, 0.66, 0.84),
        // The thumb plays the bottom string on the beat and leaves it alone
        // on the hits between.
        step % 4 === 0 ? voicing : voicing.slice(1),
        0.006,
      );
    });
    return events;
  }

  if (style === "charleston") {
    strike(start, sixteenth * 3.2, 1);
    strike(stepAt(6), barLength * randRange(rng, 0.4, 0.55), 0.86);
    return events;
  }
  if (style === "halves") {
    strike(start, sixteenth * randRange(rng, 5.5, 7), 1);
    strike(stepAt(8), sixteenth * randRange(rng, 5, 7), 0.82, voicing.slice(chance(rng, 0.5) ? 1 : 0));
    return events;
  }
  if (style === "pulse") {
    [0, 4, 8, 12].forEach((step, beat) => {
      strike(beat === 0 ? start : stepAt(step), sixteenth * 3, beat % 2 === 0 ? 0.9 : 0.66);
    });
    return events;
  }

  strike(start, held, 1);

  // A second, shorter stab in the back half of the bar, fairly often.
  if (chance(rng, 0.42)) {
    const step = pick(rng, [8, 10, 11, 14]);
    const t = swungTime(step, sixteenth, spec.swing);
    const vel = baseVel * randRange(rng, 0.5, 0.75);
    const sub = voicing.slice(chance(rng, 0.5) ? 1 : 0);
    sub.forEach((midi, i) => {
      events.push({ t: t + i * spread * 0.6, midi, dur: barLength * 0.22, vel: vel * (1 - i * 0.05) });
    });
  }

  return events;
}

/* -------------------------------------------------------------------- bass */

/**
 * The bass: the root of the chord, in a pattern the section keeps.
 *
 * Lofi bass is the least written part of the music. It plays the root, it
 * follows the kick, and it leaves space. So each section picks one small
 * pattern and stays in it, the way a player would. Which patterns it may pick
 * from is the station's: a bossa has a bossa bass, a café has one that walks,
 * a house track has one between the kicks and an 808 is one long note.
 *
 * Only three kinds of note are ever used: a note of the chord, the root of
 * the chord that is coming, and one step of the key's scale on the way to it.
 * Nothing from outside the key, and nothing a semitone under a note the chord
 * is holding, which is the one place a scale note sounds wrong in the bass.
 */
function composeBass(
  spec: TrackSpec,
  bar: number,
  arrangement: Arrangement,
  chord: ChordSymbol,
  section: Section,
  barLength: number,
  sixteenth: number,
): NoteEvent[] {
  if (section.noBass) return [];
  const rng = barRng(spec.seed, bar, Stream.BASS);
  const pattern = weighted<BassStyle>(
    writingFor(spec.packId).bass,
    trackRng(spec.seed, 4200 + (section.motif ?? section.index))(),
  );

  const root = bassMidi(chord, spec.key);
  const tones = chordPcs(chord, spec.key);
  const pc = (midi: number) => ((midi % 12) + 12) % 12;
  const at = (step: number) => swungTime(step, sixteenth, spec.swing);
  const events: NoteEvent[] = [];
  const note = (step: number, midi: number, steps: number, vel: number) => {
    events.push({
      t: at(step) + (step === 0 ? randRange(rng, 0, 0.012) : 0),
      midi,
      dur: steps * sixteenth * randRange(rng, 0.86, 0.98),
      vel: vel * randRange(rng, 0.9, 1.05),
    });
  };

  // The fifth, if the chord has one where the bass is; otherwise the octave.
  // Over a pedal the bass note is not the chord's root, so its fifth may not
  // be in the chord at all.
  const fifthUp = root + 7;
  const hasFifth = tones.includes(pc(fifthUp));
  const fifth = hasFifth ? (fifthUp > 50 ? fifthUp - 12 : fifthUp) : root;
  const octave = root + 12 > 50 ? root : root + 12;

  // Notes of the chord above the root, nearest first: the third, then the
  // fifth, then the seventh. Kept under the keys. A ninth is left out: down
  // here it is a tone above the root and a semitone under a minor third.
  const above = tones
    .map((tone) => (tone - pc(root) + 12) % 12)
    .filter((interval) => interval > 2)
    .sort((a, b) => a - b)
    .map((interval) => (root + interval > 50 ? root + interval - 12 : root + interval));

  const nextRoot = bassMidi(chordAt(spec, bar + 1, arrangement), spec.key);
  // A semitone under a note the chord is holding: E under an F, B under a C.
  const grates = (midi: number) => tones.some((tone) => (tone - pc(midi) + 12) % 12 === 1);
  /** One step of the key's scale short of the root that is coming. */
  const approach = (): number => {
    const scale = keyScalePcs(spec.key);
    const direction = nextRoot > root ? -1 : 1;
    let step = nextRoot + direction;
    while (!scale.includes(pc(step))) step += direction;
    return step;
  };

  if (pattern === "walking") {
    // Four to the bar: the root, up through the chord, and a step that leads
    // into the next one. What a double bass does under a small band.
    const third = above[0] ?? root;
    const upper = above[1] ?? fifth;
    let lead = nextRoot === root ? (chance(rng, 0.5) ? third : fifth) : approach();
    if (grates(lead)) lead = upper;
    const down = chance(rng, 0.3);
    note(0, root, 3.6, 0.84);
    note(4, down ? upper : third, 3.6, 0.7);
    note(8, down ? third : upper, 3.6, 0.74);
    note(12, lead, 3.5, 0.68);
    return events;
  }

  if (pattern === "bossa") {
    // The two-feel: the root for a beat and a half, the fifth pushed in ahead
    // of three and held, and the next bar's root an eighth early.
    const ahead = grates(nextRoot) ? root : nextRoot;
    note(0, root, 5.4, 0.84);
    note(6, fifth, 1.8, 0.6);
    note(8, fifth, 5.4, 0.76);
    note(14, ahead, 1.8, 0.64);
    return events;
  }

  if (pattern === "offbeat") {
    // Between the kicks, short, the same every bar: the kick has the beat and
    // the bass has the space after it.
    for (const step of [2, 6, 10, 14]) {
      const lift = step === 14 && chance(rng, 0.35);
      note(step, lift ? octave : root, 1.7, step === 2 ? 0.84 : 0.76);
    }
    return events;
  }

  if (pattern === "sub") {
    // One long low note, sometimes struck again late in the bar the way an
    // 808 follows a second kick.
    if (chance(rng, 0.35)) {
      note(0, root, 10, 0.86);
      note(pick(rng, [10, 11]), root, 4.6, 0.7);
    } else {
      note(0, root, 15, 0.86);
    }
    return events;
  }

  if (pattern === "hold") {
    note(0, root, 13, 0.82);
  } else if (pattern === "pulse") {
    // One, and the push before three, where the kick usually is.
    note(0, root, 5.5, 0.84);
    note(pick(rng, [6, 7, 7]), root, 3, 0.66);
    if (chance(rng, 0.5)) note(10, chance(rng, 0.5) ? fifth : root, 3, 0.6);
  } else if (pattern === "octave") {
    note(0, root, 7, 0.84);
    note(8, chance(rng, 0.6) ? octave : fifth, 4.5, 0.64);
  } else {
    note(0, root, 9, 0.84);
  }

  // A pickup into the next bar, sometimes: one step of the key's scale below
  // or above the root that is coming, played short. This is the only bass
  // note that may sit outside the chord, and it is gone in an eighth.
  const pickup = pattern === "walk" ? 0.8 : pattern === "hold" ? 0.12 : 0.28;
  if (chance(rng, pickup) && nextRoot !== root) {
    const step = approach();
    if (!grates(step)) note(14, step, 1.7, 0.58);
  }

  return events;
}

/* ------------------------------------------------------------------ melody */

/** One note of a motif: where in the bar, how long, and which rung of the scale. */
interface MotifNote {
  step: number;
  steps: number;
  /** Rungs of the pentatonic ladder above or below the melody's centre. */
  rung: number;
}

/**
 * Rhythms a lofi melody actually uses: a few notes, mostly off the beat, with
 * most of the bar left empty. Each is the sixteenth a note starts on.
 */
const MOTIF_RHYTHMS: readonly (readonly number[])[] = [
  [0, 3, 6],
  [2, 4, 7, 10],
  [0, 4, 6, 10],
  [4, 6, 8],
  [0, 6, 8, 11],
  [2, 6, 10],
  [8, 10, 12],
  [0, 3, 8],
];

/**
 * The same idea at three other sizes. A station that is mostly chords gets a
 * tune of one or two notes a bar; one that is mostly tune gets five or six;
 * and one whose lead is a voice or a pad gets notes long enough to sing.
 */
const MOTIF_SHAPES: Record<MelodyStyle, { rhythms: readonly (readonly number[])[]; longest: number }> = {
  sparse: { rhythms: [[0], [4, 10], [0, 6], [8], [2, 8], [6, 12], [0, 3]], longest: 8 },
  normal: { rhythms: MOTIF_RHYTHMS, longest: 6 },
  busy: {
    rhythms: [[0, 2, 4, 6, 10], [0, 3, 6, 8, 11, 14], [2, 4, 6, 8, 12], [0, 2, 4, 8, 10, 12], [0, 4, 6, 8, 10, 14]],
    longest: 4,
  },
  long: { rhythms: [[0], [0, 8], [4], [2], [0, 10]], longest: 14 },
};

/**
 * The section's motif: two bars of melody, drawn once.
 *
 * A lofi melody is a short idea that comes back. Producers write two bars,
 * repeat them, and change the last note the second time; what a listener
 * hears as "the tune" is that repetition. Drawing fresh notes every bar, which
 * is what this replaced, gives a line with no shape to it: every bar is
 * plausible and none of them is the tune.
 *
 * So the motif is drawn from the section rather than from the bar. It is the
 * same two bars every time they come round, which also means it cannot move a
 * single draw in any other part.
 */
function sectionMotif(seed: number, section: Section, style: MelodyStyle): MotifNote[][] {
  const shape = MOTIF_SHAPES[style];
  const rng = trackRng(seed, 4100 + (section.motif ?? section.index));
  const bars: MotifNote[][] = [];
  let rung = randInt(rng, 0, 3);

  for (let half = 0; half < 2; half++) {
    // The second bar is often the sparser one, and sometimes only a tail.
    const rhythm = half === 1 && chance(rng, 0.3)
      ? [pick(rng, [0, 2, 4])]
      : [...pick(rng, shape.rhythms)];
    const notes: MotifNote[] = [];
    rhythm.forEach((step, i) => {
      // Mostly to the next rung up or down. A pentatonic scale has no half
      // steps, so a line that moves by rungs is a tune and not a run.
      rung += pickWeighted(rng, [-2, -1, 0, 1, 2], [1, 3.5, 1, 3.5, 1]);
      rung = Math.max(-3, Math.min(6, rung));
      const next = rhythm[i + 1] ?? STEPS + 2;
      notes.push({ step, steps: Math.min(shape.longest, next - step), rung });
    });
    bars.push(notes);
  }
  return bars;
}

/** Every pitch of the key's pentatonic scale across the melody's range. */
function pentatonicLadder(key: string): number[] {
  const pcs = keyPentatonicPcs(key);
  const ladder: number[] = [];
  for (let midi = 55; midi <= 91; midi++) if (pcs.includes(midi % 12)) ladder.push(midi);
  return ladder;
}

/**
 * The melody: the section's motif, fitted to the chord it lands on.
 *
 * The notes come from the key's pentatonic scale, which has no half steps and
 * so cannot produce a wrong note on its own. Two things can still go wrong,
 * and both are handled where the note is placed. A scale note can sit a
 * semitone above something the keys or the bass are holding, the root over a
 * major seventh being the usual one; that note moves to its neighbour. And a
 * long note that is not in the chord sounds unresolved, so anything held for
 * a beat or more is pulled to the nearest chord tone. The same motif played
 * over four different chords therefore comes out as four fitted versions of
 * one idea, which is what a player does.
 *
 * Whether the melody plays at all is decided for two bars at a time, so a
 * motif is never cut in half, and it rests often: a lofi melody is closer to
 * humming than to a solo.
 */
function composeMelody(
  spec: TrackSpec,
  bar: number,
  chord: ChordSymbol,
  section: Section,
  sixteenth: number,
  phase: number,
  phrase: PhraseState,
  under: readonly number[],
): NoteEvent[] {
  if (section.noMelody) return [];
  const mood = getMood(section.moodId);
  const inSection = Math.max(0, bar - section.startBar);
  const unit = Math.floor(inSection / 2);
  const half = inSection % 2;

  // Decided once per two bars, from the first of them.
  const gate = barRng(spec.seed, section.startBar + unit * 2, Stream.MELODY);
  const tune = writingFor(spec.packId).melody;
  const playChance = (0.42 + mood.density * 0.5) * tune.play * phrase.density * (1 - 0.5 * phrase.fill);
  if (!chance(gate, playChance)) return [];

  const motif = sectionMotif(spec.seed, section, tune.style);
  let notes = motif[half];
  if (phrase.fill > FILL_CLEARS_ABOVE) notes = notes.slice(0, 2);

  // The register drifts slowly across the track so long stretches do not sit
  // in one place. Deterministic in `bar`, so no state is carried. Held for two
  // bars at a time, or the motif's second half would start somewhere else.
  const drift = section.startBar + unit * 2;
  const centre = 72 + tune.lift
    + Math.round(4 * Math.sin(drift / 6.5 + phase) + 2 * Math.sin(drift / 17 + phase * 2));
  const ladder = pentatonicLadder(spec.key);
  let home = 0;
  for (let i = 1; i < ladder.length; i++) {
    if (Math.abs(ladder[i] - centre) < Math.abs(ladder[home] - centre)) home = i;
  }

  const tones = chordPcs(chord, spec.key);
  const pc = (midi: number) => ((midi % 12) + 12) % 12;
  // A semitone above a chord tone or above anything the keys and bass are
  // holding; or directly under a held note that is a semitone higher, which is
  // the same interval with the melody on the bottom of it.
  const rubs = (midi: number) =>
    tones.some((tone) => ((pc(midi) - tone + 12) % 12) === 1)
    || under.some((held) => (((midi - held) % 12) + 12) % 12 === 1)
    || under.some((held) => held > midi && (held - midi) % 12 === 1);

  // Every second time round, the last note of the motif changes: the answer.
  const answer = unit % 2 === 1 && half === 1;
  const rng = barRng(spec.seed, bar, Stream.HUMANIZE);
  const events: NoteEvent[] = [];

  notes.forEach((note, i) => {
    let index = home + note.rung;
    if (answer && i === notes.length - 1) index += note.rung > 2 ? -2 : 1;
    index = Math.max(0, Math.min(ladder.length - 1, index));

    const long = note.steps >= 4;
    const fits = (at: number) => !rubs(ladder[at]) && (!long || tones.includes(pc(ladder[at])));
    // Look outward from the note the motif asked for, nearest first, lower
    // first: a tune that settles downward sounds like it meant to.
    if (!fits(index)) {
      for (let away = 1; away < 5; away++) {
        if (index - away >= 0 && fits(index - away)) { index -= away; break; }
        if (index + away < ladder.length && fits(index + away)) { index += away; break; }
      }
    }
    // Nothing nearby fits both rules. Keep the rule that matters: no rub.
    if (rubs(ladder[index])) return;

    const strong = note.step % 4 === 0;
    events.push({
      t: swungTime(note.step, sixteenth, spec.swing) + randRange(rng, -0.006, 0.014),
      midi: ladder[index],
      dur: Math.max(sixteenth * 0.9, note.steps * sixteenth * randRange(rng, 0.6, 0.95)),
      vel: randRange(rng, strong ? 0.4 : 0.26, strong ? 0.6 : 0.44),
    });
  });

  return events;
}

/* ----------------------------------------------------------------- texture */

/**
 * Crackle positions are fixed per bar and independent of the fader, so moving
 * the fader changes how loud the clicks are, never which clicks you get. Using
 * live randomness here would break bit-identical rendering.
 */
function composeCrackle(spec: TrackSpec, bar: number, barLength: number): TextureEvent[] {
  const rng = barRng(spec.seed, bar, Stream.TEXTURE);
  const count = randInt(rng, 0, 7);
  const events: TextureEvent[] = [];
  for (let i = 0; i < count; i++) {
    events.push({ t: rng() * barLength, vel: randRange(rng, 0.15, 1) });
  }
  events.sort((a, b) => a.t - b.t);
  return events;
}

/* -------------------------------------------------------------------- main */

/** Every event in one bar. Pure in (spec, bar). */
export function composeBar(spec: TrackSpec, bar: number, arrangement?: Arrangement): BarEvents {
  const arr = arrangement ?? getArrangement(spec);
  const { section, progression, index } = progressionAt(spec, bar, arr);
  const chord = progression[index];
  const barLength = barSecondsAtBpm(section.bpm);
  const sixteenth = barLength / STEPS;

  const centre = 60 + (getMood(section.moodId).brightness - 0.5) * 6;
  const voicing = voicingFor(spec, bar, arr, Math.round(centre));
  const phase = trackRng(spec.seed, 202)() * Math.PI * 2;
  const phrase = phraseStateAt(spec, bar);

  return {
    bar,
    section,
    chord,
    label: chordLabel(chord, spec.key),
    chordIndex: index,
    progressionLength: progression.length,
    barSeconds: barLength,
    phrase,
    voicing,
    keys: composeKeys(
      spec, bar, voicing, barLength, sixteenth,
      (bar - section.startBar) % chordBarsOf(spec, section) === 0,
    ),
    bass: composeBass(spec, bar, arr, chord, section, barLength, sixteenth),
    // The melody is told what the keys and the bass are holding, so it can
    // keep off the notes a semitone above them.
    melody: composeMelody(
      spec, bar, chord, section, sixteenth, phase, phrase,
      [...voicing, bassMidi(chord, spec.key)],
    ),
    drums: composeDrums(spec, bar, section, sixteenth, phrase),
    crackle: composeCrackle(spec, bar, barLength),
  };
}

/** Helper for the UI: chord labels for the current section's loop. */
export function progressionLabels(spec: TrackSpec, bar: number): string[] {
  const { progression } = progressionAt(spec, bar);
  return progression.map((c) => chordLabel(c, spec.key));
}

export { STEPS };
export type { Rng };
