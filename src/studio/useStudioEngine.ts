"use client";

/**
 * Wires the store to the player, and the player to the screen.
 *
 * The playhead is deliberately not React state. It moves sixty times a second,
 * and re-rendering the studio that often would compete with the audio thread
 * for the main thread — which you would hear, not see. Instead the animation
 * frame loop writes straight to a ref's style, and React only hears about it
 * when the *bar* changes, which is a few times a minute.
 */

import { useCallback, useEffect, useRef, useState } from "react";

import { composeBar, type BarEvents } from "@/engine/compose";
import { getArrangement, sectionAtBar, timeAtBar } from "@/engine/sections";
import { useStudio } from "@/studio/store";
import { LivePlayer } from "@/studio/player";

export interface PlayheadTarget {
  bar: number;
  /** Fraction through the current bar, 0-1. */
  barFraction: number;
  /** Seconds from the start of the track. */
  seconds: number;
}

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

export function useStudioEngine() {
  const spec = useStudio((state) => state.spec);
  const playerRef = useRef<LivePlayer | null>(null);
  const [running, setRunning] = useState(false);
  const [bar, setBar] = useState(0);
  const [events, setEvents] = useState<BarEvents>(() => composeBar(spec, 0));
  const [audioError, setAudioError] = useState<string | null>(null);

  /** Subscribers that want the raw playhead every frame. */
  const frameListeners = useRef(new Set<(position: PlayheadTarget) => void>());

  // One player for the life of the page. Spec changes are handed to it rather
  // than rebuilding it, so playback survives a fader move.
  useEffect(() => {
    const player = new LivePlayer(useStudio.getState().spec, {
      onRunningChange: setRunning,
    });
    playerRef.current = player;
    return () => {
      player.dispose();
      playerRef.current = null;
    };
  }, []);

  useEffect(() => {
    playerRef.current?.update(spec);
  }, [spec]);

  // The frame loop: reads the audio clock, writes the playhead, and tells React
  // only when the bar has actually changed.
  useEffect(() => {
    let frame = 0;
    let lastBar = -1;

    const tick = () => {
      frame = requestAnimationFrame(tick);
      const player = playerRef.current;
      if (!player) return;

      const arrangement = getArrangement(useStudio.getState().spec);
      const position = player.position();
      const current = player.currentBar();
      const barStart = timeAtBar(arrangement, current);
      const section = sectionAtBar(arrangement, current);
      const length = (60 / section.bpm) * 4;
      const fraction = Math.min(1, Math.max(0, (position - barStart) / length));

      const payload: PlayheadTarget = { bar: current, barFraction: fraction, seconds: position };
      for (const listener of frameListeners.current) listener(payload);

      if (current !== lastBar) {
        lastBar = current;
        setBar(current);
        setEvents(composeBar(useStudio.getState().spec, current, arrangement));
      }
    };

    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, []);

  // Recompute the displayed bar when the spec changes while stopped, so the
  // loop strip reflects a new mood or key immediately.
  useEffect(() => {
    setEvents(composeBar(spec, playerRef.current?.currentBar() ?? 0));
  }, [spec]);

  const toggle = useCallback(async () => {
    const player = playerRef.current;
    if (!player) return;
    try {
      if (player.isRunning) player.stop();
      else await player.start(player.currentBar());
      setAudioError(null);
    } catch (error) {
      setAudioError(
        error instanceof Error
          ? `Could not start audio: ${error.message}`
          : "Could not start audio.",
      );
    }
  }, []);

  const seek = useCallback((target: number) => {
    playerRef.current?.seek(target);
    setBar(target);
    setEvents(composeBar(useStudio.getState().spec, target));
  }, []);

  const subscribeToFrames = useCallback((listener: (position: PlayheadTarget) => void) => {
    frameListeners.current.add(listener);
    return () => {
      frameListeners.current.delete(listener);
    };
  }, []);

  return { running, bar, events, audioError, toggle, seek, subscribeToFrames };
}
