/**
 * The pack registry.
 *
 * SPEC-V2 §3: a contributor adds `packs/whatever.ts` conforming to `StylePack`
 * and registers it here. One pack so far — Chillhop, built end to end first to
 * find out what the interface got wrong before thirteen more depend on it.
 */

import { CHILLHOP } from "./packs/chillhop";
import { HALFTIME } from "./packs/halftime";
import type { StylePack } from "./pack";

export { packToSpec, type StylePack } from "./pack";

export const PACKS: readonly StylePack[] = [CHILLHOP, HALFTIME];

export function getPack(id: string): StylePack | undefined {
  return PACKS.find((pack) => pack.id === id);
}
