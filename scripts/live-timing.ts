/**
 * Play a track live, and measure whether every bar reached the audio thread in
 * time.
 *
 * Live playback hands the audio thread one buffer per bar, to start at an exact
 * audio time. A buffer whose start time has already passed is not dropped: the
 * browser starts it immediately, so the whole bar sounds late by however much
 * it missed by, and overlaps the bar after it. That is what "choppy" is here,
 * and it cannot be seen from the code or heard by a test, so this counts it.
 *
 * Two things are counted as a late bar. A buffer started in the past from its
 * first sample is *shifted*: all of it sounds late. A buffer joined part-way
 * through (which is what the mixer does with a late one) is *clipped* if the
 * join lands after the bar's first beat, so that some of the bar is missing.
 * A join that lands in the half second of lead-in before the bar costs nothing
 * and is not counted.
 *
 * Nothing in the app is instrumented. The page's `AudioBufferSourceNode.start`
 * is wrapped before any script runs, and every three-channel buffer (which is
 * what `OneShotMixer` emits, and nothing else does) is recorded with the time
 * it was asked to start at and the audio clock at the moment of asking.
 *
 *   npx tsx scripts/live-timing.ts                         # chillhop, 60 s
 *   npx tsx scripts/live-timing.ts --pack atmospheric-dnb --seconds 240
 *   npx tsx scripts/live-timing.ts --throttle 4            # a machine 4x slower
 *   npx tsx scripts/live-timing.ts --background            # timers held to 1 Hz
 *
 * Exits nonzero if any bar was late.
 */

import { chromium } from "playwright";

import { startServer, stopServer } from "../tests/app-server";

function arg(name: string, fallback: string): string {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

interface Start { at: number; offset: number; now: number; wall: number; seconds: number }

/** The mixer's lead-in: a bar begins this long after its buffer does. */
const LEAD_SECONDS = 0.5;
interface Probe {
  starts: Start[];
  longTasks: { start: number; duration: number }[];
  /** Worst load on the audio thread, 0-1, and the share of time it underran. */
  peakLoad: number;
  underrunRatio: number;
  /** How many times the browser reported on the audio thread; zero means it does not. */
  loadReports: number;
}

async function main(): Promise<void> {
  const pack = arg("pack", "chillhop");
  const seconds = Number(arg("seconds", "60"));
  const throttle = Number(arg("throttle", "1"));
  const seed = arg("seed", "2f41c07");
  const background = process.argv.includes("--background");
  const baseUrl = await startServer();

  const browser = await chromium.launch({
    args: ["--autoplay-policy=no-user-gesture-required"],
  });
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const failures: string[] = [];
  page.on("pageerror", (error) => failures.push(String(error)));
  if (process.argv.includes("--verbose")) page.on("console", (message) => console.log(`  [page] ${message.text()}`));

  // tsx compiles the function below with esbuild's name-keeping helper, which
  // exists in this process and not in the page.
  await page.addInitScript("globalThis.__name = (fn) => fn;");
  await page.addInitScript((slowTimers: boolean) => {
    const probe: Probe = { starts: [], longTasks: [], peakLoad: 0, underrunRatio: 0, loadReports: 0 };
    (window as unknown as { __probe: Probe }).__probe = probe;

    /**
     * A hidden tab's timers fire at most once a second. Headless Chromium never
     * hides a tab, so the same limit is applied by hand: it is the condition a
     * radio left on behind another window actually runs under.
     */
    if (slowTimers) {
      const interval = window.setInterval.bind(window);
      window.setInterval = ((handler: TimerHandler, ms?: number, ...rest: unknown[]) =>
        interval(handler, Math.max(1000, ms ?? 0), ...rest)) as typeof window.setInterval;
    }

    let watching = false;
    const watch = (context: BaseAudioContext) => {
      if (watching) return;
      watching = true;
      // Chrome only. Says whether the audio thread itself is keeping up, which
      // is the other way playback can stutter and has nothing to do with bars.
      const capacity = (context as unknown as { renderCapacity?: EventTarget & {
        start(options: { updateInterval: number }): void;
      } }).renderCapacity;
      if (!capacity) return;
      capacity.addEventListener("update", (event) => {
        const update = event as unknown as { peakLoad: number; underrunRatio: number };
        probe.loadReports++;
        probe.peakLoad = Math.max(probe.peakLoad, update.peakLoad);
        probe.underrunRatio = Math.max(probe.underrunRatio, update.underrunRatio);
      });
      capacity.start({ updateInterval: 1 });
    };

    const original = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (when?: number, ...rest: number[]) {
      if (this.buffer && this.buffer.numberOfChannels === 3) {
        try {
          watch(this.context);
        } catch (error) {
          console.warn("render capacity unavailable", error);
        }
        probe.starts.push({
          at: when ?? 0,
          offset: rest[0] ?? 0,
          now: this.context.currentTime,
          wall: performance.now(),
          seconds: this.buffer.duration,
        });
      }
      return original.call(this, when, ...rest);
    };
    try {
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          probe.longTasks.push({ start: entry.startTime, duration: entry.duration });
        }
      }).observe({ type: "longtask", buffered: true });
    } catch {
      /* no long task support; the lateness numbers still stand */
    }
  }, background);

  if (throttle > 1) {
    const session = await page.context().newCDPSession(page);
    await session.send("Emulation.setCPUThrottlingRate", { rate: throttle });
  }

  await page.goto(`${baseUrl}/t/${seed}?style=${pack}`, { waitUntil: "networkidle", timeout: 60_000 });
  await page.waitForTimeout(1500);
  const pressed = await page.evaluate(() => performance.now());
  await page.getByRole("region", { name: "Player" }).getByRole("button").first().click();
  await page.waitForFunction(
    () => (window as unknown as { __probe: Probe }).__probe.starts.length > 0,
    undefined,
    { timeout: 20_000 },
  );
  await page.waitForTimeout(seconds * 1000);

  const probe = await page.evaluate(() => (window as unknown as { __probe: Probe }).__probe);
  await browser.close();
  await stopServer();

  /**
   * Where each bar begins, in audio time. A buffer opens half a second before
   * its bar, except in the first half second of the context's life, where
   * there is no half second to open into; that bar's start is taken from the
   * spacing of the two after it.
   */
  const opens = probe.starts.map((s) => s.at - s.offset);
  const begins = opens.map((open) => open + LEAD_SECONDS);
  if (opens[0] <= 0 && begins.length > 2) begins[0] = begins[1] - (begins[2] - begins[1]);

  /**
   * The audio thread works a render quantum or two ahead of the `currentTime`
   * a page can read, so a start inside 20 ms of it counts as already gone.
   */
  const shifted = probe.starts.filter((s) => s.offset === 0 && s.now - s.at > -0.02);
  const clipped = probe.starts.filter((s, i) => s.offset > 0 && s.at > begins[i]);
  const missed = [
    ...shifted.map((s) => s.now - s.at),
    ...clipped.map((s) => s.at - begins[probe.starts.indexOf(s)]),
  ].sort((a, b) => a - b);
  const late = missed;
  /** How long before its first beat each bar was handed over. */
  const margins = probe.starts.map((s, i) => begins[i] - s.now);
  const tasks = probe.longTasks.filter((task) => task.start >= pressed);
  const sorted = tasks.map((task) => task.duration).sort((a, b) => a - b);
  const ms = (value: number) => `${Math.round(value * 1000)} ms`;

  console.log(`\n${pack}, ${seconds} s of playback${throttle > 1 ? `, CPU slowed ${throttle}x` : ""}${background ? ", timers at 1 Hz" : ""}`);
  console.log(`  bars handed over: ${probe.starts.length}`);
  console.log(`  late bars:        ${late.length} (${shifted.length} played late in full, ${clipped.length} lost their opening)`);
  if (late.length) {
    console.log(`    worst ${ms(late[late.length - 1])}, typical ${ms(late[late.length >> 1])}`);
  }
  console.log(`  handed over:      ${ms(Math.min(...margins.slice(1)))} to ${ms(Math.max(...margins.slice(1)))} before the bar begins`);
  console.log(`  first bar:        ${ms(margins[0])} before it begins`);
  console.log(`  long tasks:       ${tasks.length}` + (sorted.length
    ? `, median ${Math.round(sorted[sorted.length >> 1])} ms, worst ${Math.round(sorted[sorted.length - 1])} ms`
    : ""));
  if (probe.loadReports > 0) console.log(`  audio thread:     peak load ${Math.round(probe.peakLoad * 100)}%, underran ${Math.round(probe.underrunRatio * 100)}% of the time`);
  if (process.argv.includes("--verbose")) {
    console.log(`  margins (ms):     ${margins.map((value) => Math.round(value * 1000)).join(" ")}`);
    console.log(`  long tasks (ms):  ${tasks.map((task) => Math.round(task.duration)).join(" ")}`);
  }
  for (const failure of failures.slice(0, 5)) console.error(`  ! ${failure}`);

  const ok = late.length === 0 && failures.length === 0 && probe.starts.length > 1;
  console.log(`\n${ok ? "PASS" : "FAIL"}: every bar reached the audio thread before it was due`);
  process.exit(ok ? 0 : 1);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
