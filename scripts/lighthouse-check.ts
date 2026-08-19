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
const PAGES = ["/", "/studio", "/render", "/library", "/guide", "/t/9b4ea28f?style=felt-piano"];
const CATEGORIES = ["performance", "accessibility", "best-practices", "seo"] as const;

interface Report {
  categories: Record<string, { score: number | null; title: string }>;
  audits: Record<string, { score: number | null; title: string; scoreDisplayMode: string }>;
}

function run(path: string, theme: string): Report {
  const output = "/tmp/porchlight-lighthouse.json";
  execFileSync(
    "npx",
    [
      "lighthouse",
      `${BASE_URL}${path}${path.includes("?") ? "&" : "?"}theme=${theme}`,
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

  /**
   * Warm every route before measuring any of them.
   *
   * The first request to a route pays for work the rest do not, and Lighthouse
   * charges whichever page happens to go first for it. Measured on the landing
   * page: 69 cold against 96 on the next run of the same build, which reads as
   * a regression and is the server starting up. Two passes over the list costs
   * a few seconds and removes the ordering from the result.
   */
  for (let pass = 0; pass < 2; pass++) {
    for (const path of PAGES) {
      execFileSync("curl", ["-s", "-o", "/dev/null", `${BASE_URL}${path}`], { stdio: "ignore" });
    }
  }

  for (const theme of ["light", "dark"]) {
  for (const path of PAGES) {
    const report = run(path, theme);
    const scores = CATEGORIES.map((category) => {
      const score = Math.round((report.categories[category]?.score ?? 0) * 100);
      if (score < THRESHOLD) failed = true;
      return `${category} ${String(score).padStart(3)}`;
    });
    console.log(`${theme.padEnd(6)} ${path.split("?")[0].padEnd(12)} ${scores.join("   ")}`);

    // Name the audits that failed, rather than only the score.
    const misses = Object.values(report.audits)
      .filter((audit) => audit.scoreDisplayMode === "binary" && audit.score === 0)
      .map((audit) => audit.title);
    if (misses.length > 0) {
      for (const miss of misses.slice(0, 6)) console.log(`           · ${miss}`);
    }
  }
  }

  console.log(`\n${failed ? "FAIL" : "PASS"}: every category at or above ${THRESHOLD}`);
  process.exit(failed ? 1 : 0);
}

main();
