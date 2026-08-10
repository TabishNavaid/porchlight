/**
 * Phrases: the layer between a bar and a section.
 *
 * Sections change every six to ten minutes, which is the right timescale for
 * "this feels like a different part of the track" and far too slow to stop an
 * hour sounding static. What was missing is the timescale a listener actually
 * notices — four to eight bars, fifteen to thirty seconds. That is where music
 * breathes: a fill lands, the drums drop out for a while and come back, the
 * melody thins out, the filter opens across a stretch and closes again.
 *
 * A phrase is that unit. Every section is divided into phrases, and each phrase
 * carries four things:
 *
 *   - whether it ends with a fill, and how big
 *   - whether its drums drop out entirely
 *   - how bright the tone filter sits for its duration
 *   - (indirectly) how busy the melody is, via a drift that runs across phrases
 *
 * All of it comes from the seed. Phrases are built per section from a stream
 * seeded by (seed, section), so the phrase list is a pure function of the spec
 * in exactly the way the rest of the engine is, and bar 847 still sounds the
 * same however you got there.
 */

import { chance, mulberry32, pickWeighted, randRange, Stream, trackRng, type Rng } from "./rng";
import { getArrangement, type Section } from "./sections";
import { clamp, type TrackSpec } from "./spec";

export interface Phrase {
  /** Index within the section. */
  index: number;
  startBar: number;
  /** One past the last bar. */
  endBar: number;
  /**
   * How big a fill lands on the last bar. Zero means none — most phrases get
   * something small, a few get a proper one. See `FILL_SIZES`.
   */
  fill: number;
  /**
   * Drums drop out for the phrase and come back at the next one. The last bar
   * still gets its fill: that is the only drumming in the phrase, and it is
   * what stops the return being a step out of nowhere.
   */
  dropout: boolean;
  /** Multiplier on the tone filter cutoff for this phrase. */
  brightness: number;
}

/**
 * Phrase lengths, weighted.
 *
 * Four and eight keep step with the four-bar chord loop, which is what makes a
 * fill land where the ear expects one. Six is in there because a phrase that
 * cuts across the progression is the cheapest way to stop the loop announcing
 * itself, but it stays rare for the same reason.
 */
const PHRASE_LENGTHS: readonly number[] = [4, 6, 8];
const PHRASE_WEIGHTS: readonly number[] = [5, 1.5, 3];

/** Never leave a stub shorter than this at the end of a section. */
const MIN_PHRASE_BARS = 3;

/**
 * The four things a fill can be.
 *
 * The weighting is the point. A fill in this music is nearly always a hat
 * opening or one extra kick on the way into the next bar; a rebuilt beat is an
 * event, and an event that happens every eight bars is not an event. `LIFT` is
 * therefore the common case by a wide margin and `FULL` is rationed by
 * `LARGE_FILL_SPACING` on top of its weight.
 */
export const FILL_SIZES = {
  NONE: 0,
  /** An open hat, or one extra kick. Nothing gets out of the way. */
  LIFT: 0.3,
  /** The last beat clears and a few hits rebuild it. */
  TURN: 0.6,
  /** The last beat clears and fills with a sixteenth run. */
  FULL: 1,
} as const;

const FILL_LADDER: readonly number[] = [FILL_SIZES.NONE, FILL_SIZES.LIFT, FILL_SIZES.TURN, FILL_SIZES.FULL];
const FILL_LADDER_WEIGHTS: readonly number[] = [1.5, 4.5, 1.5, 2.5];

/** Anything above this clears the last beat rather than adding to it. */
export const FILL_CLEARS_ABOVE = 0.45;

/**
 * Bars a full fill has to stay away from the last one. Phrases average about
 * five and a half bars, so a draw rate of one in four lands them roughly every
 * sixteen to thirty-two bars once this gate has had its say.
 */
const LARGE_FILL_SPACING = 16;

/** What a dropout's last bar plays to announce the drums coming back. */
const DROPOUT_RETURN_FILL: number = FILL_SIZES.TURN;

function sectionRng(seed: number, section: Section, stream: number): Rng {
  return mulberry32(
    (trackRng(seed, stream)() * 0xffffffff) ^ Math.imul(section.index + 1, 0x9e3779b1),
  );
}

/**
 * Where the filter would like to sit over a phrase, before the walk limits how
 * far it is allowed to move to get there.
 *
 * Density runs 0.4 to 1.4, which maps to roughly 0.72 to 1.22 — a bit less
 * range than the walk alone used to cover, and the wobble added by the caller
 * puts the rest back.
 */
function brightnessTarget(spec: TrackSpec, startBar: number, bars: number): number {
  const middle = startBar + Math.floor(bars / 2);
  return clamp(0.97 + 0.5 * (melodyDensityAt(spec, middle) - 0.9), 0.7, 1.35);
}

function buildPhrases(spec: TrackSpec, section: Section): Phrase[] {
  const rng = sectionRng(spec.seed, section, Stream.PHRASE);
  const phrases: Phrase[] = [];

  let brightness = brightnessTarget(spec, section.startBar, 0);
  let previousDropout = false;
  let lastLargeFillBar = section.startBar - LARGE_FILL_SPACING;
  let bar = section.startBar;
  let index = 0;

  while (bar < section.endBar) {
    let bars = pickWeighted(rng, PHRASE_LENGTHS, PHRASE_WEIGHTS);
    const remaining = section.endBar - bar;
    if (remaining - bars < MIN_PHRASE_BARS) bars = remaining;

    // The filter walks rather than jumping, and it walks towards the same slow
    // wave the melody's density follows. Drawn independently — which is what
    // this used to do — the tone can open while the melody thins, and the
    // arrangement reads as pulling in two directions at once.
    const want = brightnessTarget(spec, bar, bars) + randRange(rng, -0.08, 0.08);
    brightness = clamp(brightness + clamp(want - brightness, -0.18, 0.18), 0.7, 1.35);

    // Dropouts need something to come back from, so never two in a row and
    // never the phrase that opens a section.
    const dropout: boolean = index > 0 && !previousDropout && chance(rng, 0.16);

    let fill: number;
    if (dropout) {
      fill = DROPOUT_RETURN_FILL;
    } else {
      fill = pickWeighted(rng, FILL_LADDER, FILL_LADDER_WEIGHTS);
      // A rebuilt beat is only an event if the last one is out of earshot.
      const lastBar = bar + bars - 1;
      if (fill === FILL_SIZES.FULL && lastBar - lastLargeFillBar < LARGE_FILL_SPACING) {
        fill = FILL_SIZES.TURN;
      }
      if (fill === FILL_SIZES.FULL) lastLargeFillBar = lastBar;
    }

    phrases.push({
      index,
      startBar: bar,
      endBar: bar + bars,
      fill,
      dropout,
      brightness,
    });

    previousDropout = dropout;
    bar += bars;
    index++;
  }

  return phrases;
}

/* -------------------------------------------------------------- the cache */

const cache = new Map<string, Phrase[]>();

function phrasesForSection(spec: TrackSpec, section: Section): Phrase[] {
  const key = `${spec.seed}|${section.index}|${section.startBar}|${section.endBar}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const built = buildPhrases(spec, section);
  if (cache.size > 256) cache.clear();
  cache.set(key, built);
  return built;
}

/** The phrase a bar belongs to. */
export function phraseAt(spec: TrackSpec, section: Section, bar: number): Phrase {
  const phrases = phrasesForSection(spec, section);
  let lo = 0;
  let hi = phrases.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (bar < phrases[mid].endBar) hi = mid;
    else lo = mid + 1;
  }
  return phrases[lo];
}

/** Every phrase in the section, for the studio to draw. */
export function phrasesIn(spec: TrackSpec, section: Section): readonly Phrase[] {
  return phrasesForSection(spec, section);
}

/* --------------------------------------------------------- density drift */

interface Drift {
  periodA: number;
  periodB: number;
  phaseA: number;
  phaseB: number;
}

const driftCache = new Map<number, Drift>();

function driftShape(seed: number): Drift {
  const hit = driftCache.get(seed);
  if (hit) return hit;
  const rng = trackRng(seed, Stream.DRIFT);
  const shape: Drift = {
    periodA: randRange(rng, 32, 64),
    periodB: randRange(rng, 41, 59),
    phaseA: rng() * Math.PI * 2,
    phaseB: rng() * Math.PI * 2,
  };
  if (driftCache.size > 64) driftCache.clear();
  driftCache.set(seed, shape);
  return shape;
}

/**
 * How busy the melody should be around a given bar, as a multiplier.
 *
 * Two slow waves of different lengths, so the pattern never quite repeats
 * within a track. The point is that a stretch where the melody almost stops
 * makes the stretch after it feel like something arrived, which is an effect
 * you cannot get by making every bar equally likely to have notes in it.
 */
export function melodyDensityAt(spec: TrackSpec, bar: number): number {
  const { periodA, periodB, phaseA, phaseB } = driftShape(spec.seed);
  const wave =
    0.65 * Math.sin((2 * Math.PI * bar) / periodA + phaseA) +
    0.35 * Math.sin((2 * Math.PI * bar) / periodB + phaseB);
  // wave is -1..1; open it out to a 0.4x..1.4x multiplier.
  return 0.9 + wave * 0.5;
}

/* ---------------------------------------------------------------- lookup */

export interface PhraseState {
  phrase: Phrase;
  /** True on the last bar of the phrase, where a fill would land. */
  isLastBar: boolean;
  /** True on the first bar, where the filter moves. */
  isFirstBar: boolean;
  /** Fill size for this bar specifically: zero unless it is the last one. */
  fill: number;
  density: number;
}

export function phraseStateAt(spec: TrackSpec, bar: number): PhraseState {
  const arrangement = getArrangement(spec);
  const { sections } = arrangement;
  let lo = 0;
  let hi = sections.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (bar < sections[mid].endBar) hi = mid;
    else lo = mid + 1;
  }
  const section = sections[lo];
  const phrase = phraseAt(spec, section, bar);
  const isLastBar = bar === phrase.endBar - 1;

  return {
    phrase,
    isLastBar,
    isFirstBar: bar === phrase.startBar,
    fill: isLastBar ? phrase.fill : 0,
    density: melodyDensityAt(spec, bar),
  };
}
