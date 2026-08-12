import { fileURLToPath } from "node:url";

import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts", "src/**/*.test.tsx", "tests/**/*.test.ts", "tests/**/*.test.tsx"],
    // The browser suites live in vitest.browser.config.mts. They build the app
    // and drive Chromium, and running that beside these made both flaky.
    // The seam suite has its own config: it must run one file at a time, and
    // it will not survive sharing a machine with the rest of these.
    exclude: [
      "node_modules/**", "tests/a11y.test.ts", "tests/queue.test.ts",
      "tests/seams/**", "tests/**/*.browser.test.ts",
    ],
    setupFiles: ["tests/setup-audio.ts"],
    testTimeout: 120_000,
    hookTimeout: 120_000,
  },
});
