"use client";

/**
 * The landing page's first screen: an object, a sentence, and one thing to press.
 *
 * The order is deliberate. Somebody arriving has no idea what a seed is and no
 * reason to care yet, so the page asks for one press and answers with music.
 * Everything about rendering, faders and files is further down the page.
 *
 * The cassette is drawn by `Cassette` and animated from here. One animation
 * frame writes attributes and styles directly on the parts marked with `data-`
 * attributes; nothing that moves goes through React, because band energies move
 * sixty times a second and a re-render at that rate would fight the audio
 * thread for the main thread. The only things that reach state are the status
 * changes a screen reader needs announced.
 */

import { useEffect, useRef } from "react";

import { Cassette, SPOOL_REST, spoolRadius } from "@/components/hero/Cassette";
import { LANDING_HERO } from "@/content/glossary";
import { usePrefersReducedMotion } from "@/lib/reduced-motion";
import { trackName } from "@/lib/track-name";

import { useHeroAudio, BAND_COUNT } from "./useHeroAudio";

/** The style the page opens on. The picker that changes it arrives with radio. */
const HERO_PACK = { id: "chillhop", name: "Chillhop" };

/** Hub radius and spool geometry, kept in step with `Cassette`. */
const HUB_R = 13;

/** How long the spools take to cross the tape, in seconds. */
const WIND_SECONDS = 150;

/** Resting band levels, so a still hero is a hero at rest rather than at zero. */
const RESTING = [0.42, 0.34, 0.3, 0.24, 0.18, 0.12];

export function HeroStage() {
  const reduced = usePrefersReducedMotion();
  const { bands, read, status, seed, unmute, mute, nextSeed } = useHeroAudio(!reduced);
  const stageRef = useRef<HTMLDivElement>(null);
  const playing = status === "playing";
  // The loop reads this every frame and must not be a dependency of it, or the
  // loop would be torn down and rebuilt on every status change.
  const playingRef = useRef(playing);
  useEffect(() => { playingRef.current = playing; }, [playing]);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;

    const reels = [0, 1].map((i) => stage.querySelector<SVGGElement>(`[data-reel="${i}"]`));
    const spools = [0, 1].map((i) => stage.querySelector<SVGCircleElement>(`[data-spool="${i}"]`));
    const edges = [0, 1].map((i) => stage.querySelector<SVGCircleElement>(`[data-spool-edge="${i}"]`));
    const meters = Array.from(stage.querySelectorAll<HTMLElement>("[data-meter]"));
    const lift = stage.querySelector<SVGEllipseElement>("[data-lift]");

    const wind = (t: number) => {
      for (const reel of [0, 1] as const) {
        const r = spoolRadius(reel, t);
        spools[reel]?.setAttribute("r", ((HUB_R + r) / 2).toFixed(2));
        spools[reel]?.setAttribute("stroke-width", (r - HUB_R).toFixed(2));
        edges[reel]?.setAttribute("r", r.toFixed(2));
      }
    };

    // Reduced motion gets the resting frame, drawn by the same code from fixed
    // levels rather than the animation stopped wherever it happened to be.
    if (reduced) {
      wind(SPOOL_REST);
      meters.forEach((bar, i) => { bar.style.transform = `scaleY(${(0.2 + RESTING[i] * 0.8).toFixed(3)})`; });
      return;
    }

    const angle = [0, 0];
    let velocity = 0;
    let wound = SPOOL_REST;
    let last = performance.now();
    let lastWind = 0;
    let frame = 0;

    const loop = (now: number) => {
      const dt = Math.min(64, now - last);
      last = now;
      read(now);
      const level = bands.current;

      // The reels ease up to speed and coast down, so the thing has mass. Muted
      // it still turns, slowly: the engine is generating either way and a dead
      // cassette would say it was not.
      const target = playingRef.current ? 1 : 0.18;
      velocity += (target - velocity) * (1 - Math.exp(-dt / 260));

      // A cassette's two reels turn at the same tape speed, so the one carrying
      // less tape turns faster. Same direction, different rate.
      wound = (wound + (velocity * dt) / (WIND_SECONDS * 1000)) % 1;
      /*
        The spools take two and a half minutes to cross the tape, so writing
        their radii sixty times a second spends four attribute changes a frame
        to move a circle by a thousandth of a pixel. Every one of those forces
        the SVG to lay out and repaint; the rotations below are transforms and
        do not. Eight times a second is past the point anybody can see.
      */
      if (now - lastWind > 125) {
        wind(wound);
        lastWind = now;
      }
      for (const reel of [0, 1] as const) {
        angle[reel] += (velocity * dt * 0.09) / spoolRadius(reel, wound);
        reels[reel]?.setAttribute(
          "transform",
          `rotate(${((angle[reel] * 180) / Math.PI).toFixed(2)} ${reel === 0 ? 128 : 272} 178)`,
        );
      }

      for (let b = 0; b < BAND_COUNT; b++) {
        const bar = meters[b];
        if (bar) bar.style.transform = `scaleY(${(0.14 + Math.min(1, level[b]) * 0.86).toFixed(3)})`;
      }
      lift?.setAttribute("opacity", (0.16 + Math.min(1, level[0]) * 0.2).toFixed(3));

      frame = requestAnimationFrame(loop);
    };

    frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
  }, [reduced, read, bands]);

  const label =
    status === "loading" ? "Working out a track"
      : status === "playing" ? "Sounding"
        : "Generating, muted";

  return (
    <section className="band-paper" aria-labelledby="hero-heading">
      <div
        ref={stageRef}
        className="mx-auto grid w-full max-w-6xl items-center gap-x-14 gap-y-12 px-5 pb-24 pt-14 lg:grid-cols-[minmax(0,0.92fr)_minmax(0,1fr)] lg:pt-20"
      >
        <div>
          <p className="font-mono text-xs uppercase tracking-[0.22em] text-on-band-accent">
            {LANDING_HERO.eyebrow}
          </p>
          <h1
            id="hero-heading"
            className="mt-5 max-w-[9ch] font-display text-display text-on-band"
          >
            {LANDING_HERO.headline}
          </h1>
          {/*
            The control comes before the explanation. Somebody who has just read
            "lofi you can keep" is one press from hearing whether that is true,
            and a paragraph in between is a paragraph they have to get past
            first. It also keeps the primary action above the fold at 720
            pixels, which a three-line display headline and a lead does not.
          */}
          <div className="mt-9 flex flex-wrap items-center gap-x-4 gap-y-4">
            <button
              type="button"
              onClick={() => (playing ? mute() : void unmute())}
              className="btn-lamp inline-flex min-h-[56px] items-center gap-3 rounded-full px-8 text-lg font-medium"
            >
              <span aria-hidden className="text-sm leading-none">{playing ? "❙❙" : "▶"}</span>
              {playing ? "Pause" : "Play the radio"}
            </button>

            <button
              type="button"
              onClick={nextSeed}
              className="inline-flex min-h-[56px] items-center rounded-full border border-line-strong px-6 text-sm text-on-band hover:border-clay hover:text-on-band-accent"
            >
              A different one
            </button>

            {/*
              Six bars, one per band, which is what the visuals are actually
              driven from. It doubles as the answer to "is anything happening",
              which matters most before the sound is on.
            */}
            <div className="flex items-end gap-[3px] self-stretch" aria-hidden>
              {Array.from({ length: BAND_COUNT }, (_, b) => (
                <span
                  key={b}
                  data-meter={b}
                  className="block h-9 w-[3px] origin-bottom rounded-full bg-on-band-accent"
                  style={{ transform: `scaleY(${0.14 + RESTING[b] * 0.86})` }}
                />
              ))}
            </div>
          </div>

          <p className="mt-8 max-w-[48ch] text-lg text-on-band-soft">{LANDING_HERO.lead}</p>

          <p className="mt-5 max-w-[52ch] font-mono text-xs text-on-band-soft">
            <span aria-hidden>{label} · {LANDING_HERO.note}</span>
            <span className="sr-only" role="status">
              {label}. {LANDING_HERO.note}
            </span>
          </p>
        </div>

        {/*
          The object. It is tilted a degree and a half and carries its own
          shadow, because a rectangle squared to the viewport reads as a panel
          in the interface rather than as a thing lying on the page.
        */}
        <div className="lg:-mr-6">
          <Cassette
            seed={seed}
            name={trackName(seed)}
            styleName={HERO_PACK.name}
            packId={HERO_PACK.id}
            className="w-full max-w-[620px] rotate-[-1.5deg] drop-shadow-[0_24px_48px_rgb(34_28_38_/_0.22)]"
          />
        </div>
      </div>
    </section>
  );
}
