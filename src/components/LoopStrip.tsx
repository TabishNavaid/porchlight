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

/**
 * Lowest and highest note the marks are laid out against. Tighter than the
 * engine's full range, because the parts only ever occupy the middle of it and
 * a wider scale squeezes every mark into a third of the card.
 */
const PITCH_LOW = 38;
const PITCH_HIGH = 80;

export interface Note {
  midi: number;
  /** Seconds from the start of the bar. */
  t: number;
  dur: number;
}

interface LoopStripProps {
  events: BarEvents;
  labels: string[];
  /** Notes sounding in each slot, with their onset within the bar. */
  voicings: { keys: Note[]; bass: Note[]; seconds: number }[];
  subscribeToFrames: (listener: (position: PlayheadTarget) => void) => () => void;
  onSeekSlot?: (slot: number) => void;
}

export function LoopStrip({ events, labels, voicings, subscribeToFrames, onSeekSlot }: LoopStripProps) {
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
    /*
      Tier one, and the only thing on the page at this elevation. No border: at
      this size the strip does not need a line drawn round it to be read as one
      object, and a border here is what put it at the same rank as the seed
      input it used to sit above.
    */
    <section aria-labelledby="loop-heading" className="relative">
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-3">
        <h2 id="loop-heading" className="font-mono text-xs uppercase tracking-[0.2em] text-dim">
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
        <ul className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${slots}, minmax(0, 1fr))` }}>
          {labels.map((label, index) => {
            const active = ((events.bar - sectionStart) % slots + slots) % slots === index;
            return (
              <li key={`${label}-${index}`}>
                <button
                  type="button"
                  onClick={() => onSeekSlot?.(index)}
                  aria-current={active ? "true" : undefined}
                  className={[
                    // No edge of any kind. At this size the tonal step is
                    // enough to separate one slot from the next, and a line
                    // round it puts the strip back at the rank of a card.
                    "flex h-32 w-full flex-col items-stretch justify-end rounded-sm px-4 py-3 text-left transition-colors sm:h-40",
                    active
                      ? "bg-room text-bone"
                      : "bg-room/40 text-bone-dim hover:bg-room/70",
                  ].join(" ")}
                >
                  <Voicing notes={voicings[index]} active={active} />
                  <span className="font-mono text-[10px] uppercase tracking-wider text-bone-faint">
                    {index + 1}
                  </span>
                  <span className="font-display text-3xl leading-none tracking-tight sm:text-4xl">{label}</span>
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

/**
 * The notes the engine is playing for this chord, as a small piano roll.
 *
 * Placed by onset across the bar and by pitch up it, which is the difference
 * between notation and a loading skeleton. The first version put every mark at
 * the left edge and varied only its width, and rows of ragged bars stacked at
 * the top of a card is exactly the visual language of content that has not
 * arrived — right information, borrowed form.
 *
 * The chord name says which chord; this says where it sits, how it is spaced
 * and when it lands, which is what a chord symbol leaves out and the reason two
 * moods with the same symbol do not sound alike.
 */
function Voicing({
  notes,
  active,
}: {
  notes?: { keys: Note[]; bass: Note[]; seconds: number };
  active: boolean;
}) {
  if (!notes || notes.seconds <= 0) return <span className="flex-1" aria-hidden />;

  const y = (midi: number) =>
    (1 - (Math.max(PITCH_LOW, Math.min(PITCH_HIGH, midi)) - PITCH_LOW) / (PITCH_HIGH - PITCH_LOW)) * 100;
  const x = (t: number) => Math.max(0, Math.min(97, (t / notes.seconds) * 100));
  const tail = (note: Note) =>
    Math.max(0, Math.min(100 - x(note.t), (note.dur / notes.seconds) * 100));

  /*
   * A head and a tail rather than one long bar.
   *
   * A held chord genuinely is four long notes, and drawing them at their true
   * length is honest and reads as a loading skeleton — four ragged bars stacked
   * at the top of a card is that pattern exactly. The attack is the part the
   * eye should find first, so it gets a short solid mark and the sustain gets a
   * hairline behind it.
   */
  const mark = (note: Note, key: string, head: string, line: string, thickness: string) => (
    <span key={key}>
      <span
        className={`absolute ${line} ${thickness}`}
        style={{ top: `${y(note.midi)}%`, left: `${x(note.t)}%`, width: `${tail(note)}%` }}
      />
      <span
        className={`absolute rounded-full ${head} ${thickness}`}
        style={{ top: `${y(note.midi)}%`, left: `${x(note.t)}%`, width: "5%" }}
      />
    </span>
  );

  return (
    <span className="relative mb-2 flex-1" aria-hidden>
      {notes.keys.map((note, i) =>
        mark(
          note, `k${i}`,
          active ? "bg-lamp" : "bg-bone-faint/70",
          active ? "bg-lamp/25" : "bg-bone-faint/15",
          "h-[2px]",
        ))}
      {notes.bass.map((note, i) =>
        mark(
          note, `b${i}`,
          active ? "bg-rose" : "bg-rose/50",
          active ? "bg-rose/25" : "bg-rose/12",
          "h-[3px]",
        ))}
    </span>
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

/**
 * Horizontal spread per sixteenth.
 *
 * The viewBox's aspect decides how the grid lands in its box, because
 * preserveAspectRatio fits without distorting — at twelve per step the drawing
 * is four times wider than tall and gets letterboxed into the middle third of
 * a strip that is fifteen times wider than tall. Forty-two puts the natural
 * aspect near the box's own, so it fills it, and nothing is stretched.
 */
const STEP_WIDTH = 42;

function DrumGrid({ events }: { events: BarEvents }) {
  const width = STEPS * STEP_WIDTH;

  return (
    <figure className="mt-5">
      <svg
        viewBox={`0 0 ${width} 44`}
        className="h-28 w-full sm:h-32"
        role="img"
        aria-label={`Drum pattern for bar ${events.bar + 1}. ${describe(events)}`}
      >
        {/* Beat lines, so you can see where 1, 2, 3 and 4 are. */}
        {Array.from({ length: 4 }, (_, beat) => (
          <line
            key={beat}
            x1={beat * 4 * STEP_WIDTH}
            x2={beat * 4 * STEP_WIDTH}
            y1={0}
            y2={44}
            stroke="currentColor"
            className="text-edge"
            strokeWidth={beat === 0 ? 2 : 1}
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
            strokeWidth={1}
          />
        ))}

        {events.drums.map((hit, index) => {
          const lane = LANES.find((candidate) => candidate.kinds.includes(hit.kind));
          if (!lane) return null;
          const x = hit.step * STEP_WIDTH + STEP_WIDTH / 2;
          const opacity = 0.35 + hit.vel * 0.65;
          const key = `${hit.kind}-${hit.step}-${index}`;

          // Shape, lane and colour all carry the voice, so the pattern is still
          // readable without colour.
          switch (hit.kind) {
            case "kick":
              return (
                <circle key={key} cx={x} cy={lane.y} r={9} className="fill-rose" opacity={opacity} />
              );
            case "snare":
              return (
                <rect
                  key={key}
                  x={x - 7.5}
                  y={lane.y - 7.5}
                  width={15}
                  height={15}
                  className="fill-sage"
                  opacity={opacity}
                />
              );
            case "ghost":
              return (
                <rect
                  key={key}
                  x={x - 5}
                  y={lane.y - 5}
                  width={10}
                  height={10}
                  className="fill-none stroke-sage-dim"
                  strokeWidth={2.2}
                  opacity={Math.max(0.45, opacity)}
                />
              );
            case "rim":
              return (
                <line
                  key={key}
                  x1={x}
                  x2={x}
                  y1={lane.y - 10}
                  y2={lane.y + 10}
                  className="stroke-rose"
                  strokeWidth={3}
                  opacity={opacity}
                />
              );
            case "openhat":
              return (
                <path
                  key={key}
                  d={`M ${x} ${lane.y - 9} L ${x + 9} ${lane.y} L ${x} ${lane.y + 9} L ${x - 9} ${lane.y} Z`}
                  className="fill-none stroke-bone-dim"
                  strokeWidth={2.2}
                  opacity={opacity}
                />
              );
            default:
              return (
                <path
                  key={key}
                  d={`M ${x} ${lane.y - 6} L ${x + 6} ${lane.y} L ${x} ${lane.y + 6} L ${x - 6} ${lane.y} Z`}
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
