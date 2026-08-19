import { mulberry32 } from "@/engine/rng";
import { hexToLab, labToHex } from "@/lib/colour";

/**
 * The mark a seed makes.
 *
 * Every track is a number, and the same number always produces the same music,
 * so the track's visual identity is derived from the number that generated its
 * audio. Send someone a seed link and they see the same mark and hear the same
 * track.
 *
 * Drawn from the same `mulberry32` the composer uses. Angles are quantised to
 * fifteen degrees and the radii are fixed, so a sigil reads as a member of a
 * family rather than as noise: the seed chooses within a system, the way it
 * does for the music.
 */

const RINGS = [44, 34, 24, 14];
/** Chosen so the thinnest stroke still lands above half a pixel at 24px. */
const WEIGHTS = [1.8, 2.6, 3.8, 5.4];
const STEP = 15;

/**
 * The second dimension the marks separate on: hue.
 *
 * Geometry alone puts some seeds near the middle of the design space, and
 * average marks resemble each other; measured, the six closest pairs at row
 * size were dominated by two such marks. Widening the geometry would fix that
 * by breaking the family, so the separation comes from hue instead.
 *
 * Every tint sits in the warm band the lamp lives in (L* 70 to 90, chroma 13 to
 * 46, Lab hue 42 to 103 degrees, measured on the original eight), and the tints
 * vary in lightness and chroma as much as in hue, so the set still reads as one
 * system under one light.
 *
 * Keyed on the style pack: a pack is the primary creative choice, so the mark
 * says which one made the track. The chord-bank keys stay underneath it,
 * because a spec built by hand in the studio belongs to no pack and still needs
 * a colour. `sigilTint` takes `packId ?? moodId` from its callers.
 *
 * The fourteen pack tints were chosen by farthest-point search inside that
 * measured band, rejecting anything the sRGB clamp moved, and they sit 8.2
 * ΔE00 apart at the closest, against 6.5 for the original eight. Chillhop keeps
 * the lamp colour itself, being the default pack. `tests/sigil.test.ts` holds
 * the floor.
 */
export const SIGIL_TINTS: Record<string, string> = {
  // The fourteen packs.
  "chillhop": "#f2ce7e",
  "bossa": "#f29276",
  "lofi-house": "#ecb8a8",
  "atmospheric-dnb": "#c5a498",
  "felt-piano": "#fddacd",
  "drone": "#ffb88f",
  "cafe-jazz": "#da9f64",
  "city-pop": "#fcc17f",
  "soul": "#ddbf9f",
  "chiptune": "#c1a875",
  "afro-lofi": "#e9e1c5",
  "haze": "#d1ca91",
  "drift": "#b4ae59",
  "halftime": "#b0ac90",

  // The chord banks, for a spec that belongs to no pack.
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
 * The same tint, moved onto a light ground.
 *
 * The table above is a band of L* 70 to 90, which is chosen to sit on a dark
 * page and is nearly invisible on a cream one. Forcing each tint down to a
 * fixed contrast ratio does fix visibility and destroys the set: every mark
 * lands at the same lightness and the closest pair falls from 8.2 to 0.4 dE00,
 * which is the same colour twice.
 *
 * So the band is mapped rather than clamped. L* 70 to 90 becomes 52 to 30, hue
 * and chroma untouched, and the order inverts so the tints carrying the most
 * light become the deepest. Measured across the fourteen packs that keeps the
 * closest pair at 8.2 dE00, matching the dark set exactly, with every mark at
 * or above 3.26:1 against the raised surface.
 */
export function sigilTintLight(tint: string): string {
  const [L, a, b] = hexToLab(tint);
  const t = Math.min(1, Math.max(0, (L - 70) / 20));
  return labToHex([52 - t * 22, a, b]);
}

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
  // geometry draw. Two marks that came out similar are then not also pushed to
  // the same lightness by sharing a prefix of the same stream.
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
 * is a choice among the remaining positions. Rotating the offending marks by a
 * quarter turn instead piles them at one angle and costs more distinctness than
 * the faces are worth: measured, minimum pairwise distance at row size falls
 * from 0.329 to 0.255.
 *
 * So: eighteen of the twenty-four positions rather than all of them, sampled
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

/**
 * The mark, resolved to what gets drawn.
 *
 * Three surfaces paint a sigil now: this component, the cassette label, and the
 * card image a shared link previews with, which is a string of SVG rather than
 * a React tree. `sigil` already guarantees they agree on the geometry; this is
 * what makes them agree on the drawing — the stroke widths, the opacity ramp
 * from the outer ring inward, and the dot that sits where an arc ends. Without
 * it the link preview slowly stops looking like the mark on the page.
 */
export interface SigilPart {
  d: string;
  width: number;
  opacity: number;
  node: [number, number] | null;
  nodeRadius: number;
}

export function sigilParts(seed: number): {
  parts: SigilPart[];
  spoke: SigilShape["spoke"];
  centre: number;
} {
  const shape = sigil(seed);
  return {
    parts: shape.arcs.map((arc, i) => ({
      d: arcPath(arc),
      width: arc.weight,
      opacity: 0.45 + i * 0.16,
      node: arc.node,
      nodeRadius: arc.weight * 0.85,
    })),
    spoke: shape.spoke,
    centre: shape.centre,
  };
}

/**
 * The mark as a standalone SVG document.
 *
 * For the card image, which is rendered outside the DOM and cannot be handed a
 * React tree, and for anywhere else that needs the mark as bytes.
 */
export function sigilSvg(seed: number, tint: string, size = 100): string {
  const { parts, spoke, centre } = sigilParts(seed);
  const body = [
    spoke
      ? `<line x1="${spoke.from[0]}" y1="${spoke.from[1]}" x2="${spoke.to[0]}" y2="${spoke.to[1]}" stroke-width="1.6" opacity="0.4"/>`
      : "",
    ...parts.map((part) => (
      `<path d="${part.d}" stroke-width="${part.width}" stroke-linecap="round" opacity="${part.opacity.toFixed(2)}"/>`
      + (part.node
        ? `<circle cx="${part.node[0].toFixed(2)}" cy="${part.node[1].toFixed(2)}" r="${part.nodeRadius}" fill="${tint}" stroke="none"/>`
        : "")
    )),
    `<circle cx="50" cy="50" r="${centre.toFixed(2)}" fill="${tint}" stroke="none"/>`,
  ].join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="${size}" height="${size}" fill="none" stroke="${tint}">${body}</svg>`;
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
  style,
}: {
  seed: number;
  size?: number;
  /** A colour from `SIGIL_TINTS`. Falls back to the lamp. */
  tint?: string;
  /** Give it one where the mark is the track's identity; omit where it decorates. */
  label?: string;
  className?: string;
  /** Merged over the tint properties, for a caller that animates the mark. */
  style?: React.CSSProperties;
}) {
  const { parts, spoke, centre } = sigilParts(seed);
  const dark = tint ?? SIGIL_TINT_DEFAULT;
  return (
    <svg
      viewBox="0 0 100 100"
      width={size}
      height={size}
      className={className}
      /*
        Both tints travel as custom properties and the stylesheet picks one, on
        this element, by `data-sigil`. Reading the theme in React instead would
        put a value the server cannot know into the first render, which is a
        hydration mismatch on every mark on the page.

        No inline `color`: an inline declaration outranks every stylesheet rule,
        so writing the tint here is writing one theme's tint permanently.
      */
      data-sigil=""
      style={{
        "--sigil-light": sigilTintLight(dark),
        "--sigil-dark": dark,
        ...style,
      } as React.CSSProperties}
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      fill="none"
      stroke="currentColor"
    >
      {spoke ? (
        <line
          x1={spoke.from[0]} y1={spoke.from[1]}
          x2={spoke.to[0]} y2={spoke.to[1]}
          strokeWidth={1.6} opacity={0.4}
        />
      ) : null}
      {parts.map((part) => (
        <g key={part.d}>
          <path d={part.d} strokeWidth={part.width} strokeLinecap="round" opacity={part.opacity} />
          {part.node ? (
            <circle cx={part.node[0]} cy={part.node[1]} r={part.nodeRadius} fill="currentColor" stroke="none" />
          ) : null}
        </g>
      ))}
      <circle cx={50} cy={50} r={centre} fill="currentColor" stroke="none" />
    </svg>
  );
}
