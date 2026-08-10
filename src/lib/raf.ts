"use client";

import { useEffect, useRef } from "react";

/**
 * An animation frame loop that survives a re-render.
 *
 * Taken from the 21st.dev player, and the reason to take it rather than write
 * one is the ref: the callback is stashed and read inside the loop, so the
 * effect has no dependencies and the loop is never torn down and restarted when
 * the component renders. A loop that restarts loses its accumulated velocity,
 * which for anything with momentum is visible.
 */
export function useRafLoop(callback: (now: number, dt: number) => void): void {
  const ref = useRef(callback);
  useEffect(() => { ref.current = callback; }, [callback]);

  useEffect(() => {
    let frame = 0;
    let last = performance.now();
    const loop = (now: number) => {
      const dt = now - last;
      last = now;
      ref.current(now, dt);
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
  }, []);
}
