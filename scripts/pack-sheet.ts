/**
 * Thirty seconds of every pack, same seed, back to back.
 *
 * The question this answers is the only one that matters about a pack layer:
 * are these fourteen styles or one style in fourteen coats. It cannot be
 * judged programmatically — two packs can differ on every parameter and still
 * sound like each other — so it is rendered for listening and measured
 * elsewhere.
 *
 * Order is the registry's: the five structural stress tests first.
 *
 *   npx tsx scripts/pack-sheet.ts [--seconds 30] [--seed 3f2a91c]
 */

import "node-web-audio-api/polyfill.js";

import { mkdir, writeFile } from "node:fs/promises";

import { parseSeed, seedToHex } from "@/engine/rng";
import { getArrangement, timeAtBar } from "@/engine/sections";
import { SAMPLE_RATE } from "@/engine/spec";
import { renderBars } from "@/render/offline";
import { floatToInt16Interleaved, wavHeader } from "@/render/wav";
import { PACKS, packToSpec } from "@/styles";

const GAP_SECONDS = 2;

function arg(name: string, fallback: string): string {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

async function main(): Promise<void> {
  const seconds = Number(arg("seconds", "30"));
  const seed = parseSeed(arg("seed", "3f2a91c"));
  await mkdir("out/packs", { recursive: true });

  const segments: Float32Array[][] = [];
  const order: string[] = [];

  for (const pack of PACKS) {
    const spec = packToSpec(pack, seed, { minutes: 6 });
    const arrangement = getArrangement(spec);
    const barSeconds = timeAtBar(arrangement, 1) - timeAtBar(arrangement, 0);
    // Whole bars, so every segment starts on a downbeat whatever the tempo.
    const bars = Math.max(2, Math.round(seconds / barSeconds));

    const started = Date.now();
    const channels = await renderBars(spec, 0, bars, SAMPLE_RATE, 3, {
      instruments: pack.instruments,
    });
    const wanted = Math.min(channels[0].length, Math.round(seconds * SAMPLE_RATE));
    const clipped = channels.map((channel) => channel.subarray(0, wanted));

    let peak = 0;
    for (let i = 0; i < clipped[0].length; i++) peak = Math.max(peak, Math.abs(clipped[0][i]));

    segments.push(clipped.map((channel) => Float32Array.from(channel)));
    order.push(pack.name);
    console.log(
      `  ${pack.name.padEnd(16)} ${String(spec.bpm).padStart(3)} bpm  ${pack.feel.padEnd(10)} ` +
      `${pack.kitId.padEnd(9)} ${pack.voicing.padEnd(12)} ${pack.fxId.padEnd(6)} ` +
      `${((Date.now() - started) / 1000).toFixed(1)}s  peak ${(20 * Math.log10(peak || 1e-9)).toFixed(1)} dBFS`,
    );
  }

  const gap = Math.round(GAP_SECONDS * SAMPLE_RATE);
  const frames = segments.reduce((total, s) => total + s[0].length, 0) + gap * (segments.length - 1);
  const joined = [new Float32Array(frames), new Float32Array(frames)];
  let at = 0;
  segments.forEach((segment, index) => {
    for (let c = 0; c < 2; c++) joined[c].set(segment[c], at);
    at += segment[0].length + (index === segments.length - 1 ? 0 : gap);
  });

  const pcm = floatToInt16Interleaved(joined);
  const header = wavHeader({ channels: 2, sampleRate: SAMPLE_RATE, dataBytes: pcm.byteLength });
  const path = `out/packs/pack-sheet-${seedToHex(seed)}.wav`;
  await writeFile(path, Buffer.concat([
    Buffer.from(header),
    Buffer.from(pcm.buffer, pcm.byteOffset, pcm.byteLength),
  ]));

  console.log(`\nwrote ${path} — ${(frames / SAMPLE_RATE / 60).toFixed(1)} min`);
  order.forEach((name, i) => {
    const start = i * (seconds + GAP_SECONDS);
    console.log(`  ${String(i + 1).padStart(2)}. ${String(Math.floor(start / 60))}:${String(Math.round(start % 60)).padStart(2, "0")}  ${name}`);
  });
}

main().then(() => process.exit(0), (error) => { console.error(error); process.exit(1); });
