/**
 * Screenshot every page, for looking at the design side by side.
 *
 * Points at whatever dev server is already running rather than building, so it
 * is fast enough to use after every change.
 *
 *   npx tsx scripts/shots.ts [--out out/shots] [--url http://localhost:3000]
 */

import { mkdir } from "node:fs/promises";

import { chromium, type Page } from "playwright";

import { getMood, MOOD_IDS } from "@/engine/moods";
import { hashString } from "@/engine/rng";
import { buildSidecar, defaultTrackName, normalizeSpec, DEFAULT_SPEC } from "@/engine/spec";

/**
 * A library with nothing in it tells you nothing about how the library looks.
 * These are the records a real render would have written, built through the
 * same `buildSidecar` the renderer uses so the shapes cannot drift.
 */
function fakeLibrary() {
  const names = ["night shift", "second coffee", "the long way round", "reading week"];
  return names.map((title, i) => {
    const spec = normalizeSpec({
      ...DEFAULT_SPEC,
      seed: hashString(title),
      moodId: MOOD_IDS[(i * 3) % MOOD_IDS.length],
      bpm: getMood(MOOD_IDS[(i * 3) % MOOD_IDS.length]).bpm[0] + 2,
      minutes: [60, 30, 45, 20][i],
    });
    const renderedAt = Date.UTC(2026, 7, 4 + i, 9 + i * 3, 12);
    const durationSeconds = spec.minutes * 60 + 8;
    return {
      id: `demo-${i}`,
      name: title,
      spec,
      sidecar: buildSidecar({
        name: defaultTrackName(spec),
        spec,
        renderedAt: new Date(renderedAt).toISOString(),
        durationSeconds,
        integratedLufs: -14.18 + i * 0.03,
        truePeakDb: -1.24 - i * 0.05,
        gainAppliedDb: 3.1,
        targetLufs: -14,
      }),
      renderedAt,
      durationSeconds,
      integratedLufs: -14.18 + i * 0.03,
      truePeakDb: -1.24 - i * 0.05,
      fileName: `${defaultTrackName(spec)}.wav`,
      folderName: "Porchlight",
    };
  });
}

async function seedLibrary(page: Page): Promise<void> {
  await page.evaluate(async (tracks) => {
    await new Promise<void>((resolve, reject) => {
      const open = indexedDB.open("porchlight", 1);
      open.onupgradeneeded = () => {
        const dbi = open.result;
        if (!dbi.objectStoreNames.contains("jobs")) dbi.createObjectStore("jobs", { keyPath: "id" });
        if (!dbi.objectStoreNames.contains("tracks")) {
          dbi.createObjectStore("tracks", { keyPath: "id" }).createIndex("by-date", "renderedAt");
        }
        if (!dbi.objectStoreNames.contains("settings")) dbi.createObjectStore("settings");
      };
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const tx = open.result.transaction("tracks", "readwrite");
        for (const track of tracks) tx.objectStore("tracks").put(track);
        tx.oncomplete = () => { open.result.close(); resolve(); };
        tx.onerror = () => reject(tx.error);
      };
    });
  }, fakeLibrary());
}

const PAGES = [
  { path: "/", name: "landing" },
  { path: "/studio", name: "studio" },
  { path: "/render", name: "render" },
  { path: "/library", name: "library" },
  { path: "/guide", name: "guide" },
];

function arg(name: string, fallback: string): string {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

async function main(): Promise<void> {
  const base = arg("url", "http://localhost:3000");
  const out = arg("out", "out/shots");
  const full = process.argv.includes("--full");
  await mkdir(out, { recursive: true });

  const browser = await chromium.launch();
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 2,
  });

  /**
   * Check what is answering before photographing it.
   *
   * This script points at whatever is on port 3000, and ports get taken. It has
   * already screenshotted an unrelated Next app that grabbed 3000 after the dev
   * server died — a full page of somebody else's 404, written to `studio.png`
   * without a word of complaint. Same fault as the browser suite gating against
   * a stranger on 3100, one script along, and the same fix: ask which app.
   */
  const probe = await context.newPage();
  await probe.goto(base, { waitUntil: "domcontentloaded", timeout: 60_000 });
  const title = await probe.title();
  await probe.close();
  if (!/porchlight/i.test(title)) {
    throw new Error(
      `${base} is serving "${title}", which is not Porchlight. `
      + "Start the dev server, or pass --url with the right port.",
    );
  }

  for (const page of PAGES) {
    const tab = await context.newPage();
    await tab.goto(`${base}${page.path}`, { waitUntil: "networkidle", timeout: 60_000 });
    if (page.path === "/library") {
      await seedLibrary(tab);
      await tab.reload({ waitUntil: "networkidle" });
    }
    // Fonts and the lazy client work settle a beat after networkidle. The
    // landing page renders a passage on idle before it has anything to draw.
    await tab.waitForTimeout(page.path === "/" ? 5000 : 900);
    const path = `${out}/${page.name}.png`;
    await tab.screenshot({ path, fullPage: full });
    console.log(`  ${path}`);
    await tab.close();
  }

  await browser.close();
}

main().then(
  () => process.exit(0),
  (error) => {
    console.error(error);
    process.exit(1);
  },
);
