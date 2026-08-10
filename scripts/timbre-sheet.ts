/**
 * The evaluation instrument.
 *
 * The same eight bars, the same seed, the same chords, rendered through each
 * voice configuration in turn and concatenated with two seconds of silence
 * between them. Nothing varies except the instrument, so anything you hear is
 * the instrument.
 *
 * It cannot be judged programmatically. The question it answers is "are these
 * two different instruments or the same instrument twice", and if two
 * configurations are indistinguishable back to back then the parameterisation
 * is wrong — the fix is a different voice or a different voicing strategy, not
 * a different chord bank.
 *
 *   npx tsx scripts/timbre-sheet.ts
 */

import "node-web-audio-api/polyfill.js";

import { mkdir, writeFile } from "node:fs/promises";

import { DEFAULT_MIX, DEFAULT_SPEC, SAMPLE_RATE, normalizeSpec, type TrackSpec } from "@/engine/spec";
import { PLUCK_HARP, PLUCK_MUTED, type VoiceSpec } from "@/engine/voices";
import { renderBars } from "@/render/offline";
import { floatToInt16Interleaved, wavHeader } from "@/render/wav";

const OUT = "out/timbre";
const BARS = 8;
const GAP_SECONDS = 2;

interface Entry {
  label: string;
  keys: VoiceSpec;
}

/**
 * What is on the sheet.
 *
 * Two entries is enough to answer the only question that matters early: does
 * moving these parameters move the instrument. Finding out that it does not
 * costs two renders here and a rewrite later.
 */
const SHEET: Entry[] = [
  { label: "pluck, harp — damping 0.99, brightness 0.8, pick 0.5", keys: PLUCK_HARP },
  { label: "pluck, muted — damping 0.90, brightness 0.55, pick 0.1", keys: PLUCK_MUTED },
];

/** Keys alone. A pluck buried under drums and bass tells you nothing. */
function specFor(): TrackSpec {
  return normalizeSpec({
    ...DEFAULT_SPEC,
    minutes: 6,
    arc: "flat",
    mix: { ...DEFAULT_MIX, bass: 0, melody: 0, drums: 0, crackle: 0, tapeDust: 0, rain: 0 },
  });
}

async function main(): Promise<void> {
  await mkdir(OUT, { recursive: true });
  const spec = specFor();
  const gap = Math.round(GAP_SECONDS * SAMPLE_RATE);
  const segments: Float32Array[][] = [];

  for (const entry of SHEET) {
    const started = Date.now();
    const channels = await renderBars(spec, 0, BARS, SAMPLE_RATE, 4, { instruments: { keys: entry.keys } });
    segments.push(channels.map((channel) => Float32Array.from(channel)));
    let peak = 0;
    for (let i = 0; i < channels[0].length; i++) peak = Math.max(peak, Math.abs(channels[0][i]));
    console.log(
      `  ${entry.keys.id.padEnd(14)} ${((Date.now() - started) / 1000).toFixed(1)}s  ` +
      `peak ${(20 * Math.log10(peak || 1e-9)).toFixed(1)} dBFS   ${entry.label}`,
    );
  }

  const frames = segments.reduce((total, s) => total + s[0].length, 0) + gap * (segments.length - 1);
  const sheet = [new Float32Array(frames), new Float32Array(frames)];
  let at = 0;
  segments.forEach((segment, index) => {
    for (let c = 0; c < 2; c++) sheet[c].set(segment[c], at);
    at += segment[0].length + (index === segments.length - 1 ? 0 : gap);
  });

  const pcm = floatToInt16Interleaved(sheet);
  const header = wavHeader({ channels: 2, sampleRate: SAMPLE_RATE, dataBytes: pcm.byteLength });
  const path = `${OUT}/timbre-sheet.wav`;
  await writeFile(path, Buffer.concat([
    Buffer.from(header),
    Buffer.from(pcm.buffer, pcm.byteOffset, pcm.byteLength),
  ]));

  console.log(`\nwrote ${path} — ${(frames / SAMPLE_RATE).toFixed(1)}s`);
  console.log("running order:");
  SHEET.forEach((entry, index) => console.log(`  ${index + 1}. ${entry.label}`));
}

main().then(
  () => process.exit(0),
  (error) => {
    console.error(error);
    process.exit(1);
  },
);
