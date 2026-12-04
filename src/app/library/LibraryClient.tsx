"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

import { GlossaryTip } from "@/components/GlossaryTip";
import { SeedSigil, sigilTint } from "@/components/SeedSigil";
import { formatClock } from "@/components/TimeReadout";
import { getMood } from "@/engine/moods";
import { seedToHex } from "@/engine/rng";
import { CopyLink } from "@/components/CopyLink";
import { trackHref } from "@/lib/track-link";
import { ENGINE_VERSION, LENGTH_PRESETS, specToQuery, normalizeSpec } from "@/engine/spec";
import { deleteTrack, loadOutputFolder, loadTracks, type LibraryTrack } from "@/library/db";

export function LibraryClient() {
  const [tracks, setTracks] = useState<LibraryTrack[]>([]);
  const [directory, setDirectory] = useState<FileSystemDirectoryHandle | null>(null);
  const [playing, setPlaying] = useState<{ id: string; url: string } | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [encoding, setEncoding] = useState<{ id: string; message: string } | null>(null);
  // One picture for the whole page rather than one per row: somebody exporting
  // twenty tracks for a channel wants the same artwork on all twenty, and a
  // file input on every row would be twenty chances to pick the wrong one.
  const [still, setStill] = useState<File | null>(null);

  useEffect(() => {
    void loadTracks().then((value) => {
      setTracks(value);
      setLoaded(true);
    });
    void loadOutputFolder().then(setDirectory);
    return () => {
      if (playing) URL.revokeObjectURL(playing.url);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /**
   * Play the file itself rather than a fresh render of it. The library keeps
   * only metadata, so this reads the WAV back out of the folder the user chose.
   */
  const play = useCallback(async (track: LibraryTrack) => {
    if (!directory) {
      setNotice("Reconnect the output folder on the render page to play files from here.");
      return;
    }
    try {
      const handle = await directory.getFileHandle(track.fileName);
      const file = await handle.getFile();
      if (playing) URL.revokeObjectURL(playing.url);
      setPlaying({ id: track.id, url: URL.createObjectURL(file) });
      setNotice(null);
    } catch {
      setNotice(`Could not find ${track.fileName} in ${directory.name}. It may have moved.`);
    }
  }, [directory, playing]);

  /**
   * Turn a finished WAV into an MP4 with a still, next to it in the same folder.
   *
   * The encoder is 31 MB of wasm and it loads on this click rather than with
   * the page: most renders never become videos, and the landing page has a
   * tight bundle budget. The first export a visitor asks for pays the download;
   * the rest do not.
   *
   * The still is the track's own seed sigil, tinted the same way the row's mark
   * is, so the picture in the video and the mark in the library are the same
   * object. `still.ts` takes a supplied image instead when one is given.
   */
  const makeVideo = useCallback(async (track: LibraryTrack) => {
    if (!directory) {
      setNotice("Reconnect the output folder on the render page to make an MP4.");
      return;
    }
    setNotice(null);
    setEncoding({ id: track.id, message: "loading the encoder" });
    try {
      const [{ encodeStillMp4 }, { sigilStillPng }] = await Promise.all([
        import("@/render/video"),
        import("@/render/still"),
      ]);
      const audio = await (await directory.getFileHandle(track.fileName)).getFile();
      const image = still ?? await sigilStillPng({
        seed: track.spec.seed,
        tint: sigilTint(track.spec.packId ?? track.spec.moodId, track.spec.seed),
      });

      const mp4 = await encodeStillMp4({
        audio,
        image,
        durationSeconds: track.durationSeconds,
        onProgress: ({ fraction }) => {
          setEncoding({ id: track.id, message: `${Math.round(fraction * 100)}% encoded` });
        },
      });

      const name = track.fileName.replace(/\.wav$/i, ".mp4");
      const writable = await (await directory.getFileHandle(name, { create: true })).createWritable();
      await writable.write(mp4);
      await writable.close();
      setNotice(`Wrote ${name} (${(mp4.size / 1e6).toFixed(1)} MB), ready to upload.`);
    } catch (error) {
      setNotice(`Could not make the MP4: ${(error as Error).message}`);
    } finally {
      setEncoding(null);
    }
  }, [directory, still]);

  /**
   * The description block and the chapter list, on the clipboard.
   *
   * This is the same text the queue writes beside the WAV. It covers tracks
   * whose `.txt` is missing, and the case where the folder is not to hand. One
   * button rather than two: a description and its chapters go into the same box
   * on YouTube, in that order.
   */
  const copyDescription = useCallback(async (track: LibraryTrack) => {
    const { trackMetadataText } = await import("@/render/metadata");
    try {
      await navigator.clipboard.writeText(trackMetadataText(track.sidecar));
      setNotice(`Copied the description and chapters for ${track.name}.`);
    } catch {
      setNotice("This browser would not let the page write to the clipboard.");
    }
  }, []);

  const remove = useCallback(async (track: LibraryTrack) => {
    await deleteTrack(track.id);
    setTracks((value) => value.filter((candidate) => candidate.id !== track.id));
    setNotice(`Removed ${track.name} from the library. The file on disk is untouched.`);
  }, []);

  return (
    <main className="mx-auto w-full max-w-5xl flex-1 px-4 pb-16 pt-5 sm:px-8">
      <div className="box flex flex-col px-5 pb-12 pt-6">
      <h1 className="font-display text-display text-ink">Library</h1>
      <p className="mt-4 max-w-[68ch] text-lg leading-[1.7] text-ink-soft">
        Everything you have rendered, with the loudness we actually measured in the finished
        file. The audio lives in your folder. This page is only the index.
      </p>

      <p aria-live="polite" className="mt-4 min-h-[1.25rem] text-sm text-pop">
        {notice}
      </p>

      {tracks.length > 0 ? (
        <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-ink-soft">
          <span className="flex items-center gap-2">
            Picture for MP4s
            <GlossaryTip id="mp4" />
          </span>
          <span>{still ? still.name : "each track's own mark"}</span>
          <label className="min-h-[24px] cursor-pointer text-mint underline decoration-dotted underline-offset-4 hover:text-ink">
            Use my own image
            <input
              type="file"
              accept="image/*"
              className="sr-only"
              onChange={(event) => setStill(event.target.files?.[0] ?? null)}
            />
          </label>
          {still ? (
            <button
              type="button"
              onClick={() => setStill(null)}
              className="min-h-[24px] text-mint underline decoration-dotted underline-offset-4 hover:text-ink"
            >
              Back to the mark
            </button>
          ) : null}
        </div>
      ) : null}

      {!loaded ? (
        <p className="mt-8 text-ink-soft">Loading…</p>
      ) : tracks.length === 0 ? (
        <p className="mt-10 max-w-[56ch] text-ink-soft">
          Nothing here yet.{" "}
          <Link href="/studio" className="text-mint underline">
            Make something in the studio
          </Link>{" "}
          and send it to the render queue.
        </p>
      ) : (
        /*
          Rows rather than cards. Five things at a glance (the mark, the name,
          the mood, how long it is and when it was made) with the reference
          numbers behind an expand, because loudness, true peak, seed and path
          are checked once and never again. Tonal separation instead of borders.
        */
        <ul className="-mx-4 mt-10 flex flex-col">
          {tracks.map((track) => {
            const mood = getMood(track.spec.moodId);
            const onTarget = Math.abs(track.integratedLufs - track.sidecar.loudness.targetLufs) <= 0.5;
            /**
             * The engine that made this file may not be the current one.
             *
             * Determinism holds within one engine version and does not hold
             * across versions: the same spec through 1.0.0 and through 1.1.0
             * gives two different pieces of music, because 1.1.0 rebuilt the
             * drum kits and the voice levels. Comparing the sidecar's version
             * against `ENGINE_VERSION` is what stops "Render again at 45m"
             * quietly producing something that is not a longer version of the
             * file sitting on disk.
             */
            const stale = track.sidecar.engine !== ENGINE_VERSION;
            return (
              <li key={track.id} className="px-4 odd:bg-card/35">
                <details className="group">
                  <summary className="flex cursor-pointer list-none flex-wrap items-center gap-x-6 gap-y-2 py-4">
                    <SeedSigil
                      seed={track.spec.seed}
                      size={36}
                      tint={sigilTint(track.spec.packId ?? track.spec.moodId, track.spec.seed)}
                      label={`Seed ${seedToHex(track.spec.seed)}`}
                      className="shrink-0"
                    />
                    <span className="min-w-[14ch] flex-1 font-display text-xl text-ink">
                      {track.name}
                    </span>
                    <span className="w-[13ch] text-sm text-ink-soft">{mood.label}</span>
                    <span className="w-[7ch] font-mono text-sm text-ink-soft">
                      {formatClock(track.durationSeconds)}
                    </span>
                    <span className="w-[13ch] font-mono text-xs text-ink-soft">
                      {new Date(track.renderedAt).toLocaleDateString()}
                    </span>
                    {stale ? (
                      <span
                        className="rounded-sm border border-rust/50 px-1.5 py-0.5 font-mono text-xs uppercase tracking-[0.12em] text-rust"
                        title={`Made by engine ${track.sidecar.engine}; this is ${ENGINE_VERSION}`}
                      >
                        engine {track.sidecar.engine}
                      </span>
                    ) : null}
                    <span
                      aria-hidden
                      className="font-mono text-xs text-ink-soft transition-transform group-open:rotate-90"
                    >
                      ›
                    </span>
                    <span className="sr-only">Show the numbers for {track.name}</span>
                  </summary>

                  <div className="pb-5 pl-[3.75rem]">
                    <dl className="grid grid-cols-2 gap-x-8 gap-y-3 text-sm sm:grid-cols-4">
                      <div>
                        <dt className="flex items-center gap-1 font-mono text-xs uppercase tracking-[0.14em] text-ink-soft">
                          Loudness
                          <GlossaryTip id="lufs" />
                        </dt>
                        <dd className={`font-mono ${onTarget ? "text-mint" : "text-pop"}`}>
                          {track.integratedLufs.toFixed(2)} LUFS
                        </dd>
                      </div>
                      <div>
                        <dt className="flex items-center gap-1 font-mono text-xs uppercase tracking-[0.14em] text-ink-soft">
                          True peak
                          <GlossaryTip id="true-peak" />
                        </dt>
                        <dd className="font-mono">{track.truePeakDb.toFixed(2)} dBTP</dd>
                      </div>
                      <div>
                        <dt className="font-mono text-xs uppercase tracking-[0.14em] text-ink-soft">Seed</dt>
                        <dd className="font-mono">{seedToHex(track.spec.seed)}</dd>
                      </div>
                      <div>
                        <dt className="font-mono text-xs uppercase tracking-[0.14em] text-ink-soft">Key and tempo</dt>
                        <dd className="font-mono">{track.spec.key} · {track.spec.bpm} bpm</dd>
                      </div>
                      <div className="col-span-2 sm:col-span-4">
                        <dt className="font-mono text-xs uppercase tracking-[0.14em] text-ink-soft">File</dt>
                        <dd className="truncate font-mono text-xs">
                          {track.folderName ? `${track.folderName}/` : ""}{track.fileName}
                        </dd>
                      </div>
                    </dl>

                    {playing?.id === track.id ? (
                      <audio src={playing.url} controls autoPlay className="mt-4 w-full" />
                    ) : null}

                    <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-3 text-sm">
                      <button
                        type="button"
                        onClick={() => play(track)}
                        className="min-h-[24px] text-mint underline decoration-dotted underline-offset-4 hover:text-ink"
                      >
                        Play the file
                      </button>
                      <CopyLink
                        href={trackHref(track.spec.seed, {
                          packId: track.spec.packId, key: track.spec.key, bpm: track.spec.bpm,
                        })}
                        label="Copy track link"
                        className="min-h-[24px] text-mint underline decoration-dotted underline-offset-4 hover:text-ink"
                      />
                      <button
                        type="button"
                        onClick={() => copyDescription(track)}
                        className="min-h-[24px] text-mint underline decoration-dotted underline-offset-4 hover:text-ink"
                      >
                        Copy the description
                      </button>
                      <button
                        type="button"
                        onClick={() => makeVideo(track)}
                        disabled={encoding !== null}
                        className="min-h-[24px] text-mint underline decoration-dotted underline-offset-4 hover:text-ink disabled:text-ink-soft disabled:no-underline"
                      >
                        {encoding?.id === track.id ? encoding.message : "Make an MP4"}
                      </button>
                      <Link
                        href={`/studio?${specToQuery(track.spec)}`}
                        className="min-h-[24px] text-mint underline decoration-dotted underline-offset-4 hover:text-ink"
                      >
                        Open in the studio
                      </Link>
                      <span className="flex items-center gap-2">
                        <label htmlFor={`rerender-${track.id}`} className="text-ink-soft">
                          Render again at
                        </label>
                        <RerenderLink track={track} id={`rerender-${track.id}`} stale={stale} />
                      </span>

                      {/*
                        Removing is the one action here that cannot be undone by
                        pressing something else, so it does not sit in a row with
                        four that can.
                      */}
                      <span className="ml-auto flex items-center gap-3 border-l border-line pl-5">
                        <button
                          type="button"
                          onClick={() => remove(track)}
                          className="min-h-[24px] text-rust underline decoration-dotted underline-offset-4 hover:text-ink"
                        >
                          Remove from library
                        </button>
                      </span>
                    </div>
                    <p className="mt-2 text-xs text-ink-soft">
                      Removing takes it out of this index. The file in your folder is untouched.
                    </p>
                    {stale ? (
                      <p className="mt-2 max-w-[70ch] text-xs text-rust">
                        This file was made by engine {track.sidecar.engine}. The engine is now{" "}
                        {ENGINE_VERSION}, and the same seed no longer produces the same audio.
                        Rendering it again gives a different track, not a longer copy of this one.
                        The file in your folder is the only copy of what you have.
                      </p>
                    ) : null}
                  </div>
                </details>
              </li>
            );
          })}
        </ul>
      )}

      {/*
        The list is short and the page is tall, and four rows above an empty
        two thirds reads as broken rather than as roomy. This is the bottom of
        the composition: what is actually in the folder, totalled.
      */}
      {loaded && tracks.length > 0 ? (
        <footer className="mt-auto border-t border-line/60 pt-6">
          <dl className="flex flex-wrap gap-x-12 gap-y-3 font-mono text-xs uppercase tracking-[0.14em]">
            <div>
              <dt className="text-ink-soft">Tracks</dt>
              <dd className="mt-1 text-base normal-case tracking-normal text-ink">{tracks.length}</dd>
            </div>
            <div>
              <dt className="text-ink-soft">Audio</dt>
              <dd className="mt-1 text-base normal-case tracking-normal text-ink">
                {formatClock(tracks.reduce((sum, track) => sum + track.durationSeconds, 0))}
              </dd>
            </div>
            <div>
              <dt className="text-ink-soft">On target</dt>
              <dd className="mt-1 text-base normal-case tracking-normal text-ink">
                {tracks.filter((track) =>
                  Math.abs(track.integratedLufs - track.sidecar.loudness.targetLufs) <= 0.5).length}
                {" of "}{tracks.length}
                <span className="ml-2 text-sm text-ink-soft">within 0.5 LUFS</span>
              </dd>
            </div>
            <div className="min-w-[16ch]">
              <dt className="text-ink-soft">Folder</dt>
              <dd className="mt-1 truncate text-base normal-case tracking-normal text-ink">
                {directory?.name ?? tracks[0]?.folderName ?? "not connected"}
              </dd>
            </div>
          </dl>
        </footer>
      ) : null}
      </div>
    </main>
  );
}

/**
 * The sidecar holds the whole spec, so re-rendering at a different length is
 * the same spec with one number changed.
 */
function RerenderLink({ track, id, stale }: { track: LibraryTrack; id: string; stale: boolean }) {
  const [minutes, setMinutes] = useState(track.spec.minutes);
  const query = specToQuery(normalizeSpec({ ...track.spec, minutes }));

  return (
    <>
      <select
        id={id}
        value={minutes}
        onChange={(event) => setMinutes(Number(event.target.value))}
        className="h-8 rounded-sm border-b border-line-strong bg-transparent px-1 font-mono text-xs focus:border-pop"
      >
        {LENGTH_PRESETS.map((preset) => (
          <option key={preset} value={preset}>{preset}m</option>
        ))}
      </select>
      {/*
        The wording changes rather than the button disappearing. A stale track
        can still be re-rendered; the result is a good track that is a different
        one, and that has to be said before the click rather than discovered
        afterwards from a file that sounds wrong.
      */}
      <Link
        href={`/render?${query}`}
        className={stale ? "text-rust underline hover:text-ink" : "text-mint underline hover:text-ink"}
      >
        {stale ? "Queue it (will sound different)" : "Queue it"}
      </Link>
    </>
  );
}
