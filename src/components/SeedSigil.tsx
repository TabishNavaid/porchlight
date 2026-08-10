import { mulberry32 } from "@/engine/rng";

/**
 * The mark a seed makes.
 *
 * Every track is a number, and the same number always produces the same music.
 * Nothing else in this category can say that, so nothing else can do this:
 * derive the track's visual identity from the number that generated its audio.
 * Send someone a seed link and they see the same mark and hear the same track.
 *
 * Drawn from the same `mulberry32` the composer uses. Angles are quantised to
 * fifteen degrees and the radii are fixed, so a sigil reads as a member of a
 * family rather than as noise — the seed chooses within a system, the way it
 * does for the music.
 */

const RINGS = [44, 34, 24, 14];
/** Chosen so the thinnest stroke still lands above half a pixel at 24px. */
const WEIGHTS = [1.8, 2.6, 3.8, 5.4];
const STEP = 15;

export interface SigilArc {
  r: number;
  from: number;
  sweep: number;
  weight: number;
  /** Where the arc ends, for the node that sits on it. */
  node: [number, number] | null;
}

export interface SigilShape {
  arcs: SigilArc[];
  spoke: { from: [number, number]; to: [number, number] } | null;
  centre: number;
}

function at(r: number, deg: number): [number, number] {
  const rad = (deg * Math.PI) / 180;
  return [50 + r * Math.cos(rad), 50 + r * Math.sin(rad)];
}

function quantise(value: number, span: number): number {
  return Math.round((value * span) / STEP) * STEP;
}

/** Pure in `seed`. This is the whole contract. */
export function sigil(seed: number): SigilShape {
  // Two throwaway draws: mulberry32 needs a moment to avalanche, and without
  // them neighbouring seeds make near-identical marks.
  const rng = mulberry32((seed >>> 0) ^ 0x9e3779b9);
  rng();
  rng();

  // Every ring draws its numbers whether or not it ends up on the mark, so
  // dropping one cannot shift what the others look like.
  const drawn = RINGS.map((r) => {
    const keep = rng() > 0.22;
    const from = quantise(rng(), 360);
    // Six steps is the floor. Below that an arc stops reading as a ring and
    // the whole mark can collapse to a few stray marks and a dot.
    const sweep = Math.max(STEP * 6, quantise(rng(), 300));
    const weight = WEIGHTS[Math.floor(rng() * WEIGHTS.length)];
    const node = rng() > 0.35 ? at(r, from + sweep) : null;
    return { keep, arc: { r, from, sweep, weight, node } as SigilArc };
  });

  // The outer and inner rings always draw, so every mark has the same
  // silhouette and the same centre of gravity, and at least three land so none
  // of them comes out empty.
  drawn[0].keep = true;
  drawn[drawn.length - 1].keep = true;
  for (let i = 1; drawn.filter((d) => d.keep).length < 3; i++) drawn[i].keep = true;
  const arcs = drawn.filter((d) => d.keep).map((d) => d.arc);

  const spokeAngle = quantise(rng(), 360);
  return {
    arcs,
    spoke: rng() > 0.45 ? { from: at(9, spokeAngle), to: at(48, spokeAngle) } : null,
    centre: 2.4 + rng() * 2.6,
  };
}

export function arcPath({ r, from, sweep }: SigilArc): string {
  const [x0, y0] = at(r, from);
  const [x1, y1] = at(r, from + sweep);
  return `M${x0.toFixed(2)} ${y0.toFixed(2)}A${r} ${r} 0 ${sweep > 180 ? 1 : 0} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
}

export function SeedSigil({
  seed,
  size = 40,
  label,
  className,
}: {
  seed: number;
  size?: number;
  /** Give it one where the mark is the track's identity; omit where it decorates. */
  label?: string;
  className?: string;
}) {
  const shape = sigil(seed);
  return (
    <svg
      viewBox="0 0 100 100"
      width={size}
      height={size}
      className={className}
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      fill="none"
      stroke="currentColor"
    >
      {shape.spoke ? (
        <line
          x1={shape.spoke.from[0]} y1={shape.spoke.from[1]}
          x2={shape.spoke.to[0]} y2={shape.spoke.to[1]}
          strokeWidth={1.6} opacity={0.4}
        />
      ) : null}
      {shape.arcs.map((arc, i) => (
        <g key={arc.r}>
          <path d={arcPath(arc)} strokeWidth={arc.weight} strokeLinecap="round" opacity={0.45 + i * 0.16} />
          {arc.node ? (
            <circle cx={arc.node[0]} cy={arc.node[1]} r={arc.weight * 0.85} fill="currentColor" stroke="none" />
          ) : null}
        </g>
      ))}
      <circle cx={50} cy={50} r={shape.centre} fill="currentColor" stroke="none" />
    </svg>
  );
}
