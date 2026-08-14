/**
 * The Worker that does the sample crunching.
 *
 * It is a thin shell around `InlineAudioProcessor`, which is also what the
 * command-line scripts and the tests run. One implementation of the arithmetic
 * means the two cannot disagree. Buffers are transferred rather than copied, so
 * moving a segment across costs nothing.
 */

import { InlineAudioProcessor } from "./processor";

type Request =
  | { id: number; kind: "init"; sampleRate: number; channels: number }
  | { id: number; kind: "ingest"; planar: Float32Array[] }
  | { id: number; kind: "ingestPcm"; pcm: Int16Array }
  | { id: number; kind: "integrated" }
  | { id: number; kind: "normaliseStart"; gainDb: number; ceilingDb: number }
  | { id: number; kind: "normaliseBlock"; pcm: Int16Array }
  | { id: number; kind: "normaliseEnd" }
  | { id: number; kind: "reset" };

/**
 * The project compiles against the DOM lib, where `self` is a Window. Narrowing
 * it here is cheaper than maintaining a second tsconfig for one file.
 */
const scope = self as unknown as {
  onmessage: ((event: MessageEvent<Request>) => void) | null;
  postMessage: (message: unknown, transfer?: Transferable[]) => void;
};

let processor: InlineAudioProcessor | null = null;

function require_(): InlineAudioProcessor {
  if (!processor) throw new Error("audio worker used before init");
  return processor;
}

scope.onmessage = async (event: MessageEvent<Request>) => {
  const message = event.data;
  try {
    switch (message.kind) {
      case "init": {
        processor = new InlineAudioProcessor(message.sampleRate, message.channels);
        scope.postMessage({ id: message.id, ok: true });
        return;
      }
      case "ingest": {
        const pcm = await require_().ingest(message.planar);
        scope.postMessage({ id: message.id, ok: true, pcm }, [pcm.buffer as ArrayBuffer]);
        return;
      }
      case "ingestPcm": {
        await require_().ingestPcm(message.pcm);
        scope.postMessage({ id: message.id, ok: true });
        return;
      }
      case "integrated": {
        scope.postMessage({ id: message.id, ok: true, value: await require_().integrated() });
        return;
      }
      case "normaliseStart": {
        await require_().normaliseStart(message.gainDb, message.ceilingDb);
        scope.postMessage({ id: message.id, ok: true });
        return;
      }
      case "normaliseBlock": {
        const pcm = await require_().normaliseBlock(message.pcm);
        scope.postMessage({ id: message.id, ok: true, pcm }, [pcm.buffer as ArrayBuffer]);
        return;
      }
      case "normaliseEnd": {
        const result = await require_().normaliseEnd();
        scope.postMessage({ id: message.id, ok: true, result }, [result.pcm.buffer as ArrayBuffer]);
        return;
      }
      case "reset": {
        await require_().reset();
        scope.postMessage({ id: message.id, ok: true });
        return;
      }
    }
  } catch (error) {
    scope.postMessage({
      id: message.id,
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    });
  }
};
