/**
 * The sample-crunching half of a render, behind an interface.
 *
 * Loudness metering and PCM conversion are the only parts of the pipeline that
 * run on the main thread as plain JavaScript — the synthesis itself happens on
 * the browser's audio thread. For a sixty-minute track that adds up to tens of
 * seconds of arithmetic, which would freeze the page, so in the browser this
 * runs in a Worker.
 *
 * Everything here is deliberately free of DOM and Worker APIs, so the same code
 * is what the Worker runs, what the command-line scripts run, and what the
 * tests check.
 */

import {
  gainForTarget, LoudnessMeter, TRUE_PEAK_CEILING_DB, TruePeakLimiter, TruePeakMeter,
} from "./loudness";
import { floatToInt16Interleaved, int16ToPlanarFloat } from "./wav";

export interface AudioProcessor {
  /** Meter a freshly rendered segment and hand back its PCM. */
  ingest(planar: Float32Array[]): Promise<Int16Array>;
  /** Meter frames that are already on disk. Used when resuming a render. */
  ingestPcm(pcm: Int16Array): Promise<void>;
  /** Integrated loudness of everything ingested so far. */
  integrated(): Promise<number>;
  /** Begin the normalising pass. */
  normaliseStart(gainDb: number, ceilingDb?: number): Promise<void>;
  /**
   * Apply the gain and the limiter to one block. The first block comes back
   * shorter by the limiter's look-ahead; `normaliseEnd` returns the remainder,
   * so the totals match.
   */
  normaliseBlock(pcm: Int16Array): Promise<Int16Array>;
  normaliseEnd(): Promise<{ pcm: Int16Array; integratedLufs: number; truePeakDb: number }>;
  /** Forget everything, ready for the next track. */
  reset(): Promise<void>;
  dispose(): void;
}

export class InlineAudioProcessor implements AudioProcessor {
  private meter: LoudnessMeter;
  private limiter: TruePeakLimiter | null = null;
  private outMeter: LoudnessMeter | null = null;
  private peakMeter: TruePeakMeter | null = null;
  private gain = 1;
  private dropRemaining = 0;

  constructor(private readonly sampleRate: number, private readonly channels = 2) {
    this.meter = new LoudnessMeter(sampleRate, channels);
  }

  async ingest(planar: Float32Array[]): Promise<Int16Array> {
    this.meter.push(planar);
    return floatToInt16Interleaved(planar);
  }

  async ingestPcm(pcm: Int16Array): Promise<void> {
    this.meter.push(int16ToPlanarFloat(pcm, this.channels));
  }

  async integrated(): Promise<number> {
    return this.meter.integrated();
  }

  async normaliseStart(gainDb: number, ceilingDb = TRUE_PEAK_CEILING_DB): Promise<void> {
    this.limiter = new TruePeakLimiter(this.sampleRate, this.channels, ceilingDb);
    this.outMeter = new LoudnessMeter(this.sampleRate, this.channels);
    this.peakMeter = new TruePeakMeter();
    this.gain = Math.pow(10, gainDb / 20);
    this.dropRemaining = this.limiter.lookaheadSamples;
  }

  async normaliseBlock(pcm: Int16Array): Promise<Int16Array> {
    if (!this.limiter) throw new Error("normaliseStart was not called");
    const limited = this.limiter.process(int16ToPlanarFloat(pcm, this.channels), this.gain);
    return this.emit(limited);
  }

  async normaliseEnd(): Promise<{ pcm: Int16Array; integratedLufs: number; truePeakDb: number }> {
    if (!this.limiter || !this.outMeter || !this.peakMeter) {
      throw new Error("normaliseStart was not called");
    }
    const pcm = this.emit(this.limiter.flush());
    return {
      pcm,
      integratedLufs: this.outMeter.integrated(),
      truePeakDb: this.peakMeter.db,
    };
  }

  /** Trim the limiter's look-ahead delay off the front of the stream. */
  private emit(planar: Float32Array[]): Int16Array {
    let block = planar;
    if (this.dropRemaining > 0) {
      const drop = Math.min(this.dropRemaining, block[0].length);
      block = block.map((channel) => channel.subarray(drop));
      this.dropRemaining -= drop;
      if (block[0].length === 0) return new Int16Array(0);
    }
    this.outMeter?.push(block);
    this.peakMeter?.push(block);
    return floatToInt16Interleaved(block);
  }

  async reset(): Promise<void> {
    this.meter = new LoudnessMeter(this.sampleRate, this.channels);
    this.limiter = null;
    this.outMeter = null;
    this.peakMeter = null;
    this.dropRemaining = 0;
  }

  dispose(): void {
    /* nothing to release */
  }
}

/** Convenience so callers do not have to import the loudness module too. */
export { gainForTarget };
