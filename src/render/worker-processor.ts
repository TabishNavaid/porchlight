/**
 * Browser-side handle on the audio Worker.
 *
 * If the Worker cannot be created — an old browser, a strict CSP — this falls
 * back to doing the same work inline rather than failing the render. The page
 * stutters a little; the file is identical.
 */

import { InlineAudioProcessor, type AudioProcessor } from "./processor";

interface Pending {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
}

class WorkerAudioProcessor implements AudioProcessor {
  private nextId = 1;
  private readonly pending = new Map<number, Pending>();

  constructor(private readonly worker: Worker) {
    worker.onmessage = (event: MessageEvent) => {
      const { id, ok, error, ...rest } = event.data as {
        id: number; ok: boolean; error?: string;
      } & Record<string, unknown>;
      const entry = this.pending.get(id);
      if (!entry) return;
      this.pending.delete(id);
      if (ok) entry.resolve(rest);
      else entry.reject(new Error(error ?? "audio worker failed"));
    };
    worker.onerror = (event) => {
      const error = new Error(event.message || "audio worker crashed");
      for (const entry of this.pending.values()) entry.reject(error);
      this.pending.clear();
    };
  }

  private send<T>(message: Record<string, unknown>, transfer: Transferable[] = []): Promise<T> {
    const id = this.nextId++;
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, { resolve: resolve as (value: unknown) => void, reject });
      this.worker.postMessage({ ...message, id }, transfer);
    });
  }

  async init(sampleRate: number, channels: number): Promise<void> {
    await this.send({ kind: "init", sampleRate, channels });
  }

  async ingest(planar: Float32Array[]): Promise<Int16Array> {
    // The renderer hands us views into its own buffer, which cannot be
    // transferred; copy once so the Worker owns the memory outright.
    const copies = planar.map((channel) => Float32Array.from(channel));
    const { pcm } = await this.send<{ pcm: Int16Array }>(
      { kind: "ingest", planar: copies },
      copies.map((c) => c.buffer as ArrayBuffer),
    );
    return pcm;
  }

  async ingestPcm(pcm: Int16Array): Promise<void> {
    await this.send({ kind: "ingestPcm", pcm }, [pcm.buffer as ArrayBuffer]);
  }

  async integrated(): Promise<number> {
    const { value } = await this.send<{ value: number }>({ kind: "integrated" });
    return value;
  }

  async normaliseStart(gainDb: number, ceilingDb = -1): Promise<void> {
    await this.send({ kind: "normaliseStart", gainDb, ceilingDb });
  }

  async normaliseBlock(pcm: Int16Array): Promise<Int16Array> {
    const { pcm: out } = await this.send<{ pcm: Int16Array }>(
      { kind: "normaliseBlock", pcm },
      [pcm.buffer as ArrayBuffer],
    );
    return out;
  }

  async normaliseEnd(): Promise<{ pcm: Int16Array; integratedLufs: number; truePeakDb: number }> {
    const { result } = await this.send<{
      result: { pcm: Int16Array; integratedLufs: number; truePeakDb: number };
    }>({ kind: "normaliseEnd" });
    return result;
  }

  async reset(): Promise<void> {
    await this.send({ kind: "reset" });
  }

  dispose(): void {
    this.worker.terminate();
    this.pending.clear();
  }
}

/**
 * A processor for the current environment: a Worker if one can be started,
 * otherwise the same code on the main thread.
 */
export async function createAudioProcessor(
  sampleRate: number,
  channels = 2,
): Promise<AudioProcessor> {
  if (typeof Worker === "undefined") return new InlineAudioProcessor(sampleRate, channels);
  try {
    const worker = new Worker(new URL("./audio-worker.ts", import.meta.url), { type: "module" });
    const processor = new WorkerAudioProcessor(worker);
    await processor.init(sampleRate, channels);
    return processor;
  } catch {
    return new InlineAudioProcessor(sampleRate, channels);
  }
}
