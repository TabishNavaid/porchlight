/**
 * Rhythm grammars.
 *
 * Not a modifier on one pattern — six different functions. A bossa clave and a
 * boom-bap backbeat share no structure: one is a two-bar syncopated figure with
 * the snare on a rim and the kick on the one and the four-and, the other is
 * kick-on-one with a backbeat and ghosts between. Trying to reach one from the
 * other with parameters is how five of SPEC-V2's fourteen styles would have
 * come out as Chillhop with different chords, which is the complaint that
 * started VOICES.md.
 *
 * Each generator returns step placements on a sixteen-step bar. What it does
 * *not* decide is velocity shaping, humanising drag, ghosts, fills or the
 * kit — those are the same craft whatever the grammar, and they stay in
 * `composeDrums`.
 *
 * `swung16` is the original generator, moved here unchanged, so every existing
 * track is bit-identical. The same discipline as `room` for FX and `spread` for
 * voicing: the default reproduces what the engine already did, and everything
 * new is genuinely new.
 */

import { chance, pick, pickWeighted, randRange, type Rng } from "./rng";

export type FeelId =
  | "straight" | "swung16" | "halftime" | "shuffle" | "bossa" | "breakbeat";

export const FEEL_IDS: FeelId[] = [
  "straight", "swung16", "halftime", "shuffle", "bossa", "breakbeat",
];

/**
 * What each grammar is called where a person can see it.
 *
 * Next to the generators rather than in the studio, because a label that lives
 * in a component is a label the next surface writes again slightly differently.
 * Plain language: nobody outside a DAW says "swung sixteenths" unprompted, so
 * the glossary entry carries the explanation and this carries the name.
 */
export const FEEL_LABELS: Record<FeelId, string> = {
  straight: "Straight",
  swung16: "Swung",
  halftime: "Halftime",
  shuffle: "Shuffle",
  bossa: "Bossa clave",
  breakbeat: "Breakbeat",
};

export function isFeelId(value: unknown): value is FeelId {
  return typeof value === "string" && (FEEL_IDS as string[]).includes(value);
}

const STEPS = 16;

/** One placement. Velocity and drag are decided by the caller. */
export interface Placement {
  step: number;
  /** Relative weight, 0-1. The caller scales it into a real velocity. */
  accent: number;
  /**
   * Seconds behind the grid. Part of the grammar, not a global humanising
   * pass: a backbeat that drags is boom bap, a bossa rim that drags is wrong.
   *
   * It also has to be drawn here for a duller reason — in the original
   * generator the drag was drawn immediately after the accent, so moving it
   * anywhere else would shift every later draw and change every existing
   * track.
   */
  drag?: number;
}

export interface FeelPattern {
  kick: Placement[];
  snare: Placement[];
  /** Closed hats, and which of them open instead. */
  hat: Placement[];
  openHatSteps: number[];
  /** Rim clicks. Bossa lives here; most grammars leave it empty. */
  rim: Placement[];
  /**
   * Whether ghost snares suit this grammar.
   *
   * A four-on-the-floor house pattern with ghost snares is not house, and a
   * bossa's sixteenth movement is already in the rim part. Ghosts are craft,
   * but they are not universal craft.
   */
  ghosts: boolean;
}

const empty = (): FeelPattern => ({
  kick: [], snare: [], hat: [], openHatSteps: [], rim: [], ghosts: false,
});

/**
 * How strongly a grammar answers the phrase density wave.
 *
 * The wave already drives melody density and filter brightness; drums ignored
 * it, and at swung16's density that was most of why a Chillhop render measured
 * 0.63 dB of per-bar variation across four minutes — the hats are so
 * continuous that whatever else changes averages itself flat. Halftime measured
 * 1.90 dB from the same seed and the same phrase layer, purely because fewer,
 * heavier hits let bar-to-bar changes register.
 *
 * So the response is per grammar rather than global. A sparse grammar already
 * has the movement and does not need it applied twice; a dense one is where it
 * has to come from.
 */
const DENSITY_RESPONSE: Record<FeelId, number> = {
  swung16: 1,
  straight: 0.5,
  shuffle: 0.8,
  breakbeat: 0.7,
  bossa: 0.4,
  // Already sparse by construction. Its 1.90 dB came for free.
  halftime: 0.25,
};

/** Clamp a 0.4-1.4 density wave into a fill multiplier for this grammar. */
function fillFactor(feel: FeelId, density: number): number {
  const response = DENSITY_RESPONSE[feel] ?? 0.5;
  return 1 + (density - 1) * response;
}

/**
 * How many ghost snares a grammar wants, and how readily it takes them.
 *
 * Ghosts were one budget and one pair of probabilities for every grammar, which
 * is the same mistake as one drum pattern with knobs. A break's ghost notes are
 * not a detail on top of the groove — the chopped sixteenths between the kick
 * and the snare *are* the break, and there are four or five of them in a bar.
 * A halftime pattern's ghosts are a detail, and there are one or two.
 *
 * `budget` scales the drawn budget; `odd` and `even` replace the fixed 0.3 and
 * 0.1 chances at odd and even sixteenths. Changing a probability costs no draws
 * — `chance` consumes one number whatever it is asked — so a grammar's profile
 * cannot shift the stream any other grammar reads. Every value here except
 * breakbeat's is the number the shared code used, so nothing but the break
 * changes.
 */
const GHOST_PROFILE: Record<FeelId, { budget: number; odd: number; even: number }> = {
  swung16: { budget: 1, odd: 0.3, even: 0.1 },
  straight: { budget: 1, odd: 0.3, even: 0.1 },
  shuffle: { budget: 1, odd: 0.3, even: 0.1 },
  bossa: { budget: 1, odd: 0.3, even: 0.1 },
  halftime: { budget: 1, odd: 0.3, even: 0.1 },
  // Three times the budget and three times as likely to spend it. The measured
  // difference from halftime is the point: this is what "busy" is made of.
  breakbeat: { budget: 3, odd: 0.9, even: 0.62 },
};

export function ghostProfile(feel: FeelId): { budget: number; odd: number; even: number } {
  return GHOST_PROFILE[feel] ?? GHOST_PROFILE.swung16;
}

/* ------------------------------------------------------------------ swung16 */

const KICK_CANDIDATES = [3, 6, 7, 8, 10, 11, 14];
const KICK_WEIGHTS = [2, 3, 1.5, 2.5, 3, 1.5, 2];

/**
 * The original. Kick on one plus one to three drawn extras, backbeat on 2 and
 * 4 occasionally shoved a sixteenth late, eighth or sixteenth hats with an
 * accent every beat.
 */
function swung16(rng: Rng, fill: number): FeelPattern {
  const out = empty();
  out.ghosts = true;

  const used = new Set<number>([0]);
  out.kick.push({ step: 0, accent: randRange(rng, 0.85, 1) });
  const extraKicks = pickWeighted(rng, [1, 2, 3], [3, 5, 2]);
  for (let i = 0; i < extraKicks; i++) {
    const step = pickWeighted(rng, KICK_CANDIDATES, KICK_WEIGHTS);
    // Two kicks a sixteenth apart reads as a stumble rather than a groove.
    if (used.has(step) || used.has(step - 1) || used.has(step + 1)) continue;
    used.add(step);
    out.kick.push({ step, accent: randRange(rng, 0.6, 0.9) });
  }

  for (const beat of [4, 12]) {
    const displaced = chance(rng, 0.12) ? beat + 1 : beat;
    // A few milliseconds behind the grid is most of what makes a beat human.
    out.snare.push({
      step: displaced,
      accent: randRange(rng, 0.7, 0.95),
      drag: randRange(rng, 0.004, 0.016),
    });
  }

  /**
   * The hats answer the phrase wave, in two ways at once.
   *
   * Thinning a sixteenth pattern to an eighth one is a bigger change than
   * dropping the odd hat, so the stride responds as well as the drop chance.
   * Between them a thin phrase loses roughly 40% of its hats and a full one
   * loses almost none, which is movement without a single new event type.
   */
  const sixteenthChance = Math.max(0.05, Math.min(0.85, 0.35 * fill));
  const dropChance = Math.max(0.02, Math.min(0.55, 0.06 + (1 - fill) * 0.5));

  const stride = chance(rng, sixteenthChance) ? 1 : 2;
  for (let step = 0; step < STEPS; step += stride) {
    if (chance(rng, dropChance)) continue;
    const accent = step % 4 === 0;
    if (chance(rng, step === 14 ? 0.22 : 0.03)) out.openHatSteps.push(step);
    out.hat.push({ step, accent: accent ? randRange(rng, 0.42, 0.58) : randRange(rng, 0.2, 0.36) });
  }

  if (chance(rng, 0.25)) {
    out.rim.push({ step: pick(rng, [6, 10, 11, 15]), accent: randRange(rng, 0.25, 0.45) });
  }
  return out;
}

/* ----------------------------------------------------------------- straight */

/**
 * Four on the floor. Kick every beat, backbeat on 2 and 4, offbeat open hats.
 *
 * The kick is the metronome, so nothing is drawn for it — a house kick that
 * sometimes skips a beat is a broken house kick. All the variation is in the
 * hats, which is where house puts it.
 */
function straight(rng: Rng): FeelPattern {
  const out = empty();
  for (const step of [0, 4, 8, 12]) {
    out.kick.push({ step, accent: step === 0 ? 1 : randRange(rng, 0.82, 0.94) });
  }
  for (const step of [4, 12]) out.snare.push({ step, accent: randRange(rng, 0.66, 0.86) });

  for (let step = 0; step < STEPS; step += 2) {
    if (chance(rng, 0.05)) continue;
    const offbeat = step % 4 === 2;
    // The open hat on the "and" is the genre's signature.
    if (offbeat && chance(rng, 0.55)) out.openHatSteps.push(step);
    out.hat.push({ step, accent: offbeat ? randRange(rng, 0.4, 0.56) : randRange(rng, 0.22, 0.34) });
  }
  return out;
}

/* ----------------------------------------------------------------- halftime */

/**
 * One snare, on beat 3, and everything around it given twice the room.
 *
 * Halftime is not half tempo — the hats keep the original rate, which is what
 * makes the snare feel like it arrives late even though it is exactly on 3.
 * Sparse kicks, because the space is the point.
 */
function halftime(rng: Rng, fill: number): FeelPattern {
  const out = empty();
  out.ghosts = true;

  out.kick.push({ step: 0, accent: randRange(rng, 0.9, 1) });
  const extras = pickWeighted(rng, [0, 1, 2], [2, 4, 2]);
  for (let i = 0; i < extras; i++) {
    const step = pick(rng, [3, 6, 10, 11, 14]);
    if (out.kick.some((k) => Math.abs(k.step - step) <= 1)) continue;
    out.kick.push({ step, accent: randRange(rng, 0.55, 0.8) });
  }

  // The one snare. Displaced a sixteenth now and then, never doubled.
  out.snare.push({ step: chance(rng, 0.15) ? 9 : 8, accent: randRange(rng, 0.8, 1) });

  const halftimeDrop = Math.max(0.03, Math.min(0.4, 0.1 + (1 - fill) * 0.4));
  for (let step = 0; step < STEPS; step += chance(rng, 0.5) ? 1 : 2) {
    if (chance(rng, halftimeDrop)) continue;
    if (chance(rng, step === 14 ? 0.18 : 0.02)) out.openHatSteps.push(step);
    out.hat.push({ step, accent: step % 4 === 0 ? randRange(rng, 0.38, 0.52) : randRange(rng, 0.16, 0.3) });
  }
  return out;
}

/* ------------------------------------------------------------------ shuffle */

/**
 * Triplet feel: hats on the first and third of each triplet.
 *
 * A sixteen-step grid cannot express triplets exactly, so the third of each
 * triplet lands on the step nearest two thirds of the beat — 0 and 3 of every
 * four. That is the standard approximation and it reads correctly once swing
 * is applied on top.
 */
function shuffle(rng: Rng): FeelPattern {
  const out = empty();
  out.ghosts = true;

  out.kick.push({ step: 0, accent: randRange(rng, 0.85, 1) });
  if (chance(rng, 0.7)) out.kick.push({ step: 8, accent: randRange(rng, 0.7, 0.9) });
  if (chance(rng, 0.4)) out.kick.push({ step: pick(rng, [6, 11, 14]), accent: randRange(rng, 0.55, 0.8) });

  for (const beat of [4, 12]) out.snare.push({ step: beat, accent: randRange(rng, 0.72, 0.95) });

  for (let beat = 0; beat < 4; beat++) {
    for (const offset of [0, 3]) {
      const step = beat * 4 + offset;
      if (chance(rng, 0.07)) continue;
      out.hat.push({ step, accent: offset === 0 ? randRange(rng, 0.42, 0.58) : randRange(rng, 0.2, 0.32) });
    }
  }
  return out;
}

/* -------------------------------------------------------------------- bossa */

/**
 * The clave, which is a two-bar figure.
 *
 * `bar % 2` selects the half, so the pattern genuinely takes two bars to
 * complete rather than repeating every one — that alternation is most of what
 * makes it recognisable. The snare is a rim click throughout: a bossa played
 * with a backbeat snare is not a bossa.
 */
function bossa(rng: Rng, bar: number): FeelPattern {
  const out = empty();

  // Surdo-ish: the one and the "and" of three.
  out.kick.push({ step: 0, accent: randRange(rng, 0.8, 0.95) });
  out.kick.push({ step: 10, accent: randRange(rng, 0.6, 0.8) });

  const clave = bar % 2 === 0 ? [0, 3, 6] : [10, 12];
  for (const step of clave) {
    out.rim.push({ step, accent: randRange(rng, 0.45, 0.7) });
  }

  // Continuous eighths, softly — the shaker part, played on the closed hat.
  for (let step = 0; step < STEPS; step += 2) {
    out.hat.push({ step, accent: step % 4 === 0 ? randRange(rng, 0.3, 0.42) : randRange(rng, 0.18, 0.28) });
  }
  return out;
}

/* ---------------------------------------------------------------- breakbeat */

/**
 * The Amen skeleton: kick on 1 and the "and" of 3, snare on 2 and 4 with the
 * second one pushed, and busy sixteenth hats.
 *
 * At the tempo Atmospheric DnB runs this reads as halftime to the ear even
 * though every element is on the fast grid, which is the trick the genre is
 * built on.
 */
function breakbeat(rng: Rng, fill: number): FeelPattern {
  const out = empty();
  out.ghosts = true;

  out.kick.push({ step: 0, accent: randRange(rng, 0.9, 1) });
  out.kick.push({ step: 10, accent: randRange(rng, 0.7, 0.9) });
  if (chance(rng, 0.45)) out.kick.push({ step: 6, accent: randRange(rng, 0.55, 0.75) });

  out.snare.push({ step: 4, accent: randRange(rng, 0.85, 1) });
  out.snare.push({ step: chance(rng, 0.4) ? 13 : 12, accent: randRange(rng, 0.8, 0.95) });
  if (chance(rng, 0.35)) out.snare.push({ step: 15, accent: randRange(rng, 0.4, 0.6) });

  /**
   * The rolling top end, and why it is not a flat drop chance any more.
   *
   * It was 0.18 flat, which leaves thirteen hats a bar — the same count a
   * halftime bar gets, and half the reason the two styles measured as one. A
   * break's hats are continuous, and the ones that are missing are missing
   * because the phrase is thin rather than because a coin came up tails: at 172
   * bpm a sixteenth is 87 ms, and the ear reads a gap there as a chop, not as
   * space. So the drop is small and answers the density wave, and the openings
   * are frequent enough to break the run up.
   */
  const drop = Math.max(0.02, Math.min(0.32, 0.05 + (1 - fill) * 0.34));
  for (let step = 0; step < STEPS; step++) {
    if (chance(rng, drop)) continue;
    if (chance(rng, step === 14 ? 0.24 : 0.05)) out.openHatSteps.push(step);
    out.hat.push({ step, accent: step % 4 === 0 ? randRange(rng, 0.4, 0.55) : randRange(rng, 0.15, 0.28) });
  }
  return out;
}

/** The grammar for one bar. Pure in (feel, rng, bar). */
/**
 * The grammar for one bar. Pure in (feel, rng, bar, density).
 *
 * `density` is the phrase wave, 0.4 to 1.4. It reaches the hats and, through
 * `ghostScale`, the ghost budget in `composeDrums`.
 */
export function feelPattern(feel: FeelId, rng: Rng, bar: number, density = 1): FeelPattern {
  const fill = fillFactor(feel, density);
  switch (feel) {
    case "straight": return straight(rng);
    case "halftime": return halftime(rng, fill);
    case "shuffle": return shuffle(rng);
    case "bossa": return bossa(rng, bar);
    case "breakbeat": return breakbeat(rng, fill);
    case "swung16":
    default:
      return swung16(rng, fill);
  }
}

/** How much of the drawn ghost budget this grammar keeps at this density. */
export function ghostScale(feel: FeelId, density: number): number {
  return fillFactor(feel, density);
}

/**
 * Level swing: how many dB up or down a part sits at this point in the wave.
 *
 * Drum density is the musically right lever and it controls about 6% of the
 * mix, so it cannot move a full-mix measurement however hard it is pushed —
 * bass carries 62.7% of the energy and keys 18.4%. This is the same wave
 * applied as an arrangement gesture instead: the same notes, played softer in
 * the thin phrases and firmer in the full ones. Nothing compositional changes,
 * so the bassline is still the bassline.
 *
 * The wave runs 0.4 to 1.4 and sits around 0.9, so that is the centre. The
 * divisor is 0.4 rather than the full half-range: the wave's own standard
 * deviation is only 0.31, so normalising by the extremes would leave the swing
 * using about two thirds of its range and the gesture would read as timid.
 * Clamped, so the ±maxDb is still a hard bound.
 *
 * Scaled by the same per-grammar response as everything else, which keeps
 * halftime — already at 1.90 dB of per-bar variation from its own sparsity —
 * from being given the movement twice.
 */
export function densityLevelDb(feel: FeelId, density: number, maxDb: number): number {
  const response = DENSITY_RESPONSE[feel] ?? 0.5;
  const centred = Math.max(-1, Math.min(1, (density - 0.9) / 0.4));
  return centred * maxDb * response;
}
