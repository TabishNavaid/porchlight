/**
 * The recorded instruments, read from disk for the command-line tools.
 *
 * The browser fetches these; a script has a file system. Call it once before
 * rendering anything, or the render uses the computed stand-ins and measures
 * a track nobody will hear.
 */

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { registerRecording } from "@/engine/recordings";

export function loadRecordingsFromDisk(dir = "public/recordings"): string[] {
  const ids: string[] = [];
  for (const file of readdirSync(dir)) {
    if (!file.endsWith(".pcm")) continue;
    const bytes = readFileSync(join(dir, file));
    const id = file.slice(0, -4);
    registerRecording(id, bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);
    ids.push(id);
  }
  return ids;
}
