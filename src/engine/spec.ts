/**
 * The TrackSpec: everything needed to reproduce a track, note for note.
 *
 * A spec plus the engine version is a complete description of a piece of music.
 * It round-trips through a URL (for sharing) and through a JSON sidecar written
 * next to every render (for re-rendering later at a different length).
 */

import { isFeelId, type FeelId } from "./feels";
import { DEFAULT_FX_ID, isFxProfileId, type FxProfileId } from "./fx";
import { DEFAULT_KIT_ID, isDrumKitId, type DrumKitId } from "./kits";
import {
  isRegisterId, isVoicingStrategy, type RegisterId, type VoicingStrategy,
} from "./voicings";
import { KEYS, type Key } from "./theory";
import { MOOD_IDS, getMood, isMoodId, type MoodId } from "./moods";
import { parseSeed, seedToHex } from "./rng";

/**
 * Bump on any change that alters the audio for a given spec. Sidecars record it
 * so an old track can be identified as un-reproducible by a newer engine.
 */
export const ENGINE_VERSION = "1.4.0";

export const SAMPLE_RATE = 44100;

export type ArcIntensity = "flat" | "gentle" | "wandering" | "restless";
export const ARC_INTENSITIES: ArcIntensity[] = ["flat", "gentle", "wandering", "restless"];

/** Every fader in the studio. All 0-100. */
export interface MixSpec {
  keys: number;
  bass: number;
  melody: number;
  drums: number;
  tapeDust: number;
  crackle: number;
  rain: number;
  warmth: number;
  space: number;
  wobble: number;
  duck: number;
}

export type MixKey = keyof MixSpec;

export const MIX_KEYS: MixKey[] = [
  "keys", "bass", "melody", "drums", "tapeDust", "crackle", "rain", "warmth", "space", "wobble", "duck",
];

export const DEFAULT_MIX: MixSpec = {
  keys: 72,
  bass: 68,
  melody: 52,
  drums: 64,
  tapeDust: 38,
  crackle: 30,
  rain: 0,
  warmth: 55,
  space: 45,
  wobble: 35,
  duck: 30,
};

export interface TrackSpec {
  /** Engine version this spec was authored against. */
  version: string;
  seed: number;
  moodId: MoodId;
  key: Key;
  bpm: number;
  /** 0 = rigid grid, 100 = off-beats land half a step late. */
  swing: number;
  /** Track length in minutes. */
  minutes: number;
  arc: ArcIntensity;
  /**
   * Which drum kit synthesises the hits. The pattern is the mood's; this is
   * what plays it. Style packs set it, and the studio exposes it as well so two
   * kits can be compared on one seed.
   */
  kitId: DrumKitId;
  /**
   * How a chord is laid out, and where it sits.
   *
   * A single voicing algorithm gives every mood the same harmonic fingerprint
   * however many instruments play it, because the shape of a chord is heard
   * before its timbre. Register is half of the same decision, so it travels
   * with the strategy rather than sitting in a constant.
   */
  voicing: VoicingStrategy;
  register: RegisterId;
  /**
   * The space it plays in: reverb size and pre-delay, saturation, filter
   * character, tape wobble. The mix faders stay the user's controls; this
   * decides what they are moving through.
   */
  fxId: FxProfileId;
  /**
   * The rhythm grammar: where the kick, snare, hat and rim land.
   *
   * Six different generators rather than one pattern with knobs. `swung16` is
   * the engine's original grammar, kept unchanged. Without this field, half of
   * the fourteen style packs would be the same music with different chords.
   */
  feel: FeelId;
  mix: MixSpec;
  /**
   * Render a file whose end joins its start, for background video that repeats.
   *
   * On the spec rather than on a render option, so it round-trips through the
   * share URL, lands in the sidecar and reaches the queue without a second
   * channel; the queue already carries a spec per job. `planLoop` chooses where
   * the wrap goes and `renderTrack` folds the material after it back over the
   * head, so this changes what gets rendered rather than post-processing the
   * finished file.
   *
   * It changes the arrangement as well as the file. A loop-safe track holds one
   * tempo (see `buildArrangement`), because two ends at different tempos cannot
   * be crossfaded into each other however long the fade is. The same seed with
   * this on and off is therefore two different tracks, which is why it is a spec
   * field and not a delivery setting.
   */
  loopSafe: boolean;
  /**
   * Which style pack this came from, if it came from one.
   *
   * The engine does not read it. Every field a pack sets is already on the spec
   * by the time a render starts, so nothing sounds different for this being
   * here. It exists because the pack's *name* is a product surface: the
   * description block a creator pastes under a video should say "Chillhop", and
   * without this field the only way to recover that is to guess the pack back
   * from a kit, a feel and a voicing. Optional, because a spec built by hand in
   * the studio belongs to no pack and should not claim one.
   */
  packId?: string;
  /** Optional human title. Not part of the audio. */
  title?: string;
}

export const LENGTH_PRESETS = [20, 30, 45, 60, 90] as const;

/**
 * 50 to 180.
 *
 * A range of 56 to 92 suits one genre and not the fourteen style packs this
 * ships. Five of them sit entirely outside it: Lo-fi House at 110 to 122, Bossa
 * at 120 to 140, Halftime at 130 to 150, Afro-lofi at 108 to 115 and
 * Atmospheric DnB at 165 to 175. Four more get clipped by it, and
 * `normalizeSpec` clamps silently, so a pack asking for 140 would render at 92
 * with no warning anywhere.
 *
 * The lofi character does not live in the tempo. It lives in the tape
 * character, the rolled-off highs, the timing imperfection and the surface
 * noise, all of which are unchanged at 165 bpm.
 */
export const BPM_RANGE = [50, 180] as const;
export const MINUTES_RANGE = [1, 180] as const;

export const DEFAULT_SPEC: TrackSpec = {
  version: ENGINE_VERSION,
  seed: 0x3f2a91c,
  moodId: "late-library",
  key: "A",
  bpm: 68,
  swing: 58,
  minutes: 30,
  arc: "gentle",
  kitId: DEFAULT_KIT_ID,
  voicing: "spread",
  register: "mid",
  fxId: DEFAULT_FX_ID,
  feel: "swung16",
  mix: { ...DEFAULT_MIX },
  loopSafe: false,
};

/* ------------------------------------------------------------------ helpers */

export function clamp(value: number, lo: number, hi: number): number {
  return value < lo ? lo : value > hi ? hi : value;
}

function clampInt(value: unknown, lo: number, hi: number, fallback: number): number {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.round(clamp(n, lo, hi));
}

/** Force any loosely-typed object into a valid spec. Never throws. */
export function normalizeSpec(input: Partial<TrackSpec> | undefined): TrackSpec {
  const src = input ?? {};
  const mixSrc = (src.mix ?? {}) as Partial<MixSpec>;
  const mix = {} as MixSpec;
  for (const k of MIX_KEYS) mix[k] = clampInt(mixSrc[k], 0, 100, DEFAULT_MIX[k]);

  const key = typeof src.key === "string" && (KEYS as readonly string[]).includes(src.key)
    ? (src.key as Key)
    : DEFAULT_SPEC.key;

  const spec: TrackSpec = {
    version: typeof src.version === "string" ? src.version : ENGINE_VERSION,
    seed: Number.isFinite(src.seed) ? (Number(src.seed) >>> 0) : DEFAULT_SPEC.seed,
    moodId: typeof src.moodId === "string" && isMoodId(src.moodId) ? src.moodId : DEFAULT_SPEC.moodId,
    key,
    bpm: clampInt(src.bpm, BPM_RANGE[0], BPM_RANGE[1], DEFAULT_SPEC.bpm),
    swing: clampInt(src.swing, 0, 100, DEFAULT_SPEC.swing),
    minutes: clampInt(src.minutes, MINUTES_RANGE[0], MINUTES_RANGE[1], DEFAULT_SPEC.minutes),
    kitId: isDrumKitId(src.kitId) ? src.kitId : DEFAULT_SPEC.kitId,
    voicing: isVoicingStrategy(src.voicing) ? src.voicing : DEFAULT_SPEC.voicing,
    register: isRegisterId(src.register) ? src.register : DEFAULT_SPEC.register,
    fxId: isFxProfileId(src.fxId) ? src.fxId : DEFAULT_SPEC.fxId,
    feel: isFeelId(src.feel) ? src.feel : DEFAULT_SPEC.feel,
    arc: typeof src.arc === "string" && (ARC_INTENSITIES as string[]).includes(src.arc)
      ? (src.arc as ArcIntensity)
      : DEFAULT_SPEC.arc,
    mix,
    loopSafe: src.loopSafe === true,
  };
  if (typeof src.packId === "string" && src.packId.trim() !== "") spec.packId = src.packId.trim();
  if (typeof src.title === "string" && src.title.trim() !== "") spec.title = src.title.trim();
  return spec;
}

/** A fresh random-ish spec. Only used when the user asks for one. */
export function randomSpec(seed: number, partial: Partial<TrackSpec> = {}): TrackSpec {
  const moodId = MOOD_IDS[seed % MOOD_IDS.length];
  const mood = getMood(moodId);
  const bpm = Math.round(mood.bpm[0] + ((seed >>> 8) % (mood.bpm[1] - mood.bpm[0] + 1)));
  return normalizeSpec({
    ...DEFAULT_SPEC,
    seed,
    moodId,
    key: KEYS[(seed >>> 16) % KEYS.length],
    bpm,
    ...partial,
  });
}

/* ------------------------------------------------------------ URL encoding */

const MIX_PARAM: Record<MixKey, string> = {
  keys: "kv", bass: "bs", melody: "ml", drums: "dr", tapeDust: "td",
  crackle: "ck", rain: "rn", warmth: "wm", space: "sp", wobble: "wb", duck: "dk",
};

/**
 * Encode to search params. Mix values equal to the default are left out, so a
 * shared link for an untouched track stays short and readable:
 *   ?seed=3f2a91c&mood=overcast&key=A&bpm=68&swing=58
 */
export function specToParams(spec: TrackSpec): URLSearchParams {
  const p = new URLSearchParams();
  p.set("seed", seedToHex(spec.seed));
  p.set("mood", spec.moodId);
  p.set("key", spec.key);
  p.set("bpm", String(spec.bpm));
  p.set("swing", String(spec.swing));
  if (spec.minutes !== DEFAULT_SPEC.minutes) p.set("min", String(spec.minutes));
  if (spec.arc !== DEFAULT_SPEC.arc) p.set("arc", spec.arc);
  if (spec.kitId !== DEFAULT_SPEC.kitId) p.set("kit", spec.kitId);
  if (spec.voicing !== DEFAULT_SPEC.voicing) p.set("vc", spec.voicing);
  if (spec.register !== DEFAULT_SPEC.register) p.set("rg", spec.register);
  if (spec.fxId !== DEFAULT_SPEC.fxId) p.set("fx", spec.fxId);
  if (spec.feel !== DEFAULT_SPEC.feel) p.set("fl", spec.feel);
  if (spec.loopSafe) p.set("loop", "1");
  if (spec.packId) p.set("pack", spec.packId);
  for (const k of MIX_KEYS) {
    if (spec.mix[k] !== DEFAULT_MIX[k]) p.set(MIX_PARAM[k], String(spec.mix[k]));
  }
  if (spec.title) p.set("title", spec.title);
  return p;
}

export function specToQuery(spec: TrackSpec): string {
  return specToParams(spec).toString();
}

/** Inverse of specToParams. Unknown or malformed values fall back to defaults. */
export function specFromParams(params: URLSearchParams): TrackSpec {
  const num = (k: string): number | undefined => {
    const v = params.get(k);
    if (v === null) return undefined;
    const n = Number(v);
    return Number.isFinite(n) ? n : undefined;
  };
  const mix: Partial<MixSpec> = {};
  for (const k of MIX_KEYS) {
    const v = num(MIX_PARAM[k]);
    if (v !== undefined) mix[k] = v;
  }
  const seedParam = params.get("seed");
  return normalizeSpec({
    seed: seedParam === null ? undefined : parseSeed(seedParam),
    moodId: (params.get("mood") ?? undefined) as MoodId | undefined,
    key: (params.get("key") ?? undefined) as Key | undefined,
    bpm: num("bpm"),
    swing: num("swing"),
    minutes: num("min"),
    arc: (params.get("arc") ?? undefined) as ArcIntensity | undefined,
    kitId: (params.get("kit") ?? undefined) as DrumKitId | undefined,
    voicing: (params.get("vc") ?? undefined) as VoicingStrategy | undefined,
    register: (params.get("rg") ?? undefined) as RegisterId | undefined,
    fxId: (params.get("fx") ?? undefined) as FxProfileId | undefined,
    feel: (params.get("fl") ?? undefined) as FeelId | undefined,
    loopSafe: params.get("loop") === "1",
    packId: params.get("pack") ?? undefined,
    mix: mix as MixSpec,
    title: params.get("title") ?? undefined,
  });
}

/* ---------------------------------------------------------------- sidecars */

/** Written as `<name>.json` beside every `<name>.wav`. */
export interface Sidecar {
  /** Always "porchlight-track". Lets a reader sanity-check the file. */
  kind: "porchlight-track";
  /** Sidecar schema version, independent of the engine version. */
  schema: 1;
  name: string;
  spec: TrackSpec;
  engine: string;
  renderedAt: string;
  audio: {
    sampleRate: number;
    bitDepth: 16;
    channels: 2;
    durationSeconds: number;
  };
  loudness: {
    /** Integrated loudness of the delivered file, LUFS. */
    integratedLufs: number;
    /** True peak of the delivered file, dBTP. */
    truePeakDb: number;
    /** Gain applied to hit the target, dB. */
    gainAppliedDb: number;
    targetLufs: number;
  };
  /** Deep link that reproduces this track in the studio. */
  shareUrl: string;
}

export function buildSidecar(args: {
  name: string;
  spec: TrackSpec;
  renderedAt: string;
  durationSeconds: number;
  integratedLufs: number;
  truePeakDb: number;
  gainAppliedDb: number;
  targetLufs: number;
  origin?: string;
}): Sidecar {
  const base = args.origin ?? "https://porchlight.audio";
  return {
    kind: "porchlight-track",
    schema: 1,
    name: args.name,
    spec: args.spec,
    engine: ENGINE_VERSION,
    renderedAt: args.renderedAt,
    audio: {
      sampleRate: SAMPLE_RATE,
      bitDepth: 16,
      channels: 2,
      durationSeconds: Math.round(args.durationSeconds * 1000) / 1000,
    },
    loudness: {
      integratedLufs: Math.round(args.integratedLufs * 100) / 100,
      truePeakDb: Math.round(args.truePeakDb * 100) / 100,
      gainAppliedDb: Math.round(args.gainAppliedDb * 100) / 100,
      targetLufs: args.targetLufs,
    },
    shareUrl: `${base}/studio?${specToQuery(args.spec)}`,
  };
}

/** A filesystem-safe track name. */
export function defaultTrackName(spec: TrackSpec): string {
  const mood = getMood(spec.moodId).label.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  return `porchlight-${mood}-${spec.key.replace("#", "s")}-${seedToHex(spec.seed)}-${spec.minutes}m`;
}

export function sanitizeFileName(name: string): string {
  return name.replace(/[^a-zA-Z0-9._-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 120) || "porchlight-track";
}
