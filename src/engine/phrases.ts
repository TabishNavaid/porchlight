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
import type { TrackSpec } from "./spec";

export interface Phrase {
  /** Index within the section. */
  index: number;
  startBar: number;
  /** One past the last bar. */
  endBar: number;
  /**
   * How big a fill lands on the last bar. Zero means none — most phrases get
   * something small, a few get a proper one.
   */
  fill: number;
  /** Drums drop out for the whole phrase and come back at the next one. */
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

function sectionRng(seed: number, section: Section, stream: number): Rng {
  return mulberry32(
    (trackRng(seed, stream)() * 0xffffffff) ^ Math.imul(section.index + 1, 0x9e3779b1),
  );
}

function buildPhrases(spec: TrackSpec, section: Section): Phrase[] {
  const rng = sectionRng(spec.seed, section, Stream.PHRASE);
  const phrases: Phrase[] = [];

  // The filter walks rather than jumping: each phrase moves a little from the
  // last one, so an hour drifts between open and closed instead of flickering.
  let brightness = randRange(rng, 0.88, 1.12);
  let previousDropout = false;
  let bar = section.startBar;
  let index = 0;

  while (bar < section.endBar) {
    let bars = pickWeighted(rng, PHRASE_LENGTHS, PHRASE_WEIGHTS);
    const remaining = section.endBar - bar;
    if (remaining - bars < MIN_PHRASE_BARS) bars = remaining;

    brightness = Math.max(0.7, Math.min(1.35, brightness + randRange(rng, -0.22, 0.22)));

    // Dropouts need something to come back from, so never two in a row and
    // never the phrase that opens a section.
    const dropout: boolean = index > 0 && !previousDropout && chance(rng, 0.16);

    // Most phrases end with something; a quarter of them end with a real fill.
    const fill: number = dropout ? 0 : pickWeighted(rng, [0, 0.35, 0.7, 1], [1.5, 3, 2, 1]);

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
