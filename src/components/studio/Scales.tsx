"use client";

/**
 * The spectrum, as ten columns of ten.
 *
 * The geometry is the 21st.dev `ScalesMixer`: each column bobs on a sine that
 * is phase-offset along the row, and each dot travels between a spread position
 * and a gathered one on its own offset sine, with band energy scaling both. It
 * is a good shape — it reads as one moving object rather than ten independent
 * meters, which is the failure mode of every bar-graph visualiser.
 *
 * Rewritten in our palette and off our analyser. The columns are the same six
 * bands the disc uses, stretched across ten, and everything is written to
 * element styles from one frame loop.
 */

import { useId, useRef } from "react";

import { BAND_COUNT } from "@/lib/bands";
import { useRafLoop } from "@/lib/raf";
import { usePrefersReducedMotion } from "@/studio/useStudioEngine";

const COLS = 10;
const ROWS = 10;

const sineOut = (x: number) => Math.sin((x * Math.PI) / 2);
const sineIn = (x: number) => 1 - Math.cos((x * Math.PI) / 2);
const sineInOut = (x: number) => -(Math.cos(Math.PI * x) - 1) / 2;
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

const PART_A_DUR = 1.5;
const PART_A_TO = 11;
const PART_A_STEP = 3 / (COLS - 1);
const PART_B_DUR = 1;
const SCALE_FROM = 0.133;
const SCALE_TO = 0.8;

function columnY(time: number, col: number): number {
  const local = time - col * PART_A_STEP;
  const period = PART_A_DUR * 2;
  const cyc = ((local % period) + period) % period;
  return cyc < PART_A_DUR
    ? PART_A_TO * sineInOut(cyc / PART_A_DUR)
    : PART_A_TO * sineInOut(1 - (cyc - PART_A_DUR) / PART_A_DUR);
}

function dot(time: number, col: number, row: number): [number, number] {
  const frac = row / ROWS;
  const yFrom = lerp(77, -77, frac);
  const yTo = lerp(col, -col, frac);
  const local = time - col / COLS;
  const period = PART_B_DUR * 2;
  const cyc = ((local % period) + period) % period;
  const e = cyc < PART_B_DUR ? sineOut(cyc / PART_B_DUR) : sineIn(1 - (cyc - PART_B_DUR) / PART_B_DUR);
  return [lerp(yFrom, yTo, e), lerp(SCALE_FROM, SCALE_TO, e)];
}

export function Scales({
  bands,
  running,
  className,
}: {
  bands: React.RefObject<Float32Array>;
  running: boolean;
  className?: string;
}) {
  const maskId = useId().replace(/:/g, "_");
  const reduced = usePrefersReducedMotion();
  const columns = useRef<(SVGGElement | null)[]>([]);
  const dots = useRef<(SVGCircleElement | null)[][]>(Array.from({ length: COLS }, () => []));
  const clock = useRef(50);

  useRafLoop((_, dt) => {
    if (reduced) return;
    if (running) clock.current += dt / 1000;
    const time = clock.current;

    for (let c = 0; c < COLS; c++) {
      // Ten columns off six bands: the ends of the spectrum get one column each
      // and the busy middle gets two.
      const energy = bands.current[Math.min(BAND_COUNT - 1, Math.floor((c / COLS) * BAND_COUNT))] ?? 0;
      const bob = 0.4 + energy;
      const grow = 0.5 + energy;

      const column = columns.current[c];
      if (column) column.style.transform = `translate(${c * 10}px, ${columnY(time, c) * bob}px)`;

      for (let r = 0; r < ROWS; r++) {
        const circle = dots.current[c][r];
        if (!circle) continue;
        const [y, s] = dot(time, c, r);
        circle.style.transform = `translateY(${y}px) scale(${s * grow})`;
      }
    }
  });

  return (
    <svg viewBox="0 0 98 108" className={className} aria-hidden fill="currentColor">
      <mask id={maskId}>
        <rect width="10" height="10" fill="#fff" />
      </mask>
      {Array.from({ length: COLS }, (_, c) => (
        <g
          key={c}
          ref={(el) => { columns.current[c] = el; }}
          style={{ transform: `translate(${c * 10}px, 0px)` }}
        >
          {Array.from({ length: ROWS }, (_, r) => (
            <g key={r} mask={`url(#${maskId})`} transform={`translate(0 ${r * 10})`}>
              <circle
                ref={(el) => { dots.current[c][r] = el; }}
                cx="5"
                cy="5"
                r="5"
                style={{ transformBox: "fill-box", transformOrigin: "center" }}
              />
            </g>
          ))}
        </g>
      ))}
    </svg>
  );
}
