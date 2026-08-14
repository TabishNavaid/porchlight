/**
 * Brings the app up once, before any browser suite runs.
 *
 * Building from a suite's own `beforeAll` spawns `next build` inside a worker
 * while the render suites saturate the machine, and two browser suites then race
 * to build the same directory. That fails intermittently, in whichever suite
 * loses the race.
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
