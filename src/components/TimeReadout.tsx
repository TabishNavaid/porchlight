"use client";

/**
 * The timecode. Written straight to the DOM from the frame loop, for the same
 * reason as the playhead: this changes ten times a second and nothing else on
 * the page needs to re-render when it does.
 */

import { useEffect, useRef } from "react";

import type { PlayheadTarget } from "@/studio/useStudioEngine";

export function formatClock(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const minutes = Math.floor(total / 60);
  return `${minutes}:${String(total % 60).padStart(2, "0")}`;
}

export function TimeReadout({
  subscribeToFrames,
  totalSeconds,
}: {
  subscribeToFrames: (listener: (position: PlayheadTarget) => void) => () => void;
  totalSeconds: number;
}) {
  const ref = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    let last = "";
    return subscribeToFrames(({ seconds }) => {
      const text = formatClock(seconds);
      if (text === last || !ref.current) return;
      last = text;
      ref.current.textContent = text;
    });
  }, [subscribeToFrames]);

  return (
    <span className="font-mono text-sm tabular-nums text-bone-dim">
      <span ref={ref}>0:00</span>
      <span className="text-bone-faint"> / {formatClock(totalSeconds)}</span>
    </span>
  );
}
