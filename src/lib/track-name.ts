import { TRACK_WORDS } from "@/content/glossary";
import { mulberry32 } from "@/engine/rng";

/**
 * A readable name for a seed.
 *
 * Pure in the seed, like everything else a seed decides, so the name travels
 * with the track: the same link shows the same words on the same label. Drawn
 * from `mulberry32` for the same reason the music is — the browser's own random
 * numbers would differ between two people opening the same link.
 *
 * The word lists live in `content/glossary.ts` with the rest of the copy.
 */
export function trackName(seed: number): string {
  const rng = mulberry32((seed >>> 0) ^ 0x5bf03635);
  // Two throwaway draws, for the reason `sigil` takes them: neighbouring seeds
  // otherwise land on the same first word.
  rng();
  rng();
  const first = TRACK_WORDS.first[Math.floor(rng() * TRACK_WORDS.first.length)];
  const second = TRACK_WORDS.second[Math.floor(rng() * TRACK_WORDS.second.length)];
  return `${first} ${second}`;
}
