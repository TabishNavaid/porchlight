/**
 * Text contrast against what is actually painted.
 *
 * axe computes a background by walking the style chain, which is the right
 * answer for a flat fill and the wrong one here: every surface in this app sits
 * under a fixed grain tile, and the landing page sets its headline straight
 * onto a drawn sky with stars and clouds moving across it. None of that is in
 * any element's own background. A page can pass axe and still put 4.3:1 text
 * over a cloud.
 *
 * So this measures instead of computing. Every glyph is made transparent and
 * the page is photographed a screenful at a time; what is left in the image is
 * the background each run of text is read against, grain and falloff included.
 * For each run it samples the pixels behind it and keeps the worst one, because
 * grain is high-frequency noise and the mean is not what the eye lands on.
 *
 *   npm run contrast
 *
 * Exits nonzero if any text falls below its WCAG 2.2 AA threshold.
 */

import sharp from "sharp";
import { chromium } from "playwright";

import { startServer, stopServer } from "../tests/app-server";

const PAGES = [
  { path: "/", name: "landing" },
  { path: "/studio", name: "studio" },
  { path: "/render", name: "render queue" },
  { path: "/library", name: "library" },
  { path: "/guide", name: "guide" },
  { path: "/t/9b4ea28f?style=felt-piano&key=A&bpm=70", name: "track" },
];

const VIEWPORT = { width: 1280, height: 900 };

/** Sampled positions per line box. Enough to find the grain's worst pixel. */
const MAX_SAMPLES = 240;

/**
 * How much of each screenful repeats the one before it.
 *
 * The nav is a pill that stays at the top of the viewport, so at any scroll
 * position a strip of the page is underneath it and cannot be read. A line that
 * is covered in one screenful is skipped there (see `covered` below), and the
 * overlap is what guarantees it is photographed again, uncovered, in the next.
 * It has to be taller than the nav; it is twice that.
 */
const OVERLAP = 160;

interface TextRun {
  id: number;
  selector: string;
  text: string;
  /** Computed paint colour: `color` for HTML, `fill` for SVG text. */
  colour: [number, number, number, number];
  large: boolean;
}

/** sRGB channel to linear light. */
function linear(channel: number): number {
  const c = channel / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function luminance(r: number, g: number, b: number): number {
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

function contrast(a: number, b: number): number {
  const [hi, lo] = a > b ? [a, b] : [b, a];
  return (hi + 0.05) / (lo + 0.05);
}

/** Semi-transparent text is only as dark as what shows through behind it. */
function composite(
  fg: [number, number, number, number],
  bg: [number, number, number],
): [number, number, number] {
  const alpha = fg[3];
  return [
    fg[0] * alpha + bg[0] * (1 - alpha),
    fg[1] * alpha + bg[1] * (1 - alpha),
    fg[2] * alpha + bg[2] * (1 - alpha),
  ];
}

/**
 * Tag every element that paints its own text, and return what it paints with.
 *
 * The tag matters: boxes are re-read at each scroll position rather than once
 * up front. Measuring once is wrong on the landing page, whose hero starts an
 * offline render on idle and reflows underneath a stale set of rectangles.
 */
async function tagTextRuns(page: import("playwright").Page): Promise<TextRun[]> {
  return page.evaluate(() => {
    const runs: {
      id: number;
      selector: string;
      text: string;
      colour: [number, number, number, number];
      large: boolean;
    }[] = [];
    let id = 0;

    // Helpers stay inlined: tsx compiles named function expressions with an
    // esbuild `__name` helper that does not exist inside the page.
    for (const element of Array.from(document.body.querySelectorAll("*"))) {
      // Only elements that paint text themselves, not their containers.
      const own = Array.from(element.childNodes)
        .filter((node) => node.nodeType === Node.TEXT_NODE)
        .map((node) => node.textContent ?? "")
        .join("")
        .trim();
      if (!own) continue;

      if (element.closest(".sr-only") || element.getAttribute("aria-hidden") === "true") continue;

      const style = getComputedStyle(element);
      if (style.display === "none" || style.visibility === "hidden") continue;
      if (parseFloat(style.opacity) < 0.999) continue;

      /**
       * SVG text is painted by `fill` rather than by `color`. Reading `color`
       * for an SVG element gives a label a colour it does not use, which
       * reports false 1.00:1 failures.
       */
      const isSvg = element.namespaceURI === "http://www.w3.org/2000/svg";
      const match = /rgba?\(([^)]+)\)/.exec(isSvg ? style.fill : style.color);
      if (!match) continue;

      const parts = match[1].split(",").map((value) => parseFloat(value));
      const colour: [number, number, number, number] = [
        parts[0], parts[1], parts[2], parts.length > 3 ? parts[3] : 1,
      ];
      if (colour[3] === 0) continue;

      const size = parseFloat(style.fontSize);
      const weight = parseInt(style.fontWeight, 10) || 400;

      const cls = typeof element.className === "string" && element.className
        ? `.${element.className.trim().split(/\s+/).slice(0, 3).join(".")}`
        : "";

      element.setAttribute("data-contrast-id", String(id));
      runs.push({
        id,
        selector: `${element.tagName.toLowerCase()}${cls}`,
        text: own.slice(0, 60),
        colour,
        large: size >= 24 || (size >= 18.66 && weight >= 700),
      });
      id += 1;
    }

    return runs;
  });
}

async function main(): Promise<void> {
  const base = await startServer();
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: VIEWPORT, deviceScaleFactor: 1 });

  let failures = 0;

  /**
   * Both themes, measured separately.
   *
   * A token that clears the threshold on one ground says nothing about the
   * other. Light and dark have different text colours over different surfaces
   * and different textures on top of them, so passing one is half an answer.
   */
  const themes = ["light", "dark"] as const;

  for (const theme of themes) {
  for (const target of PAGES) {
    const page = await context.newPage();
    await page.addInitScript((value) => {
      try { localStorage.setItem("porchlight-theme", value); } catch { /* private mode */ }
    }, theme);
    await page.goto(`${base}${target.path}`, { waitUntil: "networkidle", timeout: 60_000 });
    // The landing page loads its engine after first paint. Let it settle.
    await page.waitForTimeout(1500);

    const runs = await tagTextRuns(page);
    const byId = new Map(runs.map((run) => [run.id, run]));

    /**
     * Hide the glyphs, keep everything else. SVG text is covered separately
     * because it paints through `fill`. An underline goes with the glyphs: it
     * is drawn by the text, inside the text's own line box, and left visible
     * it is photographed as the "background" of the link it belongs to.
     */
    await page.addStyleTag({
      content: `*, *::before, *::after {
        color: transparent !important;
        -webkit-text-fill-color: transparent !important;
        text-shadow: none !important;
        text-decoration-color: transparent !important;
        caret-color: transparent !important;
      }
      svg text, svg tspan { fill: transparent !important; }`,
    });
    await page.waitForTimeout(150);

    const pageHeight = await page.evaluate(() => document.documentElement.scrollHeight);
    const worst = new Map<number, { ratio: number; at: [number, number] }>();

    /**
     * A screenful at a time rather than one full-page image. The grain, the
     * nav and the landing page's world are fixed to the viewport, so a
     * full-page capture paints them once across the whole document and asks a
     * question no reader ever asks.
     */
    for (let scroll = 0; scroll < Math.max(pageHeight, 1); scroll += VIEWPORT.height - OVERLAP) {
      await page.evaluate((top) => window.scrollTo(0, top), scroll);
      await page.waitForTimeout(100);
      const offset = await page.evaluate(() => window.scrollY);

      /**
       * Boxes are re-read here, after the scroll, in viewport coordinates, and
       * they are the text's own line boxes rather than the element's.
       *
       * The element box is the wrong shape. The "Hear it" button holds an
       * aria-hidden status dot filled with the same colour as its label, so
       * sampling the button's rectangle reads that dot as the background behind
       * the text and reports 1.0:1. A range over the element's own text nodes
       * covers the glyphs and nothing else.
       *
       * A line that something else is painted over is left out of this
       * screenful. Text under the sticky nav is not being read against the nav:
       * it is not being read at all, and measuring it reports the nav's own
       * colours as its background — 1.0:1 against the active link's pill, for
       * a paragraph that is fine. The page is asked what is on top at nine
       * points over the line, and the line counts only if every one of them is
       * the text's own element, something inside it, or something it is
       * inside. What the nav casts is another matter: its shadow is not an
       * element, so a line passing under the shadow is still measured, darkened
       * ground and all.
       *
       * Two limits, both deliberate. The hit test ignores anything with
       * `pointer-events: none`, which is what the grain is, so the grain is
       * still photographed over the text and still measured. And text that is
       * itself inert to the pointer cannot be hit-tested, so it is never
       * treated as covered. A line skipped here is seen again in the next
       * screenful's overlap; one that is covered everywhere is counted and
       * reported below rather than silently dropped.
       */
      const boxes = await page.evaluate(() => {
        const found: { id: number; x: number; y: number; width: number; height: number }[] = [];
        const range = document.createRange();

        for (const element of Array.from(document.querySelectorAll("[data-contrast-id]"))) {
          const id = Number(element.getAttribute("data-contrast-id"));
          const inert = getComputedStyle(element).pointerEvents === "none";

          for (const node of Array.from(element.childNodes)) {
            if (node.nodeType !== Node.TEXT_NODE) continue;
            if (!(node.textContent ?? "").trim()) continue;

            range.selectNodeContents(node);
            for (const whole of Array.from(range.getClientRects())) {
              /**
               * Only the part of the line that is actually on show. A line box
               * is where the text would be, and a scrolling list or a
               * truncated label cuts some of that off: the fourth station in a
               * list three rows tall has a line box that runs out through the
               * bottom of the list and over its border. Measuring the cut-off
               * part reads the border as the background of text nobody can
               * see, so the box is trimmed to every ancestor that clips.
               */
              let [left, top, right, bottom] = [whole.left, whole.top, whole.right, whole.bottom];
              for (let up = element as Element | null; up && up !== document.body; up = up.parentElement) {
                const style = getComputedStyle(up);
                if (style.overflowX === "visible" && style.overflowY === "visible") continue;
                const box = up.getBoundingClientRect();
                const [x0, y0] = [box.left + up.clientLeft, box.top + up.clientTop];
                left = Math.max(left, x0);
                top = Math.max(top, y0);
                right = Math.min(right, x0 + up.clientWidth);
                bottom = Math.min(bottom, y0 + up.clientHeight);
              }
              const rect = { left, top, bottom, width: right - left, height: bottom - top };

              if (rect.width < 2 || rect.height < 2) continue;
              if (rect.bottom <= 0 || rect.top >= window.innerHeight) continue;

              if (!inert) {
                // The top and bottom edges as well as the middle: a line that
                // is half under the nav has its middle clear and its top row
                // of pixels painted in the nav's colours.
                let covered = false;
                for (const down of [1, rect.height / 2, rect.height - 1]) {
                  const y = Math.min(window.innerHeight - 1, Math.max(0, rect.top + down));
                  for (const across of [0.1, 0.5, 0.9]) {
                    const x = Math.min(window.innerWidth - 1, Math.max(0, rect.left + rect.width * across));
                    const top = document.elementFromPoint(x, y);
                    if (top && top !== element && !element.contains(top) && !top.contains(element)) {
                      covered = true;
                    }
                  }
                }
                if (covered) continue;
              }

              found.push({ id, x: rect.left, y: rect.top, width: rect.width, height: rect.height });
            }
          }
        }

        return found;
      });
      if (boxes.length === 0) continue;

      const shot = await page.screenshot();
      const { data, info } = await sharp(shot).raw().toBuffer({ resolveWithObject: true });
      const { width, height, channels } = info;

      for (const box of boxes) {
        const run = byId.get(box.id);
        if (!run) continue;

        const left = Math.max(0, Math.round(box.x));
        const right = Math.min(width, Math.round(box.x + box.width));
        const top = Math.max(0, Math.round(box.y));
        const bottom = Math.min(height, Math.round(box.y + box.height));
        if (right - left < 1 || bottom - top < 1) continue;

        const step = Math.max(1, Math.ceil(Math.sqrt(((right - left) * (bottom - top)) / MAX_SAMPLES)));
        for (let y = top; y < bottom; y += step) {
          for (let x = left; x < right; x += step) {
            const at = (y * width + x) * channels;
            const background: [number, number, number] = [data[at], data[at + 1], data[at + 2]];
            const [r, g, b] = composite(run.colour, background);
            const ratio = contrast(
              luminance(r, g, b),
              luminance(background[0], background[1], background[2]),
            );

            const held = worst.get(box.id);
            if (!held || ratio < held.ratio) {
              worst.set(box.id, { ratio, at: [x, y + offset] });
            }
          }
        }
      }
    }

    const results = runs
      .map((run) => {
        const held = worst.get(run.id);
        return held ? { run, ratio: held.ratio, threshold: run.large ? 3 : 4.5, at: held.at } : null;
      })
      .filter((result): result is NonNullable<typeof result> => result !== null)
      .sort((a, b) => a.ratio - b.ratio);

    const short = results.filter((result) => result.ratio < result.threshold);
    failures += short.length;

    // Text that was never photographed uncovered: off-screen, zero-sized, or
    // under something in every screenful. Reported so that a new overlay
    // hiding a paragraph shows up as a number here instead of as a pass.
    const unseen = runs.length - results.length;

    console.log(
      `${`${theme} ${target.name}`.padEnd(20)} ${String(results.length).padStart(3)} runs   ` +
      `worst ${results[0] ? results[0].ratio.toFixed(2) : "n/a"}:1   ` +
      `${short.length === 0 ? "all clear" : `${short.length} below threshold`}` +
      `${unseen > 0 ? `   (${unseen} never on show)` : ""}`,
    );

    for (const result of short.slice(0, 10)) {
      console.log(
        `   ${result.ratio.toFixed(2)}:1 (needs ${result.threshold}) ` +
        `${result.run.selector} at ${result.at[0]},${result.at[1]} — "${result.run.text}"`,
      );
    }
    // The tightest passing runs, so a near miss is visible before it moves.
    for (const result of results.filter((r) => r.ratio >= r.threshold).slice(0, 3)) {
      console.log(
        `   ok ${result.ratio.toFixed(2)}:1 (needs ${result.threshold}) ` +
        `${result.run.selector} — "${result.run.text}"`,
      );
    }

    await page.close();
  }
  }

  await context.close();
  await browser.close();
  await stopServer();

  console.log(`\n${failures === 0 ? "PASS" : "FAIL"}: ${failures} text runs below their threshold`);
  process.exit(failures === 0 ? 0 : 1);
}

void main();
