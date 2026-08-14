/**
 * Chunked offline rendering.
 *
 * Sixty minutes of stereo float32 at 44.1 kHz is about 1.3 GB; the finished
 * 16-bit file is half that. An OfflineAudioContext hands back a single
 * AudioBuffer, so rendering an hour in one go crashes the tab. We render in
 * segments instead and hand each one straight to the writer, which keeps peak
 * memory to roughly one segment however long the track is.
 *
 * Seams are solved with pre-roll. To render the segment covering bars 60-100 we
 * actually start a few bars earlier and throw those samples away; the reverb and
 * delay tails from them are baked into what we keep, so the join is inaudible.
 * Musical state needs no handling at all, because every bar is a pure function
 * of (spec, bar).
 *
 * Two further requirements are silent in a single render and audible at every
 * join in a chunked one. The modulators are phase locked to absolute track time
 * (see `lfoPhaseAt`), and each segment's time origin is snapped to the track's
 * sample grid so a note lands on the same sample whichever segment renders it.
 */

import * as Tone from "tone";

import {
  buildGraph, finishScheduling, primeGraph, scheduleBar, TAIL_SECONDS,
  type Graph, type GraphOptions,
} from "@/engine/graph";
import { barSecondsAtBpm, getArrangement, timeAtBar } from "@/engine/sections";
import { SAMPLE_RATE, type TrackSpec } from "@/engine/spec";

import { crossfadeWeights, planLoop, type LoopPlan } from "./loop";
import {
  gainForTarget, TARGET_LUFS, TRUE_PEAK_CEILING_DB, type LoudnessReport,
} from "./loudness";
import { InlineAudioProcessor, type AudioProcessor } from "./processor";
import type { WavTarget } from "./wav";

/**
 * Pre-roll, in seconds.
 *
 * It only has to outlast the longest tail in the graph: a 2.9 second reverb
 * plus a dotted-eighth delay at 0.32 feedback, which is inaudible after about
 * four seconds. Nine seconds is comfortably past both. Expressing it in seconds
 * rather than bars keeps the overhead constant across tempos: at a fixed eight
 * bars, a slow track would re-render half a minute per segment for nothing.
 */
export const PRE_ROLL_SECONDS = 9;

/** Never use less than this, whatever the tempo. */
export const MIN_PRE_ROLL_BARS = 3;

/**
 * Target segment length, in seconds.
 *
 * Longer segments are both faster and lighter, which is the opposite of what
 * the arithmetic suggests. A segment costs about 176 kB per second of audio
 * (the stereo float render, the three-channel pre-mix feeding it, and the PCM
 * conversion buffer), so a 60 second segment holds three times what a 20 second
 * one holds. Measured, it still wins on both counts.
 *
 * A 20 minute render, sampling the renderer process's resident memory from
 * outside the browser:
 *
 *   segment   wall clock   peak memory above an idle tab
 *      20 s     1.88 min                          292 MB
 *      40 s     1.56 min                          251 MB
 *      60 s     1.47 min                          236 MB
 *
 * The reason is that the per-segment buffers are the small term. Each segment
 * builds and finishes its own `OfflineAudioContext`, and a finished context
 * retains every node it created in memory outside the JavaScript heap;
 * `renderOffline` closes each one, but sixty of them churn more than twenty do.
 * Raising the segment length trades that churn for buffers a quarter the size
 * of the saving.
 *
 * 60 rather than higher because the trend has a hard end: every segment is one
 * `AudioBuffer`, and a long enough segment is the single-buffer render that
 * chunking exists to avoid. An hour in one piece is about 1.3 GB and crashes
 * the tab.
 *
 * Reproduce with `npx tsx scripts/memory-check.ts --minutes 20 --chunk 40`. It
 * forces a collection between segments so the sample reflects what the render
 * holds, which also makes its throughput figures lower than the speed bench's.
 */
export const DEFAULT_CHUNK_SECONDS = 60;

/** Fade applied at each end of the finished track, at render time only. */
export const FADE_SECONDS = 4;

/**
 * How much audio each pre-mixed buffer covers offline. Larger means fewer nodes
 * and a faster render; smaller means less memory held in buffers, since a
 * buffer stays alive as long as the node reading it does.
 */
const MIX_WINDOW_SECONDS = 8;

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
  /**
   * Present when the spec asked for a loop. Carries where the wrap goes and
   * what the search had to give up to put it there; `renderTrack` reads it and
   * so can a UI, since planning renders nothing.
   */
  loop?: LoopPlan;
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
  const arrangement = getArrangement(spec);

  /**
   * A loop stops short of the arrangement, and has no tail.
   *
   * Short, because the bars after the wrap are the material folded back over
   * the head and have to be real arrangement rather than bars extrapolated past
   * the end of it. No tail, because a loop's reverb decays into the head of the
   * loop rather than into silence, which is exactly what the crossfade
   * delivers.
   */
  const loop = spec.loopSafe ? planLoop(spec, sampleRate) : undefined;
  const totalBars = loop ? loop.loopBars : arrangement.totalBars;
  const preRoll = options.preRollBars ?? Math.max(
    MIN_PRE_ROLL_BARS,
    Math.ceil(PRE_ROLL_SECONDS / barSecondsAtBpm(spec.bpm)),
  );

  const sampleAtBar = (bar: number) => Math.round(timeAtBar(arrangement, bar) * sampleRate);
  const tailSamples = loop ? 0 : Math.round(TAIL_SECONDS * sampleRate);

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
    loop,
  };
}

/**
 * The segment of material that gets folded back over the head of a loop.
 *
 * A synthetic chunk rather than a bespoke render, so it goes through
 * `renderChunk` like everything else and inherits the two things that make
 * segments join: the pre-roll that carries the reverb and delay tails of the
 * bars before it, and the sample-grid snapping that puts a note on the same
 * sample whichever segment renders it. Rendering these bars any other way would
 * be a second code path for the one moment where a mismatch is audible.
 */
export function planLoopTail(plan: RenderPlan, preRollBars?: number): ChunkPlan {
  const loop = plan.loop;
  if (!loop) throw new Error("planLoopTail called on a plan with no loop");
  const arrangement = getArrangement(plan.spec);
  const sampleAtBar = (bar: number) => Math.round(timeAtBar(arrangement, bar) * plan.sampleRate);

  const preRoll = preRollBars ?? Math.max(
    MIN_PRE_ROLL_BARS,
    Math.ceil(PRE_ROLL_SECONDS / barSecondsAtBpm(plan.spec.bpm)),
  );
  const startBar = loop.tailFromBar;
  const endBar = startBar + loop.crossfadeBars;
  const fromBar = Math.max(0, startBar - preRoll);

  return {
    index: -1,
    startBar,
    endBar,
    fromBar,
    startSample: sampleAtBar(startBar),
    endSample: sampleAtBar(endBar),
    discardSamples: sampleAtBar(startBar) - sampleAtBar(fromBar),
    renderSamples: sampleAtBar(endBar) - sampleAtBar(fromBar),
    // Not last: `renderChunk` then schedules one bar past the end, so a chord
    // anticipated into the bar after the fade is not missing its front.
    isLast: false,
  };
}

/**
 * Mix the loop tail over the head of the first chunk, in place.
 *
 * At the first sample the tail is at full and the head is silent, which is what
 * makes the wrap sample-exact. `loop.ts` derives why.
 */
export function applyLoopCrossfade(
  channels: Float32Array[],
  tail: Float32Array[],
  crossfadeSamples: number,
): void {
  const span = Math.min(crossfadeSamples, channels[0].length, tail[0].length);
  for (let i = 0; i < span; i++) {
    const { head, tail: tailGain } = crossfadeWeights(i / span);
    for (let c = 0; c < channels.length; c++) {
      channels[c][i] = channels[c][i] * head + tail[c][i] * tailGain;
    }
  }
}

/**
 * Render one segment and return exactly the samples that belong in the file.
 *
 * The returned arrays are views into the rendered buffer rather than copies, so
 * the caller must finish with them before rendering the next segment.
 */
export async function renderChunk(
  spec: TrackSpec,
  chunk: ChunkPlan,
  sampleRate = SAMPLE_RATE,
  graphOptions: Partial<GraphOptions> = {},
): Promise<Float32Array[]> {
  const arrangement = getArrangement(spec);
  // Snap the segment's time origin to the track's sample grid, so a bar's local
  // time converts to exactly the same sample offset in every segment that
  // renders it.
  const fromTime = Math.round(timeAtBar(arrangement, chunk.fromBar) * sampleRate) / sampleRate;

  const rendered = await renderOffline(
    () => {
      const graph = buildGraph(spec, {
        timeOffset: fromTime,
        windowSeconds: MIX_WINDOW_SECONDS,
        ...graphOptions,
      });
      primeGraph(graph, chunk.fromBar, 0);
      // One bar past the end, except on the last segment. The keys part
      // anticipates a chord by up to a sixteenth, so some of the next bar's
      // notes begin before this segment finishes; without them, every join
      // would be missing the front of a chord on its outgoing side. Everything
      // else in that bar starts after the render ends and costs nothing.
      const lastBar = chunk.isLast ? chunk.endBar : chunk.endBar + 1;
      for (let bar = chunk.fromBar; bar < lastBar; bar++) {
        scheduleBar(graph, spec, bar, timeAtBar(arrangement, bar) - fromTime);
      }
      finishScheduling(graph);
      return graph;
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
 * These exist only in the file. The live studio never fades, because a listener
 * there never reaches the end of the fade and would hear only a volume drop.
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

/* ----------------------------------------------------- the whole pipeline */

/** Envelope points reported per chunk. A peak per chunk is too coarse to plot. */
export const PEAKS_PER_CHUNK = 128;

export interface RenderProgress {
  phase: "render" | "normalise";
  chunk: number;
  chunks: number;
  framesDone: number;
  totalFrames: number;
  /** 0-1 across both phases. */
  fraction: number;
  elapsedSeconds: number;
  /**
   * Max-abs envelope of the segment just written, `PEAKS_PER_CHUNK` values.
   * A reduction over a buffer already in hand rather than a second pass.
   * Empty during the normalising phase, which rewrites rather than adds.
   */
  peaks: Float32Array;
  /**
   * Integrated loudness of everything written so far, LUFS, or -Infinity
   * before there is enough audio to gate. Read off the same gated blocks the
   * final measurement uses. The meter accumulates them as it ingests, so this
   * is the running value of the real number rather than an approximation of it.
   */
  runningLufs: number;
}

/** Reduce a rendered segment to an envelope. Cheap: one pass, no allocation per point. */
function envelopeOf(channels: Float32Array[], points: number): Float32Array {
  const out = new Float32Array(points);
  const frames = channels[0]?.length ?? 0;
  if (frames === 0) return out;
  const per = frames / points;
  for (let i = 0; i < points; i++) {
    const from = Math.floor(i * per);
    const to = Math.min(frames, Math.floor((i + 1) * per));
    let peak = 0;
    for (const channel of channels) {
      for (let j = from; j < to; j++) {
        const value = channel[j] < 0 ? -channel[j] : channel[j];
        if (value > peak) peak = value;
      }
    }
    out[i] = peak;
  }
  return out;
}

const NO_PEAKS = new Float32Array(0);

export interface RenderTrackOptions extends PlanOptions {
  targetLufs?: number;
  ceilingDb?: number;
  fadeSeconds?: number;
  signal?: AbortSignal;
  onProgress?: (progress: RenderProgress) => void;
  /**
   * Resume a part-written file. Frames already on disk are read back through
   * the loudness meter rather than re-synthesised, which is far cheaper.
   */
  resumeFromFrame?: number;
  /** Let the host breathe between chunks. Defaults to a macrotask yield. */
  yieldToHost?: () => Promise<void>;
  /**
   * Passed straight to `buildGraph` for every segment.
   *
   * A style pack's `instruments` arrive this way, and every render path has to
   * forward them. A path that drops them still applies the pack's kit, voicing
   * and room, and then plays the default piano, which is easy to miss unless a
   * whole pack is rendered end to end.
   */
  graphOptions?: Partial<GraphOptions>;
  /**
   * Where the metering, PCM conversion and limiting happen. The browser passes
   * a Worker-backed one so the page stays responsive; scripts and tests use the
   * inline one, which runs identical code.
   */
  processor?: AudioProcessor;
}

/** Frames per block in the normalising pass. About 4 MB of PCM at a time. */
const NORMALISE_BLOCK_FRAMES = 1 << 20;

/**
 * Render a callback's graph into a buffer.
 *
 * This is `Tone.Offline` with one change. Tone's version drives its clock
 * asynchronously, yielding with `setTimeout(fn, 1)` once per second of rendered
 * audio. Browsers clamp timers in a background tab to one per second, so an
 * hour-long render would take an hour of wall clock, which is the realtime
 * dependency this module exists to remove. Driving the clock synchronously
 * costs a few thousand no-op iterations and nothing else, because the audio
 * itself is rendered off-thread by `startRendering`.
 */
async function renderOffline(
  build: () => Graph,
  seconds: number,
  channels: number,
  sampleRate: number,
): Promise<Tone.ToneAudioBuffer> {
  const original = Tone.getContext();
  const context = new Tone.OfflineContext(channels, seconds, sampleRate);
  Tone.setContext(context);
  let promise: Promise<Tone.ToneAudioBuffer>;
  let graph: Graph;
  try {
    graph = build();
    promise = context.render(false);
  } finally {
    Tone.setContext(original);
  }
  const buffer = await promise;
  // Tear the graph down explicitly, then close the context underneath it.
  //
  // A rendered OfflineAudioContext still owns every node that was created in
  // it, and those nodes own their buffers. Because that memory is external to
  // the JavaScript heap it creates no collection pressure, so dozens of
  // finished contexts can pile up during a long render. Closing each one hands
  // the memory back immediately instead of hoping for a collection.
  graph.dispose();
  const raw = context.rawContext as unknown as { close?: () => Promise<void> };
  try {
    await raw.close?.();
  } catch {
    // Not every implementation allows closing an offline context; the
    // collector gets there eventually if not.
  }
  return buffer;
}

/**
 * Render a whole track into a target, then normalise it to the loudness target.
 *
 * Rendering and measuring happen in one pass; the gain cannot be applied during
 * it, because integrated loudness is not known until the last block has been
 * seen and a gain that changed partway through would be compression. So the
 * finished file is read back once, trimmed by a single static gain, peak
 * limited and written in place. That second pass is disk-bound rather than
 * CPU-bound and costs a small fraction of the synthesis time.
 */
export async function renderTrack(
  spec: TrackSpec,
  target: WavTarget,
  options: RenderTrackOptions = {},
): Promise<LoudnessReport> {
  const sampleRate = options.sampleRate ?? SAMPLE_RATE;
  const targetLufs = options.targetLufs ?? TARGET_LUFS;
  const ceilingDb = options.ceilingDb ?? TRUE_PEAK_CEILING_DB;
  const yieldToHost = options.yieldToHost ?? defaultYield;
  const processor = options.processor ?? new InlineAudioProcessor(sampleRate, 2);
  const ownsProcessor = !options.processor;
  const plan = planChunks(spec, options);
  const started = Date.now();
  const resumeFrom = options.resumeFromFrame ?? 0;

  // A loop has no fades. The four-second fade in and out is what makes a track
  // start and stop gracefully; on a file whose end joins its start it is a hole
  // at the join, applied to both sides of it.
  const fadeSeconds = plan.loop ? 0 : (options.fadeSeconds ?? FADE_SECONDS);

  const abortIfCancelled = () => {
    if (options.signal?.aborted) throw new DOMException("Render cancelled", "AbortError");
  };

  let runningLufs = -Infinity;

  const report = (
    phase: RenderProgress["phase"],
    chunk: number,
    framesDone: number,
    peaks: Float32Array = NO_PEAKS,
  ) => {
    options.onProgress?.({
      phase,
      chunk,
      chunks: plan.chunks.length,
      framesDone,
      totalFrames: plan.totalSamples,
      // The normalising pass is roughly a tenth of the work of synthesis.
      fraction: phase === "render"
        ? (framesDone / plan.totalSamples) * 0.9
        : 0.9 + (framesDone / plan.totalSamples) * 0.1,
      elapsedSeconds: (Date.now() - started) / 1000,
      peaks,
      runningLufs,
    });
  };

  try {
    if (resumeFrom > 0) {
      await replayForMeasurement(target, processor, resumeFrom, abortIfCancelled, yieldToHost);
    } else {
      await target.begin();
    }

    /**
     * The loop tail is rendered first and held.
     *
     * It belongs at the front of the file, and the file is written front to
     * back, so there is nowhere else for it to happen. It costs two to four bars
     * of audio held for the length of one chunk (a few megabytes against the
     * chunking budget), and it is copied out of the render buffer because
     * `renderChunk` returns views into a context that `renderOffline` closes on
     * its way out.
     */
    const loop = plan.loop;
    let loopTail: Float32Array[] | null = null;
    // Only when the first chunk is actually going to be rendered. A resumed
    // render picks up after it, and that chunk already has the fade in it.
    if (loop && plan.chunks[0] && plan.chunks[0].endSample > resumeFrom) {
      abortIfCancelled();
      const rendered = await renderChunk(
        spec, planLoopTail(plan, options.preRollBars), sampleRate, options.graphOptions,
      );
      loopTail = rendered.map((channel) => Float32Array.from(channel));
      await yieldToHost();
    }

    for (const chunk of plan.chunks) {
      abortIfCancelled();
      if (chunk.endSample <= resumeFrom) continue;

      const channels = await renderChunk(spec, chunk, sampleRate, options.graphOptions);
      if (loop && loopTail && chunk.startSample === 0) {
        applyLoopCrossfade(channels, loopTail, loop.crossfadeSamples);
        // Held only until it has been used. The first chunk is always long
        // enough to contain the whole fade: chunks are sixty seconds and the
        // fade is four bars.
        loopTail = null;
      }
      applyFades(channels, chunk.startSample, plan.totalSamples, sampleRate, fadeSeconds);
      // Measured before ingest. The Worker-backed processor copies rather than
      // transfers, but reading a buffer after handing it away would break as
      // soon as that copy is optimised into a transfer.
      const peaks = envelopeOf(channels, PEAKS_PER_CHUNK);
      await target.append(await processor.ingest(channels));
      runningLufs = await processor.integrated();

      report("render", chunk.index, chunk.endSample, peaks);
      await yieldToHost();
    }

    const measured = await processor.integrated();
    let gainDb = clampGain(gainForTarget(measured, targetLufs));

    let result = await normalisePass(
      target, processor, plan.totalSamples, gainDb, ceilingDb,
      (frames) => report("normalise", plan.chunks.length, frames),
      abortIfCancelled, yieldToHost,
    );

    // The limiter is the only nonlinearity in the chain, so the prediction is
    // almost always right. When it is not, one corrective pass settles it.
    if (Math.abs(result.integratedLufs - targetLufs) > 0.4) {
      const correction = clampGain(gainForTarget(result.integratedLufs, targetLufs));
      gainDb += correction;
      result = await normalisePass(
        target, processor, plan.totalSamples, correction, ceilingDb,
        (frames) => report("normalise", plan.chunks.length, frames),
        abortIfCancelled, yieldToHost,
      );
    }

    await target.finish();

    return {
      integratedLufs: result.integratedLufs,
      truePeakDb: result.truePeakDb,
      gainAppliedDb: gainDb,
      targetLufs,
    };
  } finally {
    if (ownsProcessor) processor.dispose();
  }
}

/** Never move a track by more than this; something is wrong if we want to. */
function clampGain(db: number): number {
  return Math.max(-24, Math.min(24, db));
}

function defaultYield(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

/** Feed already-written frames through the meter so a resumed render measures the whole track. */
async function replayForMeasurement(
  target: WavTarget,
  processor: AudioProcessor,
  frames: number,
  abortIfCancelled: () => void,
  yieldToHost: () => Promise<void>,
): Promise<void> {
  for (let offset = 0; offset < frames; offset += NORMALISE_BLOCK_FRAMES) {
    abortIfCancelled();
    const count = Math.min(NORMALISE_BLOCK_FRAMES, frames - offset);
    const pcm = await target.readFrames(offset, count);
    if (pcm.length === 0) break;
    await processor.ingestPcm(pcm);
    await yieldToHost();
  }
}

/**
 * Read the file back, apply one static gain, catch the peaks and write it down
 * again. Measures the delivered result while it goes, so the number shown in
 * the library is what is in the file rather than what we intended.
 */
async function normalisePass(
  target: WavTarget,
  processor: AudioProcessor,
  totalFrames: number,
  gainDb: number,
  ceilingDb: number,
  report: (frames: number) => void,
  abortIfCancelled: () => void,
  yieldToHost: () => Promise<void>,
): Promise<{ integratedLufs: number; truePeakDb: number }> {
  await processor.normaliseStart(gainDb, ceilingDb);

  let readCursor = 0;
  let writeCursor = 0;

  const emit = async (pcm: Int16Array) => {
    if (pcm.length === 0) return;
    const room = totalFrames - writeCursor;
    if (room <= 0) return;
    const frames = Math.min(pcm.length / 2, room);
    const block = frames * 2 === pcm.length ? pcm : pcm.subarray(0, frames * 2);
    await target.writeFrames(writeCursor, block);
    writeCursor += frames;
  };

  while (readCursor < totalFrames) {
    abortIfCancelled();
    const count = Math.min(NORMALISE_BLOCK_FRAMES, totalFrames - readCursor);
    const pcm = await target.readFrames(readCursor, count);
    if (pcm.length === 0) break;
    readCursor += pcm.length / 2;
    await emit(await processor.normaliseBlock(pcm));
    report(writeCursor);
    await yieldToHost();
  }

  const tail = await processor.normaliseEnd();
  await emit(tail.pcm);
  return { integratedLufs: tail.integratedLufs, truePeakDb: tail.truePeakDb };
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
  graphOptions: Partial<GraphOptions> = {},
): Promise<Float32Array[]> {
  const arrangement = getArrangement(spec);
  const fromTime = Math.round(timeAtBar(arrangement, fromBar) * sampleRate) / sampleRate;
  const seconds = timeAtBar(arrangement, toBar) - fromTime + tailSeconds;

  const rendered = await renderOffline(
    () => {
      const graph = buildGraph(spec, {
        timeOffset: fromTime,
        windowSeconds: MIX_WINDOW_SECONDS,
        ...graphOptions,
      });
      primeGraph(graph, fromBar, 0);
      for (let bar = fromBar; bar < toBar; bar++) {
        scheduleBar(graph, spec, bar, timeAtBar(arrangement, bar) - fromTime);
      }
      finishScheduling(graph);
      return graph;
    },
    seconds,
    2,
    sampleRate,
  );

  return [rendered.getChannelData(0), rendered.getChannelData(1)];
}
