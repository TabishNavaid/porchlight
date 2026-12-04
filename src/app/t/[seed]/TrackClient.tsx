"use client";

/**
 * A single track, playing.
 *
 * The same game screen as the radio, for one track: its name, one button, and
 * the picture of the world it plays in, with the record player standing in
 * it. The picture follows the audio the way the radio's does — through its
 * own loop painting a canvas, never through React.
 *
 * There is no precomputed passage here. The landing page ships one because it
 * has exactly one opening track and can measure it ahead of time; this page is
 * a different seed every time it is opened, so before the gesture the record
 * sits still. A shipped timeline of the wrong track would be moving to music
 * nobody is playing.
 */

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";

import { Announcer } from "@/components/Announcer";
import { CopyLink } from "@/components/CopyLink";
import { PixelIcon } from "@/pixel/PixelIcon";
import { PixelStage } from "@/pixel/PixelStage";
import { SeedSigil, sigilTint } from "@/components/SeedSigil";
import { Place } from "@/components/world/Place";
import { TRACK_PAGE } from "@/content/glossary";
import { BAND_COUNT, readBands } from "@/lib/bands";
import { usePrefersReducedMotion } from "@/lib/reduced-motion";
import { trackHref } from "@/lib/track-link";
import { worldFor } from "@/worlds";

/** Lengths offered when sending this track to the render queue. */
const LENGTHS = [20, 30, 45, 60, 90];

/** Matches the analyser the radio builds, so both read the same resolution. */
const FFT_SIZE = 1024;

export function TrackClient({
  seed,
  hex,
  name,
  packId,
  packName,
  musicKey,
  bpm,
  detail,
}: {
  seed: number;
  hex: string;
  name: string;
  packId: string;
  packName: string;
  musicKey?: string;
  bpm?: number;
  /** The server-rendered heading block, laid out beside the mark. */
  /** Seed, style, key and tempo, as one line. */
  detail: string;
}) {
  const reduced = usePrefersReducedMotion();
  const [status, setStatus] = useState<"silent" | "loading" | "playing">("silent");
  const [shareQuery, setShareQuery] = useState<string | null>(null);
  const [length, setLength] = useState(60);
  const analyser = useRef<{ getValue(): Float32Array | Float32Array[] } | null>(null);
  const player = useRef<{ start(b?: number): Promise<void>; dispose(): void } | null>(null);
  const attempt = useRef(0);
  const playing = status === "playing";

  useEffect(() => () => {
    player.current?.dispose();
    player.current = null;
  }, []);

  const play = useCallback(async () => {
    const generation = ++attempt.current;
    const current = () => generation === attempt.current;
    setStatus("loading");

    const Tone = await import("tone");
    const [{ LivePlayer }, { getPack, stationSpec }, { specToQuery }] = await Promise.all([
      import("@/studio/player"),
      import("@/styles"),
      import("@/engine/spec"),
    ]);
    if (!current()) return;

    const pack = getPack(packId);
    if (!pack) {
      setStatus("silent");
      return;
    }
    // The same track the radio plays for this seed and station: the seed
    // decides the key, tempo and chords, and a link that names a key or a
    // tempo of its own overrides them.
    const spec = stationSpec(pack, seed, {
      minutes: 4,
      ...(musicKey ? { key: musicKey as never } : {}),
      ...(bpm ? { bpm } : {}),
    });

    await Tone.start();
    if (!current()) return;

    player.current?.dispose();
    const node = new Tone.Analyser("fft", FFT_SIZE / 2);
    Tone.getDestination().connect(node);
    analyser.current = node;

    const live = new LivePlayer(spec);
    player.current = live;
    setShareQuery(specToQuery(spec));
    await live.start(0);
    if (!current()) {
      live.dispose();
      return;
    }
    setStatus("playing");
  }, [seed, packId, musicKey, bpm]);

  const stop = useCallback(() => {
    attempt.current++;
    player.current?.dispose();
    player.current = null;
    analyser.current = null;
    setStatus("silent");
  }, []);

  /**
   * The mark breathes with the mix and the ring around it takes the low band.
   * Two custom properties on one element rather than attributes on several, so
   * a frame costs two style writes and the browser composites the rest.
   */
  /**
   * The deck's numbers. Silent, the analyser is absent and the bands read as
   * zero, so the record sits still and nothing bobs to a beat that is not there;
   * playing, they are the same six bands the studio's meters read.
   */
  const bands = useRef<Float32Array>(new Float32Array(BAND_COUNT));
  const smoothed = useRef<Float32Array>(new Float32Array(BAND_COUNT));
  const read = useCallback(() => {
    readBands(analyser.current, bands.current, smoothed.current);
  }, []);

  const href = trackHref(seed, { packId, key: musicKey, bpm });

  const world = worldFor(packId);

  return (
    <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,24rem)_minmax(0,1fr)] lg:gap-8">
      {/*
        `min-w-0` because a grid item will not shrink below its content, and a
        long track name would otherwise widen the column past a phone's screen.
      */}
      <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-6">
        <div className="box px-5 py-4">
          <p className="text-base text-mint">
            {packName} · <Place world={world} />
          </p>
          <h1 id="track-heading" className="mt-1 break-words font-display text-4xl leading-none text-ink sm:text-5xl">
            {name}
          </h1>
        </div>

        <section aria-label="Player" className="box p-4">
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => (playing ? stop() : void play())}
              className="btn-pop inline-flex min-h-[56px] items-center gap-2 px-4 font-display text-2xl leading-none"
            >
              <PixelIcon name={playing ? "pause" : "play"} size={22} />
              {playing ? "Pause" : status === "loading" ? TRACK_PAGE.loading : TRACK_PAGE.play}
            </button>
            <CopyLink
              href={href}
              className="btn-soft inline-flex min-h-[44px] items-center px-3 text-base leading-none"
            />
          </div>

          <div className="mt-4 flex items-center gap-3 border-t-[3px] border-line pt-4">
            {/*
              The mark is the track's face and the thing a shared link previews
              with, so it is named rather than decoration.
            */}
            <SeedSigil
              seed={seed}
              size={40}
              tint={sigilTint(packId, seed)}
              label={`The mark for ${name}`}
              className="shrink-0"
            />
            <p className="text-base uppercase leading-snug text-ink-soft">{detail}</p>
          </div>

          {/*
            The two things to do with it. They wait for the engine for the same
            reason the radio's do: the studio link carries the whole spec, and
            nothing has encoded one until something has been played.
          */}
          {shareQuery ? (
            <div className="mt-4 flex flex-wrap items-center gap-3 border-t-[3px] border-line pt-4 text-base">
              <Link
                href={`/studio?${shareQuery}`}
                className="btn-soft inline-flex min-h-[44px] items-center px-3 leading-none"
              >
                Open in the studio
              </Link>
              <label htmlFor="track-length" className="sr-only">Render length</label>
              <select
                id="track-length"
                value={length}
                onChange={(event) => setLength(Number(event.target.value))}
                className="min-h-[44px] border-[3px] border-edge bg-card px-2 text-ink"
              >
                {LENGTHS.map((minutes) => (
                  <option key={minutes} value={minutes} className="bg-card">{minutes} minutes</option>
                ))}
              </select>
              <Link
                href={`/render?${withLength(shareQuery, length)}`}
                className="btn-soft inline-flex min-h-[44px] items-center px-3 leading-none"
              >
                Render it
              </Link>
            </div>
          ) : null}
        </section>

        <div className="box p-4">
          <p className="text-ink-soft">{TRACK_PAGE.same}</p>
          <p className="mt-3 text-ink-soft">{TRACK_PAGE.own}</p>
          <p className="mt-4">
            <Link href="/" className="btn-soft inline-flex min-h-[44px] items-center px-4 text-base leading-none">
              Hear the radio
            </Link>
          </p>
        </div>

        {/* The same throttled region the studio and the radio use. */}
        <Announcer
          minIntervalMs={2000}
          message={
            status === "loading"
              ? TRACK_PAGE.loading
              : `${playing ? "Playing" : "Stopped"} ${name}, ${packName}, seed ${hex}.`
          }
        />
      </div>

      <div className="box self-start">
        <PixelStage worldId={world.id} playing={playing} reduced={reduced} bands={bands} read={read} />
      </div>
    </div>
  );
}

function withLength(query: string, minutes: number): string {
  const params = new URLSearchParams(query);
  params.set("min", String(minutes));
  return params.toString();
}
