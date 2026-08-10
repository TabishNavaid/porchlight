"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

import { GlossaryTip } from "@/components/GlossaryTip";
import { SeedSigil, sigilTint } from "@/components/SeedSigil";
import { formatClock } from "@/components/TimeReadout";
import { getMood } from "@/engine/moods";
import { seedToHex } from "@/engine/rng";
import { LENGTH_PRESETS, specToQuery, normalizeSpec } from "@/engine/spec";
import { deleteTrack, loadOutputFolder, loadTracks, type LibraryTrack } from "@/library/db";

export function LibraryClient() {
  const [tracks, setTracks] = useState<LibraryTrack[]>([]);
  const [directory, setDirectory] = useState<FileSystemDirectoryHandle | null>(null);
  const [playing, setPlaying] = useState<{ id: string; url: string } | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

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
   * Play the file itself, not a fresh render of it. The library keeps only
   * metadata, so this reads the WAV back out of the folder the user chose.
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

  const remove = useCallback(async (track: LibraryTrack) => {
    await deleteTrack(track.id);
    setTracks((value) => value.filter((candidate) => candidate.id !== track.id));
    setNotice(`Removed ${track.name} from the library. The file on disk is untouched.`);
  }, []);

  return (
    <main className="mx-auto w-full max-w-4xl flex-1 px-5 py-8">
      <h1 className="font-display text-3xl tracking-tight">Library</h1>
      <p className="mt-1 max-w-prose text-sm text-bone-dim">
        Everything you have rendered, with the loudness we actually measured in the finished
        file. The audio lives in your folder — this is the index, not a copy.
      </p>

      <p aria-live="polite" className="mt-3 min-h-[1.25rem] text-sm text-lamp">
        {notice}
      </p>

      {!loaded ? (
        <p className="text-bone-dim">Loading…</p>
      ) : tracks.length === 0 ? (
        <p className="mt-6 rounded-xl border border-edge bg-panel p-6 text-sm text-bone-dim">
          Nothing here yet.{" "}
          <Link href="/studio" className="text-sage underline">
            Make something in the studio
          </Link>{" "}
          and send it to the render queue.
        </p>
      ) : (
        <ul className="mt-6 flex flex-col gap-3">
          {tracks.map((track) => {
            const mood = getMood(track.spec.moodId);
            const onTarget = Math.abs(track.integratedLufs - track.sidecar.loudness.targetLufs) <= 0.5;
            return (
              <li key={track.id} className="rounded-xl border border-edge bg-panel p-4">
                <div className="flex items-start gap-4">
                  <SeedSigil
                    seed={track.spec.seed}
                    size={44}
                    tint={sigilTint(track.spec.moodId, track.spec.seed)}
                    label={`Seed ${seedToHex(track.spec.seed)}`}
                    className="mt-0.5 shrink-0 text-lamp"
                  />
                  <div className="flex flex-1 flex-wrap items-baseline justify-between gap-2">
                    <h2 className="font-display text-xl">{track.name}</h2>
                    <span className="font-mono text-xs text-bone-faint">
                      {new Date(track.renderedAt).toLocaleString()}
                    </span>
                  </div>
                </div>

                <dl className="mt-3 grid grid-cols-2 gap-x-6 gap-y-2 text-sm sm:grid-cols-4">
                  <div>
                    <dt className="text-bone-faint">Mood</dt>
                    <dd>{mood.label}</dd>
                  </div>
                  <div>
                    <dt className="text-bone-faint">Key and tempo</dt>
                    <dd className="font-mono">{track.spec.key} · {track.spec.bpm} bpm</dd>
                  </div>
                  <div>
                    <dt className="text-bone-faint">Seed</dt>
                    <dd className="font-mono">{seedToHex(track.spec.seed)}</dd>
                  </div>
                  <div>
                    <dt className="text-bone-faint">Length</dt>
                    <dd className="font-mono">{formatClock(track.durationSeconds)}</dd>
                  </div>
                  <div>
                    <dt className="flex items-center gap-1 text-bone-faint">
                      Loudness
                      <GlossaryTip id="lufs" />
                    </dt>
                    <dd className={`font-mono ${onTarget ? "text-sage" : "text-lamp"}`}>
                      {track.integratedLufs.toFixed(2)} LUFS
                    </dd>
                  </div>
                  <div>
                    <dt className="flex items-center gap-1 text-bone-faint">
                      True peak
                      <GlossaryTip id="true-peak" />
                    </dt>
                    <dd className="font-mono">{track.truePeakDb.toFixed(2)} dBTP</dd>
                  </div>
                  <div className="col-span-2">
                    <dt className="text-bone-faint">File</dt>
                    <dd className="truncate font-mono text-xs">
                      {track.folderName ? `${track.folderName}/` : ""}{track.fileName}
                    </dd>
                  </div>
                </dl>

                {playing?.id === track.id ? (
                  <audio src={playing.url} controls autoPlay className="mt-3 w-full" />
                ) : null}

                <div className="mt-3 flex flex-wrap items-center gap-4 text-sm">
                  <button
                    type="button"
                    onClick={() => play(track)}
                    className="min-h-[24px] text-sage underline hover:text-bone"
                  >
                    Play the file
                  </button>
                  <Link
                    href={`/studio?${specToQuery(track.spec)}`}
                    className="min-h-[24px] text-sage underline hover:text-bone"
                  >
                    Open in the studio
                  </Link>
                  <span className="flex items-center gap-2">
                    <label htmlFor={`rerender-${track.id}`} className="text-bone-dim">
                      Render again at
                    </label>
                    <RerenderLink track={track} id={`rerender-${track.id}`} />
                  </span>
                  <button
                    type="button"
                    onClick={() => remove(track)}
                    className="ml-auto min-h-[24px] text-bone-faint underline hover:text-bone"
                  >
                    Remove from library
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </main>
  );
}

/**
 * Re-rendering is not a special case: the sidecar holds the whole spec, so a
 * different length is just the same spec with one number changed.
 */
function RerenderLink({ track, id }: { track: LibraryTrack; id: string }) {
  const [minutes, setMinutes] = useState(track.spec.minutes);
  const query = specToQuery(normalizeSpec({ ...track.spec, minutes }));

  return (
    <>
      <select
        id={id}
        value={minutes}
        onChange={(event) => setMinutes(Number(event.target.value))}
        className="h-8 rounded border border-edge bg-panel-raised px-2 font-mono text-xs"
      >
        {LENGTH_PRESETS.map((preset) => (
          <option key={preset} value={preset}>{preset}m</option>
        ))}
      </select>
      <Link href={`/render?${query}`} className="text-sage underline hover:text-bone">
        Queue it
      </Link>
    </>
  );
}
