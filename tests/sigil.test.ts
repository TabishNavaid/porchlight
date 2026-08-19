/**
 * The mark's colour has to carry the pack, and carry it distinguishably.
 *
 * Hue is the sigil's second dimension: geometry alone leaves average marks
 * resembling each other, so colour separates them without breaking the family
 * the geometry establishes. That only works while the colours are far apart, and
 * "far apart" is measured as ΔE00, which describes how different two colours
 * look rather than how different their hex codes are. Two tints can differ in
 * every digit and still be indistinguishable.
 *
 * The eight chord-bank tints manage 6.5 at their closest, which is the floor
 * here. Fourteen packs in the same warm band is a harder problem than eight, and
 * a smaller separation would be a regression no diff would show.
 */

import { describe, expect, it } from "vitest";

import { SIGIL_TINTS, sigilTint, sigilTintLight } from "@/components/SeedSigil";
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
   * rather than as a palette. The limits come from measuring the eight
   * chord-bank tints.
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

  /**
   * The light-mode set has to survive the same two checks.
   *
   * Both matter and they pull against each other. Every mark has to be visible
   * on a cream ground, which wants them dark, and they have to stay apart from
   * one another, which is what a single darkening target destroys.
   */
  describe("on a light ground", () => {
    const PAPER: [number, number, number] = [244, 239, 230];
    const CARD: [number, number, number] = [234, 227, 214];

    const channel = (c: number) => {
      const v = c / 255;
      return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    };
    const luminance = ([r, g, b]: [number, number, number]) =>
      0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
    const rgb = (hex: string): [number, number, number] =>
      [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
    const contrast = (hex: string, ground: [number, number, number]) => {
      const [hi, lo] = [luminance(rgb(hex)), luminance(ground)].sort((a, b) => b - a);
      return (hi + 0.05) / (lo + 0.05);
    };

    /** A mark carries meaning, so it sits under the non-text contrast rule. */
    it("keeps every mark at 3:1 against both light grounds", () => {
      for (const pack of PACKS) {
        const tint = sigilTintLight(SIGIL_TINTS[pack.id]);
        expect(contrast(tint, PAPER), `${pack.name} on paper`).toBeGreaterThanOrEqual(3);
        expect(contrast(tint, CARD), `${pack.name} on card`).toBeGreaterThanOrEqual(3);
      }
    });

    it("stays as far apart as the dark set", () => {
      const labs = PACKS.map((pack) => ({
        name: pack.name,
        lab: hexToLab(sigilTintLight(SIGIL_TINTS[pack.id])),
      }));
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
  });
});
