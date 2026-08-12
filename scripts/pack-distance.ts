/**
 * Are the fourteen packs fourteen styles, or fewer styles in more coats?
 *
 * `pack-sheet.ts` renders them for listening. This measures the same thirty
 * seconds of each and answers the question the sheet cannot: which pairs are
 * close enough that a listener would call them the same record.
 *
 * Twelve features per pack — four band levels, four spectral shapes, four
 * dynamic — each z-scored across the set, then plain Euclidean distance between
 * every pair. Z-scoring is what makes "centroid in Hz" and "L/R correlation in
 * nothing" comparable at all; the consequence is that a distance is only
 * meaningful against the rest of *this* set, which is why the p10 and median are
 * printed with it. For twelve uncorrelated features the expected distance
 * between two random packs is sqrt(2 x 12) = 4.90, so a pair under 2.5 is not
 * "somewhat similar", it is the same point with noise on it.
 *
 * Band levels are dB above -100 dBFS, so they read as positive numbers.
 *
 *   npx tsx scripts/pack-distance.ts [--seconds 30] [--seed 3f2a91c] [--json out.json]
 */

import "node-web-audio-api/polyfill.js";

import { writeFile } from "node:fs/promises";

import { parseSeed } from "@/engine/rng";
import { getArrangement, timeAtBar } from "@/engine/sections";
import { SAMPLE_RATE } from "@/engine/spec";
import { renderBars } from "@/render/offline";
import { PACKS, packToSpec } from "@/styles";

/* ---------------------------------------------------------------------- fft */

/** In-place radix-2 FFT. `re`/`im` are length 2^k. */
function fft(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wr = Math.cos(ang);
    const wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1;
      let ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const ur = re[i + k];
        const ui = im[i + k];
        const vr = re[i + k + len / 2] * cr - im[i + k + len / 2] * ci;
        const vi = re[i + k + len / 2] * ci + im[i + k + len / 2] * cr;
        re[i + k] = ur + vr;
        im[i + k] = ui + vi;
        re[i + k + len / 2] = ur - vr;
        im[i + k + len / 2] = ui - vi;
        const nr = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = nr;
      }
    }
  }
}

const FFT_SIZE = 2048;
const HOP = 1024;

/* ----------------------------------------------------------------- features */

export interface PackFeatures {
  /** Full-mix level, dBFS. The number the level-parity work is about. */
  rms: number;
  /** Peak minus RMS, dB. How much of the level is transient. */
  crest: number;
  /** Percent of 20 ms frames below -50 dBFS. Space, as the meter sees it. */
  silence: number;
  /** Pearson correlation between channels. 1 is mono. */
  lr: number;
  /** Energy-weighted mean frequency, Hz. */
  centroid: number;
  /** Frequency below which 85% of the energy sits, Hz. */
  rolloff: number;
  /** Wiener entropy over 200 Hz - 12 kHz. 0 is a tone, 1 is noise. */
  flatness: number;
  /**
   * Mean rising spectral change per frame, as a fraction of mean frame energy.
   *
   * Dimensionless on purpose: a busy pattern and a quiet busy pattern should
   * measure the same, because busyness is the thing being measured. This is the
   * number that separates a rolling break from a pad.
   */
  flux: number;
  /** 20-60 Hz. Where an 808 lives and nothing else should. */
  vlow: number;
  /** 60-120 Hz. Bass fundamentals. */
  sub: number;
  /** 120-300 Hz. Body: the kick's knock, the low chord. */
  punch: number;
  /** 3-10 kHz. Hats, air, the top of a snare. */
  high: number;
}

const FEATURE_KEYS: (keyof PackFeatures)[] = [
  "rms", "crest", "silence", "lr", "centroid", "rolloff",
  "flatness", "flux", "vlow", "sub", "punch", "high",
];

const db = (x: number): number => 20 * Math.log10(Math.max(x, 1e-12));
/** Band levels as dB above -100 dBFS, so the table has no minus signs in it. */
const bandDb = (x: number): number => db(x) + 100;

function bandRms(spectrum: Float64Array, sr: number, lo: number, hi: number): number {
  const bin = (f: number) => Math.round((f * FFT_SIZE) / sr);
  let sum = 0;
  const from = Math.max(1, bin(lo));
  const to = Math.min(FFT_SIZE / 2, bin(hi));
  for (let k = from; k < to; k++) sum += spectrum[k] * spectrum[k];
  return Math.sqrt(sum / Math.max(1, to - from));
}

function measure(channels: Float32Array[], sr: number): PackFeatures {
  const [left, right] = channels;
  const n = left.length;

  let peak = 0;
  let sumSq = 0;
  let lSum = 0;
  let rSum = 0;
  let lrSum = 0;
  let llSum = 0;
  let rrSum = 0;
  for (let i = 0; i < n; i++) {
    const l = left[i];
    const r = right[i];
    peak = Math.max(peak, Math.abs(l), Math.abs(r));
    sumSq += (l * l + r * r) / 2;
    lSum += l; rSum += r;
    lrSum += l * r; llSum += l * l; rrSum += r * r;
  }
  const rms = Math.sqrt(sumSq / n);
  const lMean = lSum / n;
  const rMean = rSum / n;
  const cov = lrSum / n - lMean * rMean;
  const lr = cov / Math.max(1e-12, Math.sqrt((llSum / n - lMean * lMean) * (rrSum / n - rMean * rMean)));

  // Silence over 20 ms frames, which is short enough to see between hits and
  // long enough not to count a zero crossing.
  const frame = Math.round(sr * 0.02);
  let quiet = 0;
  let frames = 0;
  for (let start = 0; start + frame <= n; start += frame) {
    let s = 0;
    for (let i = start; i < start + frame; i++) s += (left[i] * left[i] + right[i] * right[i]) / 2;
    if (db(Math.sqrt(s / frame)) < -50) quiet++;
    frames++;
  }

  // Mono sum for everything spectral: a pack's spectrum is what it plays, not
  // where it puts it, and the placement is `lr`'s job.
  const window = new Float64Array(FFT_SIZE);
  for (let i = 0; i < FFT_SIZE; i++) window[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / FFT_SIZE);

  const mean = new Float64Array(FFT_SIZE / 2);
  let previous: Float64Array | null = null;
  let fluxSum = 0;
  let energySum = 0;
  let fluxFrames = 0;
  let centroidNum = 0;
  let centroidDen = 0;
  let logSum = 0;
  let linSum = 0;
  let flatBins = 0;

  const re = new Float64Array(FFT_SIZE);
  const im = new Float64Array(FFT_SIZE);
  const magnitude = new Float64Array(FFT_SIZE / 2);

  for (let start = 0; start + FFT_SIZE <= n; start += HOP) {
    for (let i = 0; i < FFT_SIZE; i++) {
      re[i] = ((left[start + i] + right[start + i]) / 2) * window[i];
      im[i] = 0;
    }
    fft(re, im);
    let total = 0;
    for (let k = 0; k < FFT_SIZE / 2; k++) {
      const m = Math.hypot(re[k], im[k]);
      magnitude[k] = m;
      mean[k] += m;
      total += m;
      const f = (k * sr) / FFT_SIZE;
      centroidNum += m * f;
      centroidDen += m;
    }
    if (previous) {
      let rise = 0;
      for (let k = 0; k < FFT_SIZE / 2; k++) rise += Math.max(0, magnitude[k] - previous[k]);
      fluxSum += rise;
      energySum += total;
      fluxFrames++;
    } else {
      previous = new Float64Array(FFT_SIZE / 2);
    }
    previous.set(magnitude);
  }

  const spectrumFrames = Math.max(1, Math.floor((n - FFT_SIZE) / HOP) + 1);
  for (let k = 0; k < FFT_SIZE / 2; k++) mean[k] /= spectrumFrames;

  for (let k = Math.round((200 * FFT_SIZE) / sr); k < Math.round((12000 * FFT_SIZE) / sr); k++) {
    logSum += Math.log(Math.max(mean[k], 1e-12));
    linSum += mean[k];
    flatBins++;
  }

  let cumulative = 0;
  let totalMean = 0;
  for (let k = 0; k < FFT_SIZE / 2; k++) totalMean += mean[k];
  let rolloff = 0;
  for (let k = 0; k < FFT_SIZE / 2; k++) {
    cumulative += mean[k];
    if (cumulative >= 0.85 * totalMean) { rolloff = (k * sr) / FFT_SIZE; break; }
  }

  return {
    rms: db(rms),
    crest: db(peak) - db(rms),
    silence: (100 * quiet) / Math.max(1, frames),
    lr,
    centroid: centroidDen > 0 ? centroidNum / centroidDen : 0,
    rolloff,
    flatness: Math.exp(logSum / flatBins) / (linSum / flatBins),
    // Mean rise per frame over mean energy per frame — the frame count cancels,
    // so this is a ratio of two sums and nothing has to be divided twice.
    flux: fluxFrames > 0 ? fluxSum / Math.max(1e-12, energySum) : 0,
    vlow: bandDb(bandRms(mean, sr, 20, 60)),
    sub: bandDb(bandRms(mean, sr, 60, 120)),
    punch: bandDb(bandRms(mean, sr, 120, 300)),
    high: bandDb(bandRms(mean, sr, 3000, 10000)),
  };
}

/* -------------------------------------------------------------------- main */

function arg(name: string, fallback: string): string {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

async function main(): Promise<void> {
  const seconds = Number(arg("seconds", "30"));
  const seed = parseSeed(arg("seed", "3f2a91c"));
  const jsonPath = arg("json", "");

  const rows: { id: string; name: string; features: PackFeatures }[] = [];

  for (const pack of PACKS) {
    // Identical geometry to `pack-sheet.ts`, so a number here describes the
    // segment somebody can go and listen to rather than a different render.
    const spec = packToSpec(pack, seed, { minutes: 6 });
    const arrangement = getArrangement(spec);
    const barSeconds = timeAtBar(arrangement, 1) - timeAtBar(arrangement, 0);
    const bars = Math.max(2, Math.round(seconds / barSeconds));
    const channels = await renderBars(spec, 0, bars, SAMPLE_RATE, 3, { instruments: pack.instruments });
    const wanted = Math.min(channels[0].length, Math.round(seconds * SAMPLE_RATE));
    const features = measure(channels.map((c) => c.subarray(0, wanted)), SAMPLE_RATE);
    rows.push({ id: pack.id, name: pack.name, features });
    process.stdout.write(".");
  }
  process.stdout.write("\n\n");

  const head = ["pack", ...FEATURE_KEYS];
  const widths = head.map((h) => Math.max(h.length, 8));
  widths[0] = 16;
  console.log(head.map((h, i) => h.padStart(widths[i])).join(" "));
  for (const row of rows) {
    const cells = [row.name.slice(0, 16), ...FEATURE_KEYS.map((k) => {
      const v = row.features[k];
      return k === "centroid" || k === "rolloff" ? v.toFixed(0) : v.toFixed(2);
    })];
    console.log(cells.map((c, i) => c.padStart(widths[i])).join(" "));
  }

  // Z-score each feature across the set, then plain Euclidean between pairs.
  const z: number[][] = rows.map(() => []);
  for (const key of FEATURE_KEYS) {
    const values = rows.map((r) => r.features[key]);
    const mean = values.reduce((a, b) => a + b, 0) / values.length;
    const sd = Math.sqrt(values.reduce((a, b) => a + (b - mean) ** 2, 0) / values.length) || 1;
    values.forEach((v, i) => z[i].push((v - mean) / sd));
  }

  const pairs: { a: string; b: string; d: number }[] = [];
  for (let i = 0; i < rows.length; i++) {
    for (let j = i + 1; j < rows.length; j++) {
      let sum = 0;
      for (let k = 0; k < FEATURE_KEYS.length; k++) sum += (z[i][k] - z[j][k]) ** 2;
      pairs.push({ a: rows[i].name, b: rows[j].name, d: Math.sqrt(sum) });
    }
  }
  pairs.sort((x, y) => x.d - y.d);

  const at = (q: number) => pairs[Math.floor(q * (pairs.length - 1))].d;
  console.log(`\n${pairs.length} pairs — median ${at(0.5).toFixed(2)}  p10 ${at(0.1).toFixed(2)}  min ${pairs[0].d.toFixed(2)}`);
  console.log("\nclosest pairs");
  for (const pair of pairs.slice(0, 10)) {
    console.log(`  ${pair.a.padEnd(16)} / ${pair.b.padEnd(16)} ${pair.d.toFixed(2)}`);
  }

  console.log("\nrendered RMS, loudest first");
  [...rows].sort((a, b) => b.features.rms - a.features.rms).forEach((row) => {
    console.log(`  ${row.name.padEnd(16)} ${row.features.rms.toFixed(2)} dB`);
  });

  if (jsonPath) {
    await writeFile(jsonPath, JSON.stringify({ seed, seconds, rows, pairs }, null, 2));
    console.log(`\nwrote ${jsonPath}`);
  }
}

main().then(() => process.exit(0), (error) => { console.error(error); process.exit(1); });
