/**
 * Screenshot every page, for looking at the design side by side.
 *
 * Points at whatever dev server is already running rather than building, so it
 * is fast enough to use after every change.
 *
 *   npx tsx scripts/shots.ts [--out out/shots] [--url http://localhost:3000]
 */

import { mkdir } from "node:fs/promises";

import { chromium } from "playwright";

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

  for (const page of PAGES) {
    const tab = await context.newPage();
    await tab.goto(`${base}${page.path}`, { waitUntil: "networkidle", timeout: 60_000 });
    // Fonts and the lazy client work settle a beat after networkidle.
    await tab.waitForTimeout(900);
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
