"use client";

/**
 * The loop strip.
 *
 * This is the one place in the product allowed to be bold: the chord
 * progression laid out flat, a playhead sliding across it, and the drum pattern
 * the generator actually produced for the current bar underneath. Everything
 * else — the queue, the library — stays quiet so this reads.
 *
 * The playhead is written straight to the element's transform from the frame
 * loop. Putting it in React state would re-render the studio sixty times a
 * second and the audio thread would lose.
 */

import { useEffect, useRef } from "react";

import type { BarEvents, DrumKind } from "@/engine/compose";
import { STEPS } from "@/engine/compose";
import { usePrefersReducedMotion, type PlayheadTarget } from "@/studio/useStudioEngine";

interface LoopStripProps {
  events: BarEvents;
  labels: string[];
  subscribeToFrames: (listener: (position: PlayheadTarget) => void) => () => void;
  onSeekSlot?: (slot: number) => void;
}

export function LoopStrip({ events, labels, subscribeToFrames, onSeekSlot }: LoopStripProps) {
  const playheadRef = useRef<HTMLDivElement>(null);
  const reducedMotion = usePrefersReducedMotion();

  const slots = labels.length || 1;
  const sectionStart = events.section.startBar;

  useEffect(() => {
    return subscribeToFrames(({ bar, barFraction }) => {
      const node = playheadRef.current;
      if (!node) return;
      const slot = ((bar - sectionStart) % slots + slots) % slots;
      // With reduced motion the playhead still tracks the music, it just steps
      // from bar to bar instead of gliding.
      const fraction = reducedMotion ? 0 : barFraction;
      node.style.transform = `translateX(${((slot + fraction) / slots) * 100}cqw)`;
    });
  }, [subscribeToFrames, slots, sectionStart, reducedMotion]);

  return (
    <section aria-labelledby="loop-heading" className="rounded-xl border border-edge bg-panel p-4">
      <div className="mb-3 flex items-baseline justify-between">
        <h2 id="loop-heading" className="font-display text-lg text-bone">
          Loop
        </h2>
        <p className="font-mono text-xs text-bone-faint">
          bar {events.bar + 1} · section {events.section.index + 1} ·{" "}
          {Math.round(events.section.bpm)} bpm
          {events.section.rest ? " · resting" : ""}
          {" · "}
          <span className={events.phrase.phrase.dropout ? "text-rose" : events.phrase.fill > 0 ? "text-lamp" : ""}>
            phrase {events.phrase.phrase.index + 1}, bar{" "}
            {events.bar - events.phrase.phrase.startBar + 1} of{" "}
            {events.phrase.phrase.endBar - events.phrase.phrase.startBar}
            {events.phrase.phrase.dropout ? " · drums out" : ""}
            {events.phrase.fill > 0 ? " · fill" : ""}
          </span>
        </p>
      </div>

      <div className="relative isolate" style={{ containerType: "inline-size" }}>
        <ul className="grid gap-1" style={{ gridTemplateColumns: `repeat(${slots}, minmax(0, 1fr))` }}>
          {labels.map((label, index) => {
            const active = ((events.bar - sectionStart) % slots + slots) % slots === index;
            return (
              <li key={`${label}-${index}`}>
                <button
                  type="button"
                  onClick={() => onSeekSlot?.(index)}
                  aria-current={active ? "true" : undefined}
                  className={[
                    "flex h-20 w-full flex-col items-start justify-end rounded-lg border px-3 py-2 text-left transition-colors",
                    active
                      ? "border-lamp/60 bg-panel-raised text-bone"
                      : "border-edge bg-panel-raised/40 text-bone-dim hover:border-edge-bright",
                  ].join(" ")}
                >
                  <span className="font-mono text-[10px] uppercase tracking-wider text-bone-faint">
                    {index + 1}
                  </span>
                  <span className="font-display text-xl leading-tight">{label}</span>
                </button>
              </li>
            );
          })}
        </ul>

        <div
          ref={playheadRef}
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 left-0 z-10 w-[2px] bg-lamp shadow-[0_0_14px_3px_rgba(242,206,126,0.5)]"
          style={{ willChange: "transform" }}
        />
      </div>

      <DrumGrid events={events} />
    </section>
  );
}

/* -------------------------------------------------------------- the grid */

const LANES: { kinds: DrumKind[]; label: string; y: number }[] = [
  { kinds: ["hat", "openhat"], label: "Hats", y: 7 },
  { kinds: ["snare", "ghost", "rim"], label: "Snare", y: 21 },
  { kinds: ["kick"], label: "Kick", y: 35 },
];

/** Musical name for a sixteenth: 1, 1e, 1+, 1a, 2, ... */
function stepName(step: number): string {
  return `${Math.floor(step / 4) + 1}${["", "e", "+", "a"][step % 4]}`;
}

function describe(events: BarEvents): string {
  if (events.section.rest) return "Resting section: no drums in this bar.";
  if (events.phrase.phrase.dropout) return "The drums are out for this phrase.";
  const parts: string[] = [];
  for (const lane of LANES) {
    for (const kind of lane.kinds) {
      const steps = events.drums.filter((hit) => hit.kind === kind).map((hit) => stepName(hit.step));
      if (steps.length > 0) parts.push(`${kind} on ${steps.join(", ")}`);
    }
  }
  return parts.length === 0 ? "No drums in this bar." : `${parts.join("; ")}.`;
}

function DrumGrid({ events }: { events: BarEvents }) {
  const width = STEPS * 12;

  return (
    <figure className="mt-4">
      <svg
        viewBox={`0 0 ${width} 44`}
        className="h-24 w-full"
        role="img"
        aria-label={`Drum pattern for bar ${events.bar + 1}. ${describe(events)}`}
      >
        {/* Beat lines, so you can see where 1, 2, 3 and 4 are. */}
        {Array.from({ length: 4 }, (_, beat) => (
          <line
            key={beat}
            x1={beat * 48}
            x2={beat * 48}
            y1={0}
            y2={44}
            stroke="currentColor"
            className="text-edge"
            strokeWidth={beat === 0 ? 1.5 : 0.75}
          />
        ))}
        {LANES.map((lane) => (
          <line
            key={lane.label}
            x1={0}
            x2={width}
            y1={lane.y}
            y2={lane.y}
            stroke="currentColor"
            className="text-edge/60"
            strokeWidth={0.5}
          />
        ))}

        {events.drums.map((hit, index) => {
          const lane = LANES.find((candidate) => candidate.kinds.includes(hit.kind));
          if (!lane) return null;
          const x = hit.step * 12 + 6;
          const opacity = 0.35 + hit.vel * 0.65;
          const key = `${hit.kind}-${hit.step}-${index}`;

          // Shape, lane and colour all carry the voice, so the pattern is still
          // readable without colour.
          switch (hit.kind) {
            case "kick":
              return (
                <circle key={key} cx={x} cy={lane.y} r={4.2} className="fill-rose" opacity={opacity} />
              );
            case "snare":
              return (
                <rect
                  key={key}
                  x={x - 3.6}
                  y={lane.y - 3.6}
                  width={7.2}
                  height={7.2}
                  className="fill-sage"
                  opacity={opacity}
                />
              );
            case "ghost":
              return (
                <rect
                  key={key}
                  x={x - 2.4}
                  y={lane.y - 2.4}
                  width={4.8}
                  height={4.8}
                  className="fill-none stroke-sage-dim"
                  strokeWidth={1.2}
                  opacity={Math.max(0.45, opacity)}
                />
              );
            case "rim":
              return (
                <line
                  key={key}
                  x1={x}
                  x2={x}
                  y1={lane.y - 5}
                  y2={lane.y + 5}
                  className="stroke-rose"
                  strokeWidth={1.6}
                  opacity={opacity}
                />
              );
            case "openhat":
              return (
                <path
                  key={key}
                  d={`M ${x} ${lane.y - 5} L ${x + 5} ${lane.y} L ${x} ${lane.y + 5} L ${x - 5} ${lane.y} Z`}
                  className="fill-none stroke-bone-dim"
                  strokeWidth={1.2}
                  opacity={opacity}
                />
              );
            default:
              return (
                <path
                  key={key}
                  d={`M ${x} ${lane.y - 3} L ${x + 3} ${lane.y} L ${x} ${lane.y + 3} L ${x - 3} ${lane.y} Z`}
                  className="fill-bone-faint"
                  opacity={opacity}
                />
              );
          }
        })}
      </svg>
      <figcaption className="mt-1 flex flex-wrap gap-x-4 gap-y-1 font-mono text-[10px] uppercase tracking-wider text-bone-faint">
        <span>● kick</span>
        <span>■ snare</span>
        <span>□ ghost</span>
        <span>◆ hat</span>
        <span>◇ open hat</span>
        <span>│ rim</span>
      </figcaption>
    </figure>
  );
}
