import { chromium, type Browser, type BrowserContext } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { baseUrl } from "./server";

/**
 * MP4 export, in a real browser, because there is nowhere else it can run.
 *
 * ffmpeg.wasm needs a module worker, a wasm instance and an image decoder. Node
 * has none of the three, and the parts that could break are all environmental
 * rather than algorithmic — the wrong core build, a worker URL that resolves
 * against the wrong base, a policy header that blocks the fetch. Every one of
 * those failures happens only in the browser, so the test goes there.
 *
 * Driven through `/bench?mode=video`, the same page the hour-long feasibility
 * check runs on. What it asserts is what a broken export would get wrong:
 *
 *  - the encoder loads at all, from this origin, under `require-corp`
 *  - a mounted WAV is read rather than copied, which is what makes an hour work
 *  - the output is an MP4 with `ftyp`, both tracks, and `moov` at the front
 *
 * Five minutes rather than sixty: the mount path is the same at both lengths
 * and the hour is measured by hand on the bench, where it belongs.
 */

let browser: Browser;
let context: BrowserContext;
let url = "";

beforeAll(async () => {
  url = baseUrl();
  browser = await chromium.launch();
  context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
}, 300_000);

afterAll(async () => {
  await context?.close();
  await browser?.close();
});

describe("mp4 export", () => {
  it("encodes a still and a wav into a playable file", async () => {
    const page = await context.newPage();
    const failures: string[] = [];
    page.on("pageerror", (error) => failures.push(error.message));

    try {
      await page.goto(`${url}/bench?mode=video&minutes=5`, {
        waitUntil: "networkidle",
        timeout: 60_000,
      });
      await page.click("#bench-run");
      await page.waitForFunction(
        () => document.getElementById("bench-status")?.textContent === "done",
        undefined,
        { timeout: 300_000 },
      );

      const rows = await page.$$eval("main ul li", (items) =>
        items.map((item) => item.textContent ?? ""));
      const report = rows.join("\n");

      expect(failures).toEqual([]);
      expect(report, report).not.toContain("FAILED");
      expect(report, report).toContain("ftyp ok");
      expect(report, report).toContain("moov at the front");
      expect(report, report).toContain("tracks present");
      expect(report, report).toMatch(/encoded — 5 minutes into \d/);
    } finally {
      await page.close();
    }
  }, 360_000);
});
