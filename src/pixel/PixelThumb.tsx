"use client";

/**
 * A station's postcard: its world, 48 pixels by 32, holding still.
 *
 * The same painter as the big picture, on a smaller grid, so a postcard is a
 * promise the page keeps the moment the station is chosen. Painted by script,
 * so it repaints itself when day turns to night.
 */

import { useEffect, useRef } from "react";

import { Frame, paintClouds, paintFlowers, paintWorld } from "@/pixel/paint";
import { useNight } from "@/pixel/useNight";
import { worldFor } from "@/worlds";

const W = 48;
const H = 32;

export function PixelThumb({ worldId, className = "" }: { worldId: string; className?: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const night = useNight();

  useEffect(() => {
    const context = canvasRef.current?.getContext("2d");
    if (!context) return;
    const world = worldFor(worldId);
    const frame = new Frame(W, H);
    const land = paintWorld(frame, world, night);
    paintClouds(frame, world, land, 0);
    paintFlowers(frame, land, false);
    const image = context.createImageData(W, H);
    image.data.set(frame.data);
    context.putImageData(image, 0, 0);
  }, [worldId, night]);

  return (
    <canvas
      ref={canvasRef}
      width={W}
      height={H}
      aria-hidden
      className={`pixelated block w-full ${className}`}
      style={{ aspectRatio: `${W} / ${H}` }}
    />
  );
}
