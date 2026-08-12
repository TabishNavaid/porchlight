/**
 * MP4 with a still image, so a finished track can be uploaded without ffmpeg.
 *
 * The video track is one picture held for the length of the audio, which is
 * what a music upload is. That sounds like it should be trivial and the two
 * things that make it not are size and where the bytes live.
 *
 * ## Loaded on demand, never with the page
 *
 * The core is a 31 MB wasm binary. The landing page's Lighthouse score was
 * fought for once already and the audio engine is lazy-loaded on interaction
 * for exactly this reason; this is heavier than the audio engine. Nothing here
 * is imported at module scope — `@ffmpeg/ffmpeg` arrives through a dynamic
 * `import()` inside `loadFfmpeg`, which is only called when somebody asks for an
 * MP4. The loaded instance is cached, because paying 31 MB twice would be worse
 * than paying it once.
 *
 * The core is served from `/ffmpeg/` on this origin rather than from a CDN, and
 * that is forced rather than chosen: `next.config.ts` sets
 * `Cross-Origin-Embedder-Policy: require-corp` so the tab can measure its own
 * memory, and under that policy a cross-origin script without CORP headers does
 * not load at all. `scripts/copy-ffmpeg.mjs` puts the files there at build time.
 *
 * ## The audio is mounted, not copied
 *
 * An hour of stereo WAV is about 635 MB. `ffmpeg.writeFile` copies its argument
 * into the wasm heap, which is a 32-bit address space — an hour would not fit
 * beside the encoder's own working set, and the failure is an out-of-memory
 * abort with nothing useful in it. `mount(WORKERFS)` instead exposes a `Blob` to
 * the virtual filesystem and reads it lazily in blocks, so the whole file never
 * exists in wasm memory at once. The still image and the output are small enough
 * to live in MEMFS.
 */

import type { FFmpeg } from "@ffmpeg/ffmpeg";

/** Where `scripts/copy-ffmpeg.mjs` puts the core. Same origin, see the header. */
const CORE_BASE = "/ffmpeg";

/** Audio bitrate. 192k AAC is transparent enough for music nobody will re-encode. */
const AUDIO_BITRATE = "192k";

/**
 * Frames per second of a picture that never changes.
 *
 * One. A still image at 1 fps with a long keyframe interval encodes to a few
 * hundred kilobytes an hour, and every player and every upload path accepts it.
 * Raising it buys nothing at all — the frames are identical — and costs encode
 * time linearly.
 */
const STILL_FPS = 1;

let cached: Promise<FFmpeg> | null = null;

export interface EncodeProgress {
  /** 0-1 across the encode, as ffmpeg reports it. */
  fraction: number;
  /** Seconds of audio encoded so far. */
  seconds: number;
}

export interface EncodeOptions {
  /** The finished WAV. Mounted, not copied — see the header. */
  audio: Blob;
  /** The picture. PNG or JPEG; `still.ts` makes the default one. */
  image: Blob;
  onProgress?: (progress: EncodeProgress) => void;
  onLog?: (line: string) => void;
  signal?: AbortSignal;
}

/**
 * Load the encoder, once.
 *
 * Returns the same promise to every caller, so two exports started together do
 * not fetch 31 MB twice. A failed load clears the cache rather than poisoning
 * every later attempt with the same rejection.
 */
export async function loadFfmpeg(onLog?: (line: string) => void): Promise<FFmpeg> {
  if (cached) return cached;
  cached = (async () => {
    const { FFmpeg } = await import("@ffmpeg/ffmpeg");
    const ffmpeg = new FFmpeg();
    if (onLog) ffmpeg.on("log", ({ message }) => onLog(message));
    /**
     * Absolute, not root-relative, and that is not a style preference.
     *
     * `FFmpeg.load` builds its worker with `new Worker(new URL(classWorkerURL,
     * import.meta.url))`. After bundling, `import.meta.url` is a `file://` URL,
     * so a path like `/ffmpeg/worker.js` resolves to `file:///ffmpeg/worker.js`
     * and the browser refuses it: *Script at 'file:///ffmpeg/worker.js' cannot
     * be accessed from origin 'http://localhost:3000'*. An absolute URL ignores
     * the base entirely.
     */
    const url = (name: string) => new URL(`${CORE_BASE}/${name}`, window.location.origin).href;
    await ffmpeg.load({
      coreURL: url("ffmpeg-core.js"),
      wasmURL: url("ffmpeg-core.wasm"),
      classWorkerURL: url("worker.js"),
    });
    return ffmpeg;
  })();
  try {
    return await cached;
  } catch (error) {
    cached = null;
    throw error;
  }
}

/** Is the encoder already in memory? Lets a UI say "this will download 31 MB". */
export function ffmpegLoaded(): boolean {
  return cached !== null;
}

const MOUNT_POINT = "/mounted";
const AUDIO_NAME = "audio.wav";
const IMAGE_NAME = "still.png";
const OUTPUT_NAME = "out.mp4";

/**
 * Encode one still image plus one WAV into an MP4.
 *
 * `durationSeconds` is only used to turn ffmpeg's progress into something a
 * caller can show; the encode itself ends when the audio does.
 */
export async function encodeStillMp4(
  options: EncodeOptions & { durationSeconds?: number },
): Promise<Blob> {
  const ffmpeg = await loadFfmpeg(options.onLog);

  const abort = () => ffmpeg.terminate();
  options.signal?.addEventListener("abort", abort, { once: true });

  const progress = ({ progress: fraction, time }: { progress: number; time: number }) => {
    // `time` is microseconds of output produced so far.
    options.onProgress?.({ fraction: Math.min(1, Math.max(0, fraction)), seconds: time / 1e6 });
  };
  if (options.onProgress) ffmpeg.on("progress", progress);

  try {
    await ffmpeg.createDir(MOUNT_POINT);
    // WORKERFS takes Files, and a Blob is not one. Wrapping is free — no copy
    // happens, the File is a view on the same bytes.
    const file = new File([options.audio], AUDIO_NAME, { type: "audio/wav" });
    await ffmpeg.mount("WORKERFS" as Parameters<FFmpeg["mount"]>[0], { files: [file] }, MOUNT_POINT);
    await ffmpeg.writeFile(IMAGE_NAME, new Uint8Array(await options.image.arrayBuffer()));

    const code = await ffmpeg.exec([
      // One picture, held. `-loop 1` makes the decoder repeat it forever and
      // `-shortest` is what stops the file when the audio runs out.
      "-loop", "1",
      "-framerate", String(STILL_FPS),
      "-i", IMAGE_NAME,
      "-i", `${MOUNT_POINT}/${AUDIO_NAME}`,
      "-c:v", "libx264",
      // Identical frames, so tell the encoder that rather than letting it hunt
      // for motion that is not there.
      "-tune", "stillimage",
      "-preset", "veryfast",
      "-crf", "28",
      // A keyframe every four minutes. The frames between cost a few bytes
      // each; a shorter interval writes a full picture over and over.
      "-g", String(STILL_FPS * 240),
      // yuv420p, or Safari and half the upload paths refuse the file.
      "-pix_fmt", "yuv420p",
      "-c:a", "aac",
      "-b:a", AUDIO_BITRATE,
      "-shortest",
      // Index at the front, so playback can start before the whole file has
      // arrived. Costs one extra pass over the finished output.
      "-movflags", "+faststart",
      OUTPUT_NAME,
    ]);
    if (code !== 0) throw new Error(`ffmpeg exited with ${code}`);

    const data = await ffmpeg.readFile(OUTPUT_NAME);
    const bytes = typeof data === "string" ? new TextEncoder().encode(data) : data;
    return new Blob([bytes as unknown as BlobPart], { type: "video/mp4" });
  } finally {
    options.signal?.removeEventListener("abort", abort);
    if (options.onProgress) ffmpeg.off("progress", progress);
    // Leave the filesystem as it was found, or a second export inherits the
    // first one's output and mount point.
    await ffmpeg.deleteFile(OUTPUT_NAME).catch(() => {});
    await ffmpeg.deleteFile(IMAGE_NAME).catch(() => {});
    await ffmpeg.unmount(MOUNT_POINT).catch(() => {});
    await ffmpeg.deleteDir(MOUNT_POINT).catch(() => {});
  }
}
