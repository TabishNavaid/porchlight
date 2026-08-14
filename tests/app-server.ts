/**
 * Builds and starts the app. Used by the browser suites' global setup and by
 * the standalone scripts that need a running page to measure.
 */

import { spawn, type ChildProcess } from "node:child_process";
import { rmSync } from "node:fs";

const CANDIDATE_PORTS = [3000, 3100];
const OWN_PORT = 3457;

/** Kept out of `.next` so a build here cannot land under a running dev server. */
const TEST_DIST_DIR = ".next-test";

let server: ChildProcess | null = null;
let started: string | null = null;

async function reachable(url: string): Promise<boolean> {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(1500) });
    return response.ok;
  } catch {
    return false;
  }
}

/**
 * Whether the server on this port is `next dev` rather than `next start`.
 *
 * The reuse below will point the accessibility gate at whatever is already
 * listening, and a dev build is a different artifact: unminified, served
 * through Turbopack's HMR client, and carrying Next's dev overlay in the DOM. A
 * gate that cannot tell which of the two it measured proves nothing. Two signals
 * are checked rather than one, because either could move between Next versions
 * and a false negative here is silent.
 */
async function isDevServer(url: string): Promise<boolean> {
  try {
    const html = await (await fetch(url, { signal: AbortSignal.timeout(3000) })).text();
    if (/hmr-client|__nextDevClientId|_devMiddlewareManifest/.test(html)) return true;
  } catch {
    // Fall through to the manifest probe.
  }
  try {
    const probe = await fetch(`${url}/_next/static/development/_devPagesManifest.json`, {
      signal: AbortSignal.timeout(1500),
    });
    return probe.ok;
  } catch {
    return false;
  }
}

/**
 * Whether the thing answering on this port is this app.
 *
 * The dev-server check asks which build is being served and says nothing about
 * which product. An unrelated program listening on 3100 (an Electron app's
 * helper, for example) answers 200, is not a dev server, and would be accepted
 * as the artifact under test. The accessibility suite then reports violations
 * naming selectors such as `.auth-switch` and `.eyebrow`, which do not exist in
 * this codebase. Reading the page title makes the probe say what it found.
 */
async function isPorchlight(url: string): Promise<boolean> {
  try {
    const html = await (await fetch(url, { signal: AbortSignal.timeout(3000) })).text();
    return /<title>[^<]*Porchlight/i.test(html);
  } catch {
    return false;
  }
}

function run(command: string, args: string[], env?: NodeJS.ProcessEnv): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: "inherit", env: env ?? process.env });
    child.on("exit", (code) => (code === 0 ? resolve() : reject(new Error(`${command} ${args.join(" ")} exited ${code}`))));
    child.on("error", reject);
  });
}

async function waitFor(url: string, timeoutMs: number): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await reachable(url)) return;
    await new Promise((resolve) => setTimeout(resolve, 400));
  }
  throw new Error(`${url} did not come up in time`);
}

export async function startServer(): Promise<string> {
  if (started) return started;

  /**
   * Reuse a production server that is already up, and never a dev one.
   *
   * The reuse exists so a build here does not fight a server someone already
   * had open. Handing the accessibility gate a dev build without saying so
   * leaves a verification path that cannot distinguish what it measured, so a
   * dev server is refused unless `ALLOW_DEV_ENV=1` states the choice.
   */
  for (const port of CANDIDATE_PORTS) {
    const url = `http://localhost:${port}`;
    if (!(await reachable(url))) continue;

    if (!(await isPorchlight(url))) {
      console.log(`[app-server] ${url} answers but is not Porchlight; leaving it alone`);
      continue;
    }

    if (!(await isDevServer(url))) {
      console.log(`[app-server] reusing production server at ${url}`);
      started = url;
      return url;
    }

    if (process.env.ALLOW_DEV_ENV === "1") {
      console.warn(`[app-server] WARNING: gating against the DEV build at ${url} (ALLOW_DEV_ENV=1)`);
      started = url;
      return url;
    }
    console.log(`[app-server] ignoring the dev server at ${url}; building production instead`);
  }

  /**
   * Build into a directory of this suite's own, from nothing.
   *
   * The separate directory is needed because `next build` and `next dev` share
   * `.next`, so a build here can land under a running dev server. The clean
   * start is needed because a poisoned Turbopack cache can produce a build of an
   * earlier commit's markup while reporting success, which leaves the suite
   * measuring code that is not shipping. Together they cost about ten seconds.
   */
  const url = `http://localhost:${OWN_PORT}`;

  /**
   * Nothing may already be listening on this port.
   *
   * `waitFor` cannot tell this suite's server from a stranger's: if the port is
   * taken, the spawn below fails to bind, the stranger answers 200, and the
   * suite gates against whatever that process is serving. A leaked `next start`
   * from an interrupted run is the usual cause, and it leaves the suite
   * measuring markup from an older commit.
   */
  if (await reachable(url)) {
    throw new Error(
      `Something is already listening on ${url}, which is this suite's own port. ` +
      "It is most likely a leaked `next start` from an interrupted run; the suite " +
      "cannot tell it apart from the server it is about to start, so it would " +
      `silently test whatever that process is serving.\n  lsof -ti:${OWN_PORT} | xargs kill`,
    );
  }

  const env = { ...process.env, PORCHLIGHT_DIST_DIR: TEST_DIST_DIR };
  rmSync(TEST_DIST_DIR, { recursive: true, force: true });
  await run("npx", ["next", "build"], env);

  // Detached so teardown can signal the whole group: `npx` forks the real
  // server, and signalling only the parent leaves that fork running.
  server = spawn("npx", ["next", "start", "--port", String(OWN_PORT)], {
    stdio: "ignore",
    env,
    detached: true,
  });
  await waitFor(url, 90_000);
  console.log(`[app-server] built and started a production server at ${url}`);
  started = url;
  return url;
}

export async function stopServer(): Promise<void> {
  if (server?.pid) {
    // Negative pid signals the group, which is where `next start` actually is.
    try {
      process.kill(-server.pid, "SIGTERM");
    } catch {
      server.kill("SIGTERM");
    }
  }
  server = null;
  started = null;
}
