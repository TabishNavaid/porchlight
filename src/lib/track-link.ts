import { seedToHex } from "@/engine/rng";

/**
 * The address of a track.
 *
 * `/t/<seed>` with the three things that change what you hear at the top level
 * — the style, the key and the tempo — as query parameters, and nothing else.
 * A studio link carries the whole spec because it reopens a workbench; this one
 * is meant to be pasted into a message, so it stays short enough to read and
 * says what it is: a seed, and how it is being played.
 *
 * `engine/rng` is the only import, and it is arithmetic with no dependencies of
 * its own, so a surface can offer this link without pulling in the engine.
 */
export function trackHref(
  seed: number,
  options: { packId?: string; key?: string; bpm?: number } = {},
): string {
  const params = new URLSearchParams();
  if (options.packId) params.set("style", options.packId);
  if (options.key) params.set("key", options.key);
  if (options.bpm) params.set("bpm", String(options.bpm));
  const query = params.toString();
  return `/t/${seedToHex(seed)}${query ? `?${query}` : ""}`;
}
