/**
 * Brings the app up once, before any browser suite runs.
 *
 * This used to live in each browser suite's `beforeAll`, which meant
 * `next build` was spawned from inside a worker while the render suites were
 * saturating the machine — two suites racing to build the same directory. It
 * failed roughly one run in two, and not always the same file: sometimes the
 * accessibility suite, sometimes the render queue's. A test that is red half
 * the time is worse than one that is red, because people stop reading it, and
 * one of these is gating a release requirement.
 *
 * Vitest runs a global setup once, in the main process, before any worker
 * starts. Nothing competes with the build, and it happens exactly once however
 * many browser suites there are.
 */

import { startServer, stopServer } from "./app-server";

/** Where the suites should point. Read by `baseUrl()` in `tests/server.ts`. */
export const BASE_URL_ENV = "PORCHLIGHT_TEST_URL";

export async function setup(): Promise<void> {
  process.env[BASE_URL_ENV] = await startServer();
}

export async function teardown(): Promise<void> {
  await stopServer();
}
