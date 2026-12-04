import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    // The test and preview builds are the same generated output under other names.
    ".next-test/**",
    ".next-preview/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Somebody else's built code, shipped as it came.
    "public/ffmpeg/**",
    // Vendored reference, kept verbatim so it can be read against. Never built.
    "src/components/ui/music-player-widget.tsx",
  ]),
]);

export default eslintConfig;
