import { sigilParts, sigilTint, sigilTintLight } from "@/components/SeedSigil";
import { hashString } from "@/engine/rng";

/**
 * The pipeline, drawn.
 *
 * Inline SVG rather than an image so it scales, inherits the theme, and can
 * carry a real text description for anyone who is not looking at it. The list
 * underneath the diagram is the same information in words, which is why the
 * SVG itself is hidden from assistive technology.
 */
export function PipelineDiagram() {
  const stages = [
    { label: "Seed", detail: "one number" },
    { label: "Chords", detail: "a mood bank" },
    { label: "Notes", detail: "per bar" },
    { label: "Voices", detail: "the instruments" },
    { label: "Effects", detail: "room, tape" },
    { label: "Segments", detail: "one minute each" },
    { label: "File", detail: "a WAV on disk" },
  ];

  // The mark at the head of it is the same function the studio and the library
  // draw, from a seed of its own. The diagram's whole claim is that everything
  // downstream comes from one number, and the mark is that claim made visible
  // before you have read a word of it.
  const seed = hashString("porchlight");
  const { parts, centre } = sigilParts(seed);
  const tint = sigilTint("late-library", seed);

  return (
    <figure className="mt-8">
      <svg
        viewBox="-84 0 784 120"
        className="w-full"
        role="img"
        aria-label="A diagram of the pipeline: a seed, drawn as its own mark, becomes chords, then notes, then the instruments that play them, then effects, then one-minute segments, then a WAV file on disk. The seed feeds every stage that makes a choice."
      >
        {stages.map((stage, index) => {
          const x = 8 + index * 99;
          return (
            <g key={stage.label}>
              <rect
                x={x}
                y={30}
                width={84}
                height={46}
                rx={8}
                className="fill-[var(--card-high)] stroke-[var(--line)]"
                strokeWidth={1}
              />
              <text
                x={x + 42}
                y={50}
                textAnchor="middle"
                className="fill-[var(--ink)]"
                style={{ font: "500 13px var(--font-body)" }}
              >
                {stage.label}
              </text>
              <text
                x={x + 42}
                y={66}
                textAnchor="middle"
                className="fill-[var(--ink-soft)]"
                style={{ font: "10px var(--font-mono)" }}
              >
                {stage.detail}
              </text>
              {index < stages.length - 1 ? (
                <path
                  d={`M ${x + 86} 53 L ${x + 97} 53`}
                  className="stroke-[var(--line-strong)]"
                  strokeWidth={1.5}
                  markerEnd="url(#arrow)"
                />
              ) : null}
            </g>
          );
        })}

        {/*
          The seed's own mark, at the left end.

          `data-sigil` and the two tint properties, the same way every other
          mark in the app declares itself, so the stylesheet picks the tint for
          the theme. Painting `sigilTint` straight onto `color` here is what put
          a mark drawn for a dark page onto a cream one.
        */}
        <g
          transform="translate(-78 8) scale(0.9)"
          data-sigil=""
          style={{
            "--sigil-light": sigilTintLight(tint),
            "--sigil-dark": tint,
          } as React.CSSProperties}
          fill="none"
          stroke="currentColor"
        >
          {parts.map((part) => (
            <path
              key={part.d}
              d={part.d}
              strokeWidth={part.width}
              strokeLinecap="round"
              opacity={part.opacity}
            />
          ))}
          <circle cx={50} cy={50} r={centre} fill="currentColor" stroke="none" />
        </g>
        <path
          d="M 14 53 L 4 53"
          className="stroke-[var(--line-strong)]"
          strokeWidth={1.5}
          markerEnd="url(#arrow)"
          transform="translate(-6 0)"
        />

        {/* The seed reaches past the first box: every decision comes from it. */}
        <path
          d="M 50 30 C 50 8, 350 8, 350 8 C 350 8, 650 8, 650 30"
          className="fill-none stroke-[var(--pop)]"
          strokeWidth={1}
          strokeDasharray="3 4"
        />
        <text
          x={350}
          y={104}
          textAnchor="middle"
          className="fill-[var(--ink-soft)]"
          style={{ font: "11px var(--font-body)" }}
        >
          every choice along the way comes from the seed, so the same seed gives the same file
        </text>

        <defs>
          <marker id="arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="6" markerHeight="6" orient="auto">
            <path d="M 0 1 L 7 4 L 0 7 z" className="fill-[var(--line-strong)]" />
          </marker>
        </defs>
      </svg>
    </figure>
  );
}
