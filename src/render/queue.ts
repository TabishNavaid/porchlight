/**
 * The batch runner.
 *
 * Queue twenty hour-long tracks and walk away: one click for the output folder,
 * then nothing. Jobs run one at a time on purpose: rendering is CPU-bound, so
 * two at once would take exactly as long while making the page choppier.
 *
 * Everything is persisted as it goes, so closing the tab mid-render does not
 * always lose a job. See `resumableFrames` for the limits of resuming.
 */

import { buildSidecar, defaultTrackName, sanitizeFileName, SAMPLE_RATE, type TrackSpec } from "@/engine/spec";
import {
  deleteJob, loadJobs, saveJob, saveTrack,
  type JobPhase, type LibraryTrack, type RenderJob,
} from "@/library/db";

import { sigilTint } from "@/components/SeedSigil";

import { FileSystemWavTarget, supportsFileSystemAccess, writeSidecar, writeText } from "./fs-target";
import { metadataFileName, trackMetadataText } from "./metadata";
import { instrumentsFor } from "@/styles";
import { ensureRecordings } from "@/lib/load-recordings";

import { planChunks, renderTrack, type RenderProgress } from "./offline";
import { createAudioProcessor } from "./worker-processor";
import { MemoryWavTarget, type WavTarget } from "./wav";

export interface QueueSnapshot {
  jobs: RenderJob[];
  running: boolean;
  /** Progress of the job currently rendering, 0-1. */
  progress: number;
  activeId: string | null;
  message: string | null;
  /**
   * The written audio so far, as an envelope. Grows a segment at a time and
   * resets when the next job starts. Empty when nothing is rendering.
   */
  peaks: Float32Array;
  /** Integrated loudness of what has been written, LUFS, or null before it gates. */
  runningLufs: number | null;
}

export interface QueueOptions {
  /** Where files go. Null means the in-memory fallback. */
  directory: FileSystemDirectoryHandle | null;
  /** Called whenever anything changes. */
  onChange: (snapshot: QueueSnapshot) => void;
  /** Called with the finished blob when there is no output folder. */
  onDownload?: (name: string, blob: Blob) => void;
  origin?: string;
}

function newId(): string {
  return `job-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export class RenderQueue {
  private jobs: RenderJob[] = [];
  private running = false;
  private activeId: string | null = null;
  private progress = 0;
  /** Envelope of the active job, one segment appended at a time. */
  private peaks: Float32Array = new Float32Array(0);
  private runningLufs = -Infinity;
  private message: string | null = null;
  private abort: AbortController | null = null;
  private stopRequested = false;

  constructor(private options: QueueOptions) {}

  /** Pick up anything left over from an earlier visit. */
  async hydrate(): Promise<void> {
    const stored = await loadJobs();
    for (const job of stored) {
      // A job that was rendering when the tab closed did not finish.
      if (job.status === "rendering") {
        job.status = "interrupted";
        await saveJob(job);
      }
    }
    this.jobs = stored;
    this.emit();
  }

  setDirectory(directory: FileSystemDirectoryHandle | null): void {
    this.options.directory = directory;
    this.emit();
  }

  snapshot(): QueueSnapshot {
    return {
      jobs: [...this.jobs],
      running: this.running,
      progress: this.progress,
      activeId: this.activeId,
      message: this.message,
      peaks: this.peaks,
      runningLufs: Number.isFinite(this.runningLufs) ? this.runningLufs : null,
    };
  }

  async add(spec: TrackSpec, name?: string, copies = 1, options: { video?: boolean } = {}): Promise<void> {
    const created: RenderJob[] = [];
    for (let i = 0; i < copies; i++) {
      // Each copy gets its own seed, or twenty identical files would appear.
      const seed = i === 0 ? spec.seed : (Math.imul(spec.seed + i, 2654435761) >>> 0);
      const jobSpec: TrackSpec = { ...spec, seed };
      const plan = planChunks(jobSpec);
      created.push({
        id: newId(),
        name: sanitizeFileName(name && copies === 1 ? name : defaultTrackName(jobSpec)),
        spec: jobSpec,
        status: "queued",
        phase: "render",
        video: options.video === true,
        framesWritten: 0,
        totalFrames: plan.totalSamples,
        createdAt: Date.now() + i,
      });
    }
    this.jobs = [...this.jobs, ...created];
    for (const job of created) await saveJob(job);
    this.emit();
  }

  async remove(id: string): Promise<void> {
    if (this.activeId === id) this.cancelActive();
    this.jobs = this.jobs.filter((job) => job.id !== id);
    await deleteJob(id);
    this.emit();
  }

  /** Queue an interrupted or failed job again. */
  async retry(id: string): Promise<void> {
    const job = this.jobs.find((candidate) => candidate.id === id);
    if (!job) return;
    job.status = "queued";
    job.error = undefined;
    // Only a job stopped during synthesis can pick up where it left off; see
    // `resumableFrames`.
    if (job.phase === "normalise") job.framesWritten = 0;
    await saveJob(job);
    this.emit();
  }

  cancelActive(): void {
    this.abort?.abort();
  }

  /** Finish the current job, then stop. */
  requestStop(): void {
    this.stopRequested = true;
    this.emit();
  }

  async start(): Promise<void> {
    if (this.running) return;
    this.running = true;
    this.stopRequested = false;
    this.emit();
    try {
      while (!this.stopRequested) {
        const job = this.jobs.find(
          (candidate) => candidate.status === "queued" || candidate.status === "interrupted",
        );
        if (!job) break;
        await this.run(job);
      }
    } finally {
      this.running = false;
      this.activeId = null;
      this.progress = 0;
      this.peaks = new Float32Array(0);
      this.runningLufs = -Infinity;
      this.emit();
    }
  }

  private async run(job: RenderJob): Promise<void> {
    this.activeId = job.id;
    this.peaks = new Float32Array(0);
    this.runningLufs = -Infinity;
    this.abort = new AbortController();
    job.status = "rendering";
    job.startedAt = Date.now();
    await saveJob(job);
    this.emit();

    const fileName = `${job.name}.wav`;
    job.fileName = fileName;

    let target: WavTarget | null = null;
    const processor = await createAudioProcessor(SAMPLE_RATE, 2);

    try {
      const directory = this.options.directory;
      const resumeFrom = await this.resumableFrames(job, directory, fileName);

      if (directory && supportsFileSystemAccess()) {
        target = await FileSystemWavTarget.create(directory, fileName, 2, SAMPLE_RATE);
      } else {
        target = new MemoryWavTarget(2, SAMPLE_RATE);
      }

      // The file should be the track that was heard, recorded instruments
      // included, so they are fetched before a note is rendered.
      await ensureRecordings(job.spec);
      const report = await renderTrack(job.spec, target, {
        // The pack's own voices, so the file is the track that was heard.
        graphOptions: { instruments: instrumentsFor(job.spec) },
        signal: this.abort.signal,
        processor,
        resumeFromFrame: resumeFrom,
        onProgress: (progress: RenderProgress) => {
          this.progress = progress.fraction;
          if (progress.peaks.length > 0) {
            // A new array each time rather than a growing buffer, so a consumer
            // that keeps a reference cannot see it change underneath them.
            const merged = new Float32Array(this.peaks.length + progress.peaks.length);
            merged.set(this.peaks, 0);
            merged.set(progress.peaks, this.peaks.length);
            this.peaks = merged;
          }
          this.runningLufs = progress.runningLufs;
          const phase: JobPhase = progress.phase === "render" ? "render" : "normalise";
          if (job.phase !== phase) job.phase = phase;
          if (phase === "render") job.framesWritten = progress.framesDone;
          this.message =
            progress.phase === "render"
              ? `Rendering ${job.name}, segment ${progress.chunk + 1} of ${progress.chunks}`
              : `Setting the level on ${job.name}`;
          this.emit();
          // Persist occasionally rather than every segment; a crash costs at
          // most a few segments of work.
          if (progress.chunk % 5 === 0) void saveJob(job);
        },
      });

      const renderedAt = new Date();
      const sidecar = buildSidecar({
        name: job.name,
        spec: job.spec,
        renderedAt: renderedAt.toISOString(),
        durationSeconds: job.totalFrames / SAMPLE_RATE,
        integratedLufs: report.integratedLufs,
        truePeakDb: report.truePeakDb,
        gainAppliedDb: report.gainAppliedDb,
        targetLufs: report.targetLufs,
        origin: this.options.origin,
      });

      /**
       * Three files per track.
       *
       * The `.json` is for the machine: it re-renders the track. The `.txt` is
       * for the person: the description block and the chapter list, ready to
       * paste. Both are written here rather than offered from the library, so a
       * batch of twenty tracks needs no visits to the library to collect twenty
       * descriptions one at a time.
       */
      const metadata = trackMetadataText(sidecar);
      if (directory && supportsFileSystemAccess()) {
        await writeSidecar(directory, `${job.name}.json`, sidecar);
        await writeText(directory, metadataFileName(job.name), metadata);
      } else if (target instanceof MemoryWavTarget && target.result) {
        this.options.onDownload?.(fileName, target.result);
        this.options.onDownload?.(
          `${job.name}.json`,
          new Blob([JSON.stringify(sidecar, null, 2)], { type: "application/json" }),
        );
        this.options.onDownload?.(
          metadataFileName(job.name),
          new Blob([metadata], { type: "text/plain" }),
        );
      }

      /**
       * The MP4, when the export surface asked for one.
       *
       * It runs after the WAV rather than in place of it: the encoder reads the
       * finished file off disk and mounts it, which is what lets an hour of
       * audio through a 32-bit address space at all. The encoder is loaded on
       * the first job that needs it and kept for the rest of the batch, so
       * twenty tracks pay the 31 MB download once.
       */
      if (job.video && directory && supportsFileSystemAccess()) {
        try {
          this.message = `${job.name}: encoding video`;
          this.emit();
          const [{ encodeStillMp4 }, { sigilStillPng }] = await Promise.all([
            import("./video"),
            import("./still"),
          ]);
          const audio = await (await directory.getFileHandle(fileName)).getFile();
          const image = await sigilStillPng({
            seed: job.spec.seed,
            tint: sigilTint(job.spec.packId ?? job.spec.moodId, job.spec.seed),
          });
          const mp4 = await encodeStillMp4({
            audio,
            image,
            durationSeconds: sidecar.audio.durationSeconds,
            signal: this.abort?.signal,
            onProgress: ({ fraction }) => {
              this.message = `${job.name}: encoding video ${Math.round(fraction * 100)}%`;
              this.emit();
            },
          });
          const videoName = fileName.replace(/\.wav$/i, ".mp4");
          const writable = await (await directory.getFileHandle(videoName, { create: true }))
            .createWritable();
          await writable.write(mp4);
          await writable.close();
        } catch (videoError) {
          // A failed encode must not lose the audio. The WAV, the sidecar and
          // the description are already on disk and the track is finished; this
          // says what went wrong and leaves the job done.
          this.message = `${job.name}: the audio is fine, the MP4 failed: `
            + `${videoError instanceof Error ? videoError.message : String(videoError)}`;
          this.emit();
        }
      }

      const track: LibraryTrack = {
        id: job.id,
        name: job.name,
        spec: job.spec,
        sidecar,
        renderedAt: renderedAt.getTime(),
        durationSeconds: sidecar.audio.durationSeconds,
        integratedLufs: report.integratedLufs,
        truePeakDb: report.truePeakDb,
        fileName,
        folderName: directory?.name,
        downloaded: !directory,
      };
      await saveTrack(track);

      job.status = "done";
      job.phase = "render";
      job.framesWritten = job.totalFrames;
      job.finishedAt = Date.now();
      job.integratedLufs = report.integratedLufs;
    } catch (error) {
      const cancelled = error instanceof DOMException && error.name === "AbortError";
      job.status = cancelled ? "cancelled" : "failed";
      if (!cancelled) job.error = error instanceof Error ? error.message : String(error);
      if (cancelled) await target?.abort();
    } finally {
      processor.dispose();
      await saveJob(job);
      this.abort = null;
      this.activeId = null;
      this.progress = 0;
      this.message = null;
      this.emit();
    }
  }

  /**
   * How much of a part-written file can be kept.
   *
   * Only synthesis is resumable. The normalising pass rewrites the file in
   * place, so a file caught halfway through it is part raw and part trimmed
   * with no way to tell which is which; those jobs start over. The frame count
   * comes from the file on disk rather than from the job record, because the
   * file is the authority on how much was actually written.
   */
  private async resumableFrames(
    job: RenderJob,
    directory: FileSystemDirectoryHandle | null,
    fileName: string,
  ): Promise<number> {
    if (job.status !== "interrupted" && job.framesWritten === 0) return 0;
    if (job.phase === "normalise") return 0;
    if (!directory || !supportsFileSystemAccess()) return 0;
    try {
      const handle = await directory.getFileHandle(fileName);
      const file = await handle.getFile();
      const frames = Math.max(0, Math.floor((file.size - 44) / 4));
      // Round back to a segment boundary so the resumed render starts on one.
      const plan = planChunks(job.spec);
      let usable = 0;
      for (const chunk of plan.chunks) {
        if (chunk.endSample <= frames) usable = chunk.endSample;
        else break;
      }
      return usable;
    } catch {
      return 0;
    }
  }

  private emit(): void {
    this.options.onChange(this.snapshot());
  }
}
