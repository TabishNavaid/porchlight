import { mulberry32 } from "@/engine/rng";
import { hexToLab, labToHex } from "@/lib/colour";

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

/**
 * The second dimension.
 *
 * Geometry alone puts some seeds near the middle of the design space, and
 * average marks resemble each other — measured, the six closest pairs at row
 * size were dominated by two such marks. Widening the geometry would fix that
 * by breaking the family, so the separation comes from hue instead.
 *
 * Every tint sits in the warm band the lamp lives in, between about 12 and 54
 * degrees, and they vary in lightness and chroma as much as in hue so the set
 * still reads as one system under one light. The duskiest belongs to Night Bus
 * and the ashiest to Overcast, which is not a coincidence.
 *
 * TODO: key these on the style pack. FRONTEND.md §3 says the pack tints the
 * mark, and packs land in a later document; mood is the closest thing that
 * exists today and it is what callers pass.
 */
export const SIGIL_TINTS: Record<string, string> = {
  "slow-elevator": "#f0ab96",
  "wet-pavement": "#e4a077",
  "two-sugars": "#f5b671",
  "night-bus": "#c9a878",
  "late-library": "#f2ce7e",
  "paper-cranes": "#f1e2b4",
  "overcast": "#cdc7ae",
  "chalk-dust": "#dcd694",
};

export const SIGIL_TINT_DEFAULT = "#f2ce7e";

/**
 * Lightness steps within a pack.
 *
 * Hue alone leaves the common case unimproved: rendering twenty tracks of one
 * style is what this product is for, and in that batch every mark shares a hue
 * and the separation falls back to geometry. Four steps of L* inside the pack's
 * own hue give tracks somewhere else to differ without touching the geometry
 * floor or the family the hues establish.
 */
const LIGHTNESS_STEPS = [-8, -2.7, 2.7, 8];

const tintCache = new Map<string, string>();

export function sigilTint(packId?: string, seed?: number): string {
  const base = (packId && SIGIL_TINTS[packId]) || SIGIL_TINT_DEFAULT;
  if (seed === undefined) return base;

  // A hash of its own, so which step a track lands on is independent of every
  // geometry draw — two marks that came out similar are not also pushed to the
  // same lightness by sharing a prefix of the same stream.
  const step = LIGHTNESS_STEPS[(Math.imul(seed >>> 0, 0x2545f491) >>> 28) & 3];
  const key = `${base}:${step}`;
  const hit = tintCache.get(key);
  if (hit) return hit;

  const [l, a, b] = hexToLab(base);
  const shifted = labToHex([l + step, a, b]);
  tintCache.set(key, shifted);
  return shifted;
}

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

/**
 * Where an arc starts, avoiding the band that turns the mark into a face.
 *
 * A short arc sitting under the centre dot is a mouth and the dot above it
 * becomes a nose; three of the first twenty seeds came out as smileys. The fix
 * has to be a choice among the remaining positions, not a rotation applied to
 * the offending ones — rotating them all by a quarter turn piles them at one
 * angle, and measured, that cost more distinctness than the faces were worth
 * (minimum pairwise distance at row size fell from 0.329 to 0.255).
 *
 * So: eighteen of the twenty-four positions instead of all of them, sampled
 * evenly. Still on the fifteen-degree grid, because that grid is what makes a
 * shrunk sigil as distinguishable as a large one.
 */
function startAngle(r: number, sweep: number, u: number): number {
  const positions = 360 / STEP;
  // Only the inner rings make mouths, and only when the arc is short enough to
  // read as a discrete curve rather than as a ring with a notch in it.
  if (r > 24 || sweep >= 210) return quantise(u, 360);
  const allowed: number[] = [];
  for (let i = 0; i < positions; i++) {
    const from = i * STEP;
    const mid = (((from + sweep / 2) % 360) + 360) % 360;
    if (Math.abs(mid - 90) > 45) allowed.push(from);
  }
  return allowed[Math.min(allowed.length - 1, Math.floor(u * allowed.length))];
}

/**
 * Pure in `seed`. This is the whole contract.
 *
 * `faceGuard` exists so the measurement script can price what the guard costs.
 * Nothing in the app turns it off.
 */
export function sigil(seed: number, faceGuard = true): SigilShape {
  // Two throwaway draws: mulberry32 needs a moment to avalanche, and without
  // them neighbouring seeds make near-identical marks.
  const rng = mulberry32((seed >>> 0) ^ 0x9e3779b9);
  rng();
  rng();

  // Every ring draws its numbers whether or not it ends up on the mark, so
  // dropping one cannot shift what the others look like.
  const drawn = RINGS.map((r) => {
    const keep = rng() > 0.22;
    // Six steps is the floor. Below that an arc stops reading as a ring and
    // the whole mark can collapse to a few stray marks and a dot.
    const sweep = Math.max(STEP * 6, quantise(rng(), 300));
    const u = rng();
    const from = faceGuard ? startAngle(r, sweep, u) : quantise(u, 360);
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
  tint,
  label,
  className,
}: {
  seed: number;
  size?: number;
  /** A colour from `SIGIL_TINTS`. Falls back to the lamp. */
  tint?: string;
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
      style={{ color: tint ?? SIGIL_TINT_DEFAULT }}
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
