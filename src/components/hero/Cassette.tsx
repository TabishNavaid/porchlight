"use client";

/**
 * The hero object: a cassette, drawn rather than photographed.
 *
 * It exists because the landing page needs one thing to hold the eye, and
 * because the seed sigil needed a home. A sigil floating on a page is a logo; a
 * sigil on a cassette label is what somebody wrote on the tape, which is what it
 * actually is — the mark and the music come out of the same number.
 *
 * Nothing here animates itself. `HeroStage` owns one animation frame and writes
 * to the parts marked with `data-` attributes, so a component that renders once
 * per seed sits under a loop that runs sixty times a second without the two
 * meeting. The rest values below are also the whole picture under reduced
 * motion, which is why they are a resting state rather than a zero.
 */

import { arcPath, sigil, sigilTint, sigilTintLight } from "@/components/SeedSigil";
import { seedToHex } from "@/engine/rng";

/* The drawing is in one coordinate system; a real cassette is 1.58:1. */
const W = 400;
const H = 254;

/** Reel centres, and how far the tape wound onto a spool can reach. */
const REELS = [128, 272];
const REEL_Y = 178;
const HUB_R = 13;
const SPOOL_MIN = 17;
const SPOOL_MAX = 40;

/** Where a spool sits when nothing is playing: halfway through the tape. */
export const SPOOL_REST = 0.5;

/** The radius of the wound tape at `t` from 0 (start of side A) to 1. */
export function spoolRadius(reel: 0 | 1, t: number): number {
  const filled = reel === 0 ? 1 - t : t;
  // Tape thickness is constant, so the wound radius goes as the square root of
  // the length on the spool rather than linearly with it. Linear, the left reel
  // empties visibly faster at the start than at the end, which is backwards.
  return Math.sqrt(SPOOL_MIN ** 2 + filled * (SPOOL_MAX ** 2 - SPOOL_MIN ** 2));
}

/** Six teeth on a drive hub, as one path. */
function hubPath(): string {
  const parts: string[] = [];
  for (let i = 0; i < 6; i++) {
    const a = (i * 60 * Math.PI) / 180;
    const [dx, dy] = [Math.cos(a), Math.sin(a)];
    const [px, py] = [-dy, dx];
    const inner = 4.5;
    const outer = HUB_R - 1.5;
    const half = 2.1;
    parts.push(
      `M${(dx * inner + px * half).toFixed(2)} ${(dy * inner + py * half).toFixed(2)}`
      + `L${(dx * outer + px * half).toFixed(2)} ${(dy * outer + py * half).toFixed(2)}`
      + `L${(dx * outer - px * half).toFixed(2)} ${(dy * outer - py * half).toFixed(2)}`
      + `L${(dx * inner - px * half).toFixed(2)} ${(dy * inner - py * half).toFixed(2)}Z`,
    );
  }
  return parts.join("");
}

const HUB = hubPath();

export function Cassette({
  seed,
  name,
  styleName,
  packId,
  className,
}: {
  seed: number;
  /** What is written on the label. */
  name: string;
  /** The style pack, written under the name in small type. */
  styleName: string;
  packId?: string;
  className?: string;
}) {
  const shape = sigil(seed);
  /**
   * The label is a cream sticker in both themes, so the mark on it always takes
   * the light tint. Letting it follow the theme would paint a tint chosen for a
   * dark page onto a cream label, at about 1.4:1.
   */
  const tint = sigilTintLight(sigilTint(packId, seed));
  const hex = seedToHex(seed);

  return (
    <div className={`relative @container ${className ?? ""}`}>
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full" aria-hidden>
      {/*
        The object's own shadow, and the one thing on the shell that moves: it
        swells with the low band, so the cassette lifts off the page on the kick
        rather than a light being switched on somewhere.
      */}
      <ellipse
        data-lift
        cx={W / 2} cy={H - 2} rx={W * 0.42} ry={10}
        fill="var(--deck-shell)" opacity={0.16}
      />

      <rect x={0} y={0} width={W} height={H} rx={12} fill="var(--deck-shell)" />
      <rect
        x={1} y={1} width={W - 2} height={H - 2} rx={11}
        fill="none" stroke="var(--deck-shell-lit)" strokeWidth={2} opacity={0.75}
      />
      <rect
        x={7} y={7} width={W - 14} height={H - 14} rx={8}
        fill="none" stroke="var(--deck-shell-dim)" strokeWidth={1.5}
      />

      {/* Five screws, where a cassette has five screws. */}
      {[[15, 15], [W - 15, 15], [15, H - 15], [W - 15, H - 15], [W / 2, H - 15]].map(([x, y]) => (
        <circle key={`${x}-${y}`} cx={x} cy={y} r={3.4} fill="var(--deck-shell-dim)" />
      ))}

      {/* ---------------------------------------------------------- label */}

      <rect x={26} y={20} width={348} height={104} rx={3} fill="var(--deck-label)" />
      <rect x={26} y={20} width={348} height={14} rx={3} fill={tint} />
      <rect x={26} y={30} width={348} height={4} fill={tint} />

      <g transform="translate(40 34)" fill="none" stroke={tint} strokeLinecap="round">
        <g transform="scale(0.76)">
          {shape.spoke ? (
            <line
              x1={shape.spoke.from[0]} y1={shape.spoke.from[1]}
              x2={shape.spoke.to[0]} y2={shape.spoke.to[1]}
              strokeWidth={1.6} opacity={0.4}
            />
          ) : null}
          {shape.arcs.map((arc, i) => (
            <g key={arc.r}>
              <path d={arcPath(arc)} strokeWidth={arc.weight} opacity={0.45 + i * 0.16} />
              {arc.node ? (
                <circle cx={arc.node[0]} cy={arc.node[1]} r={arc.weight * 0.85} fill={tint} stroke="none" />
              ) : null}
            </g>
          ))}
          <circle cx={50} cy={50} r={shape.centre} fill={tint} stroke="none" />
        </g>
      </g>

      {/* --------------------------------------------------------- window */}

      <rect x={58} y={134} width={284} height={100} rx={8} fill="var(--deck-window)" />

      {/* The tape, running down from the spools and across the head opening. */}
      <path
        d={`M${REELS[0]} ${REEL_Y}L100 226H300L${REELS[1]} ${REEL_Y}`}
        fill="none" stroke="var(--deck-tape)" strokeWidth={5} strokeLinejoin="round" opacity={0.85}
      />

      {([0, 1] as const).map((reel) => {
        const r = spoolRadius(reel, SPOOL_REST);
        return (
          <g key={reel}>
            {/* The wound tape, as a ring between the hub and its outer edge. */}
            <circle
              data-spool={reel}
              cx={REELS[reel]} cy={REEL_Y}
              r={(HUB_R + r) / 2}
              fill="none" stroke="var(--deck-tape)" strokeWidth={r - HUB_R}
            />
            <circle
              data-spool-edge={reel}
              cx={REELS[reel]} cy={REEL_Y} r={r}
              fill="none" stroke="var(--deck-shell-lit)" strokeWidth={1} opacity={0.5}
            />
            {/*
              The teeth are the only part that turns. A ring cannot show
              rotation, so without them a spinning reel looks like a still one.
            */}
            <g data-reel={reel} transform={`rotate(0 ${REELS[reel]} ${REEL_Y})`}>
              <g transform={`translate(${REELS[reel]} ${REEL_Y})`}>
                <circle r={HUB_R} fill="var(--deck-hub)" opacity={0.28} />
                <path d={HUB} fill="var(--deck-hub)" />
                <circle r={3.6} fill="var(--deck-window)" />
              </g>
            </g>
          </g>
        );
      })}

      {/* The head and capstan openings along the bottom edge. */}
      {[152, 190, 228].map((x) => (
        <rect key={x} x={x} y={238} width={20} height={11} rx={3} fill="var(--deck-shell-dim)" />
      ))}
    </svg>

    {/*
      What is written on the label, in HTML over the drawing rather than as SVG
      text.

      Two reasons, and the second is why it moved. It is real text, so it
      selects, scales with the reader's font size and copies out. And an inline
      SVG carrying text is one paint that is not finished until its webfont
      arrives: with the name and the seed inside it, the largest element on the
      page settled at 3.1 s rather than 2.8, which cost the landing page a
      Lighthouse point it did not have to give.

      Sized in container-query units so the label tracks the drawing at every
      width, and positioned from the same viewBox coordinates the label rect
      uses. The ink is fixed to the label's cream rather than to the theme:
      13:1 for the name and 5.8:1 for the line under it.
    */}
    <div
      className="pointer-events-none absolute"
      style={{ left: `${(134 / W) * 100}%`, top: `${(52 / H) * 100}%`, width: `${(240 / W) * 100}%` }}
    >
      <p
        className="truncate font-display leading-none"
        style={{ fontSize: "6.75cqw", letterSpacing: "-0.02em", color: "var(--deck-label-ink)" }}
      >
        {name}
      </p>
      <p
        className="truncate font-mono"
        style={{ fontSize: "3cqw", marginTop: "1.6cqw", letterSpacing: "0.14em", color: "var(--deck-label-soft)" }}
      >
        {`${hex.toUpperCase()} · ${styleName.toUpperCase()}`}
      </p>
    </div>
    </div>
  );
}
