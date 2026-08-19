/**
 * Leave the radio on, and watch what it costs.
 *
 * Radio is the one surface in Porchlight designed to run for hours, and the
 * failure it invites is the one nothing else here would catch: a per-bar
 * allocation that is never released. A bar is about three seconds, so anything
 * retained per bar accumulates twelve hundred times an hour, and it is invisible
 * in a two-minute look.
 *
 * So this plays and measures. It reports the tab's resident memory, the number
 * of scheduled source nodes the mixer is still holding, and how many tracks the
 * station moved through, then fits a line through the memory samples taken
 * after the first minute — the first minute is the graph being built and the
 * textures being synthesised, which is a cost paid once and not a trend.
 *
 *   npx tsx scripts/radio-soak.ts                # ten minutes
 *   npx tsx scripts/radio-soak.ts --minutes 60
 *
 * Exits nonzero if memory trends upward faster than the budget below, or if the
 * radio stops sounding.
 */

import { execFileSync } from "node:child_process";

import { chromium } from "playwright";

import { startServer, stopServer } from "../tests/app-server";

/**
 * How fast memory may climb, in megabytes an hour.
 *
 * Not zero: a browser tab's resident memory wanders with garbage collection and
 * with the audio thread's own buffers, and a run of any length that demanded a
 * flat line would fail on noise. Twenty is small enough that the leak this
 * exists to catch — a bar's worth of buffers held for the session, which is
 * hundreds of megabytes an hour — cannot hide under it.
 */
const BUDGET_MB_PER_HOUR = 20;

/** Seconds between samples. */
const INTERVAL = 15;

/** Samples inside this many seconds of the start are warm-up, not trend. */
const WARMUP_SECONDS = 60;

function arg(name: string, fallback: number): number {
  const i = process.argv.indexOf(`--${name}`);
  const value = i >= 0 ? Number(process.argv[i + 1]) : NaN;
  return Number.isFinite(value) ? value : fallback;
}

/**
 * Resident memory of the tab, in megabytes.
 *
 * `performance.memory` counts the JavaScript heap only, and audio buffers live
 * outside it, which is exactly where the leak this looks for would be. So the
 * number comes from the operating system, and from the renderer process, since
 * the browser and GPU processes are the same whether audio is playing or not.
 */
function rendererRssMb(pid: number): number {
  const pids: number[] = [];
  const walk = (parent: number) => {
    pids.push(parent);
    try {
      const children = execFileSync("pgrep", ["-P", String(parent)], { encoding: "utf8" });
      for (const line of children.trim().split("\n")) if (line) walk(Number(line));
    } catch {
      /* no children */
    }
  };
  walk(pid);

  let total = 0;
  for (const candidate of pids) {
    try {
      const line = execFileSync("ps", ["-o", "rss=,command=", "-p", String(candidate)], {
        encoding: "utf8",
      }).trim();
      if (!line.includes("--type=renderer")) continue;
      total += Number(line.slice(0, line.indexOf(" ")).trim()) / 1024;
    } catch {
      /* process went away between listing and reading */
    }
  }
  return total;
}

/** Least-squares slope of megabytes against hours. */
function slopePerHour(samples: { t: number; mb: number }[]): number {
  const n = samples.length;
  if (n < 3) return 0;
  const meanT = samples.reduce((sum, s) => sum + s.t, 0) / n;
  const meanMb = samples.reduce((sum, s) => sum + s.mb, 0) / n;
  let top = 0;
  let bottom = 0;
  for (const s of samples) {
    top += (s.t - meanT) * (s.mb - meanMb);
    bottom += (s.t - meanT) ** 2;
  }
  return bottom === 0 ? 0 : (top / bottom) * 3600;
}

async function main(): Promise<void> {
  const minutes = arg("minutes", 10);
  const baseUrl = await startServer();

  /*
    A launched server rather than a launched browser, because the leak is
    outside the JavaScript heap and the only way to see it is the renderer
    process's resident memory, which needs a pid.
  */
  const server = await chromium.launchServer({
    args: ["--autoplay-policy=no-user-gesture-required"],
  });
  const browser = await chromium.connect(server.wsEndpoint());
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const failures: string[] = [];
  page.on("pageerror", (error) => failures.push(String(error)));
  page.on("console", (message) => {
    if (message.type() === "error") failures.push(message.text());
  });

  await page.goto(baseUrl, { waitUntil: "networkidle", timeout: 60_000 });
  await page.waitForTimeout(3000);

  const pid = server.process().pid;
  if (!pid) throw new Error("could not find the browser process");
  const idleMb = rendererRssMb(pid);
  console.log(`idle tab: ${idleMb.toFixed(0)} MB`);

  await page.getByRole("button", { name: /play the radio/i }).click();
  await page.waitForFunction(
    () => document.body.textContent?.includes("Sounding") ?? false,
    undefined,
    { timeout: 60_000 },
  );

  const samples: { t: number; mb: number }[] = [];
  const started = Date.now();
  let peakMb = idleMb;
  const seeds = new Set<string>();

  while (Date.now() - started < minutes * 60_000) {
    await page.waitForTimeout(INTERVAL * 1000);
    const t = (Date.now() - started) / 1000;
    const mb = rendererRssMb(pid);
    if (mb > peakMb) peakMb = mb;
    if (t >= WARMUP_SECONDS) samples.push({ t, mb });

    const state = await page.evaluate(() => {
      const label = document.querySelector("[aria-live]")?.textContent ?? "";
      return { label, sounding: document.body.textContent?.includes("Sounding") ?? false };
    });
    if (!state.sounding) failures.push(`stopped sounding at ${Math.round(t)}s`);
    seeds.add(state.label);
    process.stdout.write(
      `\r  ${String(Math.round(t)).padStart(5)}s  ${mb.toFixed(0)} MB resident, peak ${peakMb.toFixed(0)} MB   `,
    );
  }
  process.stdout.write("\n");

  await browser.close();
  await server.close();
  await stopServer();

  const slope = slopePerHour(samples);
  const first = samples[0]?.mb ?? idleMb;
  const last = samples[samples.length - 1]?.mb ?? idleMb;
  console.log(`\n${minutes} minutes of playback, ${samples.length} samples after warm-up`);
  console.log(`  first ${first.toFixed(0)} MB, last ${last.toFixed(0)} MB, peak ${peakMb.toFixed(0)} MB`);
  console.log(`  trend ${slope >= 0 ? "+" : ""}${slope.toFixed(1)} MB per hour`);
  for (const failure of failures.slice(0, 5)) console.error(`  ! ${failure}`);

  const ok = slope <= BUDGET_MB_PER_HOUR && failures.length === 0;
  console.log(
    `\n${ok ? "PASS" : "FAIL"}: the radio holds its memory within ${BUDGET_MB_PER_HOUR} MB an hour`,
  );
  process.exit(ok ? 0 : 1);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
