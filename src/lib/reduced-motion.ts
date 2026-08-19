"use client";

import { useEffect, useState } from "react";

/**
 * Whether the reader has asked for less movement.
 *
 * This lives on its own rather than beside the studio's engine hook because the
 * landing page needs it and nothing else from that module. Imported from there,
 * the landing page's first chunk pulls in `composeBar`, the arrangement planner
 * and the studio store: the whole generator, on a page whose promise is that it
 * ships no audio engine until somebody presses something.
 *
 * Starts false and corrects in an effect. The server has no media queries, so
 * any other starting value is a guess that is wrong for somebody and a
 * hydration mismatch for them.
 */
export function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReduced(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  return reduced;
}
