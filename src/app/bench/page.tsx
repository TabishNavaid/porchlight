"use client";

/**
 * A bench, not a feature.
 *
 * Render speed and memory are the whole product promise, so they get measured
 * in the real target rather than assumed. Not linked from anywhere; open /bench
 * directly, or drive it from `scripts/memory-check.ts`.
 *
 * `?mode=memory` renders a full-length track into the origin private file
 * system — a real file, real read-back, no folder dialog — while sampling how
 * much memory the tab is actually using.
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
  const [mode, setMode] = useState<"speed" | "memory">("speed");

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setMode(new URLSearchParams(window.location.search).get("mode") === "memory" ? "memory" : "speed");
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

    const minutes = Number(new URLSearchParams(window.location.search).get("minutes") ?? 60);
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

    add("render", `${minutes} minutes of audio in ${(elapsed / 60).toFixed(2)} minutes — ${((minutes * 60) / elapsed).toFixed(1)}x realtime`);
    add("loudness", `${report.integratedLufs.toFixed(2)} LUFS, ${report.truePeakDb.toFixed(2)} dBTP`);
    add("peak memory", `${(peak / 1e6).toFixed(1)} MB total for the tab (${first.source})`);
    add("over baseline", `${((peak - first.bytes) / 1e6).toFixed(1)} MB above where it started`);

    await root.removeEntry("memory-check.wav").catch(() => {});
  }, [add]);

  const run = useCallback(async () => {
    setRunning(true);
    setRows([]);
    setError(null);
    try {
      if (mode === "memory") await runMemory();
      else await runSpeed();
    } catch (e) {
      setError(e instanceof Error ? `${e.name}: ${e.message}\n${e.stack}` : String(e));
    }
    setRunning(false);
  }, [mode, runMemory, runSpeed]);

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
