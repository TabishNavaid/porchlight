import { describe, expect, it } from "vitest";

import {
  gainForTarget, LoudnessMeter, measure, TARGET_LUFS, TruePeakLimiter, TruePeakMeter,
} from "@/render/loudness";

const SAMPLE_RATE = 44100;

function sine(seconds: number, frequency: number, amplitude: number): Float32Array[] {
  const frames = Math.round(seconds * SAMPLE_RATE);
  const channel = new Float32Array(frames);
  for (let i = 0; i < frames; i++) {
    channel[i] = Math.sin((2 * Math.PI * frequency * i) / SAMPLE_RATE) * amplitude;
  }
  return [channel, Float32Array.from(channel)];
}

describe("loudness measurement", () => {
  it("reads a 1 kHz stereo sine at the level BS.1770 says it should", () => {
    // A -20 dBFS sine has a mean square of 0.005 per channel. Two unweighted
    // channels sum to 0.01, so the meter should land near
    // -0.691 + 10*log10(0.01) = -20.7 LUFS, give or take the K-weighting.
    const { integratedLufs } = measure(sine(4, 1000, 0.1), SAMPLE_RATE);
    expect(integratedLufs).toBeGreaterThan(-21.5);
    expect(integratedLufs).toBeLessThan(-19.5);
  });

  it("moves by exactly the gain applied", () => {
    const quiet = measure(sine(4, 1000, 0.1), SAMPLE_RATE).integratedLufs;
    const loud = measure(sine(4, 1000, 0.2), SAMPLE_RATE).integratedLufs;
    expect(loud - quiet).toBeCloseTo(6.02, 1);
  });

  it("weights low frequencies down and highs up, as the curve does", () => {
    const low = measure(sine(4, 60, 0.1), SAMPLE_RATE).integratedLufs;
    const mid = measure(sine(4, 1000, 0.1), SAMPLE_RATE).integratedLufs;
    const high = measure(sine(4, 6000, 0.1), SAMPLE_RATE).integratedLufs;
    expect(low).toBeLessThan(mid);
    expect(high).toBeGreaterThan(mid);
  });

  it("gates out silence rather than averaging it in", () => {
    const tone = sine(4, 1000, 0.1);
    const withSilence = tone.map((channel) => {
      const out = new Float32Array(channel.length * 3);
      out.set(channel, 0);
      return out;
    });
    const a = measure(tone, SAMPLE_RATE).integratedLufs;
    const b = measure(withSilence, SAMPLE_RATE).integratedLufs;
    expect(Math.abs(a - b)).toBeLessThan(0.5);
  });

  it("reports nothing for silence rather than a number", () => {
    const meter = new LoudnessMeter(SAMPLE_RATE, 2);
    meter.push([new Float32Array(SAMPLE_RATE), new Float32Array(SAMPLE_RATE)]);
    expect(Number.isFinite(meter.integrated())).toBe(false);
  });

  it("gives the same answer whether fed in one block or many", () => {
    const [left, right] = sine(4, 440, 0.15);
    const whole = new LoudnessMeter(SAMPLE_RATE, 2);
    whole.push([left, right]);

    const streamed = new LoudnessMeter(SAMPLE_RATE, 2);
    for (let i = 0; i < left.length; i += 1013) {
      streamed.push([left.subarray(i, i + 1013), right.subarray(i, i + 1013)]);
    }
    expect(streamed.integrated()).toBeCloseTo(whole.integrated(), 6);
  });

  it("computes the trim needed to hit the target", () => {
    expect(gainForTarget(-20, TARGET_LUFS)).toBeCloseTo(6, 6);
    expect(gainForTarget(-14, TARGET_LUFS)).toBeCloseTo(0, 6);
    expect(gainForTarget(-Infinity, TARGET_LUFS)).toBe(0);
  });
});

describe("true peak", () => {
  it("catches a peak that sits between two samples", () => {
    // A sine at a quarter of the sample rate, offset so no sample lands on the
    // crest. Sample peak understates it; true peak should not.
    const frames = 4096;
    const channel = new Float32Array(frames);
    for (let i = 0; i < frames; i++) {
      channel[i] = Math.sin((2 * Math.PI * i) / 4 + Math.PI / 4) * 0.9;
    }
    let samplePeak = 0;
    for (let i = 0; i < frames; i++) samplePeak = Math.max(samplePeak, Math.abs(channel[i]));

    const meter = new TruePeakMeter();
    meter.push([channel, channel]);
    expect(meter.linear).toBeGreaterThan(samplePeak * 1.05);
  });

  it("agrees with the sample peak on a slow wave", () => {
    const [left, right] = sine(1, 50, 0.5);
    const meter = new TruePeakMeter();
    meter.push([left, right]);
    expect(meter.db).toBeCloseTo(-6.02, 1);
  });
});

describe("limiter", () => {
  it("brings an over-ceiling signal under the ceiling", () => {
    const input = sine(2, 220, 0.9);
    const limiter = new TruePeakLimiter(SAMPLE_RATE, 2, -1);
    const out = limiter.process(input.map((c) => Float32Array.from(c)), 2);
    const tail = limiter.flush();

    const meter = new TruePeakMeter();
    meter.push(out);
    meter.push(tail);
    expect(meter.db).toBeLessThanOrEqual(-1);
  });

  it("leaves a signal that is already under the ceiling alone", () => {
    const input = sine(1, 220, 0.2);
    const limiter = new TruePeakLimiter(SAMPLE_RATE, 2, -1);
    const lookahead = limiter.lookaheadSamples;
    const out = limiter.process(input.map((c) => Float32Array.from(c)), 1);

    // The output is the input delayed by the look-ahead, untouched.
    for (let i = lookahead + 100; i < 5000; i++) {
      expect(out[0][i]).toBeCloseTo(input[0][i - lookahead], 6);
    }
    expect(limiter.maxReductionDb).toBeCloseTo(0, 6);
  });

  it("holds the reduction across a burst instead of pumping per sample", () => {
    const frames = SAMPLE_RATE;
    const channel = new Float32Array(frames);
    for (let i = 0; i < frames; i++) {
      const loud = i > 10000 && i < 20000;
      channel[i] = Math.sin((2 * Math.PI * 200 * i) / SAMPLE_RATE) * (loud ? 1.5 : 0.1);
    }
    const limiter = new TruePeakLimiter(SAMPLE_RATE, 2, -1);
    const out = limiter.process([channel, Float32Array.from(channel)], 1);
    const meter = new TruePeakMeter();
    meter.push(out);
    expect(meter.db).toBeLessThanOrEqual(-1);
    expect(limiter.maxReductionDb).toBeGreaterThan(3);
  });
});
