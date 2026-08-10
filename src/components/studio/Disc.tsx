"use client";

/**
 * The disc.
 *
 * The physics is the 21st.dev player's, which is the part of that component
 * worth keeping: velocity eases toward a spin rate while the track sounds,
 * decays by 0.96 a frame when it stops so the disc coasts rather than halting,
 * and a track change fires a directional 360-degree burst that settles on a
 * cubic ease. Everything visible is written fresh — the original shipped a
 * component and four keyframes and none of the dozen classes they refer to, so
 * there was no appearance to preserve even if we wanted its generic dark card.
 *
 * The face is the seed's sigil rather than album art. There is no album; there
 * is a number, and the number is what both the mark and the music come from.
 */

import { useEffect, useRef } from "react";

import { sigil, sigilTint } from "@/components/SeedSigil";
import { useRafLoop } from "@/lib/raf";
import { usePrefersReducedMotion } from "@/studio/useStudioEngine";

const SPIN_MAX = 0.4375;
const BURST_MS = 620;

export function Disc({
  seed,
  packId,
  running,
  bands,
  size = 156,
}: {
  seed: number;
  packId: string;
  running: boolean;
  /** Six band energies, written by the frame loop. Never state. */
  bands: React.RefObject<Float32Array>;
  size?: number;
}) {
  const reduced = usePrefersReducedMotion();
  const spinRef = useRef<HTMLDivElement>(null);
  const haloRef = useRef<HTMLDivElement>(null);
  const rotation = useRef(0);
  const velocity = useRef(0);
  const burst = useRef({ from: 0, start: 0, active: false, pending: false });
  const lastSeed = useRef(seed);

  // A new seed is a new track. Which way it spins in is the only thing left of
  // "next" and "previous" — there is no playlist to move along.
  useEffect(() => {
    if (seed === lastSeed.current) return;
    burst.current.from = seed > lastSeed.current ? -360 : 360;
    burst.current.pending = true;
    lastSeed.current = seed;
  }, [seed]);

  useRafLoop((now) => {
    const el = spinRef.current;
    if (!el || reduced) return;

    if (running) velocity.current += (SPIN_MAX - velocity.current) * 0.2;
    else {
      velocity.current *= 0.96;
      if (velocity.current < 0.001) velocity.current = 0;
    }
    rotation.current += velocity.current;

    const b = burst.current;
    if (b.pending) {
      b.start = now;
      b.pending = false;
      b.active = true;
    }
    let offset = 0;
    if (b.active) {
      const t = (now - b.start) / BURST_MS;
      if (t >= 1) b.active = false;
      else offset = b.from * Math.pow(1 - t, 3);
    }
    el.style.transform = `rotate(${rotation.current + offset}deg)`;

    const halo = haloRef.current;
    if (halo) {
      // The kick lights the disc rather than moving it, so the object stays
      // still enough to read while the room around it does not.
      const low = bands.current[0] ?? 0;
      halo.style.opacity = String(0.18 + low * 0.5);
      halo.style.transform = `scale(${1 + low * 0.06})`;
    }
  });

  const shape = sigil(seed);
  const tint = sigilTint(packId, seed);

  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <div
        ref={haloRef}
        aria-hidden
        className="absolute inset-[-18%] rounded-full"
        style={{
          background: `radial-gradient(circle, ${tint}44, transparent 68%)`,
          opacity: 0.18,
        }}
      />
      <div
        ref={spinRef}
        className="absolute inset-0 rounded-full"
        style={{
          willChange: "transform",
          background:
            "radial-gradient(circle at 32% 24%, #241c31 0%, #150f1e 46%, #0c0812 100%)",
          boxShadow: "inset 0 0 0 1px rgba(242,206,126,0.09), 0 18px 44px -20px rgba(0,0,0,0.9)",
        }}
      >
        <svg viewBox="0 0 100 100" className="absolute inset-0 h-full w-full" aria-hidden>
          {/* Lathe lines. A pressed disc has grooves and they are what make the
              rotation legible at all — a smooth circle spinning looks static. */}
          {[46, 43.5, 41, 38].map((r) => (
            <circle key={r} cx={50} cy={50} r={r} fill="none" stroke="#ffffff" strokeWidth={0.25} opacity={0.05} />
          ))}
          <g stroke={tint} fill={tint} strokeLinecap="round">
            {shape.arcs.map((arc, i) => {
              const a0 = (arc.from * Math.PI) / 180;
              const a1 = ((arc.from + arc.sweep) * Math.PI) / 180;
              const r = arc.r * 0.62;
              const p = (a: number) => `${(50 + r * Math.cos(a)).toFixed(2)} ${(50 + r * Math.sin(a)).toFixed(2)}`;
              return (
                <path
                  key={arc.r}
                  d={`M${p(a0)}A${r} ${r} 0 ${arc.sweep > 180 ? 1 : 0} 1 ${p(a1)}`}
                  fill="none"
                  strokeWidth={arc.weight * 0.62}
                  opacity={0.5 + i * 0.14}
                />
              );
            })}
            <circle cx={50} cy={50} r={shape.centre * 0.62} stroke="none" />
          </g>
          {/* The spindle hole, which is the one thing that says "disc". */}
          <circle cx={50} cy={50} r={2.4} fill="#0d0a12" stroke="rgba(242,206,126,0.25)" strokeWidth={0.4} />
        </svg>
      </div>
    </div>
  );
}
