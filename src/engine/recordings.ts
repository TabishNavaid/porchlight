/**
 * Recorded instruments.
 *
 * Everything else the engine plays is computed. A computed piano has the right
 * notes and none of the wood, felt and room, and that turned out to be the gap
 * between a track that is correct and one that feels like something: a real
 * instrument carries a great deal of information in the first fifty
 * milliseconds of a note that no handful of sine waves does.
 *
 * So some voices are recordings: one note of a real instrument every few
 * semitones, played back faster or slower to reach the notes between. This
 * file is where those recordings live once they are loaded. It knows nothing
 * about where they came from; the browser fetches them, the offline tools read
 * them from disk, and both hand the bytes to `registerRecording`.
 *
 * Two properties are kept deliberately.
 *
 * It is synchronous to read. A voice renders a note in one call with no
 * awaiting, so a recording is either here when the graph is built or it is
 * not, and a voice whose recording is missing plays its computed stand-in
 * instead of failing. Loading is somebody else's job, done before.
 *
 * It is exact. The files are plain 16-bit samples with a small header, not a
 * compressed format, so no decoder sits between the file and the numbers and
 * every machine reads the same ones. The same seed still makes the same track.
 */

/** Samples per second in every recording. Enough for anything a tape filter lets through. */
export const RECORDING_RATE = 22050;

const MAGIC = 0x31524c50; // "PLR1", little-endian

/** One recorded note. */
export interface RecordingZone {
  /** The pitch actually sounding, as a MIDI note number. Fractional: measured, not assumed. */
  midi: number;
  data: Float32Array;
}

export interface Recording {
  id: string;
  /** Lowest note first. */
  zones: RecordingZone[];
}

const registry = new Map<string, Recording>();

/** Pack zones into the file format: a header, each zone's pitch and length, then 16-bit samples. */
export function encodeRecording(zones: readonly RecordingZone[]): Uint8Array {
  const header = 12 + zones.length * 8;
  const frames = zones.reduce((sum, zone) => sum + zone.data.length, 0);
  const bytes = new Uint8Array(header + frames * 2);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, MAGIC, true);
  view.setUint32(4, RECORDING_RATE, true);
  view.setUint32(8, zones.length, true);
  let at = header;
  zones.forEach((zone, i) => {
    view.setFloat32(12 + i * 8, zone.midi, true);
    view.setUint32(16 + i * 8, zone.data.length, true);
    for (let s = 0; s < zone.data.length; s++) {
      const clipped = Math.max(-1, Math.min(1, zone.data[s]));
      view.setInt16(at, Math.round(clipped * 32767), true);
      at += 2;
    }
  });
  return bytes;
}

/** Read a file written by `encodeRecording`. Throws on anything else. */
export function decodeRecording(id: string, buffer: ArrayBuffer): Recording {
  const view = new DataView(buffer);
  if (buffer.byteLength < 12 || view.getUint32(0, true) !== MAGIC) {
    throw new Error(`${id} is not a Porchlight recording`);
  }
  if (view.getUint32(4, true) !== RECORDING_RATE) throw new Error(`${id} has the wrong sample rate`);
  const count = view.getUint32(8, true);
  let at = 12 + count * 8;
  const zones: RecordingZone[] = [];
  for (let i = 0; i < count; i++) {
    const midi = view.getFloat32(12 + i * 8, true);
    const frames = view.getUint32(16 + i * 8, true);
    if (at + frames * 2 > buffer.byteLength) throw new Error(`${id} is cut short`);
    const data = new Float32Array(frames);
    for (let s = 0; s < frames; s++) data[s] = view.getInt16(at + s * 2, true) / 32767;
    at += frames * 2;
    zones.push({ midi, data });
  }
  return { id, zones };
}

/** Make a recording available to every voice that asks for it by id. */
export function registerRecording(id: string, buffer: ArrayBuffer): Recording {
  const recording = decodeRecording(id, buffer);
  registry.set(id, recording);
  return recording;
}

export function getRecording(id: string): Recording | undefined {
  return registry.get(id);
}

export function hasRecording(id: string): boolean {
  return registry.has(id);
}

/** Forget every recording. For tests that need the computed stand-ins. */
export function clearRecordings(): void {
  registry.clear();
}

/**
 * The drum voices a recorded kit can hold, in the order they are numbered in
 * the file. A kit file reuses the instrument format: each zone's "pitch" is
 * the index of its voice in this list, and several zones with the same index
 * are several takes of the same drum, which is what stops a hi-hat sounding
 * like one hit stamped out sixteen times.
 */
export const RECORDED_DRUM_VOICES = ["kick", "snare", "ghost", "hat", "openhat", "rim", "shaker"] as const;
export type RecordedDrumVoice = (typeof RECORDED_DRUM_VOICES)[number];

/**
 * A recorded kit at the graph's sample rate: every take of every drum it has,
 * or undefined if the kit has not been loaded. `rate` plays the whole kit
 * faster, and so higher and shorter, which is what a sped-up break is.
 */
export function drumTakesAt(
  id: string,
  sampleRate: number,
  rate = 1,
): Partial<Record<RecordedDrumVoice, Float32Array[]>> | undefined {
  const recording = registry.get(id);
  if (!recording) return undefined;
  const step = (RECORDING_RATE / sampleRate) * rate;
  const out: Partial<Record<RecordedDrumVoice, Float32Array[]>> = {};
  for (const zone of recording.zones) {
    const voice = RECORDED_DRUM_VOICES[Math.round(zone.midi)];
    if (!voice) continue;
    const source = zone.data;
    const frames = Math.floor((source.length - 2) / step);
    const take = new Float32Array(Math.max(0, frames));
    for (let i = 0; i < frames; i++) {
      const position = i * step;
      const index = position | 0;
      const t = position - index;
      const a = index > 0 ? source[index - 1] : source[index];
      const b = source[index];
      const c = source[index + 1];
      const d = index + 2 < source.length ? source[index + 2] : c;
      // The same four-point curve the instruments are read with.
      take[i] = b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
    }
    (out[voice] ??= []).push(take);
  }
  return out;
}

/** The long loops that sit under the music, when a real one has been loaded. */
export const TEXTURE_RECORDINGS = { vinyl: "vinyl", rain: "rain" } as const;

/**
 * A texture recording at the graph's sample rate, or undefined if it has not
 * been loaded. Resampled by straight-line interpolation, which is plenty for
 * surface noise.
 */
export function textureAt(id: string, sampleRate: number): Float32Array | undefined {
  const source = registry.get(id)?.zones[0]?.data;
  if (!source) return undefined;
  const ratio = RECORDING_RATE / sampleRate;
  const frames = Math.floor(source.length / ratio);
  const out = new Float32Array(frames);
  for (let i = 0; i < frames; i++) {
    const position = i * ratio;
    const index = position | 0;
    const next = index + 1 < source.length ? index + 1 : 0;
    out[i] = source[index] + (source[next] - source[index]) * (position - index);
  }
  return out;
}
