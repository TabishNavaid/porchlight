import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { TrackClient } from "@/app/t/[seed]/TrackClient";
import { TRACK_PAGE } from "@/content/glossary";
import { PACK_INDEX } from "@/content/pack-index";
import { parseSeed, seedToHex } from "@/engine/rng";
import { trackHref } from "@/lib/track-link";
import { trackName } from "@/lib/track-name";

/**
 * One track, at an address.
 *
 * Generation is deterministic, so a seed is a complete description of a piece
 * of music and a link to one is a link to the music itself rather than to a
 * copy of it. That is the whole reason this route exists, and it is what the
 * page says out loud rather than leaving somebody to notice.
 *
 * The seed is the path and the three things that change what you hear at the
 * top level — style, key, tempo — are query parameters. Everything else stays
 * at its default, because this is a link to be pasted into a message and a
 * hundred characters of fader positions is a link nobody sends.
 *
 * Nothing here imports the engine. The seed arithmetic, the name and the pack
 * summaries are all reachable without it, so a shared link paints before
 * anything has been asked to make a sound.
 */

/** The engine's own range. Anything outside it is a link that was mistyped. */
const BPM_MIN = 50;
const BPM_MAX = 180;

const KEYS = ["C", "Db", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"];

interface Resolved {
  seed: number;
  hex: string;
  name: string;
  packId: string;
  packName: string;
  musicKey?: string;
  bpm?: number;
}

async function resolve(
  params: Promise<{ seed: string }>,
  searchParams: Promise<Record<string, string | string[] | undefined>>,
): Promise<Resolved | null> {
  const { seed: raw } = await params;
  const query = await searchParams;
  const one = (key: string) => {
    const value = query[key];
    return Array.isArray(value) ? value[0] : value;
  };

  const seed = parseSeed(raw);
  // `parseSeed` takes anything and returns something, so a path of "banana"
  // would otherwise render a real page for a track nobody linked to.
  if (!/^[0-9a-fA-F]{1,8}$/.test(raw.trim()) || !Number.isFinite(seed)) return null;

  const style = one("style");
  const pack = PACK_INDEX.find((entry) => entry.id === style) ?? PACK_INDEX.find((entry) => entry.id === "chillhop")!;
  const key = one("key");
  const bpm = Number(one("bpm"));

  return {
    seed,
    hex: seedToHex(seed),
    name: trackName(seed),
    packId: pack.id,
    packName: pack.name,
    musicKey: key && KEYS.includes(key) ? key : undefined,
    bpm: Number.isFinite(bpm) && bpm >= BPM_MIN && bpm <= BPM_MAX ? Math.round(bpm) : undefined,
  };
}

export async function generateMetadata(
  { params, searchParams }: PageProps<"/t/[seed]">,
): Promise<Metadata> {
  const track = await resolve(params, searchParams);
  if (!track) return { title: "Track not found — Porchlight" };

  const title = `${track.name} — Porchlight`;
  const description =
    `A ${track.packName} track, generated from seed ${track.hex}. Open the link and you hear exactly this: same notes, same drums, same file.`;
  /*
    The card image is a route of its own rather than the `opengraph-image` file
    convention, because the convention's generated URL carries the path and not
    the query, and the style in the query is what decides the mark's colour. A
    shared Felt Piano link would have previewed in Chillhop's tint.
  */
  const image = `/t/${track.hex}/card?style=${track.packId}`;

  return {
    title,
    description,
    alternates: { canonical: trackHref(track.seed, { packId: track.packId, key: track.musicKey, bpm: track.bpm }) },
    openGraph: {
      title, description, type: "music.song",
      images: [{ url: image, width: 1200, height: 630, alt: `The mark for ${track.name}` }],
    },
    twitter: {
      card: "summary_large_image", title, description,
      images: [{ url: image, alt: `The mark for ${track.name}` }],
    },
  };
}

export default async function TrackPage({ params, searchParams }: PageProps<"/t/[seed]">) {
  const track = await resolve(params, searchParams);
  if (!track) notFound();

  const detail = [
    track.hex.toUpperCase(),
    track.packName,
    track.musicKey ? `key of ${track.musicKey}` : null,
    track.bpm ? `${track.bpm} bpm` : null,
  ].filter(Boolean).join(" · ");

  return (
    <main className="flex-1">
      <section className="band-paper" aria-labelledby="track-heading">
        <div className="mx-auto w-full max-w-6xl px-5 pb-24 pt-16">
          <TrackClient {...track}>
            <p className="font-mono text-xs uppercase tracking-[0.2em] text-on-band-accent">{detail}</p>
            <h1 id="track-heading" className="mt-4 font-display text-title text-on-band">
              {track.name}
            </h1>
            <p className="mt-6 max-w-[46ch] text-lg text-on-band-soft">{TRACK_PAGE.same}</p>
          </TrackClient>
        </div>
      </section>

      {/* The licence claim keeps one ground across the whole product. */}
      <section aria-labelledby="track-licence" className="band-plum">
        <div className="mx-auto w-full max-w-6xl px-5 py-20">
          <h2 id="track-licence" className="font-display text-2xl text-on-band">
            You own what comes out.
          </h2>
          <p className="mt-4 max-w-[62ch] text-on-band-soft">{TRACK_PAGE.own}</p>
          <p className="mt-8">
            <Link
              href="/"
              className="inline-flex min-h-[44px] items-center rounded-full border border-current px-5 text-sm text-on-band hover:text-on-band-accent"
            >
              Hear the radio
            </Link>
          </p>
        </div>
      </section>
    </main>
  );
}
