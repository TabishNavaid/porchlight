import AxeBuilder from "@axe-core/playwright";
import { chromium, type Browser, type BrowserContext, type Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { baseUrl } from "./server";

/**
 * WCAG 2.2 AA, enforced as a build gate.
 *
 * These run in a real browser because half of what axe checks (contrast,
 * computed roles, whether a focus ring is visible) does not exist in a
 * simulated DOM. A violation fails the build.
 */

let browser: Browser;
let context: BrowserContext;
let url = "";

const PAGES = [
  { path: "/", name: "landing" },
  { path: "/studio", name: "studio" },
  { path: "/render", name: "render queue" },
  { path: "/library", name: "library" },
  { path: "/guide", name: "guide" },
  // A shared link is a page somebody arrives on cold, so it is gated like one.
  { path: "/t/9b4ea28f?style=felt-piano&key=A&bpm=70", name: "track" },
];

beforeAll(async () => {
  url = baseUrl();
  browser = await chromium.launch();
  // axe-core needs a context it can inject into every frame of.
  context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
}, 300_000);

afterAll(async () => {
  await context?.close();
  await browser?.close();
});

/**
 * `theme` writes the stored choice before the document runs, so the page boots
 * into that theme rather than switching after first paint.
 */
async function open(path: string, theme?: "light" | "dark"): Promise<Page> {
  const page = await context.newPage();
  if (theme) {
    await page.addInitScript((value) => {
      try { localStorage.setItem("porchlight-theme", value); } catch { /* private mode */ }
    }, theme);
  }
  await page.goto(`${url}${path}`, { waitUntil: "networkidle", timeout: 60_000 });
  return page;
}

function summarise(violations: { id: string; help: string; nodes: { target: unknown[] }[] }[]): string {
  return violations
    .map((violation) => `${violation.id}: ${violation.help}\n    ${violation.nodes.map((node) => node.target.join(" ")).join("\n    ")}`)
    .join("\n  ");
}

describe("accessibility", () => {
  /**
   * Every page in both themes.
   *
   * The two themes have different text colours over different surfaces, so a
   * colour-contrast pass in one says nothing about the other. Everything else
   * axe checks is shared, and running it twice is cheap next to missing a
   * whole theme.
   */
  for (const theme of ["light", "dark"] as const) {
    for (const target of PAGES) {
      it(`has no violations on the ${target.name} page in ${theme}`, async () => {
        const page = await open(target.path, theme);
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
  }

  /**
   * The skip link, which axe cannot judge.
   *
   * A violation scan passes the link either way, because nothing about it is
   * wrong in the DOM: it has a name, a target and a place in the order. Two
   * things break without a scan noticing. `focus:not-sr-only` can lose to a
   * hand-written `.sr-only` rule, leaving the link one pixel square while
   * focused. And `#main` needs a tabindex, or activating the link scrolls
   * without moving focus and the next Tab returns to the nav it just skipped.
   */
  /**
   * The marks paint the tint their theme was designed for.
   *
   * Nothing else here can catch this. A sigil is decorative, so axe skips it,
   * and the contrast checker reads text, so a light page painting the dark
   * tint set — which is what a root-level `--sigil-tint` produced, at 1.3:1
   * against cream — passed every gate in the build while being invisible.
   */
  for (const theme of ["light", "dark"] as const) {
    it(`paints the ${theme} sigil tints in the ${theme} theme`, async () => {
      const page = await open("/", theme);
      try {
        const marks = await page.evaluate(() => {
          return Array.from(document.querySelectorAll("[data-sigil]")).map((mark) => {
            const style = getComputedStyle(mark);
            return {
              painted: style.color,
              light: style.getPropertyValue("--sigil-light").trim(),
              dark: style.getPropertyValue("--sigil-dark").trim(),
            };
          });
        });
        expect(marks.length).toBeGreaterThan(0);

        const hex = (value: string) => {
          const [r, g, b] = value.match(/\d+/g)!.map(Number);
          return `#${[r, g, b].map((c) => c.toString(16).padStart(2, "0")).join("")}`;
        };
        for (const mark of marks) {
          expect(mark.light).not.toBe(mark.dark);
          expect(hex(mark.painted)).toBe(theme === "light" ? mark.light : mark.dark);
        }
      } finally {
        await page.close();
      }
    }, 120_000);
  }

  it("gives the keyboard a skip link that is visible and actually skips", async () => {
    const page = await open("/studio");
    try {
      await page.keyboard.press("Tab");

      const link = await page.evaluate(() => {
        const active = document.activeElement as HTMLElement;
        const box = active.getBoundingClientRect();
        return { text: active.textContent?.trim(), width: box.width, height: box.height };
      });
      expect(link.text).toBe("Skip to content");
      // A focus ring around a one-pixel box is not a visible focus indicator.
      expect(link.width).toBeGreaterThanOrEqual(80);
      expect(link.height).toBeGreaterThanOrEqual(24);

      await page.keyboard.press("Enter");
      expect(await page.evaluate(() => document.activeElement?.id)).toBe("main");

      // And the next stop is inside the content, not back at the top.
      await page.keyboard.press("Tab");
      expect(await page.evaluate(() => Boolean(document.activeElement?.closest("#main")))).toBe(true);
    } finally {
      await page.close();
    }
  }, 120_000);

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

      // The focus indicator has to be drawn, and wide enough to see.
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
         * The target is the area a pointer can hit. A radio inside a label
         * shares one target with that label, so the label is what has to meet
         * the size, rather than the thirteen-pixel dot the browser draws.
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
