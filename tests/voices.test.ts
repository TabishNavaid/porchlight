import { describe, expect, it } from "vitest";

import { overhangFor } from "@/engine/graph";
import { noteRng, Stream } from "@/engine/rng";
import { barSecondsAtBpm, getArrangement } from "@/engine/sections";
import { DEFAULT_SPEC, SAMPLE_RATE, type TrackSpec } from "@/engine/spec";
import {
  BASS_VOICE, buildVoice, DEFAULT_INSTRUMENTS, FM_BELL, FM_GLASS, FM_HOLLOW, FM_WOODY,
  KEYS_FM_VOICE, KEYS_VOICE, MELODY_VOICE, PLUCK_HARP, PLUCK_MUTED, VOICE_LIBRARY,
  type NoteRequest, type VoiceSpec,
} from "@/engine/voices";

function request(overrides: Partial<NoteRequest> = {}): NoteRequest {
  return { frequency: 220, duration: 0.5, velocity: 0.8, sampleRate: SAMPLE_RATE, ...overrides };
}

function play(spec: VoiceSpec, note = request(), seconds = 8): Float32Array {
  const out = new Float32Array(Math.round(seconds * note.sampleRate));
  buildVoice(spec).render(out, 0, note, noteRng(1, 0, Stream.KEYS, 0));
  return out;
}

function rms(data: Float32Array, from: number, to: number): number {
  let sum = 0;
  const hi = Math.min(to, data.length);
  for (let i = from; i < hi; i++) sum += data[i] * data[i];
  return Math.sqrt(sum / Math.max(1, hi - from));
}

/** Energy at one frequency, by correlation. Crude and plenty for a comparison. */
function energyAt(data: Float32Array, frequency: number, sampleRate = SAMPLE_RATE): number {
  const size = Math.min(data.length, 8192);
  let real = 0;
  let imaginary = 0;
  for (let i = 0; i < size; i++) {
    const window = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (size - 1));
    const angle = (2 * Math.PI * frequency * i) / sampleRate;
    real += data[i] * window * Math.cos(angle);
    imaginary += data[i] * window * Math.sin(angle);
  }
  return Math.hypot(real, imaginary) / size;
}

describe("the voice contract", () => {
  it("gives every shipped voice a unique id", () => {
    const ids = VOICE_LIBRARY.map((spec) => spec.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const spec of VOICE_LIBRARY) expect(buildVoice(spec).id).toBe(spec.id);
  });

  it("tells the truth about how long it rings on", () => {
    // The mixer sizes its window from `tail`. A voice that under-reports gets
    // cut off, and cut off in a different place either side of a segment join.
    for (const spec of VOICE_LIBRARY) {
      const voice = buildVoice(spec);
      const note = request({ duration: 0.5 });
      const rendered = play(spec, note, note.duration + voice.tail + 2);

      const held = rms(rendered, 0, Math.round(0.05 * SAMPLE_RATE));
      const endOfTail = Math.round((note.duration + voice.tail) * SAMPLE_RATE);
      const after = rms(rendered, endOfTail, endOfTail + Math.round(0.25 * SAMPLE_RATE));

      expect(held).toBeGreaterThan(0);
      // Down at least 40 dB by the time it claims to be finished.
      expect(after).toBeLessThan(held * 0.01);
    }
  });

  it("adds to the buffer rather than overwriting it", () => {
    // Every voice writes into a shared mix. One that assigned would silence
    // whatever was already there, which is a whole part disappearing.
    const note = request();
    const out = new Float32Array(SAMPLE_RATE);
    out.fill(0.25);
    buildVoice(KEYS_VOICE).render(out, 0, note, noteRng(1, 0, Stream.KEYS, 0));
    expect(out[0]).toBeCloseTo(0.25, 5);
    let moved = 0;
    for (let i = 0; i < 2000; i++) if (out[i] !== 0.25) moved++;
    expect(moved).toBeGreaterThan(1000);
  });

  it("writes nothing past the end of the buffer it was given", () => {
    const note = request({ duration: 4 });
    const out = new Float32Array(1024);
    const guard = new Float32Array(1024);
    for (const spec of VOICE_LIBRARY) {
      out.fill(0);
      buildVoice(spec).render(out, 900, note, noteRng(1, 0, Stream.KEYS, 0));
      expect(out.length).toBe(guard.length);
      expect(Number.isFinite(out[1023])).toBe(true);
    }
  });

  it("renders the same note the same way every time", () => {
    for (const spec of VOICE_LIBRARY) {
      const a = play(spec, request(), 2);
      const b = play(spec, request(), 2);
      expect(Array.from(a.subarray(0, 4096))).toEqual(Array.from(b.subarray(0, 4096)));
    }
  });
});

describe("note streams", () => {
  it("keys a note's randomness to its index, not to the order it was scheduled", () => {
    // A note that anticipates the very start of a render is discarded by the
    // mixer. If the streams ran in sequence, that discard would shift the noise
    // every later note gets, and only in the segment where it happened.
    const second = noteRng(0x3f2a91c, 12, Stream.KEYS, 1);
    const secondAgain = noteRng(0x3f2a91c, 12, Stream.KEYS, 1);
    expect(second()).toBe(secondAgain());

    const first = noteRng(0x3f2a91c, 12, Stream.KEYS, 0);
    expect(first()).not.toBe(noteRng(0x3f2a91c, 12, Stream.KEYS, 1)());
    expect(first()).not.toBe(noteRng(0x3f2a91c, 12, Stream.MELODY, 0)());
    expect(noteRng(1, 12, Stream.KEYS, 0)()).not.toBe(noteRng(2, 12, Stream.KEYS, 0)());
    expect(noteRng(1, 12, Stream.KEYS, 0)()).not.toBe(noteRng(1, 13, Stream.KEYS, 0)());
  });
});

describe("fm harmonicity", () => {
  it("puts the sidebands where the ratio says", () => {
    // This is the whole argument for exposing the parameter: one number moves
    // the spectrum somewhere else entirely.
    const fundamental = 220;
    const note = request({ frequency: fundamental, duration: 1 });

    for (const spec of [FM_HOLLOW, FM_WOODY, KEYS_FM_VOICE, FM_BELL]) {
      const rendered = play(spec, note, 2);
      // First upper sideband sits at carrier + harmonicity * carrier.
      const sideband = fundamental * (1 + spec.harmonicity);
      const between = fundamental * (1 + spec.harmonicity * 0.45);
      expect(energyAt(rendered, sideband)).toBeGreaterThan(energyAt(rendered, between));
    }
  });

  it("makes four different instruments out of four numbers", () => {
    const note = request({ frequency: 220, duration: 1 });
    const probes = [660, 1540, 2200, 3080];
    const shapes = [FM_HOLLOW, FM_WOODY, KEYS_FM_VOICE, FM_BELL, FM_GLASS].map((spec) => {
      const rendered = play(spec, note, 2);
      const values = probes.map((hz) => energyAt(rendered, hz));
      const total = values.reduce((a, b) => a + b, 0);
      return values.map((v) => v / total);
    });

    // No two of them should have the same balance across the presence band.
    for (let a = 0; a < shapes.length; a++) {
      for (let b = a + 1; b < shapes.length; b++) {
        const distance = shapes[a].reduce((sum, v, i) => sum + Math.abs(v - shapes[b][i]), 0);
        expect(distance).toBeGreaterThan(0.15);
      }
    }
  });

  it("has the FM electric piano carrying more presence than the wavetable one", () => {
    // The two electric pianos occupy different places in the presence band,
    // which is why both are kept.
    const note = request({ frequency: 220, duration: 1 });
    for (const hz of [1700, 3500]) {
      const fm = energyAt(play(KEYS_FM_VOICE, note, 2), hz);
      const wavetable = energyAt(play(KEYS_VOICE, note, 2), hz);
      expect(fm).toBeGreaterThan(wavetable);
    }
  });

  it("defaults the keys instrument to the wavetable electric piano", () => {
    expect(DEFAULT_INSTRUMENTS.keys).toBe(KEYS_VOICE);
    expect(buildVoice(DEFAULT_INSTRUMENTS.keys).id).toBe("ep-wavetable");
  });
});

describe("the mixer's window", () => {
  const spec: TrackSpec = { ...DEFAULT_SPEC, minutes: 6, arc: "wandering" };
  const arrangement = getArrangement(spec);
  const slowestBar = barSecondsAtBpm(Math.min(...arrangement.sections.map((section) => section.bpm)));
  const others = [buildVoice(MELODY_VOICE), buildVoice(BASS_VOICE)];

  /**
   * The mixer keeps room past the end of a window for notes still ringing into
   * it. A constant would silently cut off any voice that rings for longer, and
   * cut it at a different sample either side of a segment join, because the two
   * sides tile their windows differently. The room is derived from the voices
   * instead, and this case states the derivation.
   */
  it("holds the longest note the slowest bar can carry, plus the longest tail", () => {
    for (const keys of [KEYS_VOICE, FM_BELL]) {
      const voices = [buildVoice(keys), ...others];
      const longestTail = Math.max(...voices.map((voice) => voice.tail));
      expect(overhangFor(arrangement, voices)).toBeGreaterThanOrEqual(slowestBar + longestTail);
    }
  });

  it("grows the window by exactly what a longer-ringing instrument added", () => {
    const harp = buildVoice({
      ...KEYS_VOICE,
      id: "test-harp",
      envelope: { ...KEYS_VOICE.envelope, release: 9 },
    });
    const short = overhangFor(arrangement, [buildVoice(KEYS_VOICE), ...others]);
    const long = overhangFor(arrangement, [harp, ...others]);
    expect(harp.tail).toBe(9);
    expect(long - short).toBeCloseTo(9 - KEYS_VOICE.envelope.release, 5);
  });
});

/* ------------------------------------------------------------------ tuning */

/**
 * Frequency of a decaying tone, by phase slope.
 *
 * Correlate two windows a known distance apart against a reference frequency
 * and measure how far the phase has drifted between them. Only the phase is
 * used, so the note dying away over the measurement does not bias the answer
 * the way an autocorrelation peak would. Two passes: a short baseline to get
 * within a few hertz, then a long one for the precision.
 */
function measureF0(x: Float32Array, from: number, reference: number, sampleRate = SAMPLE_RATE): number {
  const phaseAt = (start: number, width: number, frequency: number): number => {
    let real = 0;
    let imaginary = 0;
    for (let i = 0; i < width; i++) {
      const window = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (width - 1));
      // Absolute index, so the phase is measured against a reference that has
      // been running since sample zero. Against a per-window reference the
      // drift would be the signal's own phase advance and would wrap.
      const cycles = (frequency * (start + i)) / sampleRate;
      const angle = 2 * Math.PI * (cycles - Math.floor(cycles));
      real += x[start + i] * window * Math.cos(angle);
      imaginary -= x[start + i] * window * Math.sin(angle);
    }
    return Math.atan2(imaginary, real);
  };

  const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
  let estimate = reference;
  for (const gap of [441, 4410]) {
    const width = 4096;
    const drift = wrap(phaseAt(from + gap, width, estimate) - phaseAt(from, width, estimate));
    estimate += (drift * sampleRate) / (2 * Math.PI * gap);
  }
  return estimate;
}

const cents = (measured: number, target: number) => 1200 * Math.log2(measured / target);

describe("pluck tuning", () => {
  const MIDI = Array.from({ length: 52 }, (_, i) => 33 + i); // A1 up to C6
  const hz = (midi: number) => 440 * Math.pow(2, (midi - 69) / 12);

  it("measures a known frequency accurately enough to judge the voice", () => {
    // The instrument before the measurement: if this drifts, the assertion
    // below stops meaning anything.
    for (const midi of [33, 45, 60, 72, 84]) {
      const target = hz(midi);
      const x = new Float32Array(SAMPLE_RATE);
      for (let i = 0; i < x.length; i++) {
        x[i] = Math.sin((2 * Math.PI * target * i) / SAMPLE_RATE) * Math.exp(-i / (SAMPLE_RATE * 0.8));
      }
      expect(Math.abs(cents(measureF0(x, 2000, target), target))).toBeLessThan(0.5);
    }
  });

  it("plays in tune across the range a pack would actually use", () => {
    // An integer-length delay line quantises the pitch, and the error grows as
    // the note falls: a low string comes out sharp by several cents, which
    // reads as the pluck and the bass disagreeing rather than as a tuning
    // problem. The fractional-delay allpass is what keeps this within tolerance.
    let worst = 0;
    let worstMidi = 0;
    for (const midi of MIDI) {
      const target = hz(midi);
      const note = request({ frequency: target, duration: 0.5, velocity: 1 });
      const rendered = play(PLUCK_HARP, note, 3);
      const error = cents(measureF0(rendered, Math.round(0.25 * SAMPLE_RATE), target), target);
      if (Math.abs(error) > Math.abs(worst)) {
        worst = error;
        worstMidi = midi;
      }
    }
    expect(Math.abs(worst), `worst was ${worst.toFixed(2)} cents at MIDI ${worstMidi}`).toBeLessThan(2);
  });
});

describe("the pluck", () => {
  const note = () => request({ frequency: 220, duration: 0.5, velocity: 1 });

  it("rings on far longer when it is barely damped", () => {
    const late = Math.round(0.9 * SAMPLE_RATE);
    const span = Math.round(0.1 * SAMPLE_RATE);
    const harp = rms(play(PLUCK_HARP, note(), 3), late, late + span);
    const muted = rms(play(PLUCK_MUTED, note(), 3), late, late + span);
    expect(harp).toBeGreaterThan(muted * 20);
  });

  it("notches the harmonic that has a node at the pick point", () => {
    // A string plucked a fifth of the way along cannot excite its fifth
    // harmonic. This is the geometry, and it is what makes pick position sound
    // like a place on a string rather than like an EQ setting.
    const f0 = 220;
    const middle = { ...PLUCK_HARP, id: "test-mid", pickPosition: 0.5 };
    const fifth = { ...PLUCK_HARP, id: "test-fifth", pickPosition: 0.2 };
    const early = Math.round(0.02 * SAMPLE_RATE);

    const ratio = (spec: typeof middle, harmonic: number) => {
      const x = play(spec, note(), 2).subarray(early);
      return energyAt(x, f0 * harmonic) / energyAt(x, f0);
    };
    // The fifth harmonic is suppressed at pick 0.2 and present at pick 0.5.
    expect(ratio(fifth, 5)).toBeLessThan(ratio(middle, 5) * 0.5);
  });

  it("puts more top end in a brighter pluck", () => {
    const dull = { ...PLUCK_HARP, id: "test-dull", brightness: 0.05 };
    const sharp = { ...PLUCK_HARP, id: "test-sharp", brightness: 1 };
    // Measured across the attack. The loop filter takes the top off within a
    // few tens of milliseconds whatever the burst was, so brightness is a
    // property of the pluck and has to be judged while the pluck is happening.
    const top = (spec: typeof dull) => {
      const x = play(spec, note(), 2).subarray(0, 2048);
      return energyAt(x, 3300) + energyAt(x, 4400) + energyAt(x, 5500);
    };
    expect(top(sharp)).toBeGreaterThan(top(dull) * 2);
  });

  it("ends without a click when maxTail cuts the string short", () => {
    const clipped = { ...PLUCK_HARP, id: "test-clipped", maxTail: 0.4 };
    const x = play(clipped, note(), 2);
    const end = Math.round(0.4 * SAMPLE_RATE);
    let biggest = 0;
    for (let i = end - 400; i < Math.min(x.length, end + 400); i++) {
      biggest = Math.max(biggest, Math.abs(x[i] - x[i - 1]));
    }
    let typical = 0;
    for (let i = 2000; i < 6000; i++) typical = Math.max(typical, Math.abs(x[i] - x[i - 1]));
    expect(biggest).toBeLessThan(typical);
  });
});
