/**
 * The small amount of state that outlives a page load.
 *
 * Three things live here: the queue (so a render survives a crash), the library
 * of finished tracks, and the handle to the output folder. Audio never does —
 * an hour-long track is 600 MB and belongs on disk in a file you can play,
 * not in a browser database you cannot.
 */

import { openDB, type DBSchema, type IDBPDatabase } from "idb";

import type { Sidecar, TrackSpec } from "@/engine/spec";

export type JobStatus = "queued" | "rendering" | "done" | "failed" | "cancelled" | "interrupted";

/** Which half of the pipeline a job was in. Resuming is only safe in "render". */
export type JobPhase = "render" | "normalise";

export interface RenderJob {
  id: string;
  name: string;
  spec: TrackSpec;
  status: JobStatus;
  phase: JobPhase;
  /** Frames confirmed written to disk. Where a resumed render picks up. */
  framesWritten: number;
  totalFrames: number;
  createdAt: number;
  startedAt?: number;
  finishedAt?: number;
  error?: string;
  /** File the job is writing, so a resumed session can find it again. */
  fileName?: string;
  /**
   * Also write an MP4 with a still once the audio is finished.
   *
   * A delivery choice rather than part of the spec — it changes which files come
   * out, not what the track sounds like — so it lives on the job, where a
   * resumed session can still find it.
   */
  video?: boolean;
  /**
   * Integrated loudness of the finished file. Set once, on completion, so the
   * render stage can show what was actually measured rather than a placeholder
   * next to the words "measured in the finished file". Absent until then.
   */
  integratedLufs?: number;
}

export interface LibraryTrack {
  id: string;
  name: string;
  spec: TrackSpec;
  sidecar: Sidecar;
  renderedAt: number;
  durationSeconds: number;
  integratedLufs: number;
  truePeakDb: number;
  fileName: string;
  folderName?: string;
  /** Set when the file went to memory rather than disk and was downloaded. */
  downloaded?: boolean;
}

interface PorchlightDb extends DBSchema {
  jobs: { key: string; value: RenderJob };
  tracks: { key: string; value: LibraryTrack; indexes: { "by-date": number } };
  settings: { key: string; value: unknown };
}

let database: Promise<IDBPDatabase<PorchlightDb>> | null = null;

function db(): Promise<IDBPDatabase<PorchlightDb>> {
  if (!database) {
    database = openDB<PorchlightDb>("porchlight", 1, {
      upgrade(instance) {
        instance.createObjectStore("jobs", { keyPath: "id" });
        const tracks = instance.createObjectStore("tracks", { keyPath: "id" });
        tracks.createIndex("by-date", "renderedAt");
        instance.createObjectStore("settings");
      },
    });
  }
  return database;
}

/* -------------------------------------------------------------------- jobs */

export async function saveJob(job: RenderJob): Promise<void> {
  await (await db()).put("jobs", job);
}

export async function saveJobs(jobs: RenderJob[]): Promise<void> {
  const instance = await db();
  const transaction = instance.transaction("jobs", "readwrite");
  await Promise.all(jobs.map((job) => transaction.store.put(job)));
  await transaction.done;
}

export async function loadJobs(): Promise<RenderJob[]> {
  const jobs = await (await db()).getAll("jobs");
  return jobs.sort((a, b) => a.createdAt - b.createdAt);
}

export async function deleteJob(id: string): Promise<void> {
  await (await db()).delete("jobs", id);
}

export async function clearFinishedJobs(): Promise<void> {
  const instance = await db();
  const transaction = instance.transaction("jobs", "readwrite");
  for (const job of await transaction.store.getAll()) {
    if (job.status === "done" || job.status === "cancelled") {
      await transaction.store.delete(job.id);
    }
  }
  await transaction.done;
}

/* ------------------------------------------------------------------ tracks */

export async function saveTrack(track: LibraryTrack): Promise<void> {
  await (await db()).put("tracks", track);
}

export async function loadTracks(): Promise<LibraryTrack[]> {
  const tracks = await (await db()).getAll("tracks");
  return tracks.sort((a, b) => b.renderedAt - a.renderedAt);
}

export async function deleteTrack(id: string): Promise<void> {
  await (await db()).delete("tracks", id);
}

/* ---------------------------------------------------------------- settings */

const OUTPUT_FOLDER = "output-folder";

/**
 * Directory handles are structured-cloneable, so the folder the user picked can
 * be kept between sessions. The browser still asks them to confirm access on
 * the next visit; it just does not ask them to find the folder again.
 */
export async function saveOutputFolder(handle: FileSystemDirectoryHandle): Promise<void> {
  await (await db()).put("settings", handle, OUTPUT_FOLDER);
}

export async function loadOutputFolder(): Promise<FileSystemDirectoryHandle | null> {
  const handle = await (await db()).get("settings", OUTPUT_FOLDER);
  return (handle as FileSystemDirectoryHandle | undefined) ?? null;
}

export async function forgetOutputFolder(): Promise<void> {
  await (await db()).delete("settings", OUTPUT_FOLDER);
}
