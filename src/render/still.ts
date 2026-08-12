/**
 * The picture that goes in the MP4.
 *
 * A still is a real decision, not a placeholder. The default is the track's own
 * seed sigil on the dusk ground, because that mark is already derived from the
 * number that generated the audio — send someone a seed and they get the same
 * music and the same mark, which is the one thing nothing sample-based can say.
 * A user-supplied image is allowed and simply replaces it.
 *
 * Drawn by rasterising the same SVG `SeedSigil` renders rather than
 * reimplementing the geometry on a canvas. That is not laziness: SPEC-V2 §10
 * step 9 animates this mark into a looping clip, and a second drawing path would
 * mean the video and the page could drift apart with nothing to catch it.
 */

import { arcPath, sigil, SIGIL_TINT_DEFAULT } from "@/components/SeedSigil";

/** 1080p. The mark is line art, so the file costs almost nothing at this size. */
export const STILL_WIDTH = 1920;
export const STILL_HEIGHT = 1080;

/** `--color-void`, the plum-black the whole product sits on. */
const GROUND = "#0d0a12";

export interface StillOptions {
  seed: number;
  /** From `sigilTint`. Falls back to the lamp. */
  tint?: string;
  width?: number;
  height?: number;
  /** Fraction of the shorter edge the mark occupies. */
  scale?: number;
}

/**
 * The sigil as standalone SVG markup.
 *
 * Exported because the video loop will want frames of it and an `<img>` cannot
 * load a React element. Deliberately self-contained — no CSS variables, no
 * external font — because it has to render inside an image decoder that has no
 * document to inherit from.
 */
export function sigilSvg({ seed, tint = SIGIL_TINT_DEFAULT }: { seed: number; tint?: string }): string {
  const shape = sigil(seed);
  const parts: string[] = [];

  if (shape.spoke) {
    parts.push(
      `<line x1="${shape.spoke.from[0]}" y1="${shape.spoke.from[1]}"`
      + ` x2="${shape.spoke.to[0]}" y2="${shape.spoke.to[1]}" stroke-width="1.6" opacity="0.4"/>`,
    );
  }
  shape.arcs.forEach((arc, i) => {
    parts.push(
      `<path d="${arcPath(arc)}" stroke-width="${arc.weight}"`
      + ` stroke-linecap="round" opacity="${0.45 + i * 0.16}"/>`,
    );
    if (arc.node) {
      parts.push(
        `<circle cx="${arc.node[0]}" cy="${arc.node[1]}" r="${arc.weight * 0.85}"`
        + ` fill="${tint}" stroke="none"/>`,
      );
    }
  });
  parts.push(`<circle cx="50" cy="50" r="${shape.centre}" fill="${tint}" stroke="none"/>`);

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="100" height="100"`
    + ` fill="none" stroke="${tint}">${parts.join("")}</svg>`;
}

/**
 * Rasterise the still to a PNG.
 *
 * Browser only — it needs an image decoder and a canvas. The SVG goes in as a
 * data URL rather than a blob URL because a blob URL has to be revoked and this
 * is one image, not a stream of them.
 */
export async function sigilStillPng(options: StillOptions): Promise<Blob> {
  const width = options.width ?? STILL_WIDTH;
  const height = options.height ?? STILL_HEIGHT;
  const scale = options.scale ?? 0.42;

  const svg = sigilSvg({ seed: options.seed, tint: options.tint });
  const image = new Image();
  image.width = 100;
  image.height = 100;
  await new Promise<void>((resolve, reject) => {
    image.onload = () => resolve();
    image.onerror = () => reject(new Error("could not rasterise the sigil"));
    image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  });

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("no 2d context");

  context.fillStyle = GROUND;
  context.fillRect(0, 0, width, height);

  const side = Math.min(width, height) * scale;
  context.drawImage(image, (width - side) / 2, (height - side) / 2, side, side);

  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) throw new Error("could not encode the still");
  return blob;
}
