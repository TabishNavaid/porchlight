/**
 * Inspect a finished WAV: level over time, and a discontinuity scan at every
 * segment boundary.
 *
 * The seam check is the point. A segment join with a missing reverb tail or a
 * reset musical state leaves a step in the waveform, which shows up as a
 * sample-to-sample jump far larger than the ones around it. This reports the
 * jump at each boundary as a multiple of the local worst case, so anything
 * approaching 1.0 deserves a listen.
 *
 *   npx tsx scripts/analyse.ts out/twenty-min.wav
 */

import { readFile } from "node:fs/promises";

import { normalizeSpec, type Sidecar } from "@/engine/spec";
import { planChunks } from "@/render/offline";

function readWav(bytes: Buffer): { sampleRate: number; channels: number; data: Int16Array } {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.toString("ascii", 0, 4) !== "RIFF" || bytes.toString("ascii", 8, 12) !== "WAVE") {
    throw new Error("not a RIFF/WAVE file");
  }
  const channels = view.getUint16(22, true);
  const sampleRate = view.getUint32(24, true);
  const bits = view.getUint16(34, true);
  if (bits !== 16) throw new Error(`expected 16-bit, got ${bits}`);
  const dataBytes = view.getUint32(40, true);
  const data = new Int16Array(bytes.buffer, bytes.byteOffset + 44, dataBytes / 2);
  return { sampleRate, channels, data };
}

async function main(): Promise<void> {
  const path = process.argv[2];
  if (!path) throw new Error("usage: analyse.ts <file.wav>");

  const { sampleRate, channels, data } = readWav(await readFile(path));
  const frames = data.length / channels;

  let peak = 0;
  let clipped = 0;
  let sumSquares = 0;
  for (let i = 0; i < data.length; i++) {
    const a = Math.abs(data[i]);
    if (a > peak) peak = a;
    if (a >= 32767) clipped++;
    sumSquares += data[i] * data[i];
  }

  console.log(`${path}`);
  console.log(`  format     ${channels}ch ${sampleRate} Hz 16-bit`);
  console.log(`  duration   ${(frames / sampleRate / 60).toFixed(2)} min (${frames} frames)`);
  console.log(`  peak       ${(20 * Math.log10(peak / 32768)).toFixed(2)} dBFS`);
  console.log(`  rms        ${(20 * Math.log10(Math.sqrt(sumSquares / data.length) / 32768)).toFixed(2)} dBFS`);
  console.log(`  clipped    ${clipped} samples`);

  // Level every two minutes, so a track that dies halfway through is obvious.
  const bucketFrames = Math.round(sampleRate * 120);
  const buckets: string[] = [];
  for (let start = 0; start < frames; start += bucketFrames) {
    let sum = 0;
    let count = 0;
    for (let i = start; i < Math.min(start + bucketFrames, frames); i++) {
      const s = data[i * channels] / 32768;
      sum += s * s;
      count++;
    }
    buckets.push((20 * Math.log10(Math.sqrt(sum / count) || 1e-9)).toFixed(1));
  }
  console.log(`  level/2min ${buckets.join("  ")}`);

  // Seam scan, if a sidecar tells us what the segment boundaries were.
  try {
    const sidecar: Sidecar = JSON.parse(await readFile(path.replace(/\.wav$/, ".json"), "utf8"));
    const plan = planChunks(normalizeSpec(sidecar.spec));
    console.log(`  seams      ${plan.chunks.length - 1} boundaries`);
    for (let i = 1; i < plan.chunks.length; i++) {
      const seam = plan.chunks[i].startSample;
      if (seam <= 1 || seam >= frames - 1) continue;
      const jump = Math.abs(data[seam * channels] - data[(seam - 1) * channels]);
      let local = 0;
      let energy = 0;
      let count = 0;
      for (let j = seam - sampleRate; j < seam + sampleRate; j++) {
        if (j <= 0 || j >= frames) continue;
        if (j !== seam) local = Math.max(local, Math.abs(data[j * channels] - data[(j - 1) * channels]));
        const s = data[j * channels] / 32768;
        energy += s * s;
        count++;
      }
      const ratio = local === 0 ? 0 : jump / local;
      const at = seam / sampleRate;
      console.log(
        `    ${String(i).padStart(2)}  ${Math.floor(at / 60)}m${String(Math.floor(at % 60)).padStart(2, "0")}s  ` +
        `jump ${(20 * Math.log10(jump / 32768 || 1e-9)).toFixed(1).padStart(6)} dBFS  ` +
        `${(ratio * 100).toFixed(0).padStart(4)}% of local max  ` +
        `local rms ${(20 * Math.log10(Math.sqrt(energy / count) || 1e-9)).toFixed(1)} dBFS`,
      );
    }
    console.log(`  loudness   ${sidecar.loudness.integratedLufs} LUFS, ${sidecar.loudness.truePeakDb} dBTP`);
  } catch {
    console.log("  seams      no sidecar found; skipping seam scan");
  }
}

main().then(
  () => process.exit(0),
  (error) => {
    console.error(error);
    process.exit(1);
  },
);
