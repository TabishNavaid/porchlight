import { fileURLToPath } from "node:url";

import { defineConfig } from "vitest/config";

/**
 * The suites that need a real browser and a running app.
 *
 * Kept apart from the unit run on purpose. These build the app, start a server
 * and drive Chromium; doing that from inside a worker while the render suites
 * are saturating the machine made one run in two fail, and not always in the
 * same file. Now the build happens once, in a global setup, with nothing else
 * competing for the box.
 */
export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  test: {
    environment: "node",
    include: ["tests/a11y.test.ts", "tests/queue.test.ts", "tests/**/*.browser.test.ts"],
    globalSetup: ["tests/global-setup.ts"],
    testTimeout: 120_000,
    hookTimeout: 300_000,
  },
});
