/**
 * Per-bar RMS across a rendered pack, reported as the arrangement's dynamic
 * range.
 *
 * Prints the mean, the standard deviation and the range of per-bar level in dB.
 * The standard deviation is the number to read. Chillhop measures 0.63 dB across
 * four minutes, which is one structural event in the whole track, while Halftime
 * measures 1.90 dB from the same seed and the same phrase layer, because sparser
 * hits let bar-to-bar changes register.
 *
 * The first and last bar are excluded, because they carry the fades.
 *
 *   npx tsx scripts/arrangement-check.ts [--pack chillhop] [--minutes 4]
 */

import "node-web-audio-api/polyfill.js";

import { getArrangement, timeAtBar } from "@/engine/sections";
import { parseSeed } from "@/engine/rng";
import { SAMPLE_RATE } from "@/engine/spec";
import { renderBars } from "@/render/offline";
import { getPack, packToSpec } from "@/styles";

function arg(name: string, fallback: string): string {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

async function main(): Promise<void> {
  const id = arg("pack", "chillhop");
  const pack = getPack(id);
  if (!pack) throw new Error(`no pack "${id}"`);
  const minutes = Number(arg("minutes", "4"));
  const spec = packToSpec(pack, parseSeed(arg("seed", "3f2a91c")), { minutes });
  const arrangement = getArrangement(spec);

  // One render of the whole thing, so bar boundaries are exact.
  const bars = Math.min(arrangement.totalBars, Math.ceil((minutes * 60) / (timeAtBar(arrangement, 1) - timeAtBar(arrangement, 0))));
  const channels = await renderBars(spec, 0, bars, SAMPLE_RATE, 4, { instruments: pack.instruments });

  const values: number[] = [];
  for (let bar = 0; bar < bars; bar++) {
    const from = Math.round(timeAtBar(arrangement, bar) * SAMPLE_RATE);
    const to = Math.round(timeAtBar(arrangement, bar + 1) * SAMPLE_RATE);
    if (to > channels[0].length) break;
    let sum = 0;
    let count = 0;
    for (const channel of channels) {
      for (let i = from; i < to; i++) { sum += channel[i] * channel[i]; count++; }
    }
    const rms = Math.sqrt(sum / Math.max(1, count));
    if (rms > 0) values.push(20 * Math.log10(rms));
  }

  // Drop the first and last bar: those carry the fades.
  const body = values.slice(1, -1);
  const mean = body.reduce((a, b) => a + b, 0) / body.length;
  const sd = Math.sqrt(body.reduce((a, b) => a + (b - mean) ** 2, 0) / body.length);
  const range = Math.max(...body) - Math.min(...body);

  console.log(`${pack.name.padEnd(10)} feel ${pack.feel.padEnd(9)} ${body.length} bars`);
  console.log(`  mean ${mean.toFixed(2)} dB   sd ${sd.toFixed(2)} dB   range ${range.toFixed(2)} dB`);
}

main().then(() => process.exit(0), (error) => { console.error(error); process.exit(1); });
