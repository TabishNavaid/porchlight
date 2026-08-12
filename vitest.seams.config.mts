import { fileURLToPath } from "node:url";

import { defineConfig } from "vitest/config";

/**
 * The seam gate, run one file at a time.
 *
 * These are six render-heavy tests and they will not survive sharing a process
 * or a machine with each other. A rendered `OfflineAudioContext` holds its audio
 * outside the JavaScript heap, so a vitest fork dies around 250 MB of native
 * allocation with no heap error to show for it — which is why
 * `--max-old-space-size` made no difference, and why for a whole session this
 * gate reported "1 passed (6)" with an unhandled error rather than a failure.
 *
 * One test per file, and one *vitest invocation* per file — `npm run test:seams`
 * loops rather than passing the directory. `fileParallelism: false` was not
 * enough on its own: it reuses a single fork across files, which recreates the
 * accumulation it was meant to avoid. A fresh process per file is what actually
 * works. Slower than the unit run, and the only arrangement that completes.
 */
export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  test: {
    environment: "node",
    include: ["tests/seams/**/*.test.ts"],
    setupFiles: ["tests/setup-audio.ts"],
    fileParallelism: false,
    testTimeout: 300_000,
    hookTimeout: 300_000,
  },
});
