import { readdirSync, readFileSync } from "node:fs";

import { afterEach, describe, expect, it } from "vitest";

import { DRUM_KIT_IDS, getDrumKit } from "@/engine/kits";
import {
  clearRecordings, decodeRecording, drumTakesAt, encodeRecording, getRecording, RECORDED_DRUM_VOICES,
  RECORDING_RATE, registerRecording, textureAt, TEXTURE_RECORDINGS,
} from "@/engine/recordings";
import { mulberry32 } from "@/engine/rng";
import {
  buildVoice, RECORDED_VOICES, recordingsFor, type NoteRequest, type SampledVoice,
} from "@/engine/voices";
import { PACKS } from "@/styles";

/**
 * Recorded instruments.
 *
 * Whether a recorded piano sounds like a piano is for ears. What can be
 * checked is everything around that: that the files are what they claim to
 * be, that a note asked for is the note that comes out, that a station whose
 * recording is missing still plays, and that none of it disturbs the rule
 * that the same request gives the same samples.
 */

const SAMPLE_RATE = 44100;
const DIR = "public/recordings";

function fromDisk(id: string): ArrayBuffer {
  const bytes = readFileSync(`${DIR}/${id}.pcm`);
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

function play(voice: SampledVoice, midi: number, duration = 0.8, velocity = 0.6): Float32Array {
  const built = buildVoice(voice);
  const note: NoteRequest = {
    frequency: 440 * Math.pow(2, (midi - 69) / 12), duration, velocity, sampleRate: SAMPLE_RATE,
  };
  const out = new Float32Array(Math.ceil((duration + built.tail) * SAMPLE_RATE) + 8);
  built.render(out, 0, note, mulberry32(1));
  return out;
}

/**
 * How many cents the sound is from a pitch: the strongest frequency within
 * most of a semitone either side of it, over the first second.
 */
function centsFrom(data: Float32Array, midi: number, overtones = 1): number {
  const start = Math.round(SAMPLE_RATE * 0.04);
  const frames = Math.min(data.length - start, SAMPLE_RATE);
  let best = 0;
  let strongest = 0;
  for (let cents = -80; cents <= 80; cents += 2) {
    let strength = 0;
    // A low string is measured by its overtones as well: they place its pitch
    // several times more exactly than the fundamental does.
    for (let overtone = 1; overtone <= overtones; overtone++) {
      const step = (2 * Math.PI * 440 * Math.pow(2, (midi - 69 + cents / 100) / 12) * overtone) / SAMPLE_RATE;
      let re = 0;
      let im = 0;
      for (let i = 0; i < frames; i++) {
        const windowed = data[start + i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (frames - 1)));
        re += windowed * Math.cos(step * i);
        im += windowed * Math.sin(step * i);
      }
      strength += re * re + im * im;
    }
    if (strength > strongest) { strongest = strength; best = cents; }
  }
  return best;
}

const energy = (data: Float32Array, from = 0, to = data.length) => {
  let sum = 0;
  for (let i = from; i < to; i++) sum += data[i] * data[i];
  return sum;
};

/** A stand-in recording: one second of a sine wave at a known pitch. */
function sine(midi: number, seconds = 1.5): Float32Array {
  const data = new Float32Array(Math.round(seconds * RECORDING_RATE));
  const step = (2 * Math.PI * 440 * Math.pow(2, (midi - 69) / 12)) / RECORDING_RATE;
  for (let i = 0; i < data.length; i++) data[i] = 0.8 * Math.sin(step * i);
  return data;
}

afterEach(() => clearRecordings());

describe("recordings", () => {
  it("survives being written and read back", () => {
    const zones = [{ midi: 59.87, data: sine(60, 0.1) }, { midi: 67.02, data: sine(67, 0.2) }];
    const bytes = encodeRecording(zones);
    const read = decodeRecording("test", bytes.buffer as ArrayBuffer);
    expect(read.zones.map((zone) => zone.data.length)).toEqual(zones.map((zone) => zone.data.length));
    expect(read.zones[0].midi).toBeCloseTo(59.87, 4);
    // Sixteen bits: within one step of what went in.
    for (let i = 0; i < zones[1].data.length; i++) {
      expect(Math.abs(read.zones[1].data[i] - zones[1].data[i])).toBeLessThan(1 / 32000);
    }
  });

  it("refuses a file that is not one of its own", () => {
    expect(() => decodeRecording("junk", new Uint8Array(64).buffer as ArrayBuffer)).toThrow();
  });

  /**
   * The note asked for is the note that comes out, including between the
   * recorded ones and including when the recording itself was flat. The
   * recording here is a sine labelled thirty cents below where it really is,
   * which is what a hand-tuned kalimba tine looks like to the engine.
   */
  it("plays the pitch it is asked for, from a recording that is out of tune", () => {
    const voice = RECORDED_VOICES[0];
    const flat = 60 - 0.3;
    registerRecording(voice.recording, encodeRecording([{ midi: flat, data: sine(flat) }]).buffer as ArrayBuffer);
    for (const midi of [57, 60, 63]) {
      expect(Math.abs(centsFrom(play(voice, midi), midi)), `asked for ${midi}`).toBeLessThanOrEqual(4);
    }
  });

  it("plays its computed stand-in when the recording is missing", () => {
    for (const voice of RECORDED_VOICES) {
      expect(getRecording(voice.recording)).toBeUndefined();
      const out = play(voice, 60);
      const standIn = buildVoice(voice.standIn);
      const expected = new Float32Array(out.length);
      standIn.render(expected, 0, { frequency: 440 * Math.pow(2, (60 - 69) / 12), duration: 0.8, velocity: 0.6, sampleRate: SAMPLE_RATE }, mulberry32(1));
      expect(energy(out), voice.id).toBeGreaterThan(0);
      expect(Array.from(out.subarray(0, 2000))).toEqual(Array.from(expected.subarray(0, 2000)));
    }
  });

  it("stops a damped instrument when the note is let go, and lets an undamped one ring", () => {
    const damped = RECORDED_VOICES.find((voice) => !voice.ringsOn)!;
    const ringing = RECORDED_VOICES.find((voice) => voice.ringsOn)!;
    for (const voice of [damped, ringing]) {
      registerRecording(voice.recording, encodeRecording([{ midi: 60, data: sine(60, 3) }]).buffer as ArrayBuffer);
    }
    const after = (voice: SampledVoice) => {
      const out = play(voice, 60, 0.3);
      const from = Math.round((0.3 + voice.release) * SAMPLE_RATE);
      return energy(out, from, from + 4000) / energy(out, 2000, 6000);
    };
    expect(after(damped)).toBeLessThan(0.001);
    expect(after(ringing)).toBeGreaterThan(0.5);
  });

  it("gives the same samples for the same note every time", () => {
    const voice = RECORDED_VOICES[0];
    registerRecording(voice.recording, fromDisk(voice.recording));
    expect(Array.from(play(voice, 62).subarray(0, 8000))).toEqual(Array.from(play(voice, 62).subarray(0, 8000)));
  });
});

describe("the recordings that ship", () => {
  it("has a file for every recorded voice and every texture, and nothing else", () => {
    const files = readdirSync(DIR).filter((file) => file.endsWith(".pcm")).map((file) => file.slice(0, -4)).sort();
    const kits = DRUM_KIT_IDS.map((id) => getDrumKit(id).recording?.id).filter((id): id is string => Boolean(id));
    const wanted = [...new Set([
      ...RECORDED_VOICES.map((voice) => voice.recording), ...Object.values(TEXTURE_RECORDINGS), ...kits,
    ])].sort();
    expect(files).toEqual(wanted);
  });

  it("covers the notes each instrument is given, lowest first", () => {
    for (const voice of RECORDED_VOICES) {
      const { zones } = decodeRecording(voice.recording, fromDisk(voice.recording));
      expect(zones.length, voice.id).toBeGreaterThanOrEqual(6);
      for (let i = 1; i < zones.length; i++) {
        expect(zones[i].midi, voice.id).toBeGreaterThan(zones[i - 1].midi);
        // No note is ever moved further than a fourth from where it was recorded.
        expect(zones[i].midi - zones[i - 1].midi, `${voice.id} gap`).toBeLessThanOrEqual(10);
      }
      for (const zone of zones) expect(energy(zone.data), voice.id).toBeGreaterThan(0);
    }
  });

  /**
   * In tune, for real. Every recorded instrument is asked for notes across
   * its range, on and between the recorded ones, and the pitch that comes out
   * is measured. This is the check on the whole chain: the name read from the
   * file, the octave the library meant, the tuning measured, and the playback
   * arithmetic. A slip in any of them is a station a semitone or an octave
   * out, which no amount of in-key writing would rescue.
   */
  it("plays every recorded instrument in tune across its range", () => {
    for (const voice of RECORDED_VOICES) {
      const recording = registerRecording(voice.recording, fromDisk(voice.recording));
      const low = Math.ceil(recording.zones[0].midi);
      const high = Math.floor(recording.zones[recording.zones.length - 1].midi);
      for (let midi = low; midi <= high; midi += 5) {
        const off = Math.abs(centsFrom(play(voice, midi, 1.2), midi, voice.recording.includes("bass") ? 4 : 1));
        expect(off, `${voice.id} at ${midi} is ${off} cents out`).toBeLessThanOrEqual(15);
      }
    }
  });

  /**
   * A recorded kit has several takes of each drum it holds, each one a short
   * hit that starts at once: a take with silence in front of it is a drum that
   * plays late, on every beat, for the whole track.
   */
  it("has real takes of every drum a recorded kit claims", () => {
    const kits = [...new Set(DRUM_KIT_IDS.map((id) => getDrumKit(id).recording?.id).filter((id): id is string => Boolean(id)))];
    expect(kits.length).toBeGreaterThanOrEqual(2);
    for (const id of kits) {
      registerRecording(id, fromDisk(id));
      const takes = drumTakesAt(id, SAMPLE_RATE)!;
      for (const voice of ["kick", "snare", "ghost", "hat", "openhat", "rim"] as const) {
        expect(takes[voice]?.length, `${id} ${voice}`).toBeGreaterThanOrEqual(2);
        for (const take of takes[voice]!) {
          expect(take.length / SAMPLE_RATE, `${id} ${voice} length`).toBeLessThan(1);
          // Most of a drum is in its first tenth of a second, and it starts within ten milliseconds.
          const early = energy(take, 0, Math.round(SAMPLE_RATE * 0.01));
          expect(early / energy(take), `${id} ${voice} starts late`).toBeGreaterThan(0.002);
        }
      }
      // A kick is the lowest thing in the kit and a hat the highest.
      const brightness = (data: Float32Array) => {
        let crossings = 0;
        for (let i = 1; i < data.length; i++) if ((data[i] >= 0) !== (data[i - 1] >= 0)) crossings++;
        return crossings / data.length;
      };
      expect(brightness(takes.kick![0]), `${id} kick against hat`).toBeLessThan(brightness(takes.hat![0]) / 4);
      expect(brightness(takes.snare![0]), `${id} snare against hat`).toBeLessThan(brightness(takes.hat![0]));
    }
  });

  it("plays a recorded kit faster when asked, and reports nothing for one that is not loaded", () => {
    const id = getDrumKit("breaks").recording!.id;
    registerRecording(id, fromDisk(id));
    const plain = drumTakesAt(id, SAMPLE_RATE)!;
    const fast = drumTakesAt(id, SAMPLE_RATE, 1.12)!;
    expect(fast.snare![0].length).toBeLessThan(plain.snare![0].length);
    expect(fast.snare![0].length / plain.snare![0].length).toBeCloseTo(1 / 1.12, 2);
    expect(drumTakesAt("not-loaded", SAMPLE_RATE)).toBeUndefined();
    expect(RECORDED_DRUM_VOICES).toContain("kick");
  });

  it("loops its textures at whatever rate the graph runs", () => {
    for (const id of Object.values(TEXTURE_RECORDINGS)) {
      registerRecording(id, fromDisk(id));
      const at44 = textureAt(id, 44100)!;
      const at48 = textureAt(id, 48000)!;
      expect(at44.length / 44100).toBeGreaterThan(15);
      expect(at48.length / 48000).toBeCloseTo(at44.length / 44100, 2);
      // The seam: the last sample leads into the first with no jump.
      expect(Math.abs(at44[at44.length - 1] - at44[0])).toBeLessThan(0.25);
    }
    expect(textureAt("not-loaded", 44100)).toBeUndefined();
  });

  it("names, for every station, only recordings that exist", () => {
    const shipped = new Set(RECORDED_VOICES.map((voice) => voice.recording));
    let stationsWithRecordings = 0;
    for (const pack of PACKS) {
      const ids = recordingsFor(pack.instruments);
      if (ids.length > 0) stationsWithRecordings++;
      for (const id of ids) expect(shipped.has(id), `${pack.id} wants ${id}`).toBe(true);
    }
    expect(stationsWithRecordings).toBeGreaterThanOrEqual(8);
    expect(recordingsFor(undefined)).toEqual([]);
  });
});
