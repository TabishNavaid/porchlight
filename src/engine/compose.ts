/**
 * The generator.
 *
 * `composeBar(spec, bar)` returns every event in one bar as plain data — no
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
  bassMidi, chordLabel, melodyNote, type ChordSymbol,
} from "./theory";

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
  const index = ((bar - section.startBar) % progression.length + progression.length) % progression.length;
  return { section, mood, progression, index };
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
  // `center` still arrives from the drift layer, which nudges the whole track
  // up and down over a section. It moves the register rather than replacing it.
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
 * late; at 0 the grid is rigid. Only odd steps move — even steps stay put, or
 * the whole bar would just be late.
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
 * It used to accent: one to three hits a bar, each at a step picked at random
 * and each on a degree picked at random, redrawn every bar. That is a
 * decoration on a kit — nothing repeats, so there is nothing to learn, and the
 * instrument that is supposed to make Afro-lofi recognisable within a bar was
 * contributing an unpredictable ping. Measured against the rest of the sheet,
 * Afro-lofi and Chillhop came out the closest pair in the set.
 *
 * A tongue drum in this music carries the hook, so this is a *line*: the same
 * four to six notes in the same places every time round, moving mostly by
 * neighbouring degrees because that is what makes a sequence of pitches read as
 * a melody rather than as a random number with a pitch. Two bars long, because
 * a one-bar figure at 112 bpm is a ringtone.
 *
 * Drawn from a track stream rather than a bar stream, which is what makes it the
 * same line in bar 3 and in bar 403 — and means it cannot shift a single drum
 * draw in any bar.
 */
function logDrumFigure(seed: number): LogDrumNote[][] {
  const rng = trackRng(seed, 733);
  const candidates = [0, 2, 3, 6, 8, 10, 11, 14];
  const bars: LogDrumNote[][] = [[], []];
  let degree = randInt(rng, 0, LOG_DRUM_DEGREES.length - 1);

  for (let half = 0; half < 2; half++) {
    // Four to six a bar, against the one to three the old accent drew. A part
    // that plays on a third of the sixteenths is a part; one that plays twice a
    // bar is a sound effect.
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
   * The grammar decides where the kick, snare, hat and rim land — six genuinely
   * different functions, not one pattern with knobs. Ghosts, fills, the extras
   * and the humanising drag are the same craft whatever the grammar, so they
   * stay here.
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
  // sparse on purpose — a ghost on every off-sixteenth stops being a detail and
  // becomes the pattern. Drawn whatever the grammar says, so a feel that does
  // not want them cannot shift the fill that comes after.
  // Drawn first, then scaled by the phrase wave: the draw stays unconditional
  // so a thin phrase cannot shift the numbers every later part is given.
  // How many, and how readily, is the grammar's — a break's chopped sixteenths
  // are the break, and a halftime bar's one or two are a detail. See
  // `GHOST_PROFILE`.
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
   * The draws happen either way — a kit without a shaker must not shift the
   * fill that comes after — and only the pushes are gated. Same rule as the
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
    // The line is the track's, not the bar's. All the bar decides is how hard
    // it was hit this time round, which is the difference between a part being
    // played and a part being triggered.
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
 * There are two kinds. The small one adds — an open hat where a closed one was,
 * or one extra kick leaning into the next bar — and that is what a fill in this
 * music usually is. The larger one is the groove getting out of the way: the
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
    // The last two sixteenths always sound. A fill has to reach the bar line,
    // and one that draws its way down to a single hit is not a fill, it is a
    // missing hat.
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

function composeKeys(
  spec: TrackSpec,
  bar: number,
  voicing: number[],
  barLength: number,
  sixteenth: number,
): NoteEvent[] {
  const rng = barRng(spec.seed, bar, Stream.KEYS);
  const events: NoteEvent[] = [];

  // The chord usually lands on the downbeat, sometimes a sixteenth early —
  // an anticipation, which is most of what makes a comp feel unhurried.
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

  voicing.forEach((midi, i) => {
    events.push({
      t: start + i * spread,
      midi,
      dur: held - i * spread,
      vel: baseVel * (1 - i * 0.04),
    });
  });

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

function composeBass(
  spec: TrackSpec,
  bar: number,
  arrangement: Arrangement,
  chord: ChordSymbol,
  barLength: number,
  sixteenth: number,
): NoteEvent[] {
  const rng = barRng(spec.seed, bar, Stream.BASS);
  const root = bassMidi(chord, spec.key);
  const events: NoteEvent[] = [];

  events.push({
    t: randRange(rng, 0, 0.012),
    midi: root,
    dur: barLength * randRange(rng, 0.4, 0.62),
    vel: randRange(rng, 0.7, 0.9),
  });

  if (chance(rng, 0.62)) {
    const step = pickWeighted(rng, [8, 10, 11, 12], [4, 2, 2, 1]);
    const nextChord = chordAt(spec, bar + 1, arrangement);
    const nextRoot = bassMidi(nextChord, spec.key);
    // Either restate the root, jump the fifth, or step towards the next chord.
    const move = pickWeighted(rng, ["root", "fifth", "approach"], [3, 2, 2]);
    let midi = root;
    if (move === "fifth") midi = root + 7 > 52 ? root - 5 : root + 7;
    else if (move === "approach") midi = nextRoot + (nextRoot > root ? -1 : 1);
    events.push({
      t: swungTime(step, sixteenth, spec.swing),
      midi,
      dur: barLength * 0.28,
      vel: randRange(rng, 0.5, 0.72),
    });
  }

  return events;
}

/* ------------------------------------------------------------------ melody */

function composeMelody(
  spec: TrackSpec,
  bar: number,
  chord: ChordSymbol,
  section: Section,
  sixteenth: number,
  phase: number,
  phrase: PhraseState,
): NoteEvent[] {
  const rng = barRng(spec.seed, bar, Stream.MELODY);
  const mood = getMood(section.moodId);

  // Figures, not a continuous stream: most bars get a short one, some get
  // nothing at all, and the gaps are what stop it sounding like an exercise.
  // The drift moves that likelihood slowly across tens of bars, so the melody
  // thins out for a while and then comes back rather than being uniformly
  // sparse for an hour.
  // A fill belongs to the drums, but a drummer doing one does not make the
  // pianist stop playing. Zeroing the melody here read as the arrangement
  // obeying a rule; thinning it reads as the two parts making room.
  const playChance = (0.35 + mood.density * 0.5) * phrase.density * (1 - 0.5 * phrase.fill);
  if (!chance(rng, playChance)) return [];

  // The register drifts slowly across the track so long stretches don't sit in
  // one place. Deterministic in `bar`, so no state is carried.
  const centre = 72 + Math.round(5 * Math.sin(bar / 6.5 + phase) + 2 * Math.sin(bar / 17 + phase * 2));

  let noteCount = pickWeighted(rng, [2, 3, 4, 5], [3, 4, 3, 1.5]);
  if (phrase.fill > FILL_CLEARS_ABOVE) noteCount = Math.min(noteCount, 2);
  const startStep = pickWeighted(rng, [0, 2, 4, 6, 8, 10], [3, 2, 3, 2, 3, 1.5]);
  const events: NoteEvent[] = [];
  let step = startStep;
  let previous = centre;

  for (let i = 0; i < noteCount && step < STEPS; i++) {
    const strong = step % 4 === 0;
    const midi = melodyNote(chord, spec.key, rng, previous, strong);
    const gapSteps = pickWeighted(rng, [1, 2, 3, 4], [3, 4, 2, 1.5]);
    const dur = Math.max(sixteenth * 0.9, gapSteps * sixteenth * randRange(rng, 0.55, 0.95));
    events.push({
      t: swungTime(step, sixteenth, spec.swing) + randRange(rng, -0.006, 0.014),
      midi,
      dur,
      vel: randRange(rng, strong ? 0.4 : 0.24, strong ? 0.62 : 0.44),
    });
    previous = midi;
    step += gapSteps;
  }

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
    keys: composeKeys(spec, bar, voicing, barLength, sixteenth),
    bass: composeBass(spec, bar, arr, chord, barLength, sixteenth),
    melody: composeMelody(spec, bar, chord, section, sixteenth, phase, phrase),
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
