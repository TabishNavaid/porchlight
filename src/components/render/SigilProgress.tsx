"use client";

/**
 * The track's mark, drawing itself in as the file is written.
 *
 * The rings reveal in order, each over its own slice of the progress, so the
 * mark is a readout as well as an identity — glance at it and you know roughly
 * how far along the render is without reading a number. When it is complete the
 * mark is complete, which is a better finish than a bar reaching the right-hand
 * end and disappearing.
 */

import { arcPath, sigil, sigilTint } from "@/components/SeedSigil";

export function SigilProgress({
  seed,
  packId,
  progress,
  size = 96,
  label,
}: {
  seed: number;
  packId: string;
  /** 0-1. */
  progress: number;
  size?: number;
  label?: string;
}) {
  const shape = sigil(seed);
  const tint = sigilTint(packId, seed);
  const done = Math.max(0, Math.min(1, progress));
  const parts = shape.arcs.length + 1;

  /** How much of element `i` has been drawn, 0-1. */
  const share = (i: number) => Math.max(0, Math.min(1, done * parts - i));

  return (
    <svg
      viewBox="0 0 100 100"
      width={size}
      height={size}
      style={{ color: tint }}
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      fill="none"
      stroke="currentColor"
    >
      {/* The finished mark, faint, so the shape it is heading for is visible. */}
      <g opacity={0.14}>
        {shape.arcs.map((arc) => (
          <path key={arc.r} d={arcPath(arc)} strokeWidth={arc.weight} strokeLinecap="round" />
        ))}
      </g>

      {shape.arcs.map((arc, i) => {
        const drawn = share(i);
        if (drawn <= 0) return null;
        return (
          <g key={arc.r}>
            <path
              d={arcPath(arc)}
              strokeWidth={arc.weight}
              strokeLinecap="round"
              opacity={0.5 + i * 0.14}
              pathLength={1}
              strokeDasharray={1}
              strokeDashoffset={1 - drawn}
            />
            {arc.node && drawn >= 1 ? (
              <circle cx={arc.node[0]} cy={arc.node[1]} r={arc.weight * 0.85} fill="currentColor" stroke="none" />
            ) : null}
          </g>
        );
      })}

      {/* The centre lands last: the mark is only itself once the file is whole. */}
      <circle
        cx={50}
        cy={50}
        r={shape.centre * share(shape.arcs.length)}
        fill="currentColor"
        stroke="none"
      />
    </svg>
  );
}
