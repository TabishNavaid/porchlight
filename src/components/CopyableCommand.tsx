"use client";

import { useState } from "react";

/**
 * A shell command with a copy button, because these are long and easy to
 * mistype.
 *
 * It paints its own ground *and* its own ink. Setting only the ground is the
 * trap: this block appears inside the guide's plum chapter, where the inherited
 * text colour is the near-white that reads on plum, and paper-on-paper measures
 * 1.00:1 — a command block that is perfectly laid out and completely invisible.
 * A surface that opts out of the band's ground has to opt out of its text too.
 */
export function CopyableCommand({ command, label }: { command: string; label: string }) {
  const [copied, setCopied] = useState(false);

  return (
    <div className="mt-2 overflow-hidden rounded-lg border border-line bg-paper text-ink">
      <div className="flex items-center justify-between border-b border-line px-3 py-1.5">
        <span className="font-mono text-[10px] uppercase tracking-wider text-ink-soft">
          terminal
        </span>
        <button
          type="button"
          onClick={async () => {
            await navigator.clipboard.writeText(command);
            setCopied(true);
            setTimeout(() => setCopied(false), 2500);
          }}
          className="min-h-[24px] rounded px-2 text-xs text-ink-soft hover:text-ink"
        >
          {copied ? "Copied" : "Copy"}
          <span className="sr-only"> the command for {label}</span>
        </button>
      </div>
      {/* A scrollable region needs to be focusable, or it cannot be scrolled
          without a mouse. */}
      <pre
        tabIndex={0}
        role="region"
        aria-label={`Command for ${label}`}
        className="overflow-x-auto p-3 text-xs leading-relaxed"
      >
        <code className="font-mono">{command}</code>
      </pre>
    </div>
  );
}
