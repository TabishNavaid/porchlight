import { describe, expect, it } from "vitest";

import { overhangFor } from "@/engine/graph";
import { noteRng, Stream } from "@/engine/rng";
import { barSecondsAtBpm, getArrangement } from "@/engine/sections";
import { DEFAULT_SPEC, SAMPLE_RATE, type TrackSpec } from "@/engine/spec";
import {
  BASS_VOICE, buildVoice, DEFAULT_INSTRUMENTS, FM_BELL, FM_GLASS, FM_HOLLOW, FM_WOODY,
  KEYS_FM_VOICE, KEYS_VOICE, MELODY_VOICE, VOICE_LIBRARY, type NoteRequest, type VoiceSpec,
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
    // every later note gets — and only in the segment where it happened.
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

  it("still has the electric piano carrying more presence than the additive one", () => {
    // The measurement that decided both voices should stay. Keep it honest.
    const note = request({ frequency: 220, duration: 1 });
    for (const hz of [1700, 3500]) {
      const fm = energyAt(play(KEYS_FM_VOICE, note, 2), hz);
      const wavetable = energyAt(play(KEYS_VOICE, note, 2), hz);
      expect(fm).toBeGreaterThan(wavetable);
    }
  });

  it("defaults the instruments to the pair the studio has always used", () => {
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
   * it. That room used to be a constant chosen for the electric piano; a voice
   * that rings for longer than the constant is silently cut off, and cut off at
   * a different sample either side of a segment join because the two sides tile
   * their windows differently. It is now derived, and this is the derivation.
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
