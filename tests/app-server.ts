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
 * This matters because the reuse below will happily point the accessibility
 * gate at whatever is already listening, and a dev build is a different
 * artifact: unminified, served through Turbopack's HMR client, and carrying
 * Next's dev overlay in the DOM. A gate that cannot tell which of the two it
 * measured is not a gate. Two signals rather than one, because either could
 * move between Next versions and a false negative here is silent.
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
 * Whether the thing answering on this port is *this app*.
 *
 * The dev-server check below asks which build is being served and never asked
 * which product. So a completely unrelated program listening on 3100 — an
 * Electron app's helper, in the case that prompted this — answered 200, was not
 * a dev server, and was accepted as the artifact under test. Ten accessibility
 * failures came back naming `.auth-switch` and `.eyebrow`, elements that do not
 * exist in this codebase.
 *
 * That is the third time the same shape has appeared here: a check that trusts
 * an environment it did not create. Same fix as the other two — make the probe
 * say what it found.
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
   * Reuse a production server that is already up, but never a dev one.
   *
   * The reuse exists so a build here does not fight a server someone already
   * had open. What it used to do as well was hand the accessibility gate a dev
   * build without saying so — which is the failure ENGINEERING.md names: a
   * verification path that cannot distinguish what it measured. So a dev server
   * is now refused by default, and taking one has to be a stated choice.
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
   * Build somewhere of our own, from nothing.
   *
   * Two reasons for each half. Its own directory because `next build` and
   * `next dev` share `.next`, and a build landing under a running dev server is
   * the race this used to dodge by not building at all. From nothing because a
   * poisoned Turbopack cache once produced a build of the previous commit's
   * markup while reporting success — the suite then failed against code that no
   * longer existed, which is the same fault as passing against code that is not
   * shipping. A gate is worth the extra ten seconds.
   */
  const url = `http://localhost:${OWN_PORT}`;

  /**
   * Nothing may already be on our port.
   *
   * `waitFor` cannot tell our server from a stranger's: if the port is taken,
   * the spawn below fails to bind, the stranger answers 200, and the suite
   * gates against whatever that process happens to be serving. That is how a
   * leaked server from a previous run had this suite failing against markup two
   * commits old — the same fault as the dev-server reuse above, one port along.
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

  // Detached so teardown can take the whole group: `npx` forks the real server,
  // and signalling only the parent is what leaked one in the first place.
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
