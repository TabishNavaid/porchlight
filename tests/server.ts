/**
 * Where the browser suites should point.
 *
 * The app is built and started once by `tests/global-setup.ts`, before any
 * worker exists; all this does is read the address it left behind.
 */

import { BASE_URL_ENV } from "./global-setup";

export function baseUrl(): string {
  const url = process.env[BASE_URL_ENV];
  if (!url) {
    throw new Error(
      `${BASE_URL_ENV} is not set. Browser suites need the global setup in ` +
      "vitest.browser.config.mts — run them with `npm run test:browser`.",
    );
  }
  return url;
}
