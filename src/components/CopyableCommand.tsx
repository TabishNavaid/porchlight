"use client";

import { useState } from "react";

/** A shell command with a copy button, because these are long and easy to mistype. */
export function CopyableCommand({ command, label }: { command: string; label: string }) {
  const [copied, setCopied] = useState(false);

  return (
    <div className="mt-2 overflow-hidden rounded-lg border border-edge bg-chassis">
      <div className="flex items-center justify-between border-b border-edge px-3 py-1.5">
        <span className="font-mono text-[10px] uppercase tracking-wider text-bone-faint">
          terminal
        </span>
        <button
          type="button"
          onClick={async () => {
            await navigator.clipboard.writeText(command);
            setCopied(true);
            setTimeout(() => setCopied(false), 2500);
          }}
          className="min-h-[24px] rounded px-2 text-xs text-bone-dim hover:text-bone"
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
