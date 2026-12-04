/**
 * Fetching the recorded instruments, in the browser.
 *
 * The engine plays a recording only if it is already in memory when the sound
 * is built, and plays a computed stand-in if it is not. This is the part that
 * gets them into memory first: once per recording for the life of the page,
 * however many tracks ask for it.
 *
 * A fetch that fails is not an error anyone needs to see. The station plays
 * with its stand-in voices, which is exactly what it sounded like before the
 * recordings existed, and the next track tries again.
 */

import { getDrumKit } from "@/engine/kits";
import { hasRecording, registerRecording, TEXTURE_RECORDINGS } from "@/engine/recordings";
import type { TrackSpec } from "@/engine/spec";
import { recordingsFor } from "@/engine/voices";
import { instrumentsFor } from "@/styles";

const inFlight = new Map<string, Promise<void>>();

function load(id: string): Promise<void> {
  if (hasRecording(id)) return Promise.resolve();
  const existing = inFlight.get(id);
  if (existing) return existing;

  const request = fetch(`/recordings/${id}.pcm`)
    .then((response) => {
      if (!response.ok) throw new Error(`${response.status}`);
      return response.arrayBuffer();
    })
    .then((buffer) => {
      registerRecording(id, buffer);
    })
    .catch(() => {
      // Left unloaded: the voice falls back to its computed stand-in.
    })
    .finally(() => {
      inFlight.delete(id);
    });
  inFlight.set(id, request);
  return request;
}

/** Every recording a track plays: its instruments, its drum kit, and the textures. */
export function recordingsForSpec(spec: Pick<TrackSpec, "packId" | "kitId">): string[] {
  const kit = getDrumKit(spec.kitId).recording?.id;
  return [
    ...recordingsFor(instrumentsFor(spec)),
    ...(kit ? [kit] : []),
    ...Object.values(TEXTURE_RECORDINGS),
  ];
}

/** The ones that are not in memory yet. */
export function missingRecordings(spec: Pick<TrackSpec, "packId" | "kitId">): string[] {
  return recordingsForSpec(spec).filter((id) => !hasRecording(id));
}

/**
 * Resolve once every recording a track uses has been tried. Never rejects,
 * and gives up waiting after a few seconds on a slow connection: a track that
 * starts on stand-ins is better than one that does not start.
 */
export async function ensureRecordings(
  spec: Pick<TrackSpec, "packId" | "kitId">,
  patienceMs = 6000,
): Promise<void> {
  const ids = missingRecordings(spec);
  if (ids.length === 0) return;
  await Promise.race([
    Promise.all(ids.map(load)),
    new Promise<void>((resolve) => setTimeout(resolve, patienceMs)),
  ]);
}
