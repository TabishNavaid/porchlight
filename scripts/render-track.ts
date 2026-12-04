/**
 * Render a whole track from the command line, through the same chunked pipeline
 * the browser uses.
 *
 * Writes the WAV and a `.json` sidecar beside it, showing progress while it
 * runs. The summary reports the audio length, the render speed as a multiple of
 * realtime, the integrated loudness and true peak, the gain the loudness pass
 * applied, and the process's peak resident memory.
 *
 *   npx tsx scripts/render-track.ts --minutes 20 --out out/twenty.wav
 */

import "node-web-audio-api/polyfill.js";

import { writeFile } from "node:fs/promises";

import {
  buildSidecar, defaultTrackName, normalizeSpec, SAMPLE_RATE, specFromParams, type TrackSpec,
} from "@/engine/spec";
import { planChunks, renderTrack } from "@/render/offline";

import { loadRecordingsFromDisk } from "./lib/load-recordings";

import { NodeWavTarget } from "./node-wav-target";

function arg(name: string, fallback?: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

async function main(): Promise<void> {
  // The recorded instruments, or this renders the computed stand-ins instead.
  loadRecordingsFromDisk();
  const query = arg("query");
  const base: Partial<TrackSpec> = query ? specFromParams(new URLSearchParams(query)) : {};
  const spec = normalizeSpec({
    ...base,
    seed: arg("seed") ? Number(arg("seed")) : base.seed,
    moodId: (arg("mood") as TrackSpec["moodId"]) ?? base.moodId,
    key: (arg("key") as TrackSpec["key"]) ?? base.key,
    bpm: arg("bpm") ? Number(arg("bpm")) : base.bpm,
    swing: arg("swing") ? Number(arg("swing")) : base.swing,
    arc: (arg("arc") as TrackSpec["arc"]) ?? base.arc,
    minutes: Number(arg("minutes", "20")),
  });

  const out = arg("out", `out/${defaultTrackName(spec)}.wav`)!;
  const plan = planChunks(spec);
  console.log(
    `rendering ${spec.minutes} min — ${plan.chunks.length} chunks, ` +
    `${plan.totalBars} bars, ${(plan.totalSeconds / 60).toFixed(2)} min of audio`,
  );

  const target = await NodeWavTarget.create(out, 2, SAMPLE_RATE);
  const started = Date.now();
  let lastLine = 0;

  const report = await renderTrack(spec, target, {
    onProgress(progress) {
      const now = Date.now();
      if (now - lastLine < 1000 && progress.fraction < 1) return;
      lastLine = now;
      const pct = (progress.fraction * 100).toFixed(1).padStart(5);
      process.stdout.write(
        `\r  ${progress.phase.padEnd(9)} ${pct}%  ` +
        `chunk ${progress.chunk + 1}/${progress.chunks}  ` +
        `${progress.elapsedSeconds.toFixed(1)}s elapsed   `,
      );
    },
    yieldToHost: () => Promise.resolve(),
  });

  const elapsed = (Date.now() - started) / 1000;
  const audioSeconds = plan.totalSeconds;

  const sidecar = buildSidecar({
    name: out.replace(/^.*\//, "").replace(/\.wav$/, ""),
    spec,
    renderedAt: new Date().toISOString(),
    durationSeconds: audioSeconds,
    integratedLufs: report.integratedLufs,
    truePeakDb: report.truePeakDb,
    gainAppliedDb: report.gainAppliedDb,
    targetLufs: report.targetLufs,
  });
  await writeFile(out.replace(/\.wav$/, ".json"), JSON.stringify(sidecar, null, 2));

  console.log(`\n\nwrote ${out}`);
  console.log(`  audio       ${(audioSeconds / 60).toFixed(2)} min`);
  console.log(`  render      ${elapsed.toFixed(1)}s  →  ${(audioSeconds / elapsed).toFixed(1)}x realtime`);
  console.log(`  loudness    ${report.integratedLufs.toFixed(2)} LUFS (target ${report.targetLufs})`);
  console.log(`  true peak   ${report.truePeakDb.toFixed(2)} dBTP`);
  console.log(`  gain        ${report.gainAppliedDb >= 0 ? "+" : ""}${report.gainAppliedDb.toFixed(2)} dB`);
  console.log(`  peak rss    ${(process.memoryUsage().rss / 1e6).toFixed(0)} MB`);
}

main().then(
  () => process.exit(0),
  (error) => {
    console.error(error);
    process.exit(1);
  },
);
