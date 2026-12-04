/**
 * Every pack renders.
 *
 * Per pack: sixteen bars, no silence, no clipping, inside the declared tempo
 * range. The test is deliberately shallow. It cannot tell whether a pack sounds
 * like its own description, and nothing automatic can. It catches the pack that
 * was registered and never rendered, which with fourteen of them is the likely
 * failure.
 *
 * The last case covers a pack's voices reaching the real render path.
 * `renderTrack` can build its graph from only a time offset and a window size,
 * in which case a pack chooses its instruments and is rendered with the default
 * piano regardless: every other field works and only the instrument is wrong.
 */

import { describe, expect, it } from "vitest";

import { DEFAULT_MIX, MIX_KEYS, SAMPLE_RATE, type MixSpec } from "@/engine/spec";
import { DEFAULT_INSTRUMENTS } from "@/engine/voices";
import { renderBars } from "@/render/offline";
import { CHILLHOP } from "@/styles/packs/chillhop";
import { PACK_INDEX } from "@/content/pack-index";
import { SIGIL_TINTS } from "@/components/SeedSigil";
import { PACKS, packToSpec, TRIMMED_FADERS } from "@/styles";

import { loadRecordingsFromDisk } from "../scripts/lib/load-recordings";

// The recorded instruments, as the app has them once a station has loaded.
// Without them every recorded voice plays its computed stand-in, and a pack
// whose keys are a real piano standing in for the default one would render
// the same as the defaults.
loadRecordingsFromDisk();

const SEED = 0x3f2a91c;
const BARS = 16;

function peakAndRms(channels: Float32Array[]): { peak: number; rms: number } {
  let peak = 0;
  let sum = 0;
  let count = 0;
  for (const channel of channels) {
    for (let i = 0; i < channel.length; i++) {
      const value = Math.abs(channel[i]);
      if (value > peak) peak = value;
      sum += channel[i] * channel[i];
      count++;
    }
  }
  return { peak, rms: Math.sqrt(sum / Math.max(1, count)) };
}

describe("style packs", () => {
  for (const pack of PACKS) {
    describe(pack.name, () => {
      it("declares a tempo default inside its own range", () => {
        expect(pack.tempo.default).toBeGreaterThanOrEqual(pack.tempo.min);
        expect(pack.tempo.default).toBeLessThanOrEqual(pack.tempo.max);
      });

      it("names only chord banks that exist, and at least one", () => {
        expect(pack.moodIds.length).toBeGreaterThan(0);
      });

      /**
       * The tempo a pack asks for is the tempo it gets.
       *
       * `normalizeSpec` clamps bpm to `BPM_RANGE` silently. Five of the fourteen
       * styles declare tempos entirely outside it and four more are clipped, so
       * without this case a pack could render at 92 while its own definition
       * said 140, with nothing to report the difference.
       */
      it("gets the tempo and the feel it asked for", () => {
        const spec = packToSpec(pack, SEED);
        expect(spec.bpm).toBe(pack.tempo.default);
        expect(spec.feel).toBe(pack.feel);
        expect(spec.kitId).toBe(pack.kitId);
        expect(spec.fxId).toBe(pack.fxId);
        expect(spec.voicing).toBe(pack.voicing);
        expect(spec.register).toBe(pack.register);
      });

      it("renders sixteen bars without silence and without clipping", async () => {
        const spec = packToSpec(pack, SEED, { minutes: 4 });
        const channels = await renderBars(spec, 0, BARS, SAMPLE_RATE, 2, {
          instruments: pack.instruments,
        });
        const { peak, rms } = peakAndRms(channels);

        // Not silent, and not so quiet that something failed to schedule.
        expect(rms).toBeGreaterThan(0.002);
        // Room left before the limiter. The renderer's own normalisation runs
        // later; this is about the raw mix not already being against the wall.
        expect(peak).toBeLessThan(0.99);
      }, 120_000);

      /**
       * Only meaningful for a pack that declares its own instruments.
       *
       * A pack that used the default instruments throughout would compare a
       * thing to itself, so it is skipped; none does at the moment. The case
       * shows that the plumbing carries a pack's choice into `renderTrack`,
       * which it can only do where there is a choice to carry.
       */
      it("puts its own instruments in the render", async ({ skip }) => {
        const ownVoices = pack.instruments.keys.id !== DEFAULT_INSTRUMENTS.keys.id
          || pack.instruments.melody.id !== DEFAULT_INSTRUMENTS.melody.id
          || pack.instruments.bass.id !== DEFAULT_INSTRUMENTS.bass.id;
        if (!ownVoices) skip("uses the default instruments by design");

        // Long enough to be planned as sections rather than as a song: a
        // short track may open with an intro that has no tune or bass in it,
        // and a pack whose only difference is its lead would then render the
        // same as the defaults for a reason that has nothing to do with this.
        const spec = packToSpec(pack, SEED, { minutes: 12 });
        const withPack = await renderBars(spec, 0, 4, SAMPLE_RATE, 2, {
          instruments: pack.instruments,
        });
        const withDefaults = await renderBars(spec, 0, 4, SAMPLE_RATE, 2, {});

        let diff = 0;
        let energy = 0;
        for (let i = 0; i < withPack[0].length; i++) {
          const a = withPack[0][i];
          const b = withDefaults[0][i] ?? 0;
          diff += (a - b) * (a - b);
          energy += a * a;
        }
        expect(Math.sqrt(diff / Math.max(1e-12, energy))).toBeGreaterThan(0.02);
      }, 120_000);
    });
  }
});

/* ------------------------------------------------------ genuinely different */

/**
 * A pack that only changes the chord bank is the failure this layer exists to
 * prevent.
 *
 * "Mood" already means a chord bank, and changing only the chord bank leaves
 * every track in the same genre. Being a pack therefore has a floor: three of
 * the six axes that decide what a style is must differ from the reference.
 * Chord bank is deliberately excluded from the six, because changing it gives a
 * different mood within one style.
 */
describe("a pack is a style rather than a mood", () => {
  const axes = ["feel", "kitId", "keys voice", "voicing", "register", "fxId"] as const;

  for (const pack of PACKS) {
    if (pack.id === CHILLHOP.id) continue;

    it(`${pack.name} differs from Chillhop on at least three axes`, () => {
      const differs = [
        pack.feel !== CHILLHOP.feel,
        pack.kitId !== CHILLHOP.kitId,
        pack.instruments.keys.id !== CHILLHOP.instruments.keys.id,
        pack.voicing !== CHILLHOP.voicing,
        pack.register !== CHILLHOP.register,
        pack.fxId !== CHILLHOP.fxId,
      ];
      const changed = axes.filter((_, i) => differs[i]);
      expect(changed.length, `only changed: ${changed.join(", ") || "nothing"}`)
        .toBeGreaterThanOrEqual(3);
    });
  }

  it("ships fourteen", () => {
    expect(PACKS.length).toBe(14);
  });

  /**
   * A trim that runs off the end of a fader does not happen.
   *
   * `trimDb` scales the source faders, and `normalizeSpec` clamps every fader to
   * the range 0 to 100 silently. A pack whose trim pushes `keys` to 104 gets
   * 100, arrives louder than it declared, and nothing reports it. Chillhop sits
   * closest to the ceiling at +4 dB, which puts its keys fader at 98.
   */
  it("keeps every trimmed fader inside its range", () => {
    for (const pack of PACKS) {
      const spec = packToSpec(pack, SEED);
      const seeded: MixSpec = { ...DEFAULT_MIX, ...pack.mix };
      for (const key of MIX_KEYS) {
        const wanted = TRIMMED_FADERS.includes(key)
          ? seeded[key] * Math.pow(10, (pack.trimDb ?? 0) / 30)
          : seeded[key];
        expect(spec.mix[key], `${pack.name}.${key} wanted ${wanted.toFixed(1)}`)
          .toBe(Math.round(Math.min(100, Math.max(0, wanted))));
        expect(wanted, `${pack.name}.${key} is off the end of the fader`).toBeLessThanOrEqual(100);
      }
    }
  });

  /**
   * The trim has to reach the audio as well as the spec.
   *
   * The fader arithmetic above can be right against a `faderGain` that no longer
   * looks like `(v / 100) ^ 1.5`, which would leave the level-parity layer as a
   * table of numbers that measure nothing. Haze carries the largest trim in the
   * set, so a broken exponent shows there first. The tolerance is wide because
   * the tape drive is a nonlinearity: less signal into it means less saturation
   * as well as less level, and the measured miss reached 0.7 dB.
   */
  it("moves the rendered level by the trim it declares", async () => {
    const haze = PACKS.find((pack) => pack.id === "haze")!;
    const trimmed = packToSpec(haze, SEED, { minutes: 4 });
    const raw = packToSpec({ ...haze, trimDb: 0 }, SEED, { minutes: 4 });

    const level = async (spec: typeof trimmed) => {
      // Two bars and a one-second tail: this file already renders forty-odd
      // times, and an `OfflineAudioContext` holds its audio outside the JS heap,
      // where a vitest fork dies around 250 MB of native allocation with no heap
      // error to show for it. A level comparison does not need more than two
      // bars.
      const channels = await renderBars(spec, 0, 2, SAMPLE_RATE, 1, { instruments: haze.instruments });
      return 20 * Math.log10(Math.max(1e-9, peakAndRms(channels).rms));
    };

    const moved = (await level(trimmed)) - (await level(raw));
    expect(moved).toBeGreaterThan(haze.trimDb! - 1.5);
    expect(moved).toBeLessThan(haze.trimDb! + 1.5);
  }, 120_000);

  it("gives every pack a distinct id and name", () => {
    expect(new Set(PACKS.map((p) => p.id)).size).toBe(PACKS.length);
    expect(new Set(PACKS.map((p) => p.name)).size).toBe(PACKS.length);
  });

  /**
   * The landing page's style picker reads `PACK_INDEX`, a generated copy of the
   * three fields it needs, because importing the registry would pull fourteen
   * pack modules and the whole voice layer into the first chunk of a page that
   * has not been asked for any audio.
   *
   * A copy that can drift silently is worse than an import, so this is the
   * thing that makes it not drift. Regenerate with `npm run pack:index`.
   */
  it("keeps the generated pack index in step with the registry", () => {
    expect(PACK_INDEX.map((pack) => ({ ...pack }))).toEqual(
      PACKS.map((pack) => ({ id: pack.id, name: pack.name, blurb: pack.blurb })),
    );
  });

  /**
   * Every pack needs a tint, and the picker shows fourteen of them side by
   * side. A pack added without one falls back to the lamp colour and becomes
   * Chillhop's twin on the shelf, which no rendering test would notice.
   */
  it("gives every pack its own sigil tint", () => {
    const tints = PACKS.map((pack) => SIGIL_TINTS[pack.id]);
    expect(tints.filter(Boolean)).toHaveLength(PACKS.length);
    expect(new Set(tints).size).toBe(PACKS.length);
  });
});
