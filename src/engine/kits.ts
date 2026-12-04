/**
 * Drum kits as parameters rather than as three fixed voices.
 *
 * The kit is most of what makes two moods sound like the same track. A mood
 * changes which notes play; if the kick, snare and hat underneath stay the same
 * three buffers, the rhythm never moves, and the rhythm is what a listener
 * hears first. These parameters make a boom-bap kick and an 808 the different
 * instruments they are, rather than the same instrument at two volumes.
 *
 * Where a kit's character is described in words ("high click", "almost no
 * click"), the word is kept in a comment beside the number chosen for it, so
 * the intent and the value stay distinguishable.
 */

export interface KickParams {
  /** Where the pitch envelope settles. The note you actually hear. */
  baseFreq: number;
  /** How far above `baseFreq` the hit starts. */
  pitchDropOctaves: number;
  /** Time constant of the fall, in seconds. Short reads as a click. */
  pitchDropTime: number;
  /**
   * How long until the hit is effectively gone: seconds to -40 dB.
   *
   * Read as a time constant instead, a "decay of 1.2 s" means -8.7 dB at 1.2 s
   * and 5.5 s to reach -40 dB. The 808 then never clears the gap to the next
   * kick, and its low band cannot be measured between hits at all. Read as a
   * time to -40 dB, 1.2 s clears a 2.2 s gap with a second to spare, which is
   * what a long sine tail needs.
   */
  bodyDecay: number;
  /** Level of the filtered noise transient on the front, 0 to 1. */
  clickAmount: number;
  /** `tanh` drive on the body, 0 to 1. Fattens and shortens the apparent decay. */
  saturation: number;
}

export interface SnareParams {
  /** Centre of the noise band, Hz. */
  noiseCentre: number;
  /** Bandwidth as a Q. Higher is narrower and more nasal. */
  noiseQ: number;
  /** Two detuned sines under the noise, Hz. */
  bodyFreqs: [number, number];
  /** 0 is all body, 1 is all noise. */
  noiseBodyMix: number;
  /** Amplitude time constant, in seconds. */
  decay: number;
  /**
   * Brushes rather than sticks.
   *
   * A brush has no transient at all, so no amount of making a snare quieter or
   * darker reaches it. The stick hit a snare is mostly made of never happens;
   * what happens instead is a swirl, noise swelling over 30 to 80 ms under a
   * slow amplitude modulation. `snare()` implements it that way rather than as
   * a filter setting. The Café Jazz pack depends on it.
   */
  brush: boolean;
  /** Brush attack, in seconds. Ignored unless `brush`. */
  brushAttack: number;
  /** Swirl rate, Hz, and its depth, 0 to 1. Ignored unless `brush`. */
  brushSwirlHz: number;
  brushSwirlDepth: number;
}

/**
 * Two ways to make a hat. They are separate constructions rather than variants
 * of one.
 *
 * `noise` is bandpassed white noise. `metallic` is square waves at inharmonic
 * ratios, summed and highpassed, which is how an 808 hat is built; it sounds
 * nothing like filtered noise however that noise is filtered.
 */
export type HatPath = "noise" | "metallic";

export interface HatParams {
  path: HatPath;
  /** Closed-hat amplitude time constant, seconds. */
  decay: number;
  /** Open-hat amplitude time constant, seconds. */
  openDecay: number;
  /** Highpass corner, Hz. Where the hat sits against the rest of the kit. */
  tone: number;
  /** Fundamental of the square bank, Hz. Only used by the metallic path. */
  metalBase: number;
  /**
   * How many of `METAL_RATIOS` to use, and how resonant the band around them is.
   *
   * Six squares behind a 6 dB/octave highpass measure 0.727 spectral flatness
   * against filtered noise's 0.733, which is indistinguishable, so the metallic
   * path buys nothing at that setting. Six squares carry thirty-odd partials
   * once the odd harmonics are counted, and thirty inharmonic partials are
   * noise. Four partials through a resonant bandpass leave gaps the ear can
   * hear between.
   */
  metalPartials: number;
  metalQ: number;
}

export interface DrumKitParams {
  id: DrumKitId;
  label: string;
  kick: KickParams;
  snare: SnareParams;
  hat: HatParams;
  /**
   * Where the kit stops making bass, in Hz.
   *
   * Below about 30 Hz nothing reproduces on a laptop, a phone or most
   * headphones, but the energy is entirely real to a loudness meter, so it
   * survives the -14 LUFS normalisation by pulling everything anyone *can* hear
   * down to make room for it. Rolled off at 24 dB/octave.
   */
  subFloorHz: number;
  /**
   * Percussion the composer only triggers when a kit asks for it.
   *
   * These are flags rather than always-on voices. The shaker and the log drum
   * exist in every kit's buffer set, and they have to, or the RNG stream would
   * differ between kits. Nothing schedules them unless the kit says so.
   */
  extras: {
    readonly shaker: boolean;
    readonly logDrum: boolean;
  };
  /**
   * A recording of a real kit to play instead, where there is one.
   *
   * The numbers above describe a computed kit, and they stay: they are what
   * plays if the recording has not been loaded, and they set how loud each
   * drum is, because a recorded hit is brought to the level of the computed
   * one it replaces. Drum machines have no recording. An 808 is a circuit, and
   * the computed one is the real thing.
   *
   * `rate` plays the kit faster and therefore higher and tighter, the way a
   * break is when a record is sped up.
   */
  recording?: { readonly id: string; readonly rate?: number };
}

/**
 * The degrees a log drum is tuned to, as semitones above its root.
 *
 * A minor pentatonic, which is what almost every tongue drum is cut to, and the
 * reason the instrument sounds like a melody rather than a tom. The graph
 * resamples the one rendered buffer by these ratios.
 */
export const LOG_DRUM_DEGREES = [0, 3, 5, 7, 10];

export type DrumKitId = "boomBap" | "sub808" | "house" | "brushed" | "afroLofi" | "breaks";

/** Every kit that exists. */
export const DRUM_KIT_IDS: DrumKitId[] = [
  "boomBap", "sub808", "house", "brushed", "afroLofi", "breaks",
];

/**
 * The kits a person may actually be given.
 *
 * Currently identical to `DRUM_KIT_IDS`. It stays a separate list so that a kit
 * added only as a test fixture can exist without being offered.
 */
export const SHIPPING_KIT_IDS: DrumKitId[] = [
  "boomBap", "sub808", "house", "brushed", "afroLofi", "breaks",
];

/**
 * The six inharmonic ratios of a metallic hat.
 *
 * Inharmonic is the point: no two of these are a simple multiple of another, so
 * the ear cannot resolve a pitch and hears an object being struck instead of a
 * note being played.
 */
export const METAL_RATIOS = [1, 1.34, 1.61, 1.92, 2.28, 2.66];

const KITS: Record<DrumKitId, DrumKitParams> = {
  boomBap: {
    id: "boomBap",
    label: "Boom bap",
    // "High click, hard saturation."
    kick: {
      baseFreq: 60, pitchDropOctaves: 3, pitchDropTime: 0.025,
      bodyDecay: 0.35, clickAmount: 0.55, saturation: 0.7,
    },
    snare: {
      noiseCentre: 1900, noiseQ: 0.9, bodyFreqs: [182, 331],
      noiseBodyMix: 0.68, decay: 0.22,
      brush: false, brushAttack: 0.045, brushSwirlHz: 7, brushSwirlDepth: 0.35,
    },
    hat: { path: "noise", decay: 0.055, openDecay: 0.34, tone: 6200, metalBase: 800, metalPartials: 4, metalQ: 3.5 },
    subFloorHz: 30,
    extras: { shaker: false, logDrum: false },
    recording: { id: "kit-sticks" },
  },

  sub808: {
    id: "sub808",
    label: "808 sub",
    // "Almost no click, long sine tail." The tail is the instrument.
    kick: {
      baseFreq: 45, pitchDropOctaves: 2, pitchDropTime: 0.06,
      bodyDecay: 1.2, clickAmount: 0.06, saturation: 0.18,
    },
    snare: {
      noiseCentre: 1500, noiseQ: 0.7, bodyFreqs: [175, 305],
      noiseBodyMix: 0.55, decay: 0.19,
      brush: false, brushAttack: 0.045, brushSwirlHz: 7, brushSwirlDepth: 0.35,
    },
    hat: { path: "metallic", decay: 0.05, openDecay: 0.38, tone: 7400, metalBase: 800, metalPartials: 4, metalQ: 3.5 },
    // The one kit with real energy down here, so the one that needs the floor.
    subFloorHz: 32,
    extras: { shaker: false, logDrum: false },
  },

  house: {
    id: "house",
    label: "House",
    // "Tight, minimal tail." The four-octave drop is most of what makes it read
    // as a machine rather than as a drum.
    kick: {
      baseFreq: 55, pitchDropOctaves: 4, pitchDropTime: 0.015,
      bodyDecay: 0.28, clickAmount: 0.4, saturation: 0.45,
    },
    snare: {
      noiseCentre: 2400, noiseQ: 1.1, bodyFreqs: [190, 345],
      noiseBodyMix: 0.8, decay: 0.16,
      brush: false, brushAttack: 0.045, brushSwirlHz: 7, brushSwirlDepth: 0.35,
    },
    hat: { path: "metallic", decay: 0.042, openDecay: 0.3, tone: 8200, metalBase: 940, metalPartials: 3, metalQ: 4.5 },
    subFloorHz: 30,
    extras: { shaker: false, logDrum: false },
  },

  brushed: {
    id: "brushed",
    label: "Brushed",
    // "Very soft, nearly absent." The kick is barely an event; the snare is the
    // whole character, and it is a brush.
    kick: {
      baseFreq: 70, pitchDropOctaves: 2, pitchDropTime: 0.04,
      bodyDecay: 0.2, clickAmount: 0.04, saturation: 0.08,
    },
    snare: {
      noiseCentre: 2600, noiseQ: 0.45, bodyFreqs: [168, 289],
      noiseBodyMix: 0.94, decay: 0.42,
      brush: true, brushAttack: 0.055, brushSwirlHz: 6.5, brushSwirlDepth: 0.42,
    },
    hat: { path: "noise", decay: 0.048, openDecay: 0.28, tone: 5600, metalBase: 800, metalPartials: 4, metalQ: 3.5 },
    subFloorHz: 34,
    // A brush kit without a shaker is a kit missing its right hand.
    extras: { shaker: true, logDrum: false },
    recording: { id: "kit-brushes" },
  },

  /**
   * Afro-lofi: log drum, shaker, and a kick that stays out of their way.
   *
   * The Afro-lofi style pack is its caller. The kick and snare are tuned away
   * from boom bap's because the log drum carries the melody here, and two parts
   * cannot both be the hook.
   */
  afroLofi: {
    id: "afroLofi",
    label: "Afro-lofi",
    /**
     * Higher and tighter than boom bap.
     *
     * A kick within a few Hz of boom bap's 60 Hz, with the same decay and the
     * same saturation family, is boom bap. Measured across all fourteen style
     * packs, Afro-lofi and Chillhop otherwise come out the closest pair in the
     * set. Lowering this kick to give the log drum room does not help either,
     * because the log drum lives at 220 to 390 Hz and never competes down here.
     *
     * 76 Hz with a 0.17 s body is a different instrument: the pitch is audible
     * as a pitch rather than as weight, and it is gone before the next
     * sixteenth. The 46 Hz floor keeps it out of the bass's way.
     */
    kick: {
      baseFreq: 76, pitchDropOctaves: 2, pitchDropTime: 0.016,
      bodyDecay: 0.17, clickAmount: 0.34, saturation: 0.3,
    },
    snare: {
      noiseCentre: 2000, noiseQ: 1.0, bodyFreqs: [186, 338],
      noiseBodyMix: 0.7, decay: 0.18,
      brush: false, brushAttack: 0.045, brushSwirlHz: 7, brushSwirlDepth: 0.35,
    },
    /**
     * Brightening this hat makes the mix darker, so it stays where it is.
     *
     * Raising `tone` from 6600 to 8400 and shortening the decay gives a crisp
     * tick next to the shaker, and it moves the high band from 80.4 to 79.6 and
     * the centroid from 2579 to 2411, pushing Afro-lofi back towards Chillhop.
     * The hat is energy-trimmed to boom bap's reference before the tape filter
     * sees it, so content pushed above the filter's corner spends that energy in
     * a band the chain then throws away. Kit brightness and mix brightness are
     * separate controls; `warmth` on the pack is the one that moves the mix, and
     * that is where this style's top end comes from.
     */
    hat: { path: "noise", decay: 0.05, openDecay: 0.3, tone: 6600, metalBase: 800, metalPartials: 4, metalQ: 3.5 },
    subFloorHz: 46,
    extras: { shaker: true, logDrum: true },
    recording: { id: "kit-sticks" },
  },

  /**
   * Breaks: a chopped break rather than a slow kit played fast.
   *
   * Put Atmospheric DnB on the 808, which is Halftime's kit, and the two measure
   * as the same record: both dark, both empty, both with the sub carrying the
   * mix. On paper they are 172 bpm breakbeat against 140 bpm halftime, but both
   * perceive around 70 to 85, and once the sub dominates, whatever tempo
   * difference is left stops being audible.
   *
   * So this kit is built the other way round from the 808. The kick is short
   * (0.14 s to -40 dB against the 808's 1.2), high-tuned, clicky and driven,
   * because in a break the kick is a hit and the bass is what sustains. The
   * 58 Hz floor is deliberate: with nothing below it, the sub band belongs to
   * the bass alone, so the bassline sits above the kick instead of under it.
   * The hat is fast and bright so it survives being played on every sixteenth,
   * 87 ms apart, without turning into a wash.
   */
  breaks: {
    id: "breaks",
    label: "Breaks",
    kick: {
      baseFreq: 68, pitchDropOctaves: 2.4, pitchDropTime: 0.014,
      bodyDecay: 0.14, clickAmount: 0.62, saturation: 0.55,
    },
    snare: {
      noiseCentre: 2300, noiseQ: 1.15, bodyFreqs: [196, 352],
      noiseBodyMix: 0.86, decay: 0.12,
      brush: false, brushAttack: 0.045, brushSwirlHz: 7, brushSwirlDepth: 0.35,
    },
    hat: { path: "noise", decay: 0.032, openDecay: 0.2, tone: 7800, metalBase: 800, metalPartials: 4, metalQ: 3.5 },
    // The one kit that makes no bass at all. Everything under here belongs to
    // the bass part.
    subFloorHz: 58,
    extras: { shaker: false, logDrum: false },
    recording: { id: "kit-sticks", rate: 1.12 },
  },
};

export function getDrumKit(id: DrumKitId): DrumKitParams {
  return KITS[id];
}

export function isDrumKitId(value: unknown): value is DrumKitId {
  return typeof value === "string" && (DRUM_KIT_IDS as string[]).includes(value);
}

/**
 * The kit a spec with no kit named gets.
 *
 * Boom bap is the closest of these to the single fixed kit the engine used
 * before kits became parameters, so it is the fallback.
 */
export const DEFAULT_KIT_ID: DrumKitId = "boomBap";
