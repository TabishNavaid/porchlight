"use client";

/**
 * A measurement page, used to check the renderer in a real browser.
 *
 * Render speed and memory decide whether the product works at all, so they get
 * measured rather than assumed. Nothing links here; open /bench directly, or
 * drive it from `scripts/memory-check.ts`.
 *
 * `?mode=memory` renders a full-length track into the origin private file
 * system (a real file with real read-back and no folder dialog) while sampling
 * how much memory the tab is using.
 *
 * `?mode=queue` runs the real batch queue against a real
 * FileSystemDirectoryHandle and then reads back what landed on disk. The handle
 * comes from the origin private file system rather than the folder picker,
 * because a native dialog cannot be automated. `showDirectoryPicker` returns
 * exactly this interface, so everything downstream of the dialog is the same
 * code.
 */

import { useCallback, useEffect, useState } from "react";

import { DEFAULT_SPEC, normalizeSpec, SAMPLE_RATE } from "@/engine/spec";

interface Row {
  label: string;
  detail: string;
}

interface MemorySample {
  bytes: number;
  source: "agent" | "js-heap";
}

/**
 * Total memory for this agent, including the audio buffers that dominate a
 * render and never appear in `performance.memory`. Needs cross-origin
 * isolation, which `next.config.ts` turns on.
 */
async function sampleMemory(): Promise<MemorySample | null> {
  const withMeasure = performance as unknown as {
    measureUserAgentSpecificMemory?: () => Promise<{ bytes: number }>;
    memory?: { usedJSHeapSize: number };
  };
  if (crossOriginIsolated && withMeasure.measureUserAgentSpecificMemory) {
    try {
      const result = await withMeasure.measureUserAgentSpecificMemory();
      return { bytes: result.bytes, source: "agent" };
    } catch {
      // Chrome gates this behind more than isolation and it is not always
      // there; the script measures process memory from outside instead.
    }
  }
  if (withMeasure.memory) return { bytes: withMeasure.memory.usedJSHeapSize, source: "js-heap" };
  return null;
}

export default function BenchPage() {
  const [rows, setRows] = useState<Row[]>([]);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<"speed" | "memory" | "queue" | "video">("speed");

  useEffect(() => {
    // Reading the address bar is a subscription to something outside React, and
    // can only happen once the page is in a browser.
    const requested = new URLSearchParams(window.location.search).get("mode");
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setMode(
      requested === "memory" || requested === "queue" || requested === "video" ? requested : "speed",
    );
  }, []);

  const add = useCallback((label: string, detail: string) => {
    setRows((previous) => [...previous, { label, detail }]);
  }, []);

  const runSpeed = useCallback(async () => {
    const { planChunks, renderChunk } = await import("@/render/offline");
    const spec = normalizeSpec({ ...DEFAULT_SPEC, minutes: 60 });
    const plan = planChunks(spec);
    let total = 0;
    let audio = 0;

    for (const index of [1, 2, 3, 4]) {
      const chunk = plan.chunks[index];
      const started = performance.now();
      const channels = await renderChunk(spec, chunk);
      const elapsed = (performance.now() - started) / 1000;
      const seconds = channels[0].length / SAMPLE_RATE;
      total += elapsed;
      audio += seconds;
      add(`segment ${index}`, `${seconds.toFixed(1)}s audio in ${elapsed.toFixed(2)}s — ${(seconds / elapsed).toFixed(1)}x realtime`);
      await new Promise((resolve) => setTimeout(resolve, 50));
    }

    const speed = audio / total;
    add("projection", `${speed.toFixed(1)}x realtime → a 60-minute track in about ${(60 / speed).toFixed(1)} minutes of synthesis`);
  }, [add]);

  const runMemory = useCallback(async () => {
    const { renderTrack } = await import("@/render/offline");
    const { FileSystemWavTarget } = await import("@/render/fs-target");
    const { createAudioProcessor } = await import("@/render/worker-processor");

    const params = new URLSearchParams(window.location.search);
    const minutes = Number(params.get("minutes") ?? 60);
    // Segment length is the memory dial, so it has to be adjustable from
    // outside to be measurable. Falls back to the shipping default.
    const chunkSeconds = params.get("chunk") ? Number(params.get("chunk")) : undefined;
    const spec = normalizeSpec({ ...DEFAULT_SPEC, minutes });

    const first = await sampleMemory();
    if (!first) {
      add("memory", "this browser exposes no memory measurement");
      return;
    }
    add("baseline", `${(first.bytes / 1e6).toFixed(1)} MB before starting (${first.source})`);

    // The origin private file system gives a real file with real read-back and
    // no folder dialog, which is what makes this automatable.
    const root = await navigator.storage.getDirectory();
    const target = await FileSystemWavTarget.create(root, "memory-check.wav", 2, SAMPLE_RATE);
    const processor = await createAudioProcessor(SAMPLE_RATE, 2);

    let peak = first.bytes;
    let sampling = true;
    const sampler = (async () => {
      while (sampling) {
        const sample = await sampleMemory();
        if (sample && sample.bytes > peak) peak = sample.bytes;
        await new Promise((resolve) => setTimeout(resolve, 1500));
      }
    })();

    const started = performance.now();
    const report = await renderTrack(spec, target, {
      processor,
      chunkSeconds,
      /**
       * Collect between segments when the flag is available, so the memory the
       * script samples is what the render is actually holding rather than what
       * the collector has not got round to yet.
       */
      yieldToHost: async () => {
        (globalThis as unknown as { gc?: () => void }).gc?.();
        await new Promise((resolve) => setTimeout(resolve, 30));
      },
      onProgress: (progress) => {
        (document.getElementById("memcheck-progress") as HTMLElement).textContent =
          `${progress.phase} ${(progress.fraction * 100).toFixed(1)}%`;
      },
    });
    const elapsed = (performance.now() - started) / 1000;

    sampling = false;
    await sampler;
    processor.dispose();

    add("chunk", `${chunkSeconds ?? "default"} second segments`);
    add("render", `${minutes} minutes of audio in ${(elapsed / 60).toFixed(2)} minutes — ${((minutes * 60) / elapsed).toFixed(1)}x realtime`);
    add("loudness", `${report.integratedLufs.toFixed(2)} LUFS, ${report.truePeakDb.toFixed(2)} dBTP`);
    add("peak memory", `${(peak / 1e6).toFixed(1)} MB total for the tab (${first.source})`);
    add("over baseline", `${((peak - first.bytes) / 1e6).toFixed(1)} MB above where it started`);

    await root.removeEntry("memory-check.wav").catch(() => {});
  }, [add]);

  /**
   * Whether an hour-long MP4 encode finishes at all.
   *
   * An hour of stereo WAV is about 635 MB and ffmpeg.wasm runs in a 32-bit
   * address space, so mounting the whole file and encoding it either works or
   * dies with an out-of-memory abort that says nothing useful. The fallback
   * design is encoding from the chunks as they are written; the render is
   * already chunked and the writer already streams.
   *
   * The audio is written straight into the origin private file system rather
   * than synthesised, because the encoder cannot tell music from noise and an
   * hour of real synthesis would put three and a half minutes between each
   * answer. Sizes, block reads and codec work are all identical.
   */
  const runVideo = useCallback(async () => {
    const { encodeStillMp4 } = await import("@/render/video");
    const { sigilStillPng } = await import("@/render/still");
    const { wavHeader } = await import("@/render/wav");

    const params = new URLSearchParams(window.location.search);
    const minutes = Number(params.get("minutes") ?? 60);
    const seconds = minutes * 60;

    const root = await navigator.storage.getDirectory();
    const handle = await root.getFileHandle("video-check.wav", { create: true });

    // Write the WAV a megabyte at a time so the source never exists in memory
    // either. This measures the encoder, so feeding it must not be what runs
    // the tab out of memory.
    const writing = performance.now();
    const writable = await handle.createWritable();
    const frames = Math.round(seconds * SAMPLE_RATE);
    await writable.write(new Uint8Array(
      wavHeader({ channels: 2, sampleRate: SAMPLE_RATE, dataBytes: frames * 4 }),
    ));
    const blockFrames = 1 << 18;
    const block = new Int16Array(blockFrames * 2);
    let phase = 0;
    for (let written = 0; written < frames; written += blockFrames) {
      const count = Math.min(blockFrames, frames - written);
      for (let i = 0; i < count; i++) {
        // A quiet tone with noise on it: something with real spectral content,
        // so the encoder does the work it would do on music.
        phase += (2 * Math.PI * 220) / SAMPLE_RATE;
        const value = Math.round((Math.sin(phase) * 0.2 + (Math.random() - 0.5) * 0.05) * 32767);
        block[i * 2] = value;
        block[i * 2 + 1] = value;
      }
      await writable.write(count === blockFrames ? block : block.subarray(0, count * 2));
    }
    await writable.close();
    const file = await handle.getFile();
    add("source", `${(file.size / 1e6).toFixed(0)} MB of WAV written in ${((performance.now() - writing) / 1000).toFixed(1)}s`);

    const still = await sigilStillPng({ seed: DEFAULT_SPEC.seed });
    add("still", `${(still.size / 1000).toFixed(0)} kB PNG, the seed sigil on the dusk ground`);

    const before = await sampleMemory();
    let peak = before?.bytes ?? 0;
    let sampling = true;
    const sampler = (async () => {
      while (sampling) {
        const sample = await sampleMemory();
        if (sample && sample.bytes > peak) peak = sample.bytes;
        await new Promise((resolve) => setTimeout(resolve, 1500));
      }
    })();

    const started = performance.now();
    let lastLog = "";
    try {
      const mp4 = await encodeStillMp4({
        audio: file,
        image: still,
        durationSeconds: seconds,
        onLog: (line) => { lastLog = line; },
        onProgress: (progress) => {
          (document.getElementById("memcheck-progress") as HTMLElement).textContent =
            `encoding ${(progress.fraction * 100).toFixed(1)}% — ${progress.seconds.toFixed(0)}s of audio`;
        },
      });
      const elapsed = (performance.now() - started) / 1000;
      sampling = false;
      await sampler;

      add("encoded", `${minutes} minutes into ${(mp4.size / 1e6).toFixed(1)} MB of MP4 in ${elapsed.toFixed(1)}s — ${(seconds / elapsed).toFixed(1)}x realtime`);
      // Say which meter produced the number. `usedJSHeapSize` excludes the wasm
      // heap, and the wasm heap is where the entire encoder lives, so a small
      // number from that source means nothing.
      add("peak memory", before?.source === "agent"
        ? `${(peak / 1e6).toFixed(1)} MB total for the tab, ${((peak - before.bytes) / 1e6).toFixed(1)} MB above baseline`
        : `${(peak / 1e6).toFixed(1)} MB of JS heap — this browser gave no agent-wide measure, and the wasm heap the encoder runs in is not in this number`);

      // Look at the file rather than trusting the exit code: an MP4 starts with
      // a size field and the string `ftyp`, and a moov box that faststart has
      // moved to the front means it can begin playing before it has all arrived.
      const head = new Uint8Array(await mp4.slice(0, 4096).arrayBuffer());
      const text = String.fromCharCode(...head);
      add("container", [
        text.slice(4, 8) === "ftyp" ? "ftyp ok" : "NOT AN MP4",
        text.includes("moov") ? "moov at the front (faststart)" : "MOOV NOT AT THE FRONT",
        text.includes("mp4a") || text.includes("avc1") ? "tracks present" : "NO TRACKS",
      ].join(" · "));
    } catch (encodeError) {
      sampling = false;
      await sampler;
      add("FAILED", `${(encodeError as Error).message} after ${((performance.now() - started) / 1000).toFixed(1)}s`);
      add("last ffmpeg line", lastLog || "(nothing logged)");
      add("peak memory", `${(peak / 1e6).toFixed(1)} MB before it died`);
    }

    await root.removeEntry("video-check.wav").catch(() => {});
  }, [add]);

  /**
   * The whole batch path, end to end: queue several tracks, press start once,
   * then check what is actually on disk afterwards rather than trusting the
   * progress events.
   */
  const runQueue = useCallback(async () => {
    const { RenderQueue } = await import("@/render/queue");
    const { normalizeSpec: normalize } = await import("@/engine/spec");

    const root = await navigator.storage.getDirectory();
    // Start from an empty folder so the count at the end means something.
    for await (const name of (root as unknown as { keys(): AsyncIterable<string> }).keys()) {
      await root.removeEntry(name).catch(() => {});
    }

    const count = Number(new URLSearchParams(window.location.search).get("count") ?? 3);
    const minutes = Number(new URLSearchParams(window.location.search).get("minutes") ?? 1);

    const queue = new RenderQueue({
      directory: root,
      onChange: (snapshot) => {
        const element = document.getElementById("memcheck-progress");
        if (element) {
          element.textContent = snapshot.message
            ? `${snapshot.message} — ${Math.round(snapshot.progress * 100)}%`
            : "";
        }
      },
      origin: window.location.origin,
    });
    await queue.hydrate();

    const started = performance.now();
    await queue.add(normalize({ ...DEFAULT_SPEC, minutes }), undefined, count);
    add("queued", `${count} jobs of ${minutes} minute${minutes === 1 ? "" : "s"} — one click from here`);

    await queue.start();
    add("elapsed", `${((performance.now() - started) / 1000).toFixed(1)}s for the whole batch`);

    // Check the folder itself rather than what the queue reported.
    const wavs: string[] = [];
    const sidecars: string[] = [];
    const metadata: string[] = [];
    for await (const name of (root as unknown as { keys(): AsyncIterable<string> }).keys()) {
      if (name.endsWith(".wav")) wavs.push(name);
      if (name.endsWith(".json")) sidecars.push(name);
      if (name.endsWith(".txt")) metadata.push(name);
    }
    wavs.sort();
    sidecars.sort();
    metadata.sort();
    add("files", `${wavs.length} wav, ${sidecars.length} json, ${metadata.length} txt`);

    /**
     * The batch-metadata claim, checked against the folder.
     *
     * Twenty rendered tracks are supposed to leave twenty pasteable
     * descriptions behind them. The thing that would break silently is the
     * `.txt` being written but empty, or holding the description without the
     * chapters, so both halves are looked for in the file itself.
     */
    for (const name of metadata) {
      const text = await (await (await root.getFileHandle(name)).getFile()).text();
      const hasChapters = /\n0:00 \S/.test(text);
      const hasLicence = text.includes("You own it.");
      add(name, [
        `${text.length} chars`,
        hasLicence ? "description ok" : "NO DESCRIPTION",
        hasChapters ? "chapters ok" : "NO CHAPTERS",
      ].join(" · "));
    }

    const seeds = new Set<number>();
    for (const name of wavs) {
      const file = await (await root.getFileHandle(name)).getFile();
      const header = new DataView(await file.slice(0, 44).arrayBuffer());
      const riff = String.fromCharCode(...new Uint8Array(await file.slice(0, 4).arrayBuffer()));
      const channels = header.getUint16(22, true);
      const rate = header.getUint32(24, true);
      const bits = header.getUint16(34, true);
      const dataBytes = header.getUint32(40, true);
      const declaredSeconds = dataBytes / (rate * channels * (bits / 8));
      const ok = riff === "RIFF"
        && channels === 2 && rate === SAMPLE_RATE && bits === 16
        && dataBytes === file.size - 44
        && declaredSeconds > minutes * 60;

      const sidecarName = name.replace(/\.wav$/, ".json");
      const sidecar = JSON.parse(
        await (await (await root.getFileHandle(sidecarName)).getFile()).text(),
      );
      seeds.add(sidecar.spec.seed);
      const onTarget = Math.abs(sidecar.loudness.integratedLufs + 14) <= 0.5;
      const peakOk = sidecar.loudness.truePeakDb <= -1;

      add(name, [
        ok ? "header ok" : "HEADER BAD",
        `${declaredSeconds.toFixed(1)}s`,
        `${(file.size / 1e6).toFixed(1)} MB`,
        `${sidecar.loudness.integratedLufs} LUFS ${onTarget ? "ok" : "OFF TARGET"}`,
        `${sidecar.loudness.truePeakDb} dBTP ${peakOk ? "ok" : "OVER"}`,
        sidecar.shareUrl ? "shareUrl ok" : "NO SHARE URL",
      ].join(" · "));
    }

    add("distinct seeds", `${seeds.size} of ${wavs.length}`);
    add("verdict", wavs.length === count && sidecars.length === count && seeds.size === count
      ? "PASS"
      : "FAIL");
  }, [add]);

  const run = useCallback(async () => {
    setRunning(true);
    setRows([]);
    setError(null);
    try {
      if (mode === "memory") await runMemory();
      else if (mode === "queue") await runQueue();
      else if (mode === "video") await runVideo();
      else await runSpeed();
    } catch (e) {
      setError(e instanceof Error ? `${e.name}: ${e.message}\n${e.stack}` : String(e));
    }
    setRunning(false);
  }, [mode, runMemory, runQueue, runSpeed, runVideo]);

  return (
    <main style={{ padding: 32, fontFamily: "ui-monospace, monospace", color: "#ece5d8", background: "#17121f", minHeight: "100vh" }}>
      <h1>render bench — {mode}</h1>
      <button id="bench-run" onClick={run} disabled={running} style={{ padding: "8px 16px", margin: "16px 0" }}>
        {running ? "running…" : "run"}
      </button>
      <p id="memcheck-progress" />
      <ul style={{ lineHeight: 1.8 }}>
        {rows.map((row) => (
          <li key={row.label}>
            <strong>{row.label}</strong> — {row.detail}
          </li>
        ))}
      </ul>
      {error ? <pre style={{ color: "#ff9d9d", whiteSpace: "pre-wrap" }}>{error}</pre> : null}
      <p id="bench-status">{running ? "running" : rows.length > 0 || error ? "done" : "idle"}</p>
    </main>
  );
}
