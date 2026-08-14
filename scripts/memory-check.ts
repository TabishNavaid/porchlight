/**
 * Check that a full-length render holds its memory.
 *
 * Chunking should make peak memory independent of track length, so a 90-minute
 * render costs no more than a 20-minute one. This drives a real browser through
 * a real render into a real file and reports what the tab used, including the
 * audio buffers that never show up in `performance.memory`. It prints the idle
 * baseline, the peak, and the difference between them, and exits nonzero if the
 * render itself cost more than 100 MB.
 *
 *   npx tsx scripts/memory-check.ts            # 60 minutes
 *   npx tsx scripts/memory-check.ts --minutes 20
 */

import { execFileSync } from "node:child_process";

import { chromium } from "playwright";

import { startServer, stopServer } from "../tests/app-server";

const LIMIT_MB = 100;

/**
 * Resident memory of the tab, in megabytes.
 *
 * `performance.memory` only counts the JavaScript heap, and a render is
 * dominated by audio buffers that live outside it, so the number has to come
 * from the operating system. Chrome splits itself across processes, and the one
 * that holds the page is the renderer, so that is the one measured here.
 * Browser and GPU processes are excluded because they are the same whether a
 * render is happening or not.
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

function arg(name: string, fallback: string): string {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 && process.argv[index + 1] ? process.argv[index + 1] : fallback;
}

async function main(): Promise<void> {
  const minutes = Number(arg("minutes", "60"));
  // Segment length, in seconds. Omitted means the shipping default.
  const chunk = arg("chunk", "");
  const baseUrl = await startServer();
  // launchServer rather than launch, because only a BrowserServer hands back
  // the process whose memory we want to watch.
  // --expose-gc lets the page collect between segments, so what we sample is
  // memory the render is holding rather than garbage awaiting collection.
  const server = await chromium.launchServer({ args: ["--js-flags=--expose-gc"] });
  const browser = await chromium.connect(server.wsEndpoint());
  const context = await browser.newContext();
  const page = await context.newPage();

  page.on("console", (message) => {
    if (message.type() === "error") console.error("  page error:", message.text());
  });

  const query = `mode=memory&minutes=${minutes}${chunk ? `&chunk=${chunk}` : ""}`;
  await page.goto(`${baseUrl}/bench?${query}`, { waitUntil: "networkidle" });

  const isolated = await page.evaluate(() => crossOriginIsolated);
  console.log(`cross-origin isolated: ${isolated}`);
  if (!isolated) {
    console.log("  (without isolation only the JS heap can be measured, which understates it)");
  }

  const browserPid = server.process().pid;
  if (!browserPid) throw new Error("could not find the browser process");
  // Let the page settle before taking the baseline.
  await page.waitForTimeout(1500);
  const baselineMb = rendererRssMb(browserPid);
  console.log(`baseline: ${baselineMb.toFixed(1)} MB in the tab's renderer process`);

  console.log(`rendering ${minutes} minutes…`);
  await page.click("#bench-run");

  let peakMb = baselineMb;
  let lastProgress = "";
  const deadline = Date.now() + 45 * 60_000;
  while (Date.now() < deadline) {
    const status = await page.textContent("#bench-status");
    const rss = rendererRssMb(browserPid);
    if (rss > peakMb) peakMb = rss;
    if (status === "done") break;
    const progress = (await page.textContent("#memcheck-progress")) ?? "";
    if (progress && progress !== lastProgress) {
      lastProgress = progress;
      process.stdout.write(`\r  ${progress}  ·  ${rss.toFixed(0)} MB resident, peak ${peakMb.toFixed(0)} MB     `);
    }
    await page.waitForTimeout(1500);
  }
  process.stdout.write("\n");

  const rows = await page.$$eval("main ul li", (items) => items.map((item) => item.textContent ?? ""));
  const failure = await page.textContent("main pre").catch(() => null);
  if (failure) console.error(`\n${failure}`);
  for (const row of rows) console.log(`  ${row}`);

  const finished = rows.some((row) => row.startsWith("peak memory") || row.startsWith("render"));

  await context.close();
  await browser.close();
  await server.close();
  await stopServer();

  if (!finished) {
    console.error("\nthe render did not finish");
    process.exit(1);
  }

  const cost = peakMb - baselineMb;
  console.log(`\npeak renderer memory: ${peakMb.toFixed(1)} MB (${cost.toFixed(1)} MB above an idle tab)`);
  const ok = cost < LIMIT_MB;
  console.log(`${ok ? "PASS" : "FAIL"}: the render itself cost ${cost.toFixed(1)} MB against a ${LIMIT_MB} MB budget`);
  process.exit(ok ? 0 : 1);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
