/**
 * Builds and starts the app. Used by the browser suites' global setup and by
 * the standalone scripts that need a running page to measure.
 */

import { spawn, type ChildProcess } from "node:child_process";

const CANDIDATE_PORTS = [3000, 3100];
const OWN_PORT = 3457;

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

function run(command: string, args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: "inherit" });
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

  // If a dev server is already up, use it: Next refuses to run two of them for
  // the same directory, and starting one here would fight whatever the person
  // running the tests already had open.
  for (const port of CANDIDATE_PORTS) {
    const url = `http://localhost:${port}`;
    if (await reachable(url)) {
      started = url;
      return url;
    }
  }

  await run("npx", ["next", "build"]);
  server = spawn("npx", ["next", "start", "--port", String(OWN_PORT)], { stdio: "ignore" });
  const url = `http://localhost:${OWN_PORT}`;
  await waitFor(url, 90_000);
  started = url;
  return url;
}

export async function stopServer(): Promise<void> {
  server?.kill("SIGTERM");
  server = null;
  started = null;
}
