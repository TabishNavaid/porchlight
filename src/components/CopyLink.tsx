"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Copy a link to whatever this seed is.
 *
 * Every place a seed is shown gets one of these, because a seed is the whole
 * track and a track that cannot be sent to anybody is a track that only exists
 * in one tab. The href is relative and resolved against the current origin
 * here rather than on the server, which has no idea what host it is answering
 * on.
 *
 * The confirmation replaces the label rather than appearing beside it, so the
 * control does not change width and push its neighbours along when pressed.
 */
export function CopyLink({
  href,
  label = "Copy link",
  className,
}: {
  href: string;
  label?: string;
  className?: string;
}) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // A press followed by a navigation would otherwise leave a timer holding a
  // setter for a component that is gone.
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  return (
    <>
      <button
        type="button"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(new URL(href, window.location.origin).toString());
            setCopied(true);
            if (timer.current) clearTimeout(timer.current);
            timer.current = setTimeout(() => setCopied(false), 2500);
          } catch {
            // Clipboard access can be refused, and a button that silently does
            // nothing is worse than one that says so.
            setCopied(false);
          }
        }}
        className={className}
      >
        {copied ? "Link copied" : label}
      </button>
      {/*
        The label change is the visible confirmation; this is the audible one.
        A changed button label is not reliably read back on its own.
      */}
      <span aria-live="polite" className="sr-only">{copied ? "Link copied" : ""}</span>
    </>
  );
}
