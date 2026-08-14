/**
 * Lighthouse over the pages people land on.
 *
 * Prints performance, accessibility, best-practices and SEO per page, names any
 * binary audit that scored zero, and exits nonzero if a category falls below 95.
 * Run it against a production build: a dev build ships unminified modules and
 * reports a performance score that means nothing.
 *
 *   npm run build && npx next start --port 3100
 *   npx tsx scripts/lighthouse-check.ts
 */

import { execFileSync } from "node:child_process";
import { readFileSync, rmSync } from "node:fs";

const BASE_URL = process.env.LIGHTHOUSE_URL ?? "http://localhost:3100";
const THRESHOLD = 95;
const PAGES = ["/", "/studio", "/render", "/library", "/guide"];
const CATEGORIES = ["performance", "accessibility", "best-practices", "seo"] as const;

interface Report {
  categories: Record<string, { score: number | null; title: string }>;
  audits: Record<string, { score: number | null; title: string; scoreDisplayMode: string }>;
}

function run(path: string): Report {
  const output = "/tmp/porchlight-lighthouse.json";
  execFileSync(
    "npx",
    [
      "lighthouse",
      `${BASE_URL}${path}`,
      "--quiet",
      "--output=json",
      `--output-path=${output}`,
      "--only-categories=" + CATEGORIES.join(","),
      '--chrome-flags=--headless=new --no-sandbox',
    ],
    { stdio: ["ignore", "ignore", "inherit"] },
  );
  const report = JSON.parse(readFileSync(output, "utf8")) as Report;
  rmSync(output, { force: true });
  return report;
}

function main(): void {
  let failed = false;

  for (const path of PAGES) {
    const report = run(path);
    const scores = CATEGORIES.map((category) => {
      const score = Math.round((report.categories[category]?.score ?? 0) * 100);
      if (score < THRESHOLD) failed = true;
      return `${category} ${String(score).padStart(3)}`;
    });
    console.log(`${path.padEnd(10)} ${scores.join("   ")}`);

    // Name the audits that failed, rather than only the score.
    const misses = Object.values(report.audits)
      .filter((audit) => audit.scoreDisplayMode === "binary" && audit.score === 0)
      .map((audit) => audit.title);
    if (misses.length > 0) {
      for (const miss of misses.slice(0, 6)) console.log(`           · ${miss}`);
    }
  }

  console.log(`\n${failed ? "FAIL" : "PASS"}: every category at or above ${THRESHOLD}`);
  process.exit(failed ? 1 : 0);
}

main();
