/**
 * Render one style pack end to end, at a length someone would listen to.
 *
 * Writes `out/packs/<pack>-<seed>-<minutes>m.wav` and prints the pack, the spec
 * it produced, the layers it selected, the render speed and the measured
 * loudness. The timbre sheets answer whether two configurations are different
 * instruments. This answers the question a pack raises instead: whether the kit,
 * the voices, the voicing, the room and the chord bank sit together, or amount
 * to six good decisions that do not add up.
 *
 *   npx tsx scripts/render-pack.ts [--pack chillhop] [--minutes 3] [--seed 3f2a91c]
 */

import "node-web-audio-api/polyfill.js";

import { mkdir, writeFile } from "node:fs/promises";

import { getPack, packToSpec } from "@/styles";
import { SAMPLE_RATE } from "@/engine/spec";
import { parseSeed, seedToHex } from "@/engine/rng";
import { renderTrack } from "@/render/offline";

import { loadRecordingsFromDisk } from "./lib/load-recordings";
import { MemoryWavTarget } from "@/render/wav";

function arg(name: string, fallback: string): string {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

async function main(): Promise<void> {
  // The recorded instruments, or this renders the computed stand-ins instead.
  loadRecordingsFromDisk();
  const id = arg("pack", "chillhop");
  const pack = getPack(id);
  if (!pack) throw new Error(`no pack "${id}"`);

  const seed = parseSeed(arg("seed", "3f2a91c"));
  const minutes = Number(arg("minutes", "3"));
  const spec = packToSpec(pack, seed, { minutes });

  const out = `out/packs/${id}-${seedToHex(seed)}-${minutes}m.wav`;
  await mkdir("out/packs", { recursive: true });

  const started = Date.now();
  const target = new MemoryWavTarget(2, SAMPLE_RATE);
  const report = await renderTrack(spec, target, {
    // The pack's voices reach the real render path through here.
    graphOptions: { instruments: pack.instruments },
  });
  const elapsed = (Date.now() - started) / 1000;

  const blob = target.result;
  if (!blob) throw new Error("render produced nothing");
  await writeFile(out, Buffer.from(await blob.arrayBuffer()));

  console.log(`wrote ${out}`);
  console.log(`  pack       ${pack.name} — ${pack.blurb}`);
  console.log(`  spec       ${spec.moodId}, ${spec.key}, ${spec.bpm} bpm, swing ${spec.swing}, arc ${spec.arc}`);
  console.log(`  layers     kit ${spec.kitId}, voicing ${spec.voicing}/${spec.register}, fx ${spec.fxId}`);
  console.log(`  render     ${elapsed.toFixed(1)}s for ${minutes} min  →  ${((minutes * 60) / elapsed).toFixed(1)}x realtime`);
  console.log(`  loudness   ${report.integratedLufs.toFixed(2)} LUFS, true peak ${report.truePeakDb.toFixed(2)} dBTP`);
}

main().then(() => process.exit(0), (error) => { console.error(error); process.exit(1); });
