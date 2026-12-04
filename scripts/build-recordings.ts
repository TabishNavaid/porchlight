/**
 * Turn downloaded instrument recordings into the files the engine plays.
 *
 * Every other sound in Porchlight is arithmetic. These are not: they are
 * recordings of real instruments, one note at a time, from sample libraries
 * whose makers released them into the public domain (CC0). See
 * `public/recordings/SOURCES.md` for which library each one is from.
 *
 * The libraries are hundreds of megabytes of 24-bit stereo, several dynamics
 * and round-robins per note. A lofi track needs far less: one take of every
 * third or fourth note, mono, a few seconds long, at a sample rate that covers
 * what survives the tape filter anyway. So for each instrument this:
 *
 *   1. decodes the chosen notes with ffmpeg,
 *   2. trims the silence before the attack,
 *   3. works out the pitch actually sounding: the note from the file's name,
 *      corrected for which octave that library calls middle C, and then how
 *      sharp or flat it was played, measured (a kalimba's tines are tuned by
 *      hand),
 *   4. cuts each note to a few seconds with a fade, evens out the level,
 *   5. writes the lot as one small binary per instrument.
 *
 * The output format is deliberately dumb: a header, then 16-bit PCM. No codec,
 * so the browser, the offline renderer and the tests all read exactly the same
 * numbers without an audio context to decode them, which is what keeps "the
 * same seed is the same file" true now that some of the file is a recording.
 *
 *   npx tsx scripts/build-recordings.ts --raw <folder of downloads>
 */

import { execFileSync } from "node:child_process";
import { mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import {
  encodeRecording, RECORDED_DRUM_VOICES, RECORDING_RATE, type RecordedDrumVoice, type RecordingZone,
} from "@/engine/recordings";

const ANALYSIS_RATE = 44100;

interface Source {
  /** The id a voice asks for, and the file name written. */
  id: string;
  /** Folder under --raw. */
  dir: string;
  /** Only files matching this are used. */
  match?: RegExp;
  /** Longest a note is kept, in seconds. */
  seconds: number;
  /** Pulls the note name out of a file name: "C#3", "gb2". */
  note: RegExp;
  /**
   * Semitones from the name to the pitch that sounds. Libraries disagree about
   * which octave middle C is in, and bass parts are named an octave above
   * where they sound, the way they are written on a stave.
   */
  shift: number;
  /**
   * How many overtones to listen to when measuring the tuning. A low string's
   * overtones say where its pitch is far more exactly than its fundamental
   * does, so a bass uses four. Anything struck (a bar, a tine) uses one,
   * because its overtones are not multiples of its pitch at all.
   */
  overtones?: number;
}

const VCSL_NOTE = /_([A-G]#?-?\d)_/;
const KARORYFER_NOTE = /(?:^|_)([a-g]b?\d)_/;

const INSTRUMENTS: Source[] = [
  { id: "upright-piano", dir: "upright-piano", match: /_(C[1-5]|G[1-4])_/, seconds: 4, note: VCSL_NOTE, shift: 12 },
  { id: "electric-piano", dir: "electric-piano", match: /_(C2|G#2|E3|C4|G#4|E5|C6)_/, seconds: 3.6, note: VCSL_NOTE, shift: 0 },
  // Without its top tine: the two ways of measuring it disagree by half a
  // semitone, and a note that might be a quarter-tone out is not worth having.
  { id: "kalimba", dir: "kalimba", match: /^(?!.*_B4_k15_)/, seconds: 2, note: VCSL_NOTE, shift: 12 },
  { id: "marimba", dir: "marimba", seconds: 1.8, note: VCSL_NOTE, shift: 12 },
  { id: "vibraphone", dir: "vibraphone", seconds: 3.5, note: VCSL_NOTE, shift: 12 },
  { id: "harp", dir: "harp", match: /_(C1|G#1|E2|C3|G#3|E4|C5)_/, seconds: 3.5, note: VCSL_NOTE, shift: 12 },
  { id: "upright-bass", dir: "upright-bass", seconds: 1.9, note: KARORYFER_NOTE, shift: -12, overtones: 4 },
  { id: "electric-bass", dir: "electric-bass", seconds: 2.6, note: KARORYFER_NOTE, shift: -12, overtones: 4 },
  { id: "nylon-guitar", dir: "nylon-guitar", seconds: 2.6, note: KARORYFER_NOTE, shift: 0, overtones: 2 },
];

const LETTERS: Record<string, number> = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 };

/** "C#3" or "gb2" as a MIDI note number, with middle C as C4. */
function namedMidi(name: string): number {
  const match = /^([a-g])([#b]?)(-?\d)$/i.exec(name);
  if (!match) throw new Error(`not a note name: ${name}`);
  const accidental = match[2] === "#" ? 1 : match[2] === "b" ? -1 : 0;
  return 12 * (Number(match[3]) + 1) + LETTERS[match[1].toLowerCase()] + accidental;
}

/** Long sounds that loop under the music. Start offset and length, in seconds. */
const TEXTURES = [
  { id: "vinyl", file: "texture/vinyl-crackle.mp3", from: 2, seconds: 20, level: 0.11 },
  { id: "rain", file: "texture/rain.mp3", from: 5, seconds: 28, level: 0.13 },
];

/**
 * Drum kits: a folder per kit, a folder per drum inside it, and every file in
 * that folder a take. The longest each drum is kept, in seconds.
 */
const KITS = ["kit-sticks", "kit-brushes"];
const DRUM_SECONDS: Record<RecordedDrumVoice, number> = {
  kick: 0.7, snare: 0.7, ghost: 0.45, hat: 0.3, openhat: 0.9, rim: 0.35, shaker: 0.35,
};

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

/** Decode any audio file to mono float samples at a given rate. */
function decode(file: string, rate: number): Float32Array {
  const raw = execFileSync(
    "ffmpeg",
    ["-v", "error", "-i", file, "-ac", "1", "-ar", String(rate), "-f", "f32le", "-"],
    { maxBuffer: 1 << 30 },
  );
  return new Float32Array(raw.buffer, raw.byteOffset, Math.floor(raw.byteLength / 4)).slice();
}

function peakOf(data: Float32Array): number {
  let peak = 0;
  for (let i = 0; i < data.length; i++) peak = Math.max(peak, Math.abs(data[i]));
  return peak;
}

/** The first sample that is clearly the note, a few milliseconds early. */
function attackIndex(data: Float32Array, rate: number): number {
  const threshold = peakOf(data) * 0.03;
  let i = 0;
  while (i < data.length && Math.abs(data[i]) < threshold) i++;
  return Math.max(0, i - Math.round(rate * 0.003));
}

/**
 * How far the note sounding is from the note the file is named for, in
 * semitones.
 *
 * The name says which note; this says how sharp or flat it was played, which
 * matters for anything tuned by hand (a kalimba's tines are a quarter-tone out
 * as often as not). It measures how much of the sound is at each frequency
 * within a semitone of the named note, a cent at a time, and takes the
 * strongest. Looking only near the name is what keeps it off the octave above
 * and the octave below, which is where a search of the whole range lands on a
 * piano's low strings and on a double bass.
 */
function detune(data: Float32Array, rate: number, expected: number, overtones = 1): number {
  const start = Math.min(data.length - 1, Math.round(rate * 0.04));
  // The first second: where a short note's pitch is heard, before a plucked
  // string has finished settling flat.
  const frames = Math.min(data.length - start, Math.round(rate * 1));
  if (frames < rate * 0.2) return 0;
  // A window that fades in and out, so the edges of the excerpt are not heard as a click.
  const windowed = new Float64Array(frames);
  for (let i = 0; i < frames; i++) {
    windowed[i] = data[start + i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (frames - 1)));
  }

  const strengthAt = (cents: number) => {
    const frequency = 440 * Math.pow(2, (expected - 69 + cents / 100) / 12);
    let strength = 0;
    for (let overtone = 1; overtone <= overtones; overtone++) {
      const step = (2 * Math.PI * frequency * overtone) / rate;
      let re = 0;
      let im = 0;
      for (let i = 0; i < frames; i++) {
        re += windowed[i] * Math.cos(step * i);
        im += windowed[i] * Math.sin(step * i);
      }
      strength += re * re + im * im;
    }
    return strength;
  };

  const REACH = 90;
  let best = 0;
  let strongest = 0;
  let total = 0;
  for (let cents = -REACH; cents <= REACH; cents += 2) {
    const strength = strengthAt(cents);
    total += strength;
    if (strength > strongest) { strongest = strength; best = cents; }
  }
  // No peak near the name, or one at the very edge of the search (the side of
  // something else's peak): a noisy or very quiet take. Trust the name.
  if (strongest < (total / (REACH + 1)) * 2.5 || Math.abs(best) >= REACH - 2) return 0;
  return best / 100;
}

/** Cut to length with a fade over the last quarter, and bring the peak to a common level. */
function shape(data: Float32Array, rate: number, seconds: number): Float32Array {
  const frames = Math.min(data.length, Math.round(seconds * rate));
  const out = data.slice(0, frames);
  const fade = Math.max(Math.round(rate * 0.12), Math.round(frames * 0.25));
  for (let i = 0; i < fade && i < frames; i++) {
    const through = i / fade;
    // Falls away like a decay rather than like a fader being pulled.
    out[frames - 1 - i] *= through * through;
  }
  const peak = peakOf(out);
  if (peak > 0) for (let i = 0; i < frames; i++) out[i] *= 0.85 / peak;
  return out;
}

/** Make a stretch of sound loop without a seam: its tail is folded over its head. */
function looped(data: Float32Array, rate: number, level: number): Float32Array {
  const overlap = Math.round(rate * 1.5);
  const frames = data.length - overlap;
  const out = data.slice(0, frames);
  for (let i = 0; i < overlap; i++) {
    const t = i / overlap;
    // Equal power, because the two ends are unrelated noise.
    out[i] = out[i] * Math.sin((t * Math.PI) / 2) + data[frames + i] * Math.cos((t * Math.PI) / 2);
  }
  // Brought to the loudness of the computed texture it replaces, so the same
  // fader does the same job. A record's pops are far above its hiss, and at
  // that loudness they would clip, so they are rounded off instead: a pop
  // that has been through a limiter is what one sounds like on a record.
  let sum = 0;
  for (let i = 0; i < frames; i++) sum += out[i] * out[i];
  const gain = level / Math.sqrt(sum / frames || 1);
  for (let i = 0; i < frames; i++) out[i] = 0.9 * Math.tanh((out[i] * gain) / 0.9);
  return out;
}

const NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
function noteName(midi: number): string {
  const nearest = Math.round(midi);
  const cents = Math.round((midi - nearest) * 100);
  return `${NAMES[((nearest % 12) + 12) % 12]}${Math.floor(nearest / 12) - 1}${cents ? ` ${cents > 0 ? "+" : ""}${cents}c` : ""}`;
}

function main(): void {
  const raw = arg("raw");
  if (!raw) throw new Error("usage: build-recordings.ts --raw <folder of downloads>");
  const outDir = "public/recordings";
  mkdirSync(outDir, { recursive: true });
  let total = 0;

  for (const source of INSTRUMENTS) {
    const dir = join(raw, source.dir);
    const files = readdirSync(dir).filter((file) => /\.(wav|flac)$/i.test(file) && (!source.match || source.match.test(file)));
    const zones: RecordingZone[] = [];

    for (const file of files) {
      const name = source.note.exec(file)?.[1];
      if (!name) {
        console.log(`  ! ${source.id}: no note name in ${file}, left out`);
        continue;
      }
      const expected = namedMidi(name) + source.shift;
      const analysis = decode(join(dir, file), ANALYSIS_RATE);
      const midi = expected + detune(analysis.subarray(attackIndex(analysis, ANALYSIS_RATE)), ANALYSIS_RATE, expected, source.overtones);
      const stored = decode(join(dir, file), RECORDING_RATE);
      const from = attackIndex(stored, RECORDING_RATE);
      zones.push({ midi, data: shape(stored.subarray(from), RECORDING_RATE, source.seconds) });
    }

    zones.sort((a, b) => a.midi - b.midi);
    // Two takes of the same note: keep the first.
    const unique = zones.filter((zone, i) => i === 0 || zone.midi - zones[i - 1].midi > 0.5);
    const bytes = encodeRecording(unique);
    writeFileSync(join(outDir, `${source.id}.pcm`), bytes);
    total += bytes.byteLength;
    console.log(`${source.id.padEnd(16)} ${String(unique.length).padStart(2)} notes  ${(bytes.byteLength / 1e6).toFixed(2)} MB  ${unique.map((zone) => noteName(zone.midi)).join("  ")}`);
  }

  for (const kit of KITS) {
    const zones: RecordingZone[] = [];
    const found: string[] = [];
    RECORDED_DRUM_VOICES.forEach((voice, index) => {
      let files: string[] = [];
      try {
        files = readdirSync(join(raw, kit, voice)).filter((file) => /\.(wav|flac)$/i.test(file)).sort();
      } catch {
        return; // This kit has no such drum; the computed one plays.
      }
      for (const file of files) {
        const stored = decode(join(raw, kit, voice, file), RECORDING_RATE);
        const from = attackIndex(stored, RECORDING_RATE);
        // The voice's place in the list stands where an instrument's pitch would.
        zones.push({ midi: index, data: shape(stored.subarray(from), RECORDING_RATE, DRUM_SECONDS[voice]) });
      }
      if (files.length) found.push(`${voice} x${files.length}`);
    });
    const bytes = encodeRecording(zones);
    writeFileSync(join(outDir, `${kit}.pcm`), bytes);
    total += bytes.byteLength;
    console.log(`${kit.padEnd(16)} ${(bytes.byteLength / 1e6).toFixed(2)} MB  ${found.join("  ")}`);
  }

  for (const texture of TEXTURES) {
    const all = decode(join(raw, texture.file), RECORDING_RATE);
    const from = Math.round(texture.from * RECORDING_RATE);
    const data = looped(
      all.subarray(from, from + Math.round((texture.seconds + 1.5) * RECORDING_RATE)), RECORDING_RATE, texture.level,
    );
    const bytes = encodeRecording([{ midi: 0, data }]);
    writeFileSync(join(outDir, `${texture.id}.pcm`), bytes);
    total += bytes.byteLength;
    console.log(`${texture.id.padEnd(16)} loop  ${(bytes.byteLength / 1e6).toFixed(2)} MB  ${(data.length / RECORDING_RATE).toFixed(1)} s`);
  }

  console.log(`\ntotal ${(total / 1e6).toFixed(1)} MB in ${outDir}`);
}

main();
