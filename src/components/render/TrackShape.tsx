"use client";

/**
 * Two waveforms, one over the other: what the track will be, and what has been
 * written so far.
 *
 * The outline underneath is `composeBar` over every sampled bar, summed over
 * what is sounding in it, which gives the whole shape of the track before a
 * single sample exists. The solid one on top is the real thing: max-abs
 * envelopes off the renderer, a hundred and twenty-eight points per segment,
 * appended as each segment lands.
 *
 * Showing both is better than either. The outline alone is a promise; the
 * written audio alone gives you no idea how much is left or what is coming.
 */

import { useMemo } from "react";

import { composeBar } from "@/engine/compose";
import { getArrangement, timeAtBar } from "@/engine/sections";
import { getMood } from "@/engine/moods";
import type { TrackSpec } from "@/engine/spec";

/** Cap on how many bars we sample, so a ninety-minute track costs the same. */
const SAMPLES = 220;

interface Shape {
  energy: number[];
  sections: { at: number; width: number; label: string; rest: boolean }[];
}

function buildShape(spec: TrackSpec): Shape {
  const arrangement = getArrangement(spec);
  const bars = arrangement.totalBars;
  const stride = Math.max(1, Math.floor(bars / SAMPLES));
  const energy: number[] = [];

  let peak = 0;
  for (let bar = 0; bar < bars; bar += stride) {
    const at = composeBar(spec, bar, arrangement);
    const sum = (notes: { vel: number }[], weight: number) =>
      notes.reduce((total, note) => total + note.vel, 0) * weight;
    const value =
      sum(at.keys, 0.8) + sum(at.bass, 0.7) + sum(at.melody, 0.6) + sum(at.drums, 0.5);
    energy.push(value);
    if (value > peak) peak = value;
  }

  const total = arrangement.totalSeconds || 1;
  return {
    energy: energy.map((v) => (peak > 0 ? v / peak : 0)),
    sections: arrangement.sections.map((section) => ({
      at: timeAtBar(arrangement, section.startBar) / total,
      width: (section.endTime - section.startTime) / total,
      label: getMood(section.moodId).label,
      rest: section.rest,
    })),
  };
}

export function TrackShape({
  spec,
  progress,
  active,
  peaks,
  className,
}: {
  spec: TrackSpec;
  /** 0-1. How much of the track has been written. */
  progress: number;
  active: boolean;
  /** Real envelope of the written audio. Empty before anything is on disk. */
  peaks?: Float32Array;
  className?: string;
}) {
  const shape = useMemo(() => buildShape(spec), [spec]);
  const width = 1000;
  const mid = 54;
  const step = width / Math.max(1, shape.energy.length - 1);

  // One filled envelope, mirrored, as a single path. Cheaper than a bar per
  // sample and it reads as one continuous object rather than a histogram.
  const top = shape.energy.map((v, i) => `${(i * step).toFixed(1)},${(mid - v * 44).toFixed(1)}`);
  const bottom = [...shape.energy].reverse().map((v, i) =>
    `${(width - i * step).toFixed(1)},${(mid + v * 44).toFixed(1)}`);
  const path = `M${top.join(" L")} L${bottom.join(" L")} Z`;

  // The written envelope spans only the part of the track that exists, so it
  // is laid out against `progress` rather than across the whole width.
  const written = peaks && peaks.length > 1
    ? (() => {
      let peak = 0;
      for (const v of peaks) if (v > peak) peak = v;
      const scale = peak > 0 ? 1 / peak : 0;
      const span = width * Math.max(0, Math.min(1, progress));
      const dx = span / (peaks.length - 1);
      const up = Array.from(peaks, (v, i) => `${(i * dx).toFixed(1)},${(mid - v * scale * 44).toFixed(1)}`);
      const down = Array.from(peaks, (v, i) =>
        `${(span - i * dx).toFixed(1)},${(mid + peaks[peaks.length - 1 - i] * scale * 44).toFixed(1)}`);
      return `M${up.join(" L")} L${down.join(" L")} Z`;
    })()
    : null;

  const clipId = `shape-fill-${spec.seed >>> 0}`;

  return (
    <figure className={className}>
      <svg viewBox={`0 0 ${width} 108`} preserveAspectRatio="none" className="h-full w-full" role="img"
        aria-label={`Shape of the track: ${shape.sections.length} sections, ${Math.round(progress * 100)} per cent written`}>
        <defs>
          <clipPath id={clipId}>
            <rect x={0} y={0} width={width * Math.max(0, Math.min(1, progress))} height={108} />
          </clipPath>
        </defs>

        {/* Section bands, so a mood change is visible before you hear it. */}
        {shape.sections.map((section) => (
          <rect
            key={section.at}
            x={section.at * width}
            y={0}
            width={Math.max(1, section.width * width - 1)}
            height={108}
            className={section.rest ? "fill-void" : "fill-room"}
            opacity={section.rest ? 0.85 : 0.5}
          />
        ))}

        {/* The whole track, dim, so what is coming stays visible alongside what
            is already done. */}
        <path d={path} className="fill-bone-faint" opacity={written ? 0.2 : 0.16} />
        {/* What is actually on disk. Falls back to the outline before the first
            segment lands, so the stage is never blank. */}
        {written ? (
          <path d={written} className={active ? "fill-sage" : "fill-lamp"} opacity={0.85} />
        ) : (
          <path d={path} className={active ? "fill-sage" : "fill-lamp"} opacity={0.75} clipPath={`url(#${clipId})`} />
        )}

        {progress > 0 && progress < 1 ? (
          <line
            x1={progress * width}
            x2={progress * width}
            y1={0}
            y2={108}
            className="stroke-lamp"
            strokeWidth={2}
            vectorEffect="non-scaling-stroke"
          />
        ) : null}
      </svg>
    </figure>
  );
}
