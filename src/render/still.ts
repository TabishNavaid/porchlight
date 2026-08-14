/**
 * The picture that goes in the MP4.
 *
 * The default is the track's own seed sigil on the dusk ground. That mark is
 * derived from the same number that generated the audio, so passing someone a
 * seed reproduces both the music and the mark. A caller can supply its own
 * image instead, which simply replaces it.
 *
 * Drawn by rasterising the same SVG that `SeedSigil` renders, rather than
 * reimplementing the geometry on a canvas. A second drawing path would let the
 * video and the page drift apart with nothing to catch it, and that matters
 * more once the mark is animated into a looping clip.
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
 * Exported because an `<img>` cannot load a React element and the video path
 * needs frames of it. The markup is self-contained (no CSS variables, no
 * external font) because it has to render inside an image decoder that has no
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
 * Browser only: it needs an image decoder and a canvas. The SVG goes in as a
 * data URL rather than a blob URL, because a blob URL would have to be revoked
 * and this is a single image rather than a stream of them.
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
