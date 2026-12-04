/**
 * Thirty seconds of every pack, same seed, back to back in one WAV.
 *
 * Writes `out/packs/pack-sheet-<seed>.wav` and prints a running order giving
 * each pack's tempo, feel, kit, voicing, fx and rendered level, followed by the
 * level spread across the set. Whether fourteen packs are fourteen styles cannot
 * be judged programmatically, because two packs can differ on every parameter
 * and still sound like each other, so this file exists to be listened to.
 * `pack-distance.ts` measures the same thirty seconds.
 *
 * Order is the registry's, which puts the five structural stress tests first.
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
import { PACKS, stationSpec } from "@/styles";

import { loadRecordingsFromDisk } from "./lib/load-recordings";

const GAP_SECONDS = 2;

function arg(name: string, fallback: string): string {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

async function main(): Promise<void> {
  // The recorded instruments, so the level measured is the level heard.
  loadRecordingsFromDisk();
  const seconds = Number(arg("seconds", "30"));
  const seed = parseSeed(arg("seed", "3f2a91c"));
  await mkdir("out/packs", { recursive: true });

  const segments: Float32Array[][] = [];
  const order: string[] = [];
  const levels: { name: string; rms: number; peak: number }[] = [];

  for (const pack of PACKS) {
    // The track the radio would play for this seed, so the level measured is
    // the level heard: the station's own key, tempo and chord bank.
    const spec = stationSpec(pack, seed, { minutes: 6 });
    const arrangement = getArrangement(spec);
    const barSeconds = timeAtBar(arrangement, 1) - timeAtBar(arrangement, 0);
    // Whole bars, so every segment starts on a downbeat whatever the tempo.
    const bars = Math.max(2, Math.round(seconds / barSeconds));
    // From the first part with the whole band in. A short track opens with an
    // intro of chords alone, and thirty seconds of that measures the intro.
    const full = arrangement.sections.find((section) => !section.rest && !section.noBass);
    const fromBar = full?.startBar ?? 0;

    const started = Date.now();
    const channels = await renderBars(spec, fromBar, bars, SAMPLE_RATE, 3, {
      instruments: pack.instruments,
    });
    const wanted = Math.min(channels[0].length, Math.round(seconds * SAMPLE_RATE));
    const clipped = channels.map((channel) => channel.subarray(0, wanted));

    // Level per pack, printed here rather than left to a separate measurement:
    // `trimDb` exists to keep this column flat, and a trim that has gone stale
    // is only visible if the number is next to the render that produced it.
    let peak = 0;
    let sumSquares = 0;
    for (const channel of clipped) {
      for (let i = 0; i < channel.length; i++) {
        peak = Math.max(peak, Math.abs(channel[i]));
        sumSquares += channel[i] * channel[i];
      }
    }
    const rms = Math.sqrt(sumSquares / (clipped.length * clipped[0].length));

    segments.push(clipped.map((channel) => Float32Array.from(channel)));
    order.push(pack.name);
    levels.push({ name: pack.name, rms: 20 * Math.log10(rms || 1e-9), peak: 20 * Math.log10(peak || 1e-9) });
    console.log(
      `  ${pack.name.padEnd(16)} ${String(spec.bpm).padStart(3)} bpm  ${pack.feel.padEnd(10)} ` +
      `${pack.kitId.padEnd(9)} ${pack.voicing.padEnd(12)} ${pack.fxId.padEnd(6)} ` +
      `${((Date.now() - started) / 1000).toFixed(1)}s  ` +
      `rms ${(20 * Math.log10(rms || 1e-9)).toFixed(2)}  peak ${(20 * Math.log10(peak || 1e-9)).toFixed(1)} dBFS`,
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
    const level = levels[i];
    console.log(
      `  ${String(i + 1).padStart(2)}. ${String(Math.floor(start / 60))}:${String(Math.round(start % 60)).padStart(2, "0")}  ` +
      `${name.padEnd(16)} ${level.rms.toFixed(2).padStart(7)} dB rms`,
    );
  });

  // The spread is the number the pack trims exist to hold down. Felt Piano is
  // excluded on purpose ("piano and room tone only" is meant to be quiet), so
  // it is reported separately rather than allowed to widen a range it is not in.
  const trimmed = levels.filter((level) => level.name !== "Felt Piano").map((level) => level.rms);
  const quiet = levels.find((level) => level.name === "Felt Piano");
  console.log(
    `\n  level spread ${(Math.max(...trimmed) - Math.min(...trimmed)).toFixed(2)} dB across ${trimmed.length}` +
    `${quiet ? `, with Felt Piano ${(quiet.rms - Math.max(...trimmed)).toFixed(1)} dB below them by design` : ""}`,
  );
}

main().then(() => process.exit(0), (error) => { console.error(error); process.exit(1); });
