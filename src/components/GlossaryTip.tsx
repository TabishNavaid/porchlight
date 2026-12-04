"use client";

/**
 * The tooltip that explains a control.
 *
 * Every word comes from `content/glossary.ts`, which the guide page also reads,
 * so the two can never drift apart. It is a disclosure button rather than a
 * hover tooltip: hover-only help is unreachable by keyboard and gone on touch.
 */

import { useId, useState } from "react";

import { getEntry } from "@/content/glossary";

export function GlossaryTip({ id, className = "" }: { id: string; className?: string }) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const entry = getEntry(id);

  if (!entry) return null;

  return (
    <span className={`relative inline-flex ${className}`}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((value) => !value)}
        className="flex h-6 w-6 items-center justify-center rounded-full border border-line text-xs text-ink-soft transition-colors hover:border-line-strong hover:text-ink"
      >
        <span aria-hidden="true">?</span>
        <span className="sr-only">What does {entry.label} do?</span>
      </button>

      {open ? (
        <span
          id={panelId}
          role="note"
          className="absolute left-0 top-8 z-30 block w-72 rounded-lg border border-line bg-card-high p-3 text-sm leading-relaxed shadow-xl"
        >
          <span className="block font-display text-base text-ink">{entry.label}</span>
          <span className="mt-1 block text-ink-soft">{entry.plain}</span>
          {entry.range ? (
            <span className="mt-2 block text-xs text-ink-soft">{entry.range}</span>
          ) : null}
          {entry.hear ? (
            <span className="mt-2 block text-xs text-mint">Try it: {entry.hear}</span>
          ) : null}
        </span>
      ) : null}
    </span>
  );
}
