/**
 * Render a bar range to a WAV from the command line.
 *
 * Prints the bar range, the render time as a multiple of realtime, and the peak
 * and RMS of the result in dBFS. Node has no Web Audio, so the polyfill is
 * imported first; Tone.js then renders into an OfflineAudioContext exactly as it
 * does in a tab, which makes this the same offline path the browser runs.
 *
 *   npx tsx scripts/render-bars.ts --bars 8 --out out/eight-bars.wav
 */

import "node-web-audio-api/polyfill.js";

import { mkdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

import { normalizeSpec, SAMPLE_RATE, specFromParams, type TrackSpec } from "@/engine/spec";
import { renderBars } from "@/render/offline";

import { loadRecordingsFromDisk } from "./lib/load-recordings";
import { floatToInt16Interleaved, wavHeader } from "@/render/wav";

function arg(name: string, fallback?: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

async function main(): Promise<void> {
  // The recorded instruments, or this renders the computed stand-ins instead.
  loadRecordingsFromDisk();
  const query = arg("query");
  const spec: TrackSpec = query
    ? specFromParams(new URLSearchParams(query))
    : normalizeSpec({
        seed: Number(arg("seed", "0x3f2a91c")),
        moodId: arg("mood") as TrackSpec["moodId"] | undefined,
        key: arg("key") as TrackSpec["key"] | undefined,
        bpm: Number(arg("bpm", "68")),
        swing: Number(arg("swing", "58")),
      });

  const fromBar = Number(arg("from", "0"));
  const bars = Number(arg("bars", "8"));
  const out = arg("out", "out/eight-bars.wav")!;

  const started = Date.now();
  const channels = await renderBars(spec, fromBar, fromBar + bars, SAMPLE_RATE);
  const elapsed = (Date.now() - started) / 1000;

  const pcm = floatToInt16Interleaved(channels);
  const header = wavHeader({ channels: 2, sampleRate: SAMPLE_RATE, dataBytes: pcm.byteLength });

  await mkdir(dirname(out), { recursive: true });
  await writeFile(out, Buffer.concat([Buffer.from(header), Buffer.from(pcm.buffer, 0, pcm.byteLength)]));

  const seconds = channels[0].length / SAMPLE_RATE;
  let peak = 0;
  let sumSquares = 0;
  for (const channel of channels) {
    for (let i = 0; i < channel.length; i++) {
      const a = Math.abs(channel[i]);
      if (a > peak) peak = a;
      sumSquares += channel[i] * channel[i];
    }
  }
  const rms = Math.sqrt(sumSquares / (channels[0].length * 2));

  console.log(`wrote ${out}`);
  console.log(`  bars      ${fromBar}..${fromBar + bars}  (${seconds.toFixed(2)}s of audio)`);
  console.log(`  render    ${elapsed.toFixed(2)}s  →  ${(seconds / elapsed).toFixed(1)}x realtime`);
  console.log(`  peak      ${(20 * Math.log10(peak || 1e-9)).toFixed(2)} dBFS`);
  console.log(`  rms       ${(20 * Math.log10(rms || 1e-9)).toFixed(2)} dBFS`);
}

main().then(
  () => process.exit(0),
  (error) => {
    console.error(error);
    process.exit(1);
  },
);
