"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { GlossaryTip } from "@/components/GlossaryTip";
import { getMood } from "@/engine/moods";
import { seedToHex } from "@/engine/rng";
import {
  DEFAULT_SPEC, LENGTH_PRESETS, specFromParams, specToQuery, type TrackSpec,
} from "@/engine/spec";
import {
  clearFinishedJobs, forgetOutputFolder, loadJobs, loadOutputFolder, saveOutputFolder,
  type RenderJob,
} from "@/library/db";
import {
  hasWritePermission, pickOutputFolder, requestWritePermission, supportsFileSystemAccess,
} from "@/render/fs-target";
import type { QueueSnapshot, RenderQueue } from "@/render/queue";

const STATUS_LABEL: Record<RenderJob["status"], string> = {
  queued: "Queued",
  rendering: "Rendering",
  done: "Done",
  failed: "Failed",
  cancelled: "Cancelled",
  interrupted: "Interrupted",
};

export function RenderClient() {
  // Starts from the defaults rather than null so the page has something to
  // paint before hydration; the link's own settings replace them a moment
  // later. Gating the whole page on that effect pushed the largest paint out to
  // three seconds for no reason.
  const [spec, setSpec] = useState<TrackSpec>(DEFAULT_SPEC);
  const [snapshot, setSnapshot] = useState<QueueSnapshot>({
    jobs: [], running: false, progress: 0, activeId: null, message: null,
  });
  const [directory, setDirectory] = useState<FileSystemDirectoryHandle | null>(null);
  const [copies, setCopies] = useState(1);
  /** Null until the user picks one, so it follows the link's length by default. */
  const [chosenMinutes, setChosenMinutes] = useState<number | null>(null);
  const [supported, setSupported] = useState(true);
  const [busy, setBusy] = useState(false);
  const [needsReconnect, setNeedsReconnect] = useState(false);
  const queueRef = useRef<RenderQueue | null>(null);
  const directoryRef = useRef<FileSystemDirectoryHandle | null>(null);

  useEffect(() => {
    // Reading the address bar is a subscription to something outside React, and
    // can only happen once the page is in a browser.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSupported(supportsFileSystemAccess());
    setSpec(specFromParams(new URLSearchParams(window.location.search)));

    // Show whatever was left over from a previous session without pulling in
    // the render engine — that only loads when there is something to render.
    void loadJobs().then((jobs) => {
      setSnapshot((value) => ({ ...value, jobs }));
    });

    void loadOutputFolder().then(async (handle) => {
      if (!handle) return;
      directoryRef.current = handle;
      setDirectory(handle);
      // The browser drops write access between sessions and will only hand it
      // back after a click, so say so rather than failing at render time.
      setNeedsReconnect(!(await hasWritePermission(handle)));
      queueRef.current?.setDirectory(handle);
    });

    return () => queueRef.current?.cancelActive();
  }, []);

  /**
   * The queue drags in Tone.js and the whole offline renderer, which is most of
   * the JavaScript on the site. Nothing on this page needs it until you ask for
   * a render, so it is fetched on the first action rather than on load.
   */
  const ensureQueue = useCallback(async (): Promise<RenderQueue> => {
    if (queueRef.current) return queueRef.current;
    const { RenderQueue: Queue } = await import("@/render/queue");

    const download = (name: string, blob: Blob) => {
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = name;
      anchor.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    };

    const queue = new Queue({
      directory: directoryRef.current,
      onChange: setSnapshot,
      onDownload: download,
      origin: window.location.origin,
    });
    queueRef.current = queue;
    await queue.hydrate();
    return queue;
  }, []);

  /** Follows the link's length until the user picks a different one. */
  const minutes = chosenMinutes ?? spec.minutes;

  const forgetFolder = useCallback(async () => {
    await forgetOutputFolder();
    directoryRef.current = null;
    setDirectory(null);
    setNeedsReconnect(false);
    queueRef.current?.setDirectory(null);
  }, []);

  const stopQueue = useCallback(() => queueRef.current?.requestStop(), []);
  const cancelCurrent = useCallback(() => queueRef.current?.cancelActive(), []);

  const clearFinished = useCallback(async () => {
    await clearFinishedJobs();
    const jobs = await loadJobs();
    setSnapshot((value) => ({ ...value, jobs }));
  }, []);

  const chooseFolder = useCallback(async () => {
    const handle = await pickOutputFolder();
    if (!handle) return;
    await saveOutputFolder(handle);
    directoryRef.current = handle;
    setDirectory(handle);
    setNeedsReconnect(false);
    queueRef.current?.setDirectory(handle);
  }, []);

  const reconnectFolder = useCallback(async () => {
    if (!directory) return;
    if (await requestWritePermission(directory)) {
      setNeedsReconnect(false);
      queueRef.current?.setDirectory(directory);
    }
  }, [directory]);

  const addToQueue = useCallback(async () => {
    setBusy(true);
    try {
      const queue = await ensureQueue();
      await queue.add({ ...spec, minutes }, undefined, copies);
    } finally {
      setBusy(false);
    }
  }, [spec, minutes, copies, ensureQueue]);

  const startQueue = useCallback(async () => {
    setBusy(true);
    try {
      const queue = await ensureQueue();
      await queue.start();
    } finally {
      setBusy(false);
    }
  }, [ensureQueue]);

  const retryJob = useCallback(async (id: string) => {
    const queue = await ensureQueue();
    await queue.retry(id);
  }, [ensureQueue]);

  const removeJob = useCallback(async (id: string) => {
    const queue = await ensureQueue();
    await queue.remove(id);
  }, [ensureQueue]);

  const totalMinutes = useMemo(
    () => snapshot.jobs
      .filter((job) => job.status === "queued" || job.status === "interrupted")
      .reduce((sum, job) => sum + job.spec.minutes, 0),
    [snapshot.jobs],
  );

  const mood = getMood(spec.moodId);
  const folderReady = directory !== null;

  return (
    <main className="mx-auto w-full max-w-4xl flex-1 px-5 py-8">
      <h1 className="font-display text-3xl tracking-tight">Render queue</h1>
      <p className="mt-1 max-w-prose text-sm text-bone-dim">
        Set it going and leave it. Each track is written straight into your folder as a WAV
        with a JSON file beside it, and nothing needs clicking after the first time.
      </p>

      {/* ---- output folder ------------------------------------------------ */}
      <section aria-labelledby="folder-heading" className="mt-6 rounded-xl border border-edge bg-panel p-4">
        <h2 id="folder-heading" className="mb-2 flex items-center gap-2 font-display text-lg">
          Output folder
          <GlossaryTip id="output-folder" />
        </h2>

        {supported ? (
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={chooseFolder}
              className="flex min-h-[36px] items-center rounded-lg border border-edge-bright bg-panel-raised px-4 text-sm hover:border-lamp"
            >
              {directory ? "Choose a different folder" : "Choose folder"}
            </button>
            {directory ? (
              <>
                <span className="font-mono text-sm text-sage">{directory.name}</span>
                <button
                  type="button"
                  onClick={reconnectFolder}
                  className={needsReconnect
                    ? "text-xs text-lamp underline"
                    : "text-xs text-bone-faint underline hover:text-bone"}
                >
                  {needsReconnect ? "Reconnect to allow writing" : "Reconnect"}
                </button>
                <button
                  type="button"
                  onClick={forgetFolder}
                  className="text-xs text-bone-faint underline hover:text-bone"
                >
                  Forget
                </button>
              </>
            ) : (
              <span className="text-sm text-bone-dim">No folder chosen yet.</span>
            )}
          </div>
        ) : (
          <p className="rounded-lg border border-lamp/40 bg-lamp/10 p-3 text-sm text-bone">
            Your browser cannot write directly to a folder — that part only works in Chrome
            and Edge at the moment. Tracks will be built up in memory and downloaded when
            they finish instead. That works, but a long render can run the tab out of
            memory: keep to about 30 minutes a track here, or use Chrome for the long ones.
          </p>
        )}
      </section>

      {/* ---- add ---------------------------------------------------------- */}
      <section aria-labelledby="add-heading" className="mt-4 rounded-xl border border-edge bg-panel p-4">
        <h2 id="add-heading" className="mb-3 font-display text-lg">Add to the queue</h2>

        <dl className="mb-4 grid grid-cols-2 gap-x-6 gap-y-1 text-sm sm:grid-cols-4">
          <div>
            <dt className="text-bone-faint">Mood</dt>
            <dd className="text-bone">{mood.label}</dd>
          </div>
          <div>
            <dt className="text-bone-faint">Key</dt>
            <dd className="font-mono text-bone">{spec.key}</dd>
          </div>
          <div>
            <dt className="text-bone-faint">Tempo</dt>
            <dd className="font-mono text-bone">{spec.bpm} bpm</dd>
          </div>
          <div>
            <dt className="text-bone-faint">Seed</dt>
            <dd className="font-mono text-bone">{seedToHex(spec.seed)}</dd>
          </div>
        </dl>

        <div className="flex flex-wrap items-end gap-4">
          <div>
            <label htmlFor="length" className="mb-1 flex items-center gap-2 text-sm text-bone-dim">
              Length
              <GlossaryTip id="length" />
            </label>
            <select
              id="length"
              value={minutes}
              onChange={(event) => setChosenMinutes(Number(event.target.value))}
              className="h-10 rounded-lg border border-edge bg-panel-raised px-3 text-sm"
            >
              {LENGTH_PRESETS.map((preset) => (
                <option key={preset} value={preset}>{preset} minutes</option>
              ))}
              {!LENGTH_PRESETS.includes(minutes as (typeof LENGTH_PRESETS)[number]) ? (
                <option value={minutes}>{minutes} minutes</option>
              ) : null}
            </select>
          </div>

          <div>
            <label htmlFor="copies" className="mb-1 block text-sm text-bone-dim">
              How many
            </label>
            <input
              id="copies"
              type="number"
              min={1}
              max={50}
              value={copies}
              onChange={(event) => setCopies(Math.max(1, Math.min(50, Number(event.target.value))))}
              className="h-10 w-24 rounded-lg border border-edge bg-panel-raised px-3 font-mono text-sm"
            />
          </div>

          <button
            type="button"
            onClick={addToQueue}
            disabled={busy}
            className="flex h-10 items-center rounded-lg bg-sage px-5 text-sm font-medium text-chassis hover:bg-sage/90 disabled:opacity-70"
          >
            Add {copies > 1 ? `${copies} tracks` : "track"}
          </button>

          <Link href={`/studio?${specToQuery(spec)}`} className="text-sm text-bone-dim underline hover:text-bone">
            Back to the studio
          </Link>
        </div>
        {copies > 1 ? (
          <p className="mt-2 text-xs text-bone-faint">
            Each copy gets its own seed, so you get {copies} different tracks with these
            settings rather than {copies} of the same one.
          </p>
        ) : null}
      </section>

      {/* ---- the queue ---------------------------------------------------- */}
      <section aria-labelledby="queue-heading" className="mt-4 rounded-xl border border-edge bg-panel p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <h2 id="queue-heading" className="font-display text-lg">
            Queue
            <span className="ml-2 font-mono text-sm text-bone-faint">
              {snapshot.jobs.filter((job) => job.status === "queued" || job.status === "interrupted").length} waiting
              {totalMinutes > 0 ? ` · ${totalMinutes} min of audio` : ""}
            </span>
          </h2>
          <div className="flex items-center gap-2">
            {snapshot.running ? (
              <>
                <button
                  type="button"
                  onClick={stopQueue}
                  className="flex min-h-[36px] items-center rounded-lg border border-edge px-4 text-sm hover:border-edge-bright"
                >
                  Stop after this one
                </button>
                <button
                  type="button"
                  onClick={cancelCurrent}
                  className="flex min-h-[36px] items-center rounded-lg border border-rust/60 px-4 text-sm text-rust hover:bg-rust/10"
                >
                  Cancel current
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={startQueue}
                disabled={snapshot.jobs.every((job) => job.status !== "queued" && job.status !== "interrupted")}
                className="flex min-h-[36px] items-center rounded-lg bg-sage px-5 text-sm font-medium text-chassis hover:bg-sage/90 disabled:cursor-not-allowed disabled:bg-edge disabled:text-bone-faint"
              >
                Start rendering
              </button>
            )}
            <button
              type="button"
              onClick={clearFinished}
              className="flex min-h-[36px] items-center rounded-lg border border-edge px-3 text-sm text-bone-dim hover:border-edge-bright hover:text-bone"
            >
              Clear finished
            </button>
          </div>
        </div>

        {!folderReady && supported ? (
          <p className="mb-3 rounded-lg border border-lamp/40 bg-lamp/10 px-3 py-2 text-sm">
            Choose a folder first, or the files will be downloaded one at a time instead.
          </p>
        ) : null}

        {/* Progress is text as well as a bar, so it is readable without seeing it. */}
        <p aria-live="polite" className="mb-3 min-h-[1.25rem] text-sm text-bone-dim">
          {snapshot.message
            ? `${snapshot.message} — ${Math.round(snapshot.progress * 100)}% done`
            : snapshot.running
              ? "Starting…"
              : ""}
        </p>

        {snapshot.jobs.length === 0 ? (
          <p className="text-sm text-bone-faint">Nothing queued yet.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {snapshot.jobs.map((job) => {
              const active = job.id === snapshot.activeId;
              const percent = active ? Math.round(snapshot.progress * 100) : job.status === "done" ? 100 : 0;
              return (
                <li
                  key={job.id}
                  className="rounded-lg border border-edge bg-panel-raised/50 p-3"
                >
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <span className="font-mono text-sm text-bone">{job.name}</span>
                    <span className="font-mono text-xs text-bone-faint">
                      {job.spec.minutes} min · {STATUS_LABEL[job.status]}
                      {active ? ` · ${percent}%` : ""}
                    </span>
                  </div>

                  {active ? (
                    <div
                      role="progressbar"
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={percent}
                      aria-label={`Rendering ${job.name}`}
                      className="mt-2 h-1.5 overflow-hidden rounded-full bg-edge"
                    >
                      <div className="h-full bg-sage transition-[width]" style={{ width: `${percent}%` }} />
                    </div>
                  ) : null}

                  {job.error ? (
                    <p className="mt-2 text-xs text-rust">{job.error}</p>
                  ) : null}

                  {job.status === "interrupted" ? (
                    <p className="mt-2 text-xs text-bone-faint">
                      This one was cut short. It can pick up from where the file stops
                      {job.phase === "normalise" ? ", though it was setting the level, so it will start over" : ""}.
                    </p>
                  ) : null}

                  <div className="mt-2 flex flex-wrap gap-3 text-xs">
                    {(job.status === "failed" || job.status === "interrupted" || job.status === "cancelled") ? (
                      <button
                        type="button"
                        onClick={() => retryJob(job.id)}
                        className="min-h-[24px] text-sage underline hover:text-bone"
                      >
                        {job.status === "interrupted" ? "Resume" : "Try again"}
                      </button>
                    ) : null}
                    {job.status === "done" ? (
                      <Link href="/library" className="min-h-[24px] text-sage underline hover:text-bone">
                        In the library
                      </Link>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => removeJob(job.id)}
                      className="min-h-[24px] text-bone-faint underline hover:text-bone"
                    >
                      Remove
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </main>
  );
}
