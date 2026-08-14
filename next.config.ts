import type { NextConfig } from "next";

/**
 * Cross-origin isolation.
 *
 * Everything the app loads is same-origin — the fonts are self-hosted by
 * next/font and there are no third-party scripts — so these headers cost
 * nothing. What they buy is `performance.measureUserAgentSpecificMemory()`,
 * which is the only way to measure what a render actually costs a tab: the
 * audio buffers that dominate it are external to the JavaScript heap and
 * invisible to `performance.memory`.
 */
const nextConfig: NextConfig = {
  /**
   * Next writes `AGENTS.md` and `CLAUDE.md` into the project root on every dev
   * start. They describe this framework to coding assistants and they are not
   * this project's documentation, so cloning the repository should not produce
   * two files nobody wrote.
   */
  agentRules: false,

  /**
   * The browser suites build into a directory of their own so a production
   * build cannot land under a dev server watching `.next`. Unset in normal use.
   */
  distDir: process.env.PORCHLIGHT_DIST_DIR ?? ".next",

  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
          { key: "Cross-Origin-Embedder-Policy", value: "require-corp" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "same-origin" },
        ],
      },
    ];
  },
};

export default nextConfig;
