"use client";

/**
 * The radio, as a game screen.
 *
 * A field of grass with boxes on it. On the left: the name, a player with one
 * big button, and a column of meters you can push to change what is playing
 * while it plays. On the right: the picture — the station's world in pixels,
 * with a record player standing in it — and under it the fourteen stations as
 * postcards, laid out like a level select.
 *
 * The order of what somebody can do is the order on the screen: press play,
 * pick somewhere else, push a slider. Everything about seeds, files and
 * rendering is behind the square buttons in the corner.
 *
 * What reaches React state is the track, the station, the status and the
 * slider positions — the things a person changes and a screen reader is told
 * about. What follows the audio is the picture's own loop, which paints a
 * canvas and writes a few transforms directly.
 */

import Link from "next/link";
import { useCallback, useEffect, useId, useRef } from "react";

import { Announcer } from "@/components/Announcer";
import { CopyLink } from "@/components/CopyLink";
import { SeedSigil, sigilTint } from "@/components/SeedSigil";
import { Place } from "@/components/world/Place";
import { LANDING_HERO, RADIO } from "@/content/glossary";
import { PACK_INDEX } from "@/content/pack-index";
import type { MixKey } from "@/engine/spec";
import { usePrefersReducedMotion } from "@/lib/reduced-motion";
import { trackHref } from "@/lib/track-link";
import { trackName } from "@/lib/track-name";
import { PixelIcon } from "@/pixel/PixelIcon";
import { PixelStage, RESTING } from "@/pixel/PixelStage";
import { PixelThumb } from "@/pixel/PixelThumb";
import { worldFor } from "@/worlds";

import { useRadio, BAND_COUNT } from "@/components/hero/useRadio";

/**
 * The sliders, in the order somebody reaches for them: what is playing first,
 * then the weather and the dust, then the room it is all in.
 */
const SLIDERS: { key: MixKey; label: string }[] = [
  { key: "keys", label: "Keys" },
  { key: "bass", label: "Bass" },
  { key: "melody", label: "Melody" },
  { key: "drums", label: "Drums" },
  { key: "rain", label: "Rain" },
  { key: "crackle", label: "Crackle" },
  { key: "tapeDust", label: "Tape hiss" },
  { key: "warmth", label: "Warmth" },
  { key: "space", label: "Room" },
  { key: "wobble", label: "Wobble" },
];

/** A meter moves in eighths: a bar made of blocks has no in-between. */
const stepped = (level: number) => Math.max(1, Math.round(Math.min(1, level) * 8)) / 8;

export function RadioRoom() {
  const reduced = usePrefersReducedMotion();
  const radio = useRadio(!reduced);
  const { bands, read, status, seed, packId, shareQuery, mix } = radio;
  const rootRef = useRef<HTMLDivElement>(null);
  const meters = useRef<HTMLElement[]>([]);
  const playing = status === "playing";

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    meters.current = Array.from(root.querySelectorAll<HTMLElement>("[data-meter]"));
    // Reduced motion gets the resting frame: fixed levels, rather than the
    // meters stopped wherever they happened to be.
    if (reduced) {
      meters.current.forEach((bar, i) => { bar.style.transform = `scaleY(${stepped(RESTING[i])})`; });
    }
  }, [reduced]);

  /** The meters, moved by the picture's own loop so there is one loop, not two. */
  const moveMeters = useCallback((level: Float32Array) => {
    for (let b = 0; b < BAND_COUNT; b++) {
      const bar = meters.current[b];
      if (bar) bar.style.transform = `scaleY(${stepped(level[b])})`;
    }
  }, []);

  const pack = PACK_INDEX.find((entry) => entry.id === packId) ?? PACK_INDEX[0];
  const world = worldFor(pack.id);
  const name = trackName(seed);

  return (
    <div
      ref={rootRef}
      className="mx-auto grid w-full max-w-[88rem] flex-1 grid-cols-[minmax(0,1fr)] content-start items-start gap-6 px-4 pb-8 pt-5 sm:px-8 lg:grid-cols-[minmax(0,25rem)_minmax(0,1fr)] lg:grid-rows-[auto_1fr] lg:gap-x-8"
    >
      {/* ---------------------------------------------- name, player, mix */}
      {/*
        `min-w-0` because a grid item will not shrink below its content, and
        the track's name is set not to wrap: without it a long name widens the
        column past a phone's screen.
      */}
      <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-6 lg:col-start-1 lg:row-start-1">
        <div className="box px-5 py-4">
          <h1 className="flex items-center gap-3 font-display text-[2.6rem] leading-none text-ink sm:text-5xl">
            Porchlight
            {/* The porch light itself. It is lit while something is playing. */}
            <PixelIcon name="lamp" size={30} className={playing ? "text-pop" : "text-ink-soft"} />
          </h1>
          <p className="mt-2 text-xl text-ink-soft">{LANDING_HERO.headline}</p>
        </div>

        <section aria-label="Player" className="box p-4">
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={() => (playing ? radio.mute() : void radio.unmute())}
              className="btn-pop flex min-h-[56px] shrink-0 items-center gap-2 px-4 font-display text-2xl leading-none"
            >
              <PixelIcon name={playing ? "pause" : "play"} size={22} />
              {playing ? "Pause" : "Play"}
              {/* The button says "Play"; its name says what it plays. */}
              {playing ? null : <span className="sr-only"> the radio</span>}
            </button>
            <div className="min-w-0 flex-1">
              <p className="truncate text-2xl leading-tight text-ink">{name}</p>
              <p className="truncate text-base leading-tight text-mint">
                {status === "loading" ? "working it out…" : <>{pack.name} · <Place world={world} /></>}
              </p>
            </div>
          </div>

          <div className="mt-4 flex items-center gap-3 border-t-[3px] border-line pt-3">
            <button
              type="button"
              onClick={radio.skip}
              className="btn-soft inline-flex min-h-[44px] items-center gap-2 px-3 text-base leading-none"
            >
              <PixelIcon name="skip" size={14} />
              Skip
            </button>
            {/*
              The seed is known from the first paint, so the link to it works
              from the first paint too. Sending somebody a track should not
              require having played it.
            */}
            <CopyLink
              href={trackHref(seed, { packId: pack.id })}
              className="btn-soft inline-flex min-h-[44px] items-center px-3 text-base leading-none"
            />
            {/*
              Six bars, one per band, which is what the picture is driven
              from. It doubles as the answer to "is anything happening".
            */}
            <div className="ml-auto flex h-8 items-end gap-[3px]" aria-hidden>
              {Array.from({ length: BAND_COUNT }, (_, b) => (
                <span
                  key={b}
                  data-meter={b}
                  className="block h-8 w-[6px] origin-bottom bg-mint"
                  style={{ transform: `scaleY(${stepped(RESTING[b])})` }}
                />
              ))}
            </div>
            <SeedSigil seed={seed} size={26} tint={sigilTint(pack.id, seed)} className="shrink-0" />
          </div>
        </section>

        {/*
          One throttled region for the whole radio, rather than a status role
          on each thing that changes. Skipping four times in ten seconds would
          otherwise queue four announcements behind each other.
        */}
        <Announcer
          minIntervalMs={2000}
          message={
            status === "loading"
              ? RADIO.announceLoading
              : `${playing ? RADIO.announcePlaying : RADIO.announceSilent} ${name}, ${pack.name}.`
          }
        />
      </div>

      {/* ------------------------------------------- the picture, the stations */}
      <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-6 lg:col-start-2 lg:row-span-2 lg:row-start-1">
        <div className="box">
          <PixelStage
            worldId={world.id}
            playing={playing}
            reduced={reduced}
            bands={bands}
            read={read}
            onFrame={moveMeters}
          />
        </div>

        <section aria-labelledby="stations-heading" className="box p-4">
          <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
            <h2 id="stations-heading" className="font-display text-xl text-ink">Stations</h2>
            {/* The one you are on, in a sentence, so the tiles can stay small. */}
            <p className="text-base text-ink-soft">{pack.blurb}</p>
          </div>

          {/*
            The fourteen stations as a level select. Real radio inputs
            underneath: a radio group gives arrow-key navigation through
            fourteen options for nothing, and it is the honest role, because
            exactly one of these is on at a time.
          */}
          <fieldset className="mt-3 min-w-0">
            <legend className="sr-only">Station</legend>
            <ul className="grid grid-cols-3 gap-3 sm:grid-cols-5 xl:grid-cols-7">
              {PACK_INDEX.map((entry) => {
                const selected = entry.id === pack.id;
                return (
                  <li key={entry.id}>
                    <label
                      className={[
                        "block cursor-pointer",
                        /*
                          The ring goes on the label because the label is the
                          target; the input itself is one pixel square.
                        */
                        "focus-within:outline focus-within:outline-[3px] focus-within:outline-offset-2 focus-within:outline-pop",
                      ].join(" ")}
                    >
                      <input
                        type="radio"
                        name="station"
                        value={entry.id}
                        checked={selected}
                        onChange={() => radio.choosePack(entry.id)}
                        className="sr-only"
                      />
                      <span
                        className={[
                          "block border-[3px]",
                          selected
                            ? "border-pop outline outline-[3px] outline-pop"
                            : "border-edge hover:-translate-y-1 hover:border-pop",
                        ].join(" ")}
                      >
                        <PixelThumb worldId={entry.id} />
                      </span>
                      <span className={`mt-1.5 block text-sm leading-tight ${selected ? "text-pop" : "text-ink"}`}>
                        {/* Colour is not the only carrier of "this one". */}
                        {selected ? <span aria-hidden className="blink">▶ </span> : null}
                        {entry.name}
                        {selected ? <span className="sr-only">, on air</span> : null}
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>
          </fieldset>

          {/*
            Wander: a real checkbox, so it is a switch to a screen reader and
            the keyboard as well as to the eye.
          */}
          <label className="mt-4 flex min-h-[44px] cursor-pointer items-center gap-3 border-t-[3px] border-line pt-4 text-base text-ink">
            <input
              type="checkbox"
              checked={radio.wander}
              onChange={(event) => radio.setWander(event.target.checked)}
              className="h-6 w-6 accent-pop"
            />
            <span>
              Wander
              <span className="text-ink-soft">: when a track ends, drift to another station</span>
            </span>
          </label>

          {/* The two ways out, for when a slider is not enough. */}
          <p className="mt-3 flex flex-wrap gap-3 border-t-[3px] border-line pt-4">
            <Link
              href={shareQuery ? `/studio?${shareQuery}` : "/studio"}
              className="btn-soft inline-flex min-h-[44px] items-center px-4 text-base leading-none"
            >
              Open the studio
            </Link>
            <Link
              href={shareQuery ? `/render?${shareQuery}` : "/render"}
              className="btn-soft inline-flex min-h-[44px] items-center px-4 text-base leading-none"
            >
              Keep it as a file
            </Link>
          </p>
        </section>
      </div>
      {/*
        The mix comes last in the markup and sits under the player on a wide
        screen. On a phone that puts the picture and the stations before the
        sliders, which is the order somebody wants them in.
      */}
      <section aria-labelledby="mix-heading" className="box min-w-0 self-start p-4 lg:col-start-1 lg:row-start-2">
        <h2 id="mix-heading" className="font-display text-xl text-ink">Mix</h2>
        <div className="mt-3 grid grid-cols-2 gap-x-5 gap-y-2">
          {SLIDERS.map((slider) => (
            <Slider
              key={slider.key}
              label={slider.label}
              value={mix[slider.key]}
              onChange={(value) => radio.setMix(slider.key, value)}
            />
          ))}
        </div>
      </section>
    </div>
  );
}

/** A name, its level as a number, and a meter you can push. */
function Slider({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number;
  onChange: (value: number) => void;
}) {
  const id = useId();
  return (
    <div>
      <div className="flex items-baseline justify-between gap-2">
        <label htmlFor={id} className="text-base leading-tight text-ink">
          {label}
        </label>
        {/*
          The level in figures as well as as a bar: a bar's length is hard to
          judge and impossible to compare from memory.
        */}
        <output htmlFor={id} className="text-sm tabular-nums leading-tight text-ink-soft">
          {value === 0 ? "off" : value}
        </output>
      </div>
      <input
        id={id}
        type="range"
        min={0}
        max={100}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
        // How far along the bar is, for the stylesheet to fill it to the knob.
        style={{ "--fill": `${value}%` } as React.CSSProperties}
      />
    </div>
  );
}
