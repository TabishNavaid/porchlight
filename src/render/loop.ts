/**
 * Where a loop wraps, and how long the crossfade across the wrap is.
 *
 * A loop-safe render is a file whose end joins its start with no discontinuity,
 * so it can sit under a background video that repeats. The mechanism is in
 * `offline.ts`; this module decides the two numbers it needs — how many bars are
 * in the loop, and how many bars of the material *after* the loop get folded
 * back over its head.
 *
 * ## The join is continuous by construction
 *
 * Render the track normally. Let the file be bars `[0, N)` and let `X` be the
 * crossfade, `F` bars long. Then
 *
 *     out[j] = head[j] · sin(θ) + tail[j] · cos(θ)     for j < X, θ = (j/X)·π/2
 *     out[i] = render[i]                               for X ≤ i < N
 *
 * where `tail` is the render of bars `[N, N+F)`. At j = 0 the weights are 0 and
 * 1, so `out[0]` is exactly `render[N]` — and the sample before it, when the file
 * loops, is `out[N-1] = render[N-1]`. The wrap is therefore the same
 * sample-to-sample step the uncut render had at bar N, which is no step at all.
 * The reverb tail that would otherwise be chopped off the end arrives with it,
 * because it is baked into `render[N…]` already.
 *
 * Equal-power weights rather than linear: the two sides are different music, so
 * they sum as uncorrelated signals and a linear fade would dip 3 dB in the
 * middle.
 *
 * ## The crossfade is measured in bars
 *
 * Not seconds. Four seconds of fade across a bar line puts a bar's beat 1 over
 * the previous bar's beat 3, and the overlap smears the grid instead of
 * reinforcing it. A whole number of bars puts every downbeat in the overlap on
 * top of another downbeat. Two or four; four is smoother and is tried first.
 *
 * ## And it has to land somewhere dull
 *
 * The overlap is a stretch where the arrangement plays over itself. Two fills at
 * once reads as a defect, not as a texture — likewise a drop-out ending under a
 * groove that is still going, or a section change landing mid-fade. The phrase
 * layer already knows where all three are, so the loop length is searched
 * backwards from the requested one until both ends sit in quiet ground.
 */

import { phraseStateAt } from "@/engine/phrases";
import { getArrangement, sectionAtBar, timeAtBar, type Arrangement } from "@/engine/sections";
import { SAMPLE_RATE, type TrackSpec } from "@/engine/spec";

/** Crossfade lengths to try, in bars, best first. */
export const CROSSFADE_BARS = [4, 2] as const;

/**
 * How far back from the requested length the search may go, in bars.
 *
 * Sixteen is about a minute at a slow tempo and twenty seconds at a fast one,
 * which is a tolerable amount to lose off a length somebody asked for. Fills
 * land on roughly a third of candidate bars, so a clean placement almost always
 * turns up in the first few.
 */
const SEARCH_BARS = 16;

export interface LoopPlan {
  /** Bars in the delivered file. The wrap is at the end of this. */
  loopBars: number;
  /** Bars of crossfade. A whole number, always. */
  crossfadeBars: number;
  /** The same, in samples — the shorter of the two regions if they differ. */
  crossfadeSamples: number;
  /** First bar of the material folded back over the head. Always `loopBars`. */
  tailFromBar: number;
  /** Bars the loop is shorter than the arrangement, because of the search. */
  trimmedBars: number;
  /**
   * What the search could not avoid. Empty is the good case, and the usual one.
   *
   * Not an error: a loop with a fill in its crossfade is still seamless at the
   * wrap, it just has a moment in it that a careful listener would notice. The
   * caller reports these rather than failing, because a slightly untidy loop is
   * more use than no loop.
   */
  compromises: string[];
}

/** Faults in one candidate region, named the way they would be said aloud. */
function regionFaults(spec: TrackSpec, arrangement: Arrangement, from: number, bars: number): string[] {
  const faults: string[] = [];
  for (let bar = from; bar < from + bars; bar++) {
    const state = phraseStateAt(spec, bar);
    if (state.fill > 0) faults.push(`a fill at bar ${bar}`);
    if (state.phrase.dropout) faults.push(`a drop-out at bar ${bar}`);
    // A boundary *at* `from` is fine — that is the loop starting on a section,
    // which is tidy. One inside the overlap is not.
    if (bar > from && sectionAtBar(arrangement, bar).startBar === bar) {
      faults.push(`a section change at bar ${bar}`);
    }
  }
  return faults;
}

/**
 * Choose the loop length and crossfade for a spec.
 *
 * Pure, and cheap — it reads the phrase and section layers, which are memoised,
 * and renders nothing. Safe to call before a render to show someone what they
 * are about to get.
 */
export function planLoop(spec: TrackSpec, sampleRate = SAMPLE_RATE): LoopPlan {
  const arrangement = getArrangement(spec);
  const total = arrangement.totalBars;

  let best: LoopPlan | null = null;

  for (const crossfadeBars of CROSSFADE_BARS) {
    // The tail has to be real arrangement rather than bars extrapolated past the
    // end of it, or the material folded over the head is the last phrase's
    // settings repeating into a void.
    const longest = total - crossfadeBars;
    const shortest = Math.max(crossfadeBars * 2, longest - SEARCH_BARS);

    for (let loopBars = longest; loopBars >= shortest; loopBars--) {
      const faults = [
        ...regionFaults(spec, arrangement, 0, crossfadeBars),
        ...regionFaults(spec, arrangement, loopBars, crossfadeBars),
      ];
      // Belt and braces. `buildArrangement` holds one tempo for a loop-safe
      // spec precisely so this cannot happen, and if that ever stops being true
      // the overlap drifts against itself and this is where it shows.
      if (sectionAtBar(arrangement, 0).bpm !== sectionAtBar(arrangement, loopBars).bpm) {
        faults.push("a tempo change between the two ends");
      }

      const headSamples = Math.round(timeAtBar(arrangement, crossfadeBars) * sampleRate);
      const tailSamples = Math.round(
        (timeAtBar(arrangement, loopBars + crossfadeBars) - timeAtBar(arrangement, loopBars)) * sampleRate,
      );

      const candidate: LoopPlan = {
        loopBars,
        crossfadeBars,
        crossfadeSamples: Math.min(headSamples, tailSamples),
        tailFromBar: loopBars,
        trimmedBars: total - loopBars,
        compromises: faults,
      };
      if (faults.length === 0) return candidate;
      if (!best || faults.length < best.compromises.length) best = candidate;
    }
  }

  // Only reachable on an arrangement too short to search, or one where every
  // candidate has something in it. Either way a loop still comes out.
  return best ?? {
    loopBars: Math.max(2, total - 2),
    crossfadeBars: 2,
    crossfadeSamples: Math.round(timeAtBar(arrangement, 2) * sampleRate),
    tailFromBar: Math.max(2, total - 2),
    trimmedBars: 2,
    compromises: ["the arrangement is too short to place a loop in"],
  };
}

/**
 * Equal-power crossfade weights at a point through the fade.
 *
 * `at` runs 0 to 1. At 0 the tail is at full and the head is silent, which is
 * what makes the wrap sample-exact; at 1 they have swapped.
 */
export function crossfadeWeights(at: number): { head: number; tail: number } {
  const theta = Math.min(1, Math.max(0, at)) * Math.PI * 0.5;
  return { head: Math.sin(theta), tail: Math.cos(theta) };
}
