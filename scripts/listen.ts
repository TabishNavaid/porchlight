/**
 * Produce the material for a listening session, in `out/listen`.
 *
 * Two questions can only be answered by ear, so this writes the WAVs for
 * answering them:
 *
 *   1. Does the track hold up over twenty minutes, and are the section changes
 *      clean? A full render, plus short excerpts centred on every section
 *      boundary so they do not have to be hunted for.
 *   2. Is the additive electric piano too thin against FM? The same eight bars
 *      rendered both ways, and the same again with only the keys sounding,
 *      because in a full mix the difference is easy to talk yourself into
 *      either way.
 *
 * It also prints a spectral comparison of the two voices: a centroid in Hz and
 * eight octave bands in dB, per voice. Those numbers give the listening
 * something to disagree with.
 *
 *   npx tsx scripts/listen.ts
 */

import "node-web-audio-api/polyfill.js";

import { mkdir, writeFile } from "node:fs/promises";

import { getArrangement } from "@/engine/sections";
import { normalizeSpec, DEFAULT_SPEC, SAMPLE_RATE, type TrackSpec } from "@/engine/spec";
import { renderBars, renderTrack } from "@/render/offline";

import { loadRecordingsFromDisk } from "./lib/load-recordings";
import { floatToInt16Interleaved, wavHeader } from "@/render/wav";
import { KEYS_FM_VOICE, KEYS_VOICE } from "@/engine/voices";

import { NodeWavTarget } from "./node-wav-target";

const OUT = "out/listen";

async function writeWav(name: string, channels: Float32Array[]): Promise<string> {
  const pcm = floatToInt16Interleaved(channels);
  const header = wavHeader({ channels: 2, sampleRate: SAMPLE_RATE, dataBytes: pcm.byteLength });
  const path = `${OUT}/${name}`;
  await writeFile(path, Buffer.concat([
    Buffer.from(header),
    Buffer.from(pcm.buffer, pcm.byteOffset, pcm.byteLength),
  ]));
  return path;
}

/**
 * Average spectrum over a few windows, as a handful of octave bands. A crude
 * DFT is enough, because this compares two voices against each other rather
 * than measuring anything absolute.
 */
function spectrum(channel: Float32Array): { centroidHz: number; bands: number[] } {
  const bands = [110, 220, 440, 880, 1760, 3520, 7040, 14080];
  const energy = new Array(bands.length).fill(0);
  const windows = 8;
  const size = 4096;

  for (let w = 0; w < windows; w++) {
    const start = Math.floor((channel.length - size) * (w / windows));
    for (let b = 0; b < bands.length; b++) {
      const frequency = bands[b];
      let real = 0;
      let imaginary = 0;
      for (let i = 0; i < size; i++) {
        // Hann window, so the band estimate is not smeared by the edges.
        const window = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (size - 1));
        const angle = (2 * Math.PI * frequency * i) / SAMPLE_RATE;
        real += channel[start + i] * window * Math.cos(angle);
        imaginary += channel[start + i] * window * Math.sin(angle);
      }
      energy[b] += Math.sqrt(real * real + imaginary * imaginary) / size;
    }
  }

  let weighted = 0;
  let total = 0;
  for (let b = 0; b < bands.length; b++) {
    weighted += bands[b] * energy[b];
    total += energy[b];
  }
  return {
    centroidHz: total > 0 ? weighted / total : 0,
    bands: energy.map((value) => 20 * Math.log10(value / (windows || 1) || 1e-9)),
  };
}

async function main(): Promise<void> {
  // The recorded instruments, or this renders the computed stand-ins instead.
  loadRecordingsFromDisk();
  await mkdir(OUT, { recursive: true });
  const base = normalizeSpec({ ...DEFAULT_SPEC, minutes: 20, arc: "wandering" });

  /* ---- the A/B ------------------------------------------------------- */

  console.log("A/B: the same four bars, two electric pianos\n");
  const soloKeys: TrackSpec = normalizeSpec({
    ...base,
    mix: { ...base.mix, drums: 0, bass: 0, melody: 0, crackle: 0, tapeDust: 0 },
  });

  const written: string[] = [];
  for (const keys of [KEYS_VOICE, KEYS_FM_VOICE]) {
    const full = await renderBars(base, 0, 4, SAMPLE_RATE, 4, { instruments: { keys } });
    written.push(await writeWav(`ab-mix-${keys.id}.wav`, full));

    const solo = await renderBars(soloKeys, 0, 4, SAMPLE_RATE, 4, { instruments: { keys } });
    written.push(await writeWav(`ab-keys-only-${keys.id}.wav`, solo));

    const { centroidHz, bands } = spectrum(solo[0]);
    console.log(`  ${keys.id.padEnd(14)} centroid ${centroidHz.toFixed(0).padStart(5)} Hz   ` +
      bands.map((value) => value.toFixed(0).padStart(4)).join(" "));
  }
  console.log("  bands are 110 220 440 880 1.7k 3.5k 7k 14k Hz, in dB\n");

  /* ---- the full track ------------------------------------------------ */

  const arrangement = getArrangement(base);
  console.log(`full track: ${base.minutes} minutes, ${arrangement.sections.length} sections`);
  for (const section of arrangement.sections) {
    console.log(
      `  section ${section.index + 1}  starts ${formatClock(section.startTime)}  ` +
      `${section.moodId} @ ${section.bpm} bpm${section.rest ? "  (rest — no drums)" : ""}`,
    );
  }

  const target = await NodeWavTarget.create(`${OUT}/full-20min.wav`, 2, SAMPLE_RATE);
  const started = Date.now();
  const report = await renderTrack(base, target, { yieldToHost: () => Promise.resolve() });
  console.log(
    `\n  rendered in ${((Date.now() - started) / 1000).toFixed(0)}s — ` +
    `${report.integratedLufs.toFixed(2)} LUFS, ${report.truePeakDb.toFixed(2)} dBTP`,
  );

  /* ---- a stretch with the phrase layer working ------------------------ */

  // Long enough to hear the shape: several fills, at least one drum dropout,
  // and the melody thinning out and coming back.
  const showcase = await renderBars(base, 0, 46, SAMPLE_RATE, 4);
  written.push(await writeWav("phrases-first-46-bars.wav", showcase));
  console.log("\n  wrote phrases-first-46-bars.wav — fills, a dropout, and the density drift");

  /* ---- the section boundaries ---------------------------------------- */

  // Ten seconds either side of each change, so a bad join has nowhere to hide.
  for (const section of arrangement.sections.slice(1)) {
    const centre = section.startTime;
    const fromBar = Math.max(0, barBefore(centre - 10));
    const toBar = barBefore(centre + 10) + 1;
    const audio = await renderBars(base, fromBar, toBar, SAMPLE_RATE, 3);
    const name = `boundary-${section.index}-at-${formatClock(centre).replace(":", "m")}s.wav`;
    written.push(await writeWav(name, audio));
    console.log(`  wrote ${name}`);
  }

  function barBefore(time: number): number {
    let bar = 0;
    while (bar < arrangement.totalBars) {
      const section = arrangement.sections.find((s) => bar >= s.startBar && bar < s.endBar);
      if (!section) break;
      const barLength = (60 / section.bpm) * 4;
      const start = section.startTime + (bar - section.startBar) * barLength;
      if (start + barLength > time) return bar;
      bar++;
    }
    return Math.max(0, arrangement.totalBars - 1);
  }

  console.log(`\nlisten to:\n  ${OUT}/full-20min.wav`);
  for (const path of written) console.log(`  ${path}`);
}

function formatClock(seconds: number): string {
  const total = Math.floor(seconds);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

main().then(
  () => process.exit(0),
  (error) => {
    console.error(error);
    process.exit(1);
  },
);
