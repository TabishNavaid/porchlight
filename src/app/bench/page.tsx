"use client";

/**
 * A bench, not a feature.
 *
 * Render speed is the whole product promise, so it gets measured in the real
 * target rather than assumed. Not linked from anywhere; open /bench directly.
 */

import { useCallback, useState } from "react";

import { DEFAULT_SPEC, normalizeSpec } from "@/engine/spec";

interface Row {
  label: string;
  detail: string;
}

export default function BenchPage() {
  const [rows, setRows] = useState<Row[]>([]);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = useCallback(async () => {
    setRunning(true);
    setRows([]);
    setError(null);
    try {
      const { planChunks, renderChunk } = await import("@/render/offline");
      const spec = normalizeSpec({ ...DEFAULT_SPEC, minutes: 60 });
      const plan = planChunks(spec);
      const heap = () => (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;

      let total = 0;
      let audio = 0;
      let peakHeap = 0;

      for (const index of [1, 2, 3, 4]) {
        const chunk = plan.chunks[index];
        const started = performance.now();
        const channels = await renderChunk(spec, chunk);
        const elapsed = (performance.now() - started) / 1000;
        const seconds = channels[0].length / 44100;
        total += elapsed;
        audio += seconds;
        const memory = heap();
        if (memory) peakHeap = Math.max(peakHeap, Math.round(memory.usedJSHeapSize / 1e6));
        setRows((previous) => [...previous, {
          label: `segment ${index}`,
          detail: `${seconds.toFixed(1)}s audio in ${elapsed.toFixed(2)}s — ${(seconds / elapsed).toFixed(1)}x realtime`,
        }]);
        await new Promise((resolve) => setTimeout(resolve, 50));
      }

      const speed = audio / total;
      setRows((previous) => [...previous, {
        label: "projection",
        detail:
          `${speed.toFixed(1)}x realtime → a 60-minute track in about ` +
          `${(60 / speed).toFixed(1)} minutes of synthesis` +
          (peakHeap ? `, peak JS heap ${peakHeap} MB` : ""),
      }]);
    } catch (e) {
      setError(e instanceof Error ? `${e.name}: ${e.message}\n${e.stack}` : String(e));
    }
    setRunning(false);
  }, []);

  return (
    <main style={{ padding: 32, fontFamily: "ui-monospace, monospace", color: "#e8e3d9", background: "#1a1626", minHeight: "100vh" }}>
      <h1>render bench</h1>
      <button onClick={run} disabled={running} style={{ padding: "8px 16px", marginBottom: 24 }}>
        {running ? "running…" : "run"}
      </button>
      <ul style={{ lineHeight: 1.8 }}>
        {rows.map((row) => (
          <li key={row.label}>
            <strong>{row.label}</strong> — {row.detail}
          </li>
        ))}
      </ul>
      {error ? <pre style={{ color: "#ff9d9d", whiteSpace: "pre-wrap" }}>{error}</pre> : null}
      <p data-testid="done">{running ? "" : rows.length > 0 || error ? "done" : ""}</p>
    </main>
  );
}
