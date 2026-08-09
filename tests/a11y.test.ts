import AxeBuilder from "@axe-core/playwright";
import { chromium, type Browser, type BrowserContext, type Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { startServer, stopServer } from "./server";

/**
 * WCAG 2.2 AA as a gate, not a nice-to-have.
 *
 * These run in a real browser because half of what axe checks — contrast,
 * computed roles, whether a focus ring is actually visible — does not exist in
 * a simulated DOM. A violation fails the build.
 */

let browser: Browser;
let context: BrowserContext;
let baseUrl = "";

const PAGES = [
  { path: "/", name: "landing" },
  { path: "/studio", name: "studio" },
  { path: "/render", name: "render queue" },
  { path: "/library", name: "library" },
  { path: "/guide", name: "guide" },
];

beforeAll(async () => {
  baseUrl = await startServer();
  browser = await chromium.launch();
  // axe-core needs a context it can inject into every frame of.
  context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
}, 300_000);

afterAll(async () => {
  await context?.close();
  await browser?.close();
  await stopServer();
});

async function open(path: string): Promise<Page> {
  const page = await context.newPage();
  await page.goto(`${baseUrl}${path}`, { waitUntil: "networkidle", timeout: 60_000 });
  return page;
}

function summarise(violations: { id: string; help: string; nodes: { target: unknown[] }[] }[]): string {
  return violations
    .map((violation) => `${violation.id}: ${violation.help}\n    ${violation.nodes.map((node) => node.target.join(" ")).join("\n    ")}`)
    .join("\n  ");
}

describe("accessibility", () => {
  for (const target of PAGES) {
    it(`has no violations on the ${target.name} page`, async () => {
      const page = await open(target.path);
      try {
        const results = await new AxeBuilder({ page })
          .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"])
          .analyze();
        expect(summarise(results.violations)).toBe("");
      } finally {
        await page.close();
      }
    }, 120_000);
  }

  it("keeps the studio usable from the keyboard alone", async () => {
    const page = await open("/studio");
    try {
      // Tab until the play button has focus, then confirm it can be operated.
      let reached = false;
      for (let i = 0; i < 40 && !reached; i++) {
        await page.keyboard.press("Tab");
        reached = await page.evaluate(
          () => document.activeElement?.textContent?.trim() === "Play",
        );
      }
      expect(reached).toBe(true);

      // The focus indicator has to be visible, not just present.
      const outline = await page.evaluate(() => {
        const style = getComputedStyle(document.activeElement as Element);
        return { width: style.outlineWidth, style: style.outlineStyle };
      });
      expect(outline.style).not.toBe("none");
      expect(parseFloat(outline.width)).toBeGreaterThanOrEqual(2);
    } finally {
      await page.close();
    }
  }, 120_000);

  it("uses real range inputs for every fader", async () => {
    const page = await open("/studio");
    try {
      const sliders = await page.evaluate(() => {
        const ranges = Array.from(document.querySelectorAll('input[type="range"]'));
        return {
          count: ranges.length,
          allLabelled: ranges.every((input) => {
            const id = input.getAttribute("id");
            return Boolean(id && document.querySelector(`label[for="${CSS.escape(id)}"]`));
          }),
          fakes: document.querySelectorAll('[role="slider"]:not(input)').length,
        };
      });
      expect(sliders.count).toBeGreaterThanOrEqual(12);
      expect(sliders.allLabelled).toBe(true);
      expect(sliders.fakes).toBe(0);
    } finally {
      await page.close();
    }
  }, 120_000);

  it("gives every interactive target at least 24 by 24 pixels", async () => {
    const page = await open("/studio");
    try {
      const undersized = await page.evaluate(() => {
        const selector = 'button, a[href], input, select, [tabindex]:not([tabindex="-1"])';

        /**
         * The target is what you can actually click. A radio inside a label is
         * one target with that label, so it is the label that has to be big
         * enough, not the thirteen-pixel dot the browser draws.
         */
        const targetBox = (element: Element): DOMRect => {
          const label = element.closest("label");
          if (label && (element instanceof HTMLInputElement)
            && (element.type === "radio" || element.type === "checkbox")) {
            return label.getBoundingClientRect();
          }
          return element.getBoundingClientRect();
        };

        return Array.from(document.querySelectorAll(selector))
          .filter((element) => {
            const style = getComputedStyle(element);
            if (style.display === "none" || style.visibility === "hidden") return false;
            // Visually hidden helpers are not pointer targets.
            if (element.closest(".sr-only") || element.classList.contains("sr-only")) return false;
            const box = targetBox(element);
            if (box.width === 0 && box.height === 0) return false;
            return box.width < 24 || box.height < 24;
          })
          .map((element) => {
            const box = targetBox(element);
            return `${element.tagName.toLowerCase()}.${element.className.toString().slice(0, 40)} ${Math.round(box.width)}x${Math.round(box.height)}`;
          });
      });
      expect(undersized).toEqual([]);
    } finally {
      await page.close();
    }
  }, 120_000);
});
