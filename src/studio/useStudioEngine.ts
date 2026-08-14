"use client";

/**
 * Wires the store to the player, and the player to the screen.
 *
 * Two deliberate choices here, both about keeping the page out of the audio
 * thread's way.
 *
 * The playhead stays out of React state. It moves sixty times a second, and
 * re-rendering the studio that often competes with the audio thread for the
 * main thread, which comes out as a dropout rather than as a slow frame. The
 * animation frame loop writes straight to a ref's style, and React only hears
 * about bar changes.
 *
 * The audio engine loads on the first press of play. Tone.js and the graph are
 * a couple of hundred kilobytes that take about a second to parse and run, and
 * nothing needs them until somebody asks for sound. The loop strip is drawn
 * from `composeBar`, which is arithmetic with no audio in it.
 */

import { useCallback, useEffect, useRef, useState } from "react";

import { composeBar, type BarEvents } from "@/engine/compose";
import { BAND_COUNT, readBands, type BandSource } from "@/lib/bands";
import { getArrangement, sectionAtBar, timeAtBar } from "@/engine/sections";
import { useStudio } from "@/studio/store";
import type { LivePlayer } from "@/studio/player";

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
  /** Where the playhead sits when there is no player yet. */
  const restingBar = useRef(0);
  const [running, setRunning] = useState(false);
  const [loading, setLoading] = useState(false);
  const [bar, setBar] = useState(0);
  const [events, setEvents] = useState<BarEvents>(() => composeBar(spec, 0));
  const [audioError, setAudioError] = useState<string | null>(null);

  /** Subscribers that want the raw playhead every frame. */
  const frameListeners = useRef(new Set<(position: PlayheadTarget) => void>());

  /**
   * Band energies off the destination, for the disc and the spectrum. Written
   * once a frame into a ref: sixty renders a second would cost the audio thread
   * exactly what the playhead ref exists to avoid.
   */
  const bands = useRef<Float32Array>(new Float32Array(BAND_COUNT));
  const bandsSmoothed = useRef<Float32Array>(new Float32Array(BAND_COUNT));
  const analyser = useRef<BandSource | null>(null);

  const ensurePlayer = useCallback(async (): Promise<LivePlayer> => {
    if (playerRef.current) return playerRef.current;
    const { LivePlayer: Player } = await import("@/studio/player");
    const player = new Player(useStudio.getState().spec, { onRunningChange: setRunning });
    playerRef.current = player;

    // The analyser taps the destination rather than a media element: there is
    // no media element here, and `createMediaElementSource` could only be
    // called once against one anyway.
    if (!analyser.current) {
      const Tone = await import("tone");
      const node = new Tone.Analyser("fft", 512);
      Tone.getDestination().connect(node);
      analyser.current = node;
    }
    return player;
  }, []);

  useEffect(() => () => {
    playerRef.current?.dispose();
    playerRef.current = null;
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
      const arrangement = getArrangement(useStudio.getState().spec);
      const player = playerRef.current;
      const current = player ? player.currentBar() : restingBar.current;
      const barStart = timeAtBar(arrangement, current);
      const position = player ? player.position() : barStart;
      const section = sectionAtBar(arrangement, current);
      const length = (60 / section.bpm) * 4;
      const fraction = Math.min(1, Math.max(0, (position - barStart) / length));

      readBands(player?.isRunning ? analyser.current : null, bands.current, bandsSmoothed.current);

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

  // Redraw the strip when the spec changes while stopped, so a new mood or key
  // shows up before you press play.
  useEffect(() => {
    setEvents(composeBar(spec, playerRef.current?.currentBar() ?? restingBar.current));
  }, [spec]);

  const toggle = useCallback(async () => {
    try {
      setLoading(true);
      const player = await ensurePlayer();
      if (player.isRunning) {
        player.stop();
        restingBar.current = player.currentBar();
      } else {
        await player.start(restingBar.current);
      }
      setAudioError(null);
    } catch (error) {
      setAudioError(
        error instanceof Error
          ? `Could not start audio: ${error.message}`
          : "Could not start audio.",
      );
    } finally {
      setLoading(false);
    }
  }, [ensurePlayer]);

  const seek = useCallback((target: number) => {
    restingBar.current = target;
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

  return { running, loading, bar, events, audioError, bands, toggle, seek, subscribeToFrames };
}
