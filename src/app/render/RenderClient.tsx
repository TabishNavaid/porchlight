"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { GlossaryTip } from "@/components/GlossaryTip";
import { SigilProgress } from "@/components/render/SigilProgress";
import { TrackShape } from "@/components/render/TrackShape";
import { getMood } from "@/engine/moods";
import { styleName } from "@/render/metadata";
import { defaultPack, packToSpec } from "@/styles";
import { seedToHex } from "@/engine/rng";
import { CopyLink } from "@/components/CopyLink";
import { trackHref } from "@/lib/track-link";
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
import { planLoop } from "@/render/loop";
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
  // later. Gating the whole page on that effect pushes the largest paint out to
  // three seconds. This is also the starting point the studio uses, so opening
  // /render directly does not show a track that belongs to no style while the
  // studio shows one that does.
  const [spec, setSpec] = useState<TrackSpec>(() => packToSpec(defaultPack(), DEFAULT_SPEC.seed));
  const [snapshot, setSnapshot] = useState<QueueSnapshot>({
    jobs: [], running: false, progress: 0, activeId: null, message: null,
    peaks: new Float32Array(0), runningLufs: null,
  });
  const [directory, setDirectory] = useState<FileSystemDirectoryHandle | null>(null);
  const [copies, setCopies] = useState(1);
  const [video, setVideo] = useState(false);
  /** Null until the user picks one, so it follows the link's length by default. */
  const [chosenMinutes, setChosenMinutes] = useState<number | null>(null);
  const [loopSafe, setLoopSafe] = useState<boolean | null>(null);
  const [supported, setSupported] = useState(true);
  const [busy, setBusy] = useState(false);
  const [needsReconnect, setNeedsReconnect] = useState(false);
  const [noFolderNotice, setNoFolderNotice] = useState(false);
  const queueRef = useRef<RenderQueue | null>(null);
  const directoryRef = useRef<FileSystemDirectoryHandle | null>(null);

  useEffect(() => {
    // Reading the address bar is a subscription to something outside React, and
    // can only happen once the page is in a browser.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSupported(supportsFileSystemAccess());
    // Only when the link actually carries settings. `specFromParams` on an
    // empty query returns the bare defaults, which belong to no style, so
    // applying it unconditionally would replace the default pack with nothing
    // and show a chord bank's name in the Style slot.
    const query = window.location.search.replace(/^\?/, "");
    if (query) setSpec(specFromParams(new URLSearchParams(query)));

    // Show whatever was left over from an earlier visit without pulling in the
    // render engine; that only loads when there is something to render.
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
  const looping = loopSafe ?? spec.loopSafe;
  // Planning renders nothing, so what the loop is going to do can be shown
  // before anyone commits three minutes to finding out.
  const loopPlan = useMemo(
    () => (looping ? planLoop({ ...spec, minutes, loopSafe: true }) : null),
    [spec, minutes, looping],
  );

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
    setNoFolderNotice(false);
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
      await queue.add({ ...spec, minutes, loopSafe: looping }, undefined, copies);
    } finally {
      setBusy(false);
    }
  }, [spec, minutes, looping, copies, ensureQueue]);

  const startQueue = useCallback(async () => {
    setBusy(true);
    setNoFolderNotice(directoryRef.current === null && supportsFileSystemAccess());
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

  /**
   * What the stage shows. While something is rendering it is that job; when the
   * queue is idle it is whatever is next, or the track the link describes, so
   * the stage always has something on it.
   */
  const active = snapshot.jobs.find((job) => job.id === snapshot.activeId) ?? null;
  const next = snapshot.jobs.find((job) => job.status === "queued" || job.status === "interrupted") ?? null;
  const lastDone = [...snapshot.jobs].reverse().find((job) => job.status === "done") ?? null;
  const onStage = active ?? next ?? lastDone;
  const stageSpec = onStage?.spec ?? spec;
  const stageProgress = active
    ? snapshot.progress
    : onStage?.status === "done"
      ? 1
      : onStage && onStage.totalFrames > 0
        ? onStage.framesWritten / onStage.totalFrames
        : 0;
  /** What the loudness readout shows: running while writing, final once done. */
  const measuredLufs = active
    ? snapshot.runningLufs
    : onStage?.status === "done"
      ? onStage.integratedLufs ?? null
      : null;

  const stageStatus = active
    ? (snapshot.message ?? "Starting…")
    : onStage
      ? onStage.status === "done"
        ? `${onStage.name} is written`
        : `${onStage.name} is waiting`
      : "Nothing queued yet";

  return (
    <main className="band-paper flex-1 pb-24">
      <h1 className="sr-only">Render queue</h1>

      {/*
        Three tiers, same as the studio. One: the render itself, at full width
        with no container, because someone waits three minutes here and this is
        what they watch. Two: the folder and the add controls, grouped by tone.
        Three: the queue as rows on the page.
      */}

      <section aria-labelledby="stage-heading" className="relative mx-auto w-full max-w-6xl px-5 pb-12 pt-10">
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-0 -top-10 h-[380px]"
          style={{ background: "radial-gradient(70% 100% at 50% 0%, rgba(242,206,126,0.07), transparent 70%)" }}
        />
        <div className="mb-5 flex flex-wrap items-baseline justify-between gap-3">
          <h2 id="stage-heading" className="font-mono text-xs uppercase tracking-[0.2em] text-ink-soft">
            {active ? "Writing" : onStage?.status === "done" ? "Written" : "Up next"}
          </h2>
          <p aria-live="polite" className="font-mono text-xs text-ink-soft">
            {stageStatus}
            {active ? ` — ${Math.round(snapshot.progress * 100)}%` : ""}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-8">
          <SigilProgress
            seed={stageSpec.seed}
            packId={stageSpec.packId ?? stageSpec.moodId}
            progress={stageProgress}
            size={104}
            label={`${onStage?.name ?? "This track"}, ${Math.round(stageProgress * 100)} per cent written`}
          />

          <div className="min-w-[260px] flex-1">
            <TrackShape
              spec={stageSpec}
              progress={stageProgress}
              active={Boolean(active)}
              peaks={active ? snapshot.peaks : undefined}
              className="h-28 w-full sm:h-36"
            />
            <p className="mt-3 font-mono text-[11px] uppercase tracking-[0.14em] text-ink-soft">
              {getMood(stageSpec.moodId).label} · {stageSpec.key} · {stageSpec.bpm} bpm ·{" "}
              {stageSpec.minutes} min · {seedToHex(stageSpec.seed)}
            </p>
          </div>

          <dl className="grid min-w-[168px] gap-3">
            <div>
              <dt className="font-mono text-[11px] uppercase tracking-[0.14em] text-ink-soft">Loudness</dt>
              {/* A gauge showing dashes reads as a fault rather than as a
                  measurement that has not happened yet, so the placeholder
                  says which state it is in. */}
              <dd className="font-mono text-lg text-ink">
                {measuredLufs === null ? (
                  <span className="text-sm text-ink-soft">
                    {active ? "measuring\u2026" : "not measured yet"}
                  </span>
                ) : (
                  <>
                    {measuredLufs.toFixed(1)}{" "}
                    <span className="text-sm text-ink-soft">LUFS</span>
                  </>
                )}
              </dd>
              {/* Settling toward the target rather than stating it: the bar is
                  how far the running measurement is from -14, and it shortens. */}
              <dd className="mt-1 h-[3px] w-full max-w-[140px] bg-line">
                <span
                  className="block h-full bg-clay transition-[width] duration-500"
                  style={{
                    width: measuredLufs === null
                      ? "0%"
                      : `${Math.max(2, 100 - Math.min(100, Math.abs(measuredLufs + 14) * 20))}%`,
                  }}
                />
              </dd>
              {/* Keyed on the number rather than the status: a job finished
                  before the queue started recording loudness has no value to
                  describe. */}
              <dd className="mt-1 font-mono text-[11px] text-ink-soft">
                {measuredLufs !== null
                  ? onStage?.status === "done"
                    ? "measured in the finished file"
                    : "settling toward \u221214.0"
                  : onStage?.status === "done"
                    ? "not recorded for this render"
                    : "target \u221214.0"}
              </dd>
            </div>
            <div>
              {/* This counts audio written rather than wall-clock time. Calling
                  it elapsed would be wrong by a factor of nineteen. */}
              <dt className="font-mono text-[11px] uppercase tracking-[0.14em] text-ink-soft">Written</dt>
              {/* Zero of twenty is a fact about a track that has not started.
                  A placeholder dash here reads as a broken readout. */}
              <dd className="font-mono text-lg text-ink">
                {Math.round(stageProgress * stageSpec.minutes * 10) / 10} of {stageSpec.minutes} min
              </dd>
            </div>
          </dl>
        </div>

        <p className="mt-6 max-w-[64ch] text-sm text-ink-soft">
          The outline is the whole track — its sections, and where the drums drop out — worked
          out from the same arithmetic that makes the audio. It lights up as the file is
          written. Set it going and leave it; nothing needs clicking after the first time.
        </p>
      </section>

      <div className="band-card border-y border-line/60">
        <div className="mx-auto grid w-full max-w-6xl gap-x-14 gap-y-10 px-5 py-10 lg:grid-cols-[minmax(0,24rem)_minmax(0,1fr)]">
          <section aria-labelledby="folder-heading">
          <h2 id="folder-heading" className="mb-4 flex items-center gap-2 font-mono text-xs uppercase tracking-[0.2em] text-ink-soft">
            Output folder
            <GlossaryTip id="output-folder" />
          </h2>

          {supported ? (
            <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
              <button
                type="button"
                onClick={chooseFolder}
                className="flex min-h-[40px] items-center rounded-full border border-line-strong px-5 text-sm hover:border-clay"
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
                      ? "min-h-[24px] text-xs text-clay underline"
                      : "min-h-[24px] text-xs text-ink-soft underline hover:text-ink"}
                  >
                    {needsReconnect ? "Reconnect to allow writing" : "Reconnect"}
                  </button>
                  <button
                    type="button"
                    onClick={forgetFolder}
                    className="min-h-[24px] text-xs text-ink-soft underline hover:text-ink"
                  >
                    Forget
                  </button>
                </>
              ) : (
                <span className="text-sm text-ink-soft">No folder chosen yet.</span>
              )}
            </div>
          ) : (
            <p className="max-w-[68ch] text-sm text-ink">
              Your browser cannot write directly to a folder — that part only works in Chrome
              and Edge at the moment. Tracks will be built up in memory and downloaded when
              they finish instead. That works, but a long render can run the tab out of
              memory: keep to about 30 minutes a track here, or use Chrome for the long ones.
            </p>
          )}
          </section>

          <section aria-labelledby="add-heading">
        <h2 id="add-heading" className="mb-4 font-mono text-xs uppercase tracking-[0.2em] text-ink-soft">
          Add to the queue
        </h2>

        <dl className="mb-5 grid grid-cols-2 gap-x-6 gap-y-1 text-sm sm:grid-cols-5">
          <div>
            <dt className="text-ink-soft">Style</dt>
            <dd className="text-ink">{styleName(spec)}</dd>
          </div>
          <div>
            <dt className="text-ink-soft">Chord bank</dt>
            <dd className="text-ink">{mood.label}</dd>
          </div>
          <div>
            <dt className="text-ink-soft">Key</dt>
            <dd className="font-mono text-ink">{spec.key}</dd>
          </div>
          <div>
            <dt className="text-ink-soft">Tempo</dt>
            <dd className="font-mono text-ink">{spec.bpm} bpm</dd>
          </div>
          <div>
            <dt className="text-ink-soft">Seed</dt>
            <dd className="font-mono text-ink">
              {seedToHex(spec.seed)}
              {/* A seed on screen is a track somebody can be sent to. */}
              <CopyLink
                href={trackHref(spec.seed, { packId: spec.packId, key: spec.key, bpm: spec.bpm })}
                label="Copy link"
                className="ml-3 min-h-[24px] font-body text-xs text-ink-soft underline decoration-dotted underline-offset-4 hover:text-ink"
              />
            </dd>
          </div>
        </dl>

        {/*
          One export surface: what is being made, how long, whether it loops,
          how many, and what actually lands in the folder when it finishes.
        */}
        <div className="flex flex-wrap items-end gap-x-8 gap-y-5">
          <div>
            <label htmlFor="length" className="mb-1 flex items-center gap-2 text-sm text-ink-soft">
              Length
              <GlossaryTip id="length" />
            </label>
            <select
              id="length"
              value={minutes}
              onChange={(event) => setChosenMinutes(Number(event.target.value))}
              className="h-10 rounded-sm border-b border-line-strong bg-transparent pr-6 text-sm focus:border-clay"
            >
              {LENGTH_PRESETS.map((preset) => (
                <option key={preset} value={preset} className="bg-card">{preset} minutes</option>
              ))}
              {!LENGTH_PRESETS.includes(minutes as (typeof LENGTH_PRESETS)[number]) ? (
                <option value={minutes} className="bg-card">{minutes} minutes</option>
              ) : null}
            </select>
          </div>

          <div>
            <label htmlFor="format" className="mb-1 flex items-center gap-2 text-sm text-ink-soft">
              Format
              <GlossaryTip id="mp4" />
            </label>
            <select
              id="format"
              value={video ? "wav-mp4" : "wav"}
              onChange={(event) => setVideo(event.target.value === "wav-mp4")}
              className="h-10 rounded-sm border-b border-line-strong bg-transparent pr-6 text-sm focus:border-clay"
            >
              <option value="wav" className="bg-card">WAV</option>
              <option value="wav-mp4" className="bg-card">WAV and MP4</option>
            </select>
          </div>

          <div>
            <label htmlFor="copies" className="mb-1 block text-sm text-ink-soft">
              How many
            </label>
            <input
              id="copies"
              type="number"
              min={1}
              max={50}
              value={copies}
              onChange={(event) => setCopies(Math.max(1, Math.min(50, Number(event.target.value))))}
              className="h-10 w-20 rounded-sm border-b border-line-strong bg-transparent px-1 font-mono text-sm focus:border-clay"
            />
          </div>

          <label htmlFor="loop-safe" className="flex min-h-[40px] cursor-pointer items-center gap-3 text-sm text-ink-soft">
            <input
              type="checkbox"
              id="loop-safe"
              checked={looping}
              onChange={(event) => setLoopSafe(event.target.checked)}
              className="h-4 w-4 accent-clay"
            />
            <span className="flex items-center gap-2">
              Loop it seamlessly
              <GlossaryTip id="loop-safe" />
            </span>
          </label>

          <button
            type="button"
            onClick={addToQueue}
            disabled={busy}
            className="flex h-11 items-center rounded-full bg-sage px-6 text-sm font-medium text-paper hover:bg-sage/90 disabled:opacity-70"
          >
            Add {copies > 1 ? `${copies} tracks` : "track"}
          </button>

          {/* Beside the primary button, so it is a control rather than a word. */}
          <Link
            href={`/studio?${specToQuery(spec)}`}
            className="inline-flex min-h-[24px] items-center text-sm text-ink-soft underline hover:text-ink"
          >
            Back to the studio
          </Link>
        </div>

        {/*
          Stated before the button rather than discovered after it. Three files
          land per track, which is what makes a batch usable for a channel, and
          it is otherwise invisible until somebody looks in the folder.
        */}
        <div className="mt-6 border-t border-line/60 pt-5">
          <h3 className="mb-3 flex items-center gap-2 font-mono text-xs uppercase tracking-[0.2em] text-ink-soft">
            What lands in the folder
            <GlossaryTip id="what-you-get" />
          </h3>
          <ul className="grid max-w-[62ch] gap-2 text-sm text-ink-soft">
            {[
              [".wav", `The audio. ${minutes} minutes, 44.1 kHz, 16-bit stereo, normalised to -14 LUFS.`],
              [".json", "Every setting that made it, so the same track can be rebuilt later."],
              [".txt", "A description and a chapter list, ready to paste under a video."],
              ...(video ? [[".mp4", "The same audio with the track's own mark held on screen."] as const] : []),
            ].map(([extension, description]) => (
              <li key={extension} className="flex gap-3">
                <span className="w-[3.25rem] shrink-0 font-mono text-xs text-clay">{extension}</span>
                <span className="text-ink-soft">{description}</span>
              </li>
            ))}
          </ul>
          {loopPlan ? (
            <p className="mt-3 text-xs text-ink-soft">
              The end runs back into the start over {loopPlan.crossfadeBars} bars, so the file
              can repeat under a video with nothing audible at the join. It holds one tempo
              throughout, and lands a little short of {minutes} minutes to put the join
              somewhere quiet.
              {loopPlan.compromises.length > 0
                ? ` The tidiest place available still has ${loopPlan.compromises[0].replace(/ at bar \d+$/, "")} in it.`
                : ""}
            </p>
          ) : null}
          <p className="mt-3 text-xs text-ink-soft">
            {copies > 1
              ? `${copies} of each, one set per track. Each copy gets its own seed, so you get ${copies} different tracks with these settings rather than ${copies} of the same one.`
              : "One set, named after the track."}
            {video ? " The MP4 encoder is a 31 MB download the first time it is needed." : ""}
          </p>
        </div>
          </section>
        </div>
      </div>

      {/* ---- the queue ---------------------------------------------------- */}
      <section aria-labelledby="queue-heading" className="mx-auto w-full max-w-6xl px-5 pt-12">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <h2 id="queue-heading" className="font-mono text-xs uppercase tracking-[0.2em] text-ink-soft">
            Queue
            <span className="ml-3 normal-case tracking-normal text-ink-soft">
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
                  className="flex min-h-[40px] items-center rounded-full border border-line-strong px-4 text-sm hover:border-clay"
                >
                  Stop after this one
                </button>
                <button
                  type="button"
                  onClick={cancelCurrent}
                  className="flex min-h-[40px] items-center rounded-full border border-rust/60 px-4 text-sm text-rust hover:bg-rust/10"
                >
                  Cancel current
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={startQueue}
                disabled={snapshot.jobs.every((job) => job.status !== "queued" && job.status !== "interrupted")}
                className="flex min-h-[40px] items-center rounded-full bg-sage px-6 text-sm font-medium text-paper hover:bg-sage/90 disabled:cursor-not-allowed disabled:bg-line disabled:text-ink-soft"
              >
                Start rendering
              </button>
            )}
            <button
              type="button"
              onClick={clearFinished}
              className="flex min-h-[40px] items-center text-sm text-ink-soft underline decoration-dotted underline-offset-4 hover:text-ink"
            >
              Clear finished
            </button>
          </div>
        </div>

        {/* Raised when Start is pressed with nowhere to write. Raising it part
            way through a render would be advice about a decision already
            made. */}
        {noFolderNotice ? (
          <p role="alert" className="mb-4 max-w-[62ch] text-sm text-clay">
            No folder chosen, so these will be downloaded one at a time instead. Choose a
            folder above if you would rather they were written straight to disk.
          </p>
        ) : null}

        {/* Progress is text as well as a bar, so it is readable without seeing it. */}
        <p aria-live="polite" className="mb-3 min-h-[1.25rem] text-sm text-ink-soft">
          {snapshot.message
            ? `${snapshot.message} — ${Math.round(snapshot.progress * 100)}% done`
            : snapshot.running
              ? "Starting…"
              : ""}
        </p>

        {snapshot.jobs.length === 0 ? (
          <p className="text-sm text-ink-soft">Nothing queued yet.</p>
        ) : (
          <ul className="-mx-3 flex flex-col">
            {snapshot.jobs.map((job) => {
              const active = job.id === snapshot.activeId;
              const percent = active ? Math.round(snapshot.progress * 100) : job.status === "done" ? 100 : 0;
              return (
                <li
                  key={job.id}
                  className={[
                    "px-3 py-4 transition-colors",
                    // Tonal separation instead of a rule between rows, and the
                    // one being written is lifted rather than outlined.
                    active ? "bg-card" : "odd:bg-card/30",
                  ].join(" ")}
                >
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <span className="font-mono text-sm text-ink">{job.name}</span>
                    <span className="font-mono text-xs text-ink-soft">
                      {job.spec.minutes} min · {STATUS_LABEL[job.status]}
                      {active ? ` · ${percent}%` : ""}
                    </span>
                  </div>

                  {active ? (
                    <TrackShape
                      spec={job.spec}
                      progress={snapshot.progress}
                      active
                      className="mt-3 h-10 w-full"
                    />
                  ) : null}

                  {job.error ? (
                    <p className="mt-2 text-xs text-rust">{job.error}</p>
                  ) : null}

                  {job.status === "interrupted" ? (
                    <p className="mt-2 text-xs text-ink-soft">
                      This one was cut short. It can pick up from where the file stops
                      {job.phase === "normalise" ? ", though it was setting the level, so it will start over" : ""}.
                    </p>
                  ) : null}

                  <div className="mt-2 flex flex-wrap gap-3 text-xs">
                    {(job.status === "failed" || job.status === "interrupted" || job.status === "cancelled") ? (
                      <button
                        type="button"
                        onClick={() => retryJob(job.id)}
                        className="min-h-[24px] text-sage underline hover:text-ink"
                      >
                        {job.status === "interrupted" ? "Resume" : "Try again"}
                      </button>
                    ) : null}
                    {job.status === "done" ? (
                      <Link href="/library" className="min-h-[24px] text-sage underline hover:text-ink">
                        In the library
                      </Link>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => removeJob(job.id)}
                      className="min-h-[24px] text-ink-soft underline hover:text-ink"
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
