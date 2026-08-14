# Contributing

The extension path with the best return is a style pack. A pack is a data file. You add
one, register it, and it appears in the studio with no engine changes.

## Setup

```bash
npm install
npm run dev
npm test
```

`npm test` runs the unit suites. `npm run test:browser` builds the app, starts a server and
drives a real page; it is slower and it is the one that catches accessibility regressions.

## Adding a style pack

A pack owns everything that makes a genre recognisable: the tempo, the rhythm grammar, the
drum kit, the instrument voices, how chords are laid out and where they sit, the room, and
which chord banks belong to it. Copy the template below into
`src/styles/packs/your-pack.ts`, change the values, and add it to the array in
`src/styles/index.ts`.

```ts
/**
 * Your Pack. One plain sentence describing what somebody will hear.
 *
 * Two or three more sentences on what makes it this genre rather than a
 * neighbouring one. Name the decision that carries the most weight.
 */

import { BASS_VOICE, KEYS_FM_VOICE, MELODY_VOICE } from "@/engine/voices";

import type { StylePack } from "../pack";

export const YOUR_PACK: StylePack = {
  id: "your-pack",
  name: "Your Pack",
  /** Shown when somebody is choosing. No jargon; describe the sound. */
  blurb: "One plain sentence, the same one as the doc comment above.",

  /** The engine accepts 50 to 180 bpm. */
  tempo: { min: 70, max: 85, default: 75 },
  /** 0 is a rigid grid; 100 puts off-beats half a step late. */
  swingDefault: 60,

  /**
   * The rhythm grammar. Six generators in `engine/feels.ts`, one function each:
   * straight, swung16, halftime, shuffle, bossa, breakbeat.
   */
  feel: "swung16",

  /**
   * The drum kit. Six in `engine/kits.ts`: boomBap, sub808, house, brushed,
   * afroLofi, breaks. The kit decides what the drums sound like; the feel
   * decides where they land.
   */
  kitId: "boomBap",

  /** Which voices play chords, the lead and the bass. See `engine/voices.ts`. */
  instruments: {
    keys: KEYS_FM_VOICE,
    melody: MELODY_VOICE,
    bass: BASS_VOICE,
  },

  /**
   * How a chord is laid out, and where it sits. Six layouts and three registers
   * in `engine/voicings.ts`. The shape of a chord is heard before its timbre.
   */
  voicing: "spread",
  register: "mid",

  /** The room: room, hall, close or tape. See `engine/fx.ts`. */
  fxId: "room",

  /** Chord banks valid for this style. The first one is the default. */
  moodIds: ["late-library", "two-sugars"],

  /** How sections evolve: flat, gentle, wandering or restless. */
  arc: "gentle",

  /**
   * Fader positions this style needs, merged over the defaults. Reach for it
   * where a style is defined by what it leaves out or leans on. Felt Piano sets
   * `drums: 0` and `bass: 0` because it is piano and room tone only.
   */
  mix: { drums: 66 },

  /**
   * Level trim in dB, so the pack sits with the rest of the set.
   *
   * Render the pack sheet, read this pack's RMS off it, and set the difference
   * from -22:
   *
   *   npx tsx scripts/pack-distance.ts
   *
   * A stale trim is worse than none, because it reads as measured. Re-run this
   * if you change the kit, the voices or the faders.
   */
  trimDb: 0,
};
```

## What a pack has to pass

`tests/packs.test.ts` runs on every pack automatically once it is registered.

- It renders sixteen bars with no silence and no clipping.
- It gets the tempo, feel, kit, room, voicing and register it declared.
- It differs from Chillhop on at least three of six axes: feel, kit, keys voice, voicing,
  register, room. A pack that changes only the chord bank is a mood under another name.
- Its trimmed faders stay inside 0 to 100, so no trim is silently clamped.

Two scripts help while you work:

```bash
npx tsx scripts/pack-sheet.ts       # thirty seconds of every pack, back to back
npx tsx scripts/pack-distance.ts    # per-pack level, and how distinct the set is
```

`pack-distance.ts` measures twelve spectral and dynamic features per pack, z-scores them
across the set, and prints the closest pairs. If your pack lands close to an existing one,
the kit and the rhythm are the levers that move it furthest.

## Other changes

Open an issue before starting on engine work. Audio changes that alter output for an
existing spec need `ENGINE_VERSION` in `src/engine/spec.ts` bumped, because sidecars record
it and the library uses it to tell somebody their old track can no longer be reproduced.

Comments should explain the code to a reader who has never seen the repository. Keep the
ones that record why something non-obvious is the way it is, and measure claims that can be
measured.
