/**
 * The mark's colour has to carry the pack, and carry it distinguishably.
 *
 * Hue is the sigil's second dimension: geometry alone leaves average marks
 * resembling each other, and the fix was to separate them by colour rather than
 * by breaking the family the geometry establishes. That only works while the
 * colours are actually far apart, and "far apart" is a number — ΔE00, the
 * measure of how different two colours look, not how different their hex codes
 * are. Two tints can differ in every digit and be indistinguishable.
 *
 * The original eight chord-bank tints manage 6.5 at their closest. That is the
 * floor here, because fourteen packs in the same warm band is a harder problem
 * than eight and shipping it worse would be a regression nobody could see in a
 * diff.
 */

import { describe, expect, it } from "vitest";

import { SIGIL_TINTS, sigilTint } from "@/components/SeedSigil";
import { hexToLab, deltaE00 } from "@/lib/colour";
import { MOOD_IDS } from "@/engine/moods";
import { PACKS } from "@/styles";

/** What the eight chord-bank tints manage at their closest. */
const FLOOR = 6.5;

describe("pack tints", () => {
  it("gives every pack its own tint", () => {
    for (const pack of PACKS) {
      expect(SIGIL_TINTS[pack.id], `${pack.name} has no tint`).toBeDefined();
    }
  });

  it("keeps the fourteen at least as far apart as the eight chord banks are", () => {
    const labs = PACKS.map((pack) => ({ name: pack.name, lab: hexToLab(SIGIL_TINTS[pack.id]) }));
    let worst = Infinity;
    let pair = "";
    for (let i = 0; i < labs.length; i++) {
      for (let j = i + 1; j < labs.length; j++) {
        const distance = deltaE00(labs[i].lab, labs[j].lab);
        if (distance < worst) {
          worst = distance;
          pair = `${labs[i].name} / ${labs[j].name}`;
        }
      }
    }
    expect(worst, `closest pair is ${pair} at ${worst.toFixed(1)}`).toBeGreaterThanOrEqual(FLOOR);
  });

  /**
   * The band is what makes fourteen colours read as one family under one lamp
   * rather than as a palette. Measured on the original eight and held here.
   */
  it("keeps every tint inside the warm band the lamp lives in", () => {
    for (const pack of PACKS) {
      const [L, a, b] = hexToLab(SIGIL_TINTS[pack.id]);
      const chroma = Math.hypot(a, b);
      const hue = ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360;
      expect(L, `${pack.name} lightness`).toBeGreaterThanOrEqual(68);
      expect(L, `${pack.name} lightness`).toBeLessThanOrEqual(92);
      expect(chroma, `${pack.name} chroma`).toBeGreaterThanOrEqual(12);
      expect(chroma, `${pack.name} chroma`).toBeLessThanOrEqual(48);
      expect(hue, `${pack.name} hue`).toBeGreaterThanOrEqual(40);
      expect(hue, `${pack.name} hue`).toBeLessThanOrEqual(106);
    }
  });

  it("still has a colour for a spec that belongs to no pack", () => {
    for (const moodId of MOOD_IDS) {
      expect(SIGIL_TINTS[moodId], `${moodId} lost its tint`).toBeDefined();
    }
  });

  it("shifts lightness by seed so a batch of one style is not one colour", () => {
    const shades = new Set([1, 2, 3, 4, 5, 6, 7, 8].map((seed) => sigilTint("chillhop", seed)));
    expect(shades.size).toBeGreaterThan(1);
  });
});
