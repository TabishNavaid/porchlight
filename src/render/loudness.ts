/**
 * Loudness: measurement to ITU-R BS.1770, and the limiter that keeps the peaks
 * legal once the gain has been applied.
 *
 * YouTube turns anything louder than about -14 LUFS down. Delivering hotter
 * than that wastes headroom and then gets quietly undone, so we measure the
 * finished render and apply a single static trim to land on target — one gain
 * for the whole file, never a moving one, because a moving one would be
 * compression and would change the music.
 *
 * Everything here streams. A 60-minute track is measured a segment at a time
 * and never held in memory.
 */

export const TARGET_LUFS = -14;
export const TRUE_PEAK_CEILING_DB = -1;

/* ------------------------------------------------------------- K-weighting */

interface Biquad {
  b0: number; b1: number; b2: number; a1: number; a2: number;
}

interface BiquadState {
  x1: number; x2: number; y1: number; y2: number;
}

/**
 * Stage 1 of the K-weighting: a high shelf around 1681 Hz that adds about 4 dB
 * of top end, standing in for the way a head placed in the sound field boosts
 * high frequencies. Coefficients are derived from the analogue prototype so
 * they are correct at any sample rate, not just the 48 kHz in the standard.
 */
function shelfFilter(sampleRate: number): Biquad {
  const f0 = 1681.974450955533;
  const gainDb = 3.999843853973347;
  const q = 0.7071752369554196;
  const k = Math.tan((Math.PI * f0) / sampleRate);
  const vh = Math.pow(10, gainDb / 20);
  const vb = Math.pow(vh, 0.4996667741545416);
  const a0 = 1 + k / q + k * k;
  return {
    b0: (vh + (vb * k) / q + k * k) / a0,
    b1: (2 * (k * k - vh)) / a0,
    b2: (vh - (vb * k) / q + k * k) / a0,
    a1: (2 * (k * k - 1)) / a0,
    a2: (1 - k / q + k * k) / a0,
  };
}

/** Stage 2: a high pass around 38 Hz, so subsonic rumble does not count. */
function highPassFilter(sampleRate: number): Biquad {
  const f0 = 38.13547087602444;
  const q = 0.5003270373238773;
  const k = Math.tan((Math.PI * f0) / sampleRate);
  const denom = 1 + k / q + k * k;
  return {
    b0: 1,
    b1: -2,
    b2: 1,
    a1: (2 * (k * k - 1)) / denom,
    a2: (1 - k / q + k * k) / denom,
  };
}

function runBiquad(filter: Biquad, state: BiquadState, x: number): number {
  const y =
    filter.b0 * x + filter.b1 * state.x1 + filter.b2 * state.x2 -
    filter.a1 * state.y1 - filter.a2 * state.y2;
  state.x2 = state.x1;
  state.x1 = x;
  state.y2 = state.y1;
  state.y1 = y;
  return y;
}

function freshState(): BiquadState {
  return { x1: 0, x2: 0, y1: 0, y2: 0 };
}

/* ------------------------------------------------------------------ meter */

/** Channel weights from BS.1770. Stereo is unweighted; surround is not. */
const CHANNEL_WEIGHT = 1;

/**
 * Integrated loudness, measured incrementally.
 *
 * Gating blocks are 400 ms long and overlap by 75%, so a new one starts every
 * 100 ms. We keep only the mean square of each block, which for an hour of
 * audio is a few hundred kilobytes rather than half a gigabyte.
 */
export class LoudnessMeter {
  private readonly shelf: Biquad;
  private readonly hp: Biquad;
  private readonly shelfState: BiquadState[];
  private readonly hpState: BiquadState[];
  private readonly subBlockSamples: number;
  /** Rolling sums of squares for the last four 100 ms sub-blocks, per channel. */
  private readonly history: number[][];
  private readonly blocks: number[][] = [];
  private accumulator: number[];
  private accumulated = 0;
  private samples = 0;

  constructor(private readonly sampleRate: number, private readonly channels = 2) {
    this.shelf = shelfFilter(sampleRate);
    this.hp = highPassFilter(sampleRate);
    this.shelfState = Array.from({ length: channels }, freshState);
    this.hpState = Array.from({ length: channels }, freshState);
    this.subBlockSamples = Math.round(sampleRate * 0.1);
    this.history = Array.from({ length: channels }, () => []);
    this.accumulator = new Array(channels).fill(0);
  }

  push(planar: Float32Array[]): void {
    const frames = planar[0].length;
    for (let i = 0; i < frames; i++) {
      for (let c = 0; c < this.channels; c++) {
        const weighted = runBiquad(
          this.hp, this.hpState[c],
          runBiquad(this.shelf, this.shelfState[c], planar[c][i]),
        );
        this.accumulator[c] += weighted * weighted;
      }
      this.accumulated++;
      if (this.accumulated === this.subBlockSamples) this.closeSubBlock();
    }
    this.samples += frames;
  }

  private closeSubBlock(): void {
    for (let c = 0; c < this.channels; c++) {
      this.history[c].push(this.accumulator[c]);
      if (this.history[c].length > 4) this.history[c].shift();
      this.accumulator[c] = 0;
    }
    this.accumulated = 0;
    if (this.history[0].length < 4) return;
    // A complete 400 ms block: store its mean square per channel.
    const blockSamples = this.subBlockSamples * 4;
    const block: number[] = [];
    for (let c = 0; c < this.channels; c++) {
      let sum = 0;
      for (const s of this.history[c]) sum += s;
      block.push(sum / blockSamples);
    }
    this.blocks.push(block);
  }

  /** Loudness of one gating block, in LUFS. */
  private static blockLoudness(block: number[]): number {
    let sum = 0;
    for (const meanSquare of block) sum += CHANNEL_WEIGHT * meanSquare;
    return sum <= 0 ? -Infinity : -0.691 + 10 * Math.log10(sum);
  }

  /**
   * Integrated loudness with both gates applied: everything below -70 LUFS is
   * discarded outright, then everything more than 10 LU below the average of
   * what is left is discarded too. The second gate is what stops a quiet intro
   * from dragging the measurement down.
   */
  integrated(): number {
    if (this.blocks.length === 0) return -Infinity;

    const above: number[][] = [];
    for (const block of this.blocks) {
      if (LoudnessMeter.blockLoudness(block) > -70) above.push(block);
    }
    if (above.length === 0) return -Infinity;

    const relativeGate = LoudnessMeter.meanLoudness(above) - 10;
    const kept: number[][] = [];
    for (const block of above) {
      if (LoudnessMeter.blockLoudness(block) > relativeGate) kept.push(block);
    }
    if (kept.length === 0) return -Infinity;

    return LoudnessMeter.meanLoudness(kept);
  }

  private static meanLoudness(blocks: number[][]): number {
    const channels = blocks[0].length;
    let sum = 0;
    for (let c = 0; c < channels; c++) {
      let channelSum = 0;
      for (const block of blocks) channelSum += block[c];
      sum += CHANNEL_WEIGHT * (channelSum / blocks.length);
    }
    return sum <= 0 ? -Infinity : -0.691 + 10 * Math.log10(sum);
  }

  get seconds(): number {
    return this.samples / this.sampleRate;
  }

  get blockCount(): number {
    return this.blocks.length;
  }
}

/* -------------------------------------------------------------- true peak */

/**
 * Four-times oversampling kernel: a windowed sinc, split into four phases of
 * eight taps. Peaks between samples are what a converter actually reproduces,
 * and they can sit a decibel or more above the highest stored sample.
 */
const OVERSAMPLE = 4;
const TAPS_PER_PHASE = 8;
const PHASES: Float32Array[] = buildPhases();

function buildPhases(): Float32Array[] {
  const phases: Float32Array[] = [];
  const half = TAPS_PER_PHASE / 2;
  for (let p = 0; p < OVERSAMPLE; p++) {
    const kernel = new Float32Array(TAPS_PER_PHASE);
    const offset = p / OVERSAMPLE;
    let sum = 0;
    for (let t = 0; t < TAPS_PER_PHASE; t++) {
      const x = t - half + 1 - offset;
      const sinc = x === 0 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x);
      // Blackman window over the tap span.
      const w = 0.42 - 0.5 * Math.cos((2 * Math.PI * t) / (TAPS_PER_PHASE - 1))
        + 0.08 * Math.cos((4 * Math.PI * t) / (TAPS_PER_PHASE - 1));
      kernel[t] = sinc * w;
      sum += kernel[t];
    }
    for (let t = 0; t < TAPS_PER_PHASE; t++) kernel[t] /= sum;
    phases.push(kernel);
  }
  return phases;
}

/**
 * True peak around one sample.
 *
 * Interpolating every sample of an hour-long track costs billions of
 * multiplies, so callers only reach for this near a peak — below the guard
 * threshold the stored sample is already a safe answer.
 */
function truePeakNear(data: Float32Array, i: number): number {
  let peak = Math.abs(data[i]);
  const half = TAPS_PER_PHASE / 2;
  for (let p = 1; p < OVERSAMPLE; p++) {
    const kernel = PHASES[p];
    let acc = 0;
    for (let t = 0; t < TAPS_PER_PHASE; t++) {
      const idx = i - half + 1 + t;
      if (idx < 0 || idx >= data.length) continue;
      acc += data[idx] * kernel[t];
    }
    const a = Math.abs(acc);
    if (a > peak) peak = a;
  }
  return peak;
}

/** Streaming true-peak detector. Cheap except near the loud parts. */
export class TruePeakMeter {
  private peak = 0;
  /** Below this, the stored sample is already the answer. */
  private readonly guard: number;

  constructor(guardDb = -12) {
    this.guard = dbToGain(guardDb);
  }

  push(planar: Float32Array[]): void {
    for (const channel of planar) {
      for (let i = 0; i < channel.length; i++) {
        const a = Math.abs(channel[i]);
        if (a < this.guard) {
          if (a > this.peak) this.peak = a;
          continue;
        }
        const tp = truePeakNear(channel, i);
        if (tp > this.peak) this.peak = tp;
      }
    }
  }

  get db(): number {
    return gainToDb(this.peak);
  }

  get linear(): number {
    return this.peak;
  }
}

/* --------------------------------------------------------------- limiting */

export function dbToGain(db: number): number {
  return Math.pow(10, db / 20);
}

export function gainToDb(gain: number): number {
  return 20 * Math.log10(Math.max(gain, 1e-12));
}

/** Gain, in dB, that moves a measurement onto the target. */
export function gainForTarget(integratedLufs: number, target = TARGET_LUFS): number {
  if (!Number.isFinite(integratedLufs)) return 0;
  return target - integratedLufs;
}

/**
 * Look-ahead true-peak limiter.
 *
 * Only the last decibel or two is ever caught, and only on transients, so this
 * is a safety net rather than a sound. Attack is instantaneous — the look-ahead
 * delay is what makes that possible without distortion — and release is slow
 * enough that you do not hear it working.
 *
 * Streams: feed it segments in order and call `flush` at the end to get the
 * samples still sitting in the look-ahead delay.
 */
export class TruePeakLimiter {
  private readonly lookahead: number;
  private readonly releaseCoefficient: number;
  private readonly ceiling: number;
  private readonly delay: Float32Array[];
  private delayFill = 0;
  private envelope = 1;
  /** Monotonic queue of upcoming gain requirements, for the sliding minimum. */
  private queueGain: Float32Array;
  private queueIndex: Int32Array;
  private queueHead = 0;
  private queueTail = 0;
  private position = 0;
  private reduction = 0;

  constructor(
    private readonly sampleRate: number,
    private readonly channels = 2,
    ceilingDb = TRUE_PEAK_CEILING_DB,
    lookaheadMs = 3,
    releaseMs = 120,
  ) {
    this.lookahead = Math.max(8, Math.round((sampleRate * lookaheadMs) / 1000));
    this.releaseCoefficient = Math.exp(-1 / ((releaseMs / 1000) * sampleRate));
    // Aim a little under the stated ceiling. Applying a gain that varies over
    // the release changes the shape of the waveform between samples, so the
    // true peak of the output is not exactly the gain times the true peak of
    // the input — without this margin the delivered file lands a few hundredths
    // of a decibel over, which is still over.
    this.ceiling = dbToGain(ceilingDb - 0.3);
    this.delay = Array.from({ length: channels }, () => new Float32Array(this.lookahead));
    this.queueGain = new Float32Array(this.lookahead + 2);
    this.queueIndex = new Int32Array(this.lookahead + 2);
  }

  /**
   * Apply `preGain`, then limit. Returns the same number of frames it was
   * given, delayed by the look-ahead; the first call returns the delay's worth
   * of zeroes at the front, which `flush` gives back at the end.
   */
  process(planar: Float32Array[], preGain = 1): Float32Array[] {
    const frames = planar[0].length;
    const out = Array.from({ length: this.channels }, () => new Float32Array(frames));

    for (let i = 0; i < frames; i++) {
      // Peak of the incoming frame across channels, after the static gain.
      let peak = 0;
      for (let c = 0; c < this.channels; c++) {
        const scaled = planar[c][i] * preGain;
        planar[c][i] = scaled;
        const a = Math.abs(scaled);
        if (a > peak) peak = a;
      }
      if (peak > this.ceiling * 0.6) {
        for (let c = 0; c < this.channels; c++) {
          const tp = truePeakNear(planar[c], i);
          if (tp > peak) peak = tp;
        }
      }
      const required = peak > this.ceiling ? this.ceiling / peak : 1;
      this.pushRequirement(required);

      // The oldest sample in the delay line is the one we emit now.
      const slot = this.position % this.lookahead;
      const target = this.slidingMinimum();
      this.envelope = target < this.envelope
        ? target
        : target + (this.envelope - target) * this.releaseCoefficient;
      const applied = Math.min(this.envelope, 1);
      if (1 - applied > this.reduction) this.reduction = 1 - applied;

      for (let c = 0; c < this.channels; c++) {
        out[c][i] = this.delay[c][slot] * applied;
        this.delay[c][slot] = planar[c][i];
      }
      this.position++;
      if (this.delayFill < this.lookahead) this.delayFill++;
    }

    return out;
  }

  /** The samples still held in the look-ahead delay. Call once, at the end. */
  flush(): Float32Array[] {
    const out = Array.from({ length: this.channels }, () => new Float32Array(this.lookahead));
    const silence = Array.from({ length: this.channels }, () => new Float32Array(this.lookahead));
    const tail = this.process(silence, 1);
    for (let c = 0; c < this.channels; c++) out[c].set(tail[c]);
    return out;
  }

  /** Largest gain reduction applied so far, in dB (a positive number). */
  get maxReductionDb(): number {
    return -gainToDb(1 - this.reduction);
  }

  /** Frames of delay the look-ahead introduces. The caller realigns for it. */
  get lookaheadSamples(): number {
    return this.lookahead;
  }

  private pushRequirement(gain: number): void {
    // Monotonic (increasing) deque: drop anything the new value undercuts.
    while (this.queueTail > this.queueHead && this.queueGain[(this.queueTail - 1) % this.queueGain.length] >= gain) {
      this.queueTail--;
    }
    const slot = this.queueTail % this.queueGain.length;
    this.queueGain[slot] = gain;
    this.queueIndex[slot] = this.position;
    this.queueTail++;
  }

  private slidingMinimum(): number {
    const oldest = this.position - this.lookahead;
    while (this.queueTail > this.queueHead && this.queueIndex[this.queueHead % this.queueIndex.length] < oldest) {
      this.queueHead++;
    }
    if (this.queueTail === this.queueHead) return 1;
    return this.queueGain[this.queueHead % this.queueGain.length];
  }
}

/* ----------------------------------------------------------------- report */

export interface LoudnessReport {
  integratedLufs: number;
  truePeakDb: number;
  gainAppliedDb: number;
  targetLufs: number;
}

/** Convenience for tests and short renders: measure a whole buffer at once. */
export function measure(planar: Float32Array[], sampleRate: number): { integratedLufs: number; truePeakDb: number } {
  const meter = new LoudnessMeter(sampleRate, planar.length);
  const peak = new TruePeakMeter();
  meter.push(planar);
  peak.push(planar);
  return { integratedLufs: meter.integrated(), truePeakDb: peak.db };
}
