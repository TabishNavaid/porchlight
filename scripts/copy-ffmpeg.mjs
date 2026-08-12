/**
 * Put ffmpeg.wasm where the app can load it from its own origin.
 *
 * Two reasons it cannot come from a CDN. `next.config.ts` sets
 * `Cross-Origin-Embedder-Policy: require-corp` so the tab can measure its own
 * memory, and under that policy a cross-origin script without CORP headers is
 * simply not loaded. And a tool whose whole claim is that the audio never
 * leaves the browser should not reach out to a third party to finish an export.
 *
 * Copied at build time rather than committed: it is 31 MB of binary that npm
 * already has a copy of, and `public/ffmpeg/` is gitignored.
 *
 *   node scripts/copy-ffmpeg.mjs
 */

import { copyFile, mkdir, stat } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const out = resolve(root, "public/ffmpeg");

/**
 * `worker.js` is a module worker and it imports its neighbours.
 *
 * `import { CORE_URL, FFMessageType } from "./const.js"` — relative to wherever
 * the worker is served from. Copying the one file leaves those imports pointing
 * at URLs that do not exist, and the failure is silent: the request for
 * `worker.js` sits pending forever and nothing reaches the console. So the
 * whole ESM directory comes across, which is 40 kB next to the core's 32 MB.
 */
/**
 * The ESM core, not the UMD one, and it took a wrong turn to find out.
 *
 * `FFmpeg.load` always constructs its worker with `{ type: "module" }`. A module
 * worker has no `importScripts`, so `worker.js` falls through to
 * `(await import(coreURL)).default` — and the UMD build has no default export,
 * so `createFFmpegCore` comes back undefined and the whole load rejects with
 * `Error: failed to import ffmpeg-core.js` and nothing else to go on.
 */
const FILES = [
  ["node_modules/@ffmpeg/core/dist/esm/ffmpeg-core.js", "ffmpeg-core.js"],
  ["node_modules/@ffmpeg/core/dist/esm/ffmpeg-core.wasm", "ffmpeg-core.wasm"],
  ...["worker.js", "const.js", "errors.js", "types.js", "utils.js", "classes.js", "index.js"]
    .map((name) => [`node_modules/@ffmpeg/ffmpeg/dist/esm/${name}`, name]),
];

await mkdir(out, { recursive: true });
for (const [from, to] of FILES) {
  const source = resolve(root, from);
  await copyFile(source, resolve(out, to));
  const { size } = await stat(source);
  console.log(`  ${to.padEnd(18)} ${(size / 1e6).toFixed(1)} MB`);
}
console.log(`wrote ${out}`);
