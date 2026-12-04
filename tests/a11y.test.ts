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

  /**
   * Every page, not just the studio.
   *
   * The guarantee is product-wide and the controls are no longer only in the
   * studio: the radio's transport and station picker are on the landing page,
   * and a shared track page is a stranger's first contact with the product.
   */
  for (const target of PAGES) {
  it(`gives every interactive target on the ${target.name} page at least 24 by 24 pixels`, async () => {
    const page = await open(target.path);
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

        /**
         * WCAG 2.2's own exception, written narrowly.
         *
         * 2.5.8 exempts a target "in a sentence or block of text", because a
         * link inside a paragraph is as tall as the line it sits on and making
         * it taller would break the paragraph. That is a real exception and it
         * is also an easy hole, so it is drawn tightly: the element has to
         * still be laid out inline, and its parent has to hold text that is
         * not the link. A row of navigation links fails both and gets no
         * exemption; `Open the studio` in the middle of a sentence gets one.
         */
        const inSentence = (element: Element): boolean => {
          if (element.tagName !== "A") return false;
          if (getComputedStyle(element).display !== "inline") return false;
          const parent = element.parentElement;
          if (!parent) return false;
          const other = (parent.textContent ?? "").replace(element.textContent ?? "", "").trim();
          return other.length > 0;
        };

        return Array.from(document.querySelectorAll(selector))
          .filter((element) => {
            const style = getComputedStyle(element);
            if (style.display === "none" || style.visibility === "hidden") return false;
            // Visually hidden helpers are not pointer targets.
            if (element.closest(".sr-only") || element.classList.contains("sr-only")) return false;
            if (inSentence(element)) return false;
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
  }

  /**
   * The theme toggle is a control, not a decoration.
   *
   * It has to be reachable and operable from the keyboard alone, and it has to
   * say what it did: the button's own label changes as a consequence of the
   * press, and a changed label is not reliably read back, so the state is
   * announced separately.
   */
  it("switches theme from the keyboard and says which one it is", async () => {
    const page = await open("/", "light");
    try {
      let reached = false;
      for (let i = 0; i < 20 && !reached; i++) {
        await page.keyboard.press("Tab");
        reached = await page.evaluate(
          () => document.activeElement?.textContent?.includes("Switch to the") ?? false,
        );
      }
      expect(reached, "the toggle is reachable by Tab").toBe(true);

      await page.keyboard.press("Enter");
      await page.waitForFunction(() => document.documentElement.dataset.theme === "dark");

      const announced = await page.evaluate(() => {
        const regions = Array.from(document.querySelectorAll("[aria-live]"));
        return regions.map((region) => region.textContent?.trim() ?? "");
      });
      expect(announced.some((text) => /dark theme/i.test(text))).toBe(true);
    } finally {
      await page.close();
    }
  }, 120_000);

  /**
   * Movement can be stopped from the page itself.
   *
   * The picture on the landing page moves for as long as the page is open,
   * and WCAG 2.2.2 asks that anything which does that can be paused by the
   * person looking at it. The system's reduced-motion setting is not that:
   * most people do not know it exists. So there is a button, it says it is
   * pressed, the picture stops changing, and the choice is still in force
   * after a reload.
   */
  it("pauses everything that moves from a button on the page", async () => {
    const page = await open("/");
    try {
      const picture = () => page.evaluate(
        () => (document.querySelector("main canvas") as HTMLCanvasElement).toDataURL(),
      );
      const button = page.getByRole("button", { name: "Pause movement" });
      await button.click();
      expect(await button.getAttribute("aria-pressed")).toBe("true");

      await page.waitForTimeout(400);
      const before = await picture();
      await page.waitForTimeout(1500);
      expect(await picture()).toBe(before);

      await page.reload({ waitUntil: "networkidle" });
      expect(await page.evaluate(() => document.documentElement.dataset.motion)).toBe("still");
    } finally {
      // The context is shared, and so is its storage: leave it as it was found.
      await page.evaluate(() => localStorage.removeItem("porchlight-motion"));
      await page.close();
    }
  }, 120_000);

  /**
   * The words are available in an ordinary typeface.
   *
   * A face made of squares is the look of the thing and is also harder to
   * read than a plain one. The easy-read button swaps it everywhere at once,
   * and keeps it swapped.
   */
  it("offers every word in a plain typeface", async () => {
    const page = await open("/guide");
    try {
      const face = () => page.evaluate(
        () => getComputedStyle(document.querySelector("h1") as Element).fontFamily,
      );
      expect(await face()).toMatch(/pixel/i);

      const button = page.getByRole("button", { name: "Easy-read text" });
      await button.click();
      expect(await button.getAttribute("aria-pressed")).toBe("true");
      expect(await face()).not.toMatch(/pixel/i);

      await page.reload({ waitUntil: "networkidle" });
      expect(await face()).not.toMatch(/pixel/i);
    } finally {
      await page.evaluate(() => localStorage.removeItem("porchlight-font"));
      await page.close();
    }
  }, 120_000);

  /**
   * The hero holds still when it has been asked to.
   *
   * The picture is the one thing in the product that moves before anybody
   * presses anything — clouds, weather, the record — so it is the one most
   * likely to be forgotten when the reduced-motion rule is written. A
   * `prefers-reduced-motion` media query cannot cover it: the movement is a
   * script repainting a canvas, not a CSS transition, so the script has to
   * paint one still frame instead and this checks that it does.
   */
  it("holds the hero still under reduced motion", async () => {
    const still = await browser.newContext({
      viewport: { width: 1280, height: 900 },
      reducedMotion: "reduce",
    });
    const page = await still.newPage();
    try {
      await page.goto(`${url}/`, { waitUntil: "networkidle", timeout: 60_000 });
      const frame = () => page.evaluate(() => ({
        // The picture is pixels, so the picture itself is what is compared.
        picture: (document.querySelector("main canvas") as HTMLCanvasElement | null)?.toDataURL(),
        meters: Array.from(document.querySelectorAll("[data-meter]"))
          .map((bar) => (bar as HTMLElement).style.transform).join(),
      }));
      const before = await frame();
      await page.waitForTimeout(1500);
      expect(await frame()).toEqual(before);
      // Still at rest rather than at zero: a hero that is not moving should
      // still look like a hero, with its meters up and its picture painted.
      expect(before.meters).toContain("scaleY(");
      expect(before.picture?.length ?? 0).toBeGreaterThan(2000);
    } finally {
      await still.close();
    }
  }, 120_000);

  /**
   * What the radio says, and how often it says it.
   *
   * A polite region that is rewritten on every press turns four skips into
   * four announcements queued behind each other, and a station left playing
   * into a reader that never stops talking. The throttle is the thing being
   * checked here: press repeatedly, and one sentence should survive.
   */
  it("throttles what the radio announces", async () => {
    const page = await open("/");
    try {
      const region = page.locator("p[aria-live='polite'][aria-atomic='true']");
      await expect.poll(() => region.count(), { timeout: 10_000 }).toBeGreaterThan(0);

      const skip = page.getByRole("button", { name: "Skip" });
      const seen = new Set<string>();
      for (let i = 0; i < 5; i++) {
        await skip.click();
        seen.add((await region.first().textContent()) ?? "");
        await page.waitForTimeout(120);
      }
      // Five presses inside a two-second window, and the region has not been
      // rewritten five times.
      expect(seen.size).toBeLessThanOrEqual(2);
    } finally {
      await page.close();
    }
  }, 120_000);
});
