/**
 * The pack registry.
 *
 * A contributor adds `packs/whatever.ts` conforming to `StylePack` and registers
 * it here, and it appears in the studio with no engine changes.
 *
 * The order is deliberate. The first five are the styles that stress the engine
 * structurally: a two-bar clave, four-on-the-floor with nothing singing, a fast
 * break that reads as slow, a style with no drums or bass at all, and one with
 * no pulse. A pack layer that handles those five handles the rest.
 */

import { AFRO_LOFI } from "./packs/afro-lofi";
import { ATMOSPHERIC_DNB } from "./packs/atmospheric-dnb";
import { BOSSA } from "./packs/bossa";
import { CAFE_JAZZ } from "./packs/cafe-jazz";
import { CHILLHOP } from "./packs/chillhop";
import { CHIPTUNE } from "./packs/chiptune";
import { CITY_POP } from "./packs/city-pop";
import { DRIFT } from "./packs/drift";
import { DRONE } from "./packs/drone";
import { FELT_PIANO } from "./packs/felt-piano";
import { HALFTIME } from "./packs/halftime";
import { HAZE } from "./packs/haze";
import { LOFI_HOUSE } from "./packs/lofi-house";
import { SOUL } from "./packs/soul";
import type { StylePack } from "./pack";

export { packToSpec, TRIMMED_FADERS, type StylePack } from "./pack";

/** All fourteen, in the order every rendering script walks them. */
export const PACKS: readonly StylePack[] = [
  BOSSA, LOFI_HOUSE, ATMOSPHERIC_DNB, FELT_PIANO, DRONE,
  CAFE_JAZZ, CITY_POP, SOUL, CHIPTUNE, AFRO_LOFI, HAZE, DRIFT,
  CHILLHOP, HALFTIME,
];

export function getPack(id: string): StylePack | undefined {
  return PACKS.find((pack) => pack.id === id);
}

/**
 * The pack a surface starts on when nothing else says otherwise.
 *
 * Chillhop, the reference pack. This lives here rather than on `DEFAULT_SPEC`
 * for two reasons: `spec.ts` cannot import the registry, since the registry
 * imports it; and a spec that belongs to no pack is a real state that has to
 * keep working.
 */
export const DEFAULT_PACK_ID = "chillhop";

export function defaultPack(): StylePack {
  return PACKS.find((pack) => pack.id === DEFAULT_PACK_ID) ?? PACKS[0];
}
