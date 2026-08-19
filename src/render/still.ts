/**
 * The picture that goes in the MP4.
 *
 * The default is the track's own seed sigil on the dusk ground. That mark is
 * derived from the same number that generated the audio, so passing someone a
 * seed reproduces both the music and the mark. A caller can supply its own
 * image instead, which simply replaces it.
 *
 * Drawn by rasterising the SVG `SeedSigil` builds, rather than reimplementing
 * the geometry on a canvas. This module used to hold its own copy of the
 * drawing loop, which is the drift the comment was written to warn about; it
 * now calls `sigilSvg`, so the video, the page and the link preview resolve the
 * same parts.
 */

import { sigilSvg, SIGIL_TINT_DEFAULT } from "@/components/SeedSigil";

/** 1080p. The mark is line art, so the file costs almost nothing at this size. */
export const STILL_WIDTH = 1920;
export const STILL_HEIGHT = 1080;

/**
 * The ground the mark sits on, and the one surface that does not follow the
 * theme.
 *
 * This is a frame of video. It leaves the app and plays inside somebody else's
 * player, with no idea what theme they are reading in and no way to be asked
 * later, so it commits to one — the dark theme's deepest ground, because that
 * is what an hour of lofi under a still image looks like everywhere it is
 * watched. The mark keeps its dark tint for the same reason.
 */
const GROUND = "#0e0a14";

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

  const svg = sigilSvg(options.seed, options.tint ?? SIGIL_TINT_DEFAULT);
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
