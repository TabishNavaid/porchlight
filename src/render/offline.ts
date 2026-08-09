/**
 * Chunked offline rendering.
 *
 * Sixty minutes of stereo float32 at 44.1 kHz is about 635 MB. An
 * OfflineAudioContext hands back a single AudioBuffer, so rendering an hour in
 * one go crashes the tab. We render in segments instead and hand each one
 * straight to the writer, which keeps peak memory to roughly one segment.
 *
 * Seams are solved with pre-roll. To render the segment covering bars 60-100 we
 * actually render from bar 52 and throw away the first eight bars of samples;
 * the reverb and delay tails from those bars are baked into what we keep, so
 * the join is inaudible. Musical state needs no handling at all, because every
 * bar is a pure function of (spec, bar).
 */

import * as Tone from "tone";

import { buildGraph, primeGraph, scheduleBar, TAIL_SECONDS } from "@/engine/graph";
import { getArrangement, timeAtBar } from "@/engine/sections";
import { SAMPLE_RATE, type TrackSpec } from "@/engine/spec";

/** Bars of pre-roll rendered and discarded before every segment. */
export const PRE_ROLL_BARS = 8;

/**
 * Target segment length. Two minutes of stereo float32 is about 42 MB, which
 * with the PCM conversion buffer keeps a 60-minute render well under 100 MB.
 */
export const DEFAULT_CHUNK_SECONDS = 120;

/** Fade applied at each end of the finished track, at render time only. */
export const FADE_SECONDS = 4;

export interface ChunkPlan {
  index: number;
  /** First bar whose audio is kept. */
  startBar: number;
  /** One past the last bar whose audio is kept. */
  endBar: number;
  /** First bar actually rendered, including pre-roll. */
  fromBar: number;
  /** Absolute sample index, in the finished track, of the first kept sample. */
  startSample: number;
  /** One past the last kept sample. */
  endSample: number;
  /** Samples of pre-roll to discard from the front of the rendered segment. */
  discardSamples: number;
  /** Samples to render, including pre-roll and (on the last chunk) the tail. */
  renderSamples: number;
  isLast: boolean;
}

export interface RenderPlan {
  spec: TrackSpec;
  sampleRate: number;
  chunks: ChunkPlan[];
  totalBars: number;
  /** Total samples in the finished file, including the tail. */
  totalSamples: number;
  totalSeconds: number;
}

export interface PlanOptions {
  sampleRate?: number;
  chunkSeconds?: number;
  preRollBars?: number;
}

/** Work out the segment boundaries. Pure; safe to call before rendering. */
export function planChunks(spec: TrackSpec, options: PlanOptions = {}): RenderPlan {
  const sampleRate = options.sampleRate ?? SAMPLE_RATE;
  const chunkSeconds = options.chunkSeconds ?? DEFAULT_CHUNK_SECONDS;
  const preRoll = options.preRollBars ?? PRE_ROLL_BARS;
  const arrangement = getArrangement(spec);
  const totalBars = arrangement.totalBars;

  const sampleAtBar = (bar: number) => Math.round(timeAtBar(arrangement, bar) * sampleRate);
  const tailSamples = Math.round(TAIL_SECONDS * sampleRate);

  const chunks: ChunkPlan[] = [];
  let startBar = 0;
  let index = 0;

  while (startBar < totalBars) {
    const startTime = timeAtBar(arrangement, startBar);
    let endBar = startBar + 1;
    while (endBar < totalBars && timeAtBar(arrangement, endBar) - startTime < chunkSeconds) {
      endBar++;
    }
    const isLast = endBar >= totalBars;
    const fromBar = Math.max(0, startBar - preRoll);
    const fromSample = sampleAtBar(fromBar);
    const startSample = sampleAtBar(startBar);
    const endSample = sampleAtBar(endBar);

    chunks.push({
      index,
      startBar,
      endBar,
      fromBar,
      startSample,
      endSample: isLast ? endSample + tailSamples : endSample,
      discardSamples: startSample - fromSample,
      renderSamples: endSample - fromSample + (isLast ? tailSamples : 0),
      isLast,
    });

    startBar = endBar;
    index++;
  }

  const last = chunks[chunks.length - 1];
  const totalSamples = last ? last.endSample : 0;

  return {
    spec,
    sampleRate,
    chunks,
    totalBars,
    totalSamples,
    totalSeconds: totalSamples / sampleRate,
  };
}

/**
 * Render one segment and return exactly the samples that belong in the file.
 *
 * The returned arrays are views into the rendered buffer, not copies, so the
 * caller must finish with them before rendering the next segment.
 */
export async function renderChunk(
  spec: TrackSpec,
  chunk: ChunkPlan,
  sampleRate = SAMPLE_RATE,
): Promise<Float32Array[]> {
  const arrangement = getArrangement(spec);
  const fromTime = timeAtBar(arrangement, chunk.fromBar);

  const rendered = await Tone.Offline(
    () => {
      const graph = buildGraph(spec, { timeOffset: fromTime });
      primeGraph(graph, chunk.fromBar, 0);
      for (let bar = chunk.fromBar; bar < chunk.endBar; bar++) {
        scheduleBar(graph, spec, bar, timeAtBar(arrangement, bar) - fromTime);
      }
    },
    chunk.renderSamples / sampleRate,
    2,
    sampleRate,
  );

  const keep = chunk.endSample - chunk.startSample;
  const out: Float32Array[] = [];
  for (let c = 0; c < 2; c++) {
    const data = rendered.getChannelData(c);
    const from = Math.min(chunk.discardSamples, data.length);
    const to = Math.min(from + keep, data.length);
    if (to - from === keep) {
      out.push(data.subarray(from, to));
    } else {
      // The context can come back a sample or two short of the request; pad
      // rather than let the file drift out of sync with the plan.
      const padded = new Float32Array(keep);
      padded.set(data.subarray(from, to));
      out.push(padded);
    }
  }
  return out;
}

/**
 * Apply the render-time fades in place.
 *
 * These exist only in the file. The live studio never fades, because a fade you
 * cannot hear the end of is just a volume drop.
 */
export function applyFades(
  channels: Float32Array[],
  chunkStartSample: number,
  totalSamples: number,
  sampleRate: number,
  fadeSeconds = FADE_SECONDS,
): void {
  const fade = Math.round(fadeSeconds * sampleRate);
  if (fade <= 0) return;
  const frames = channels[0].length;
  for (let i = 0; i < frames; i++) {
    const abs = chunkStartSample + i;
    let g = 1;
    if (abs < fade) g = abs / fade;
    const fromEnd = totalSamples - abs;
    if (fromEnd < fade) g = Math.min(g, Math.max(0, fromEnd / fade));
    if (g === 1) continue;
    for (let c = 0; c < channels.length; c++) channels[c][i] *= g;
  }
}

/**
 * Render an arbitrary bar range into one buffer. Used by tests and by the
 * eight-bar proof script; not used for long tracks, which must be chunked.
 */
export async function renderBars(
  spec: TrackSpec,
  fromBar: number,
  toBar: number,
  sampleRate = SAMPLE_RATE,
  tailSeconds = TAIL_SECONDS,
): Promise<Float32Array[]> {
  const arrangement = getArrangement(spec);
  const fromTime = timeAtBar(arrangement, fromBar);
  const seconds = timeAtBar(arrangement, toBar) - fromTime + tailSeconds;

  const rendered = await Tone.Offline(
    () => {
      const graph = buildGraph(spec, { timeOffset: fromTime });
      primeGraph(graph, fromBar, 0);
      for (let bar = fromBar; bar < toBar; bar++) {
        scheduleBar(graph, spec, bar, timeAtBar(arrangement, bar) - fromTime);
      }
    },
    seconds,
    2,
    sampleRate,
  );

  return [rendered.getChannelData(0), rendered.getChannelData(1)];
}
