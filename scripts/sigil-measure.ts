/**
 * How confusable are two sigils?
 *
 * Rasterises every mark at inspection size (64px) and at library-row size
 * (24px) and takes the cosine distance between every pair, three ways:
 *
 *   geometry  the alpha channel alone: shape only, blind to tint
 *   rgb       premultiplied colour, the obvious way to include tint
 *   combined  geometry times hue, where hue is the angle in the CIELAB chroma
 *             plane rather than a direction in RGB
 *
 * A larger number means two marks are further apart. Each size prints min, p5,
 * median and max for the three metrics, plus ink coverage; the 24px block also
 * lists the six closest pairs by geometry with the ΔE00 between their tints.
 *
 * The three metrics disagree, and the disagreement is the point. Warm colours
 * are nearly collinear in RGB, so an RGB metric barely registers a
 * gold-to-copper shift that the eye reads instantly. Reading the RGB number
 * alone would suggest tinting achieved nothing.
 *
 *   npx tsx scripts/sigil-measure.ts
 */

import { chromium } from "playwright";

import { arcPath, sigil, sigilTint } from "@/components/SeedSigil";
import { MOOD_IDS } from "@/engine/moods";
import { hashString, seedToHex } from "@/engine/rng";
import { deltaE00, hexToLab } from "@/lib/colour";

const NAMES = [
  "3f2a91c", "porchlight", "late library", "two sugars", "night bus",
  "0", "1", "2", "deadbeef", "c0ffee", "rain on the window", "chalk dust",
  "8", "9", "a", "b", "wet pavement", "paper cranes", "slow elevator", "overcast",
];
const SIZES = [64, 24];

function svgFor(seed: number, tint: string, faceGuard = true): string {
  const s = sigil(seed, faceGuard);
  const parts: string[] = [];
  if (s.spoke) {
    parts.push(`<line x1="${s.spoke.from[0]}" y1="${s.spoke.from[1]}" x2="${s.spoke.to[0]}" y2="${s.spoke.to[1]}" stroke-width="1.6" opacity="0.4"/>`);
  }
  s.arcs.forEach((arc, i) => {
    parts.push(`<path d="${arcPath(arc)}" stroke-width="${arc.weight}" stroke-linecap="round" opacity="${(0.45 + i * 0.16).toFixed(2)}"/>`);
    if (arc.node) parts.push(`<circle cx="${arc.node[0].toFixed(2)}" cy="${arc.node[1].toFixed(2)}" r="${(arc.weight * 0.85).toFixed(2)}" fill="currentColor" stroke="none"/>`);
  });
  parts.push(`<circle cx="50" cy="50" r="${s.centre.toFixed(2)}" fill="currentColor" stroke="none"/>`);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="100" height="100" fill="none" stroke="currentColor" color="${tint}">${parts.join("")}</svg>`;
}

/* --------------------------------------------------------------- colour */

/**
 * How different two tints are, as a factor to discount geometric similarity by.
 *
 * CIEDE2000 rather than a cosine, because the separation lives in lightness as
 * well as hue and a cosine through the origin is nearly blind to lightness.
 * Normalised against 30, which is a large colour difference. That reference is
 * arbitrary, so the raw dE is reported alongside every number that uses it.
 */
const DE_REFERENCE = 30;

function colourFactor(a: string, b: string): number {
  return Math.max(0, 1 - deltaE00(hexToLab(a), hexToLab(b)) / DE_REFERENCE);
}

function summary(values: number[]) {
  const sorted = [...values].sort((x, y) => x - y);
  const at = (q: number) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];
  return { min: sorted[0], p5: at(0.05), median: at(0.5), max: sorted[sorted.length - 1] };
}

const fmt = (n: number) => n.toFixed(3).padStart(6);

async function main(): Promise<void> {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.goto("about:blank");

  // Two conditions. The second is the harder one: batch-rendering twenty tracks
  // of one style gives every mark the same hue.
  for (const condition of ["different packs", "one pack"] as const) {
    const marks = NAMES.map((name, i) => {
      const seed = /^[0-9a-f]+$/i.test(name) && name.length <= 8 ? parseInt(name, 16) >>> 0 : hashString(name);
      const pack = condition === "one pack" ? MOOD_IDS[0] : MOOD_IDS[i % MOOD_IDS.length];
      const tint = sigilTint(pack, seed);
      const guard = process.env.NO_FACE_GUARD !== "1";
      return { hex: seedToHex(seed), tint, svg: svgFor(seed, tint, guard) };
    });
    console.log(`\n########## ${condition} ##########`);

  for (const size of SIZES) {
    // Alpha and premultiplied colour for every mark, rasterised by the browser
    // so the anti-aliasing matches what a reader actually sees.
    const raster: { alpha: number[]; rgb: number[]; ink: number }[] = await page.evaluate(
      async ({ svgs, size }) => {
        const out = [];
        for (const svg of svgs) {
          const img = new Image();
          await new Promise((res, rej) => {
            img.onload = res; img.onerror = rej;
            img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
          });
          const c = document.createElement("canvas");
          c.width = size; c.height = size;
          const ctx = c.getContext("2d")!;
          ctx.clearRect(0, 0, size, size);
          ctx.drawImage(img, 0, 0, size, size);
          const d = ctx.getImageData(0, 0, size, size).data;
          const alpha: number[] = [];
          const rgb: number[] = [];
          let ink = 0;
          for (let i = 0; i < d.length; i += 4) {
            const a = d[i + 3] / 255;
            alpha.push(a);
            rgb.push((d[i] / 255) * a, (d[i + 1] / 255) * a, (d[i + 2] / 255) * a);
            ink += a;
          }
          out.push({ alpha, rgb, ink: ink / (size * size) });
        }
        return out;
      },
      { svgs: marks.map((m) => m.svg), size },
    );

    const cos = (a: number[], b: number[]) => {
      let dot = 0, na = 0, nb = 0;
      for (let i = 0; i < a.length; i++) { dot += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; }
      return dot / Math.sqrt(na * nb);
    };

    const geometry: number[] = [];
    const rgb: number[] = [];
    const combined: number[] = [];
    const pairs: { a: number; b: number; geom: number; comb: number; de: number }[] = [];

    for (let i = 0; i < marks.length; i++) {
      for (let j = i + 1; j < marks.length; j++) {
        const g = cos(raster[i].alpha, raster[j].alpha);
        const c = cos(raster[i].rgb, raster[j].rgb);
        const factor = colourFactor(marks[i].tint, marks[j].tint);
        geometry.push(1 - g);
        rgb.push(1 - c);
        combined.push(1 - g * factor);
        pairs.push({
          a: i, b: j, geom: 1 - g, comb: 1 - g * factor,
          de: deltaE00(hexToLab(marks[i].tint), hexToLab(marks[j].tint)),
        });
      }
    }

    const inks = raster.map((r) => r.ink);
    console.log(`\n=== ${size}px ${size === 64 ? "(inspection)" : "(library row)"} ===`);
    for (const [label, values] of [["geometry", geometry], ["rgb     ", rgb], ["combined", combined]] as const) {
      const s = summary(values);
      console.log(`  ${label}  min ${fmt(s.min)}   p5 ${fmt(s.p5)}   median ${fmt(s.median)}   max ${fmt(s.max)}`);
    }
    console.log(`  ink coverage ${Math.min(...inks).toFixed(3)} → ${Math.max(...inks).toFixed(3)} (${(Math.max(...inks) / Math.min(...inks)).toFixed(1)}x)`);

    if (size === 24) {
      console.log("\n  six closest by geometry, and what the tint does to them:");
      for (const p of [...pairs].sort((x, y) => x.geom - y.geom).slice(0, 6)) {
        console.log(
          `    ${marks[p.a].hex} / ${marks[p.b].hex}  geometry ${(100 * (1 - p.geom)).toFixed(0)}% similar` +
          `  ->  combined ${(100 * (1 - p.comb)).toFixed(0)}%   dE ${p.de.toFixed(1)}`,
        );
      }
      const des = pairs.map((p) => p.de).sort((x, y) => x - y);
      const identical = des.filter((d) => d < 0.5).length;
      console.log(
        `\n  ${new Set(marks.map((m) => m.tint)).size} tints across ${marks.length} marks;` +
        ` dE min ${des[0].toFixed(1)}, median ${des[Math.floor(des.length / 2)].toFixed(1)};` +
        ` ${identical} of ${des.length} pairs share a tint exactly`,
      );
    }
  }

  }
  await browser.close();
}

main().then(() => process.exit(0), (e) => { console.error(e); process.exit(1); });
