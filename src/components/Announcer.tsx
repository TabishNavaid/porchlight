"use client";

/**
 * A polite live region for what the music is doing.
 *
 * Throttled hard on purpose. A screen reader reading out every chord change of
 * a sixty-minute track would be unusable, so this waits for quiet: it announces
 * at most once every few seconds, and only when something has actually changed.
 *
 * Every surface that says what the music is doing uses this one, at its own
 * interval. The studio waits five seconds because what changes there is the
 * music changing by itself; the radio and the track pages wait two, because
 * what changes there is usually a button somebody just pressed and a
 * confirmation five seconds late is a confirmation nobody connects to the
 * press. Holding skip down still produces one sentence rather than eight.
 */

import { useEffect, useRef, useState } from "react";

export function Announcer({
  message,
  minIntervalMs = 5000,
}: {
  message: string;
  minIntervalMs?: number;
}) {
  const [spoken, setSpoken] = useState("");
  const lastAt = useRef(0);
  const pending = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!message || message === spoken) return;
    const wait = Math.max(0, minIntervalMs - (Date.now() - lastAt.current));
    if (pending.current) clearTimeout(pending.current);
    pending.current = setTimeout(() => {
      lastAt.current = Date.now();
      setSpoken(message);
    }, wait);
    return () => {
      if (pending.current) clearTimeout(pending.current);
    };
  }, [message, spoken, minIntervalMs]);

  return (
    <p aria-live="polite" aria-atomic="true" className="sr-only">
      {spoken}
    </p>
  );
}
