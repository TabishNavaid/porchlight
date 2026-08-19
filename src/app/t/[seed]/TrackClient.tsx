"use client";

/**
 * A single track, playing.
 *
 * The mark is the page, at a size that makes it the thing you remember, and it
 * moves with the audio the same way the cassette's reels do — through one
 * animation frame writing attributes, never through React.
 *
 * There is no precomputed passage here. The landing page ships one because it
 * has exactly one opening track and can measure it ahead of time; this page is
 * a different seed every time it is opened, so before the gesture the mark
 * simply holds still. A shipped timeline of the wrong track would be moving to
 * music nobody is playing.
 */

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";

import { Announcer } from "@/components/Announcer";
import { CopyLink } from "@/components/CopyLink";
import { SeedSigil, sigilTint } from "@/components/SeedSigil";
import { TRACK_PAGE } from "@/content/glossary";
import { BAND_COUNT, readBands } from "@/lib/bands";
import { usePrefersReducedMotion } from "@/lib/reduced-motion";
import { trackHref } from "@/lib/track-link";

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
  children,
}: {
  seed: number;
  hex: string;
  name: string;
  packId: string;
  packName: string;
  musicKey?: string;
  bpm?: number;
  /** The server-rendered heading block, laid out beside the mark. */
  children: React.ReactNode;
}) {
  const reduced = usePrefersReducedMotion();
  const [status, setStatus] = useState<"silent" | "loading" | "playing">("silent");
  const [shareQuery, setShareQuery] = useState<string | null>(null);
  const [length, setLength] = useState(60);
  const markRef = useRef<HTMLDivElement>(null);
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
    const [{ LivePlayer }, { getPack, packToSpec }, { specToQuery }] = await Promise.all([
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
    const spec = packToSpec(pack, seed, {
      minutes: 20,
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
  useEffect(() => {
    const mark = markRef.current;
    if (!mark || reduced) return;
    const out = new Float32Array(BAND_COUNT);
    const smoothed = new Float32Array(BAND_COUNT);
    let frame = 0;
    const loop = () => {
      readBands(analyser.current, out, smoothed);
      let energy = 0;
      for (let b = 0; b < BAND_COUNT; b++) energy += out[b];
      mark.style.setProperty("--pulse", (1 + Math.min(1, out[0]) * 0.045).toFixed(4));
      mark.style.setProperty("--halo", (0.05 + (energy / BAND_COUNT) * 0.45).toFixed(3));
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
  }, [reduced]);

  const href = trackHref(seed, { packId, key: musicKey, bpm });

  return (
    <div className="grid items-center gap-x-16 gap-y-12 lg:grid-cols-[minmax(0,1fr)_minmax(0,380px)]">
      {/*
        The mark leads on a narrow screen and sits beside the words on a wide
        one. It is the track's face and the thing a shared link previews with,
        so it is not decoration next to a heading.
      */}
      <div
        ref={markRef}
        className="relative order-1 flex items-center justify-center lg:order-2"
        style={{ "--pulse": 1, "--halo": 0.05 } as React.CSSProperties}
      >
        <span
          aria-hidden
          className="absolute h-[68%] w-[68%] rounded-full"
          style={{
            background: "radial-gradient(closest-side, var(--on-band-accent), transparent)",
            opacity: "var(--halo)",
          }}
        />
        <SeedSigil
          seed={seed}
          size={320}
          tint={sigilTint(packId, seed)}
          label={`The mark for ${name}`}
          className="relative w-full max-w-[320px]"
          style={{ transform: "scale(var(--pulse))" }}
        />
      </div>

      <div className="order-2 lg:order-1">
        {children}

      <div className="mt-9 flex flex-wrap items-center gap-x-4 gap-y-4">
        <button
          type="button"
          onClick={() => (playing ? stop() : void play())}
          className="btn-clay inline-flex min-h-[56px] items-center gap-3 rounded-full px-8 text-lg font-medium"
        >
          <span aria-hidden className="text-sm leading-none">{playing ? "❙❙" : "▶"}</span>
          {playing ? "Pause" : status === "loading" ? TRACK_PAGE.loading : TRACK_PAGE.play}
        </button>

        <CopyLink
          href={href}
          className="inline-flex min-h-[56px] items-center rounded-full border border-line-strong px-6 text-sm text-on-band hover:border-clay hover:text-on-band-accent"
        />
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

      {/*
        The two things to do with it. They wait for the engine for the same
        reason the radio's do: the studio link carries the whole spec, and
        nothing has encoded one until something has been played.
      */}
      {shareQuery ? (
        <div className="mt-8 flex flex-wrap items-center gap-x-5 gap-y-3 text-sm">
          <Link
            href={`/studio?${shareQuery}`}
            className="flex min-h-[44px] items-center rounded-full border border-line-strong px-5 text-on-band hover:border-clay hover:text-on-band-accent"
          >
            Open in the studio
          </Link>
          <span className="flex min-h-[44px] items-center gap-2">
            <label htmlFor="track-length" className="sr-only">Render length</label>
            <select
              id="track-length"
              value={length}
              onChange={(event) => setLength(Number(event.target.value))}
              className="min-h-[44px] rounded-full border border-line-strong bg-transparent px-4 text-on-band"
            >
              {LENGTHS.map((minutes) => (
                <option key={minutes} value={minutes}>{minutes} minutes</option>
              ))}
            </select>
            <Link
              href={`/render?${withLength(shareQuery, length)}`}
              className="flex min-h-[44px] items-center rounded-full border border-line-strong px-5 text-on-band hover:border-clay hover:text-on-band-accent"
            >
              Render it
            </Link>
          </span>
        </div>
      ) : null}
      </div>
    </div>
  );
}

/** Swap the length into an encoded spec query without decoding the spec. */
function withLength(query: string, minutes: number): string {
  const params = new URLSearchParams(query);
  params.set("min", String(minutes));
  return params.toString();
}
