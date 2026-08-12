import { chromium, type Browser, type BrowserContext } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { baseUrl } from "./server";

/**
 * The batch path, checked against what is actually on disk.
 *
 * The one thing this cannot cover is the folder dialog itself — a native picker
 * has no automation surface. Everything after it is covered, because
 * `showDirectoryPicker()` hands back a `FileSystemDirectoryHandle` and so does
 * the origin private file system, and from that point on it is the same code
 * writing through the same target. What is verified here is the part that could
 * silently break: that pressing start once produces the right number of files,
 * that each is a valid WAV of the right length, that each has a sidecar and a
 * pasteable `.txt` beside it, and that the copies got different seeds rather
 * than being the same track N times.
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

describe("render queue", () => {
  it("writes a wav and a sidecar per job from a single start", async () => {
    const page = await context.newPage();
    const failures: string[] = [];
    page.on("pageerror", (error) => failures.push(error.message));

    try {
      await page.goto(`${url}/bench?mode=queue&count=3&minutes=1`, {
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
      expect(report).toContain("3 wav, 3 json, 3 txt");
      // Batch metadata: a description and a chapter list beside every WAV, so a
      // channel's worth of tracks needs no visits to the library at all.
      expect(report).not.toContain("NO DESCRIPTION");
      expect(report).not.toContain("NO CHAPTERS");
      expect(report).toContain("distinct seeds — 3 of 3");
      expect(report).not.toContain("HEADER BAD");
      expect(report).not.toContain("OFF TARGET");
      expect(report).not.toContain("OVER");
      expect(report).not.toContain("NO SHARE URL");
      expect(report).toContain("verdict — PASS");
    } finally {
      await page.close();
    }
  }, 360_000);
});
