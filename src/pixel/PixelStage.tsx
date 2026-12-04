"use client";

/**
 * The big picture: a station's world, with a record player standing in it.
 *
 * One small canvas, 192 pixels by 128, scaled up with hard edges. The land is
 * painted once per station and time of day and kept; ten times a second the
 * frame is that picture again with whatever moves painted over it: clouds, the
 * weather, the record going round, the arm, and a note or two drifting up
 * while there is sound.
 *
 * Ten frames a second is the style and also the budget. Live playback is
 * synthesized on the main thread, and a pixel scene that repaints at sixty
 * would be spending frames nobody can see on a picture made of squares.
 *
 * Nothing here goes through React at frame rate. The caller hands over a ref
 * of band energies and a function that fills it; what reaches props is the
 * station and whether anything is playing.
 */

import { useEffect, useRef } from "react";

import {
  DECK_H, DECK_W, Frame, NOTE_COLOURS, paintBirds, paintButterflies, paintCat, paintClouds, paintDeck,
  paintFlowers, paintLamp, paintMug, paintNote, paintShadow, paintTwinkle, paintWeather, paintWorld,
  type Land,
} from "@/pixel/paint";
import { useNight } from "@/pixel/useNight";
import { worldFor } from "@/worlds";

const W = 192;
const H = 128;

/** The deck is painted larger than it is designed, and stands to the right. */
const DECK_SCALE = 1.75;
const DECK_LEFT = 84;
const DECK_TOP = H - Math.round(DECK_H * DECK_SCALE) - 4;

/** The sun or moon keeps to the left, clear of the deck. */
const ORB_X = 0.3;

/** The porch lamp stands at the left edge, clear of the sun. */
const LAMP_X = 16;

/** Milliseconds a frame lasts. */
const STEP = 100;

/** Resting band levels, so a still picture is at rest rather than at zero. */
export const RESTING = [0.42, 0.34, 0.3, 0.24, 0.18, 0.12];

interface Note { x: number; y: number; age: number; colour: number; sway: number }

export function PixelStage({
  worldId,
  playing,
  reduced,
  bands,
  read,
  onFrame,
  className = "",
}: {
  worldId: string;
  playing: boolean;
  /** Whether the reader has asked for less movement. */
  reduced: boolean;
  /** Band energies, 0 to 1. Filled by `read`, never state. */
  bands: React.RefObject<Float32Array>;
  /** Fill `bands` for this frame. */
  read: (now: number) => void;
  /** Called after `read`, for a caller with something else to move. */
  onFrame?: (levels: Float32Array) => void;
  className?: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const night = useNight();
  // The loop reads these every frame and must not depend on them, or it would
  // be torn down and rebuilt on every status change.
  const playingRef = useRef(playing);
  const frameRef = useRef(onFrame);
  useEffect(() => { playingRef.current = playing; }, [playing]);
  useEffect(() => { frameRef.current = onFrame; }, [onFrame]);

  /**
   * Under reduced motion there is no loop to notice that playback started, so
   * the one still frame is repainted when it does: the arm moves onto the
   * record and the lamp comes on. With the loop running this never changes.
   */
  const still = reduced ? playing : null;

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) return;

    const world = worldFor(worldId);
    const weather = night ? world.weather.night : world.weather.day;

    // The land, painted once and kept.
    const base = new Frame(W, H);
    const land: Land = paintWorld(base, world, night, ORB_X);
    const frame = new Frame(W, H);
    const image = context.createImageData(W, H);

    const notes: Note[] = [];
    let tick = 0;
    let turn = 0;
    let arm = playingRef.current ? 1 : 0;

    const fair = weather !== "rain" && weather !== "snow";

    const paint = (kick: boolean) => {
      const on = playingRef.current;
      frame.copy(base);

      // The sky: stars that twinkle and the odd shooting star by night, a
      // pair of birds by day, and whatever weather the station has.
      if (night) paintTwinkle(frame, land, tick);
      paintClouds(frame, world, land, tick * 0.12);
      if (weather === "aurora" || weather === "shooting" || weather === "fireflies") {
        paintWeather(frame, weather, land, tick);
      }
      if (night && fair && weather !== "shooting") paintWeather(frame, "shooting", land, tick + 40);
      if (!night && fair) paintBirds(frame, land, tick);

      // The garden: the porch lamp, flowers, butterflies when it is light
      // and dry, a mug, and the cat, who sleeps until the music starts.
      paintLamp(frame, LAMP_X, H - 28, night, tick);
      paintFlowers(frame, land, kick);
      if (!night && fair) paintButterflies(frame, land, tick);
      paintMug(frame, DECK_LEFT - 42, H - 13, tick);
      paintCat(frame, DECK_LEFT - 26, H - 16, on, kick, tick % 22 < 4, tick);

      paintShadow(frame, DECK_LEFT, DECK_TOP, DECK_SCALE, land);
      paintDeck(frame, DECK_LEFT, DECK_TOP, DECK_SCALE, turn, arm, land.colours.bloom, on);
      for (const note of notes) {
        paintNote(frame, note.x + Math.round(Math.sin(note.age / 5 + note.sway) * 3), note.y, NOTE_COLOURS[note.colour]);
      }
      if (!fair) paintWeather(frame, weather, land, tick);
      image.data.set(frame.data);
      context.putImageData(image, 0, 0);
    };

    // Reduced motion gets one still frame: the arm where it belongs, and
    // nothing drifting.
    if (reduced) {
      paint(false);
      return;
    }

    let last = performance.now();
    let owed = STEP;
    let raf = 0;

    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      read(now);
      const level = bands.current;
      frameRef.current?.(level);

      owed += Math.min(250, now - last);
      last = now;
      if (owed < STEP) return;
      owed %= STEP;

      const on = playingRef.current;
      tick++;
      if (on) turn = (turn + 1) % 16;
      arm += ((on ? 1 : 0) - arm) * 0.3;

      // A note every half second or so while there is sound, from the middle
      // of the record, rising until it leaves the top.
      if (on && tick % 5 === 0) {
        notes.push({
          x: DECK_LEFT + Math.round(23 * DECK_SCALE) + ((tick * 7) % 21) - 10,
          y: DECK_TOP + Math.round(14 * DECK_SCALE),
          age: 0, colour: (tick / 5) % NOTE_COLOURS.length, sway: tick,
        });
      }
      for (const note of notes) {
        note.y -= 1;
        note.age++;
      }
      while (notes.length > 0 && notes[0].y < -8) notes.shift();

      paint(on && level[0] > 0.5);
    };

    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [worldId, night, reduced, read, bands, still]);

  return (
    <canvas
      ref={canvasRef}
      width={W}
      height={H}
      /*
        The picture is the station's place, so it says where that is. A
        canvas is a blank rectangle to anything that cannot see it, and the
        words here are the whole of what a screen reader gets from it.
      */
      role="img"
      aria-label={
        `${worldFor(worldId).place}, ${night ? "at night" : "by day"}, in pixel art: `
        + `a record player on the grass with a cat beside it and a porch lamp. `
        + (playing ? "The record is turning." : "The record is still.")
      }
      className={`pixelated block w-full ${className}`}
      style={{ aspectRatio: `${W} / ${H}` }}
    />
  );
}

/** How wide the deck is on the canvas, for anything that lines up with it. */
export const STAGE = { W, H, DECK_W: Math.round(DECK_W * DECK_SCALE) };
