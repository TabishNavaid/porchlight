/**
 * A contact sheet of seed sigils.
 *
 * A generative mark can only be judged as a family: one looks fine, and twenty
 * together show whether the system has range and whether any of them collapse.
 * Writes `out/shots/sigils.svg`, a grid built from the same pure function the
 * component renders.
 *
 *   npx tsx scripts/sigil-sheet.ts
 */

import { mkdir, writeFile } from "node:fs/promises";

import { arcPath, sigil, sigilTint } from "@/components/SeedSigil";
import { MOOD_IDS } from "@/engine/moods";
import { hashString, seedToHex } from "@/engine/rng";

const NAMES = [
  "3f2a91c", "porchlight", "late library", "two sugars", "night bus",
  "0", "1", "2", "deadbeef", "c0ffee", "rain on the window", "chalk dust",
  "8", "9", "a", "b", "wet pavement", "paper cranes", "slow elevator", "overcast",
];

const CELL = 120;
const COLS = 5;

function cell(seed: number, x: number, y: number, caption: string, tint: string): string {
  const s = sigil(seed);
  const parts: string[] = [];
  if (s.spoke) {
    parts.push(`<line x1="${s.spoke.from[0].toFixed(2)}" y1="${s.spoke.from[1].toFixed(2)}" x2="${s.spoke.to[0].toFixed(2)}" y2="${s.spoke.to[1].toFixed(2)}" stroke-width="1.6" opacity="0.4"/>`);
  }
  s.arcs.forEach((arc, i) => {
    parts.push(`<path d="${arcPath(arc)}" stroke-width="${arc.weight}" stroke-linecap="round" opacity="${(0.45 + i * 0.16).toFixed(2)}"/>`);
    if (arc.node) parts.push(`<circle cx="${arc.node[0].toFixed(2)}" cy="${arc.node[1].toFixed(2)}" r="${(arc.weight * 0.85).toFixed(2)}" fill="currentColor" stroke="none"/>`);
  });
  parts.push(`<circle cx="50" cy="50" r="${s.centre.toFixed(2)}" fill="currentColor" stroke="none"/>`);

  return `<g transform="translate(${x} ${y})" color="${tint}">
    <svg x="12" y="8" width="80" height="80" viewBox="0 0 100 100" fill="none" stroke="currentColor">${parts.join("")}</svg>
    <text x="52" y="104" text-anchor="middle" font-family="ui-monospace, monospace" font-size="9" fill="#9f96b4" stroke="none">${caption}</text>
  </g>`;
}

async function main(): Promise<void> {
  await mkdir("out/shots", { recursive: true });
  const rows = Math.ceil(NAMES.length / COLS);
  const cells = NAMES.map((name, i) => {
    const seed = /^[0-9a-f]+$/i.test(name) && name.length <= 8 ? parseInt(name, 16) >>> 0 : hashString(name);
    // TODO: tint by style pack. The chord-bank tints stand in here.
    return cell(seed, (i % COLS) * CELL, Math.floor(i / COLS) * CELL, seedToHex(seed), sigilTint(MOOD_IDS[i % MOOD_IDS.length], seed));
  });

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${COLS * CELL}" height="${rows * CELL}" viewBox="0 0 ${COLS * CELL} ${rows * CELL}">
  <rect width="100%" height="100%" fill="#0d0a12"/>
  <g>${cells.join("")}</g>
</svg>`;

  await writeFile("out/shots/sigils.svg", svg);
  console.log(`wrote out/shots/sigils.svg — ${NAMES.length} seeds`);
}

main().then(() => process.exit(0), (e) => { console.error(e); process.exit(1); });
