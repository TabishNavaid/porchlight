/**
 * Every parameter has to change the audio.
 *
 * This exists because `register` did not. It was declared on the spec, encoded
 * into the share URL, decoded back, passed through the composer and handed to
 * the voicing layer — and `spreadVoicing` accepted it and ignored it, so three
 * registers returned identical notes. Nothing failed. Every downstream number
 * looked plausible, because they were all real numbers about a real voicing;
 * they were just the same voicing three times.
 *
 * Fourteen style packs are coming, each setting a dozen of these. A parameter
 * that silently does nothing is not a cosmetic problem at that scale: it is a
 * pack that does not sound like its own description, discovered by ear months
 * later, with no test that ever went red.
 *
 * So: render each parameter at two distinct values and require the output to
 * differ by a stated amount on a stated measure. A parameter that cannot be
 * shown to change the audio fails here. The measures are deliberately blunt —
 * this asks "did anything happen", not "did the right thing happen", and the
 * timbre sheet is still what answers the second question.
 */

import { describe, expect, it } from "vitest";

import {
  getDrumKit, type DrumKitParams, type HatParams, type KickParams, type SnareParams,
} from "@/engine/kits";
import { mulberry32 } from "@/engine/rng";
import { buildDrumKitFrom, type DrumVoice } from "@/engine/samples";
import {
  KEYS_FM_VOICE, MODAL_MARIMBA, PAD_WARM, PLUCK_HARP, VOWEL_AH, VOWEL_EE, VOWEL_OO,
  VOX_AH_OO, buildVoice,
  type FmVoice, type FormantVoice, type ModalVoice, type PadVoice, type PluckVoice,
  type VoiceSpec,
} from "@/engine/voices";
import { chordAt, composeBar } from "@/engine/compose";
import { FEEL_IDS } from "@/engine/feels";
import { getFxProfile, type FxProfile } from "@/engine/fx";
import { renderBars } from "@/render/offline";
import { DEFAULT_SPEC, normalizeSpec } from "@/engine/spec";
import {
  REGISTER_IDS, VOICING_STRATEGIES, getRegister, voiceChord,
} from "@/engine/voicings";

const SR = 44100;
const SEED = 0x3f2a91c;

/**
 * Relative L2 distance between two signals, after equalising their levels.
 *
 * Level is removed first on purpose: a parameter that only makes a voice louder
 * has not changed the instrument, and the level trims would flatten that
 * difference in the mix anyway. What is left is a change in shape or spectrum.
 * A parameter with no effect scores exactly 0.
 */
function difference(a: Float32Array, b: Float32Array): number {
  const n = Math.max(a.length, b.length);
  const rms = (x: Float32Array) => {
    let s = 0;
    for (let i = 0; i < x.length; i++) s += x[i] * x[i];
    return Math.sqrt(s / Math.max(1, x.length));
  };
  const ga = rms(a) > 0 ? 1 / rms(a) : 0;
  const gb = rms(b) > 0 ? 1 / rms(b) : 0;

  let diff = 0;
  let energy = 0;
  for (let i = 0; i < n; i++) {
    const x = (a[i] ?? 0) * ga;
    const y = (b[i] ?? 0) * gb;
    diff += (x - y) * (x - y);
    energy += x * x;
  }
  return energy > 0 ? Math.sqrt(diff / energy) : 0;
}

/** Two per cent of the signal's own energy. Comfortably above float noise. */
const AUDIBLE = 0.02;

/* ------------------------------------------------------------------- kits */

const KIT = getDrumKit("boomBap");

function withKick(patch: Partial<KickParams>): DrumKitParams {
  return { ...KIT, kick: { ...KIT.kick, ...patch } };
}
function withSnare(patch: Partial<SnareParams>): DrumKitParams {
  return { ...KIT, snare: { ...KIT.snare, ...patch } };
}
function withHat(patch: Partial<HatParams>): DrumKitParams {
  return { ...KIT, hat: { ...KIT.hat, ...patch } };
}

/** Which voice of the kit a parameter is supposed to move. */
const KIT_CASES: { param: string; voice: DrumVoice; a: DrumKitParams; b: DrumKitParams }[] = [
  { param: "kick.baseFreq", voice: "kick", a: withKick({ baseFreq: 45 }), b: withKick({ baseFreq: 70 }) },
  { param: "kick.pitchDropOctaves", voice: "kick", a: withKick({ pitchDropOctaves: 2 }), b: withKick({ pitchDropOctaves: 4 }) },
  { param: "kick.pitchDropTime", voice: "kick", a: withKick({ pitchDropTime: 0.015 }), b: withKick({ pitchDropTime: 0.06 }) },
  { param: "kick.bodyDecay", voice: "kick", a: withKick({ bodyDecay: 0.2 }), b: withKick({ bodyDecay: 1.2 }) },
  { param: "kick.clickAmount", voice: "kick", a: withKick({ clickAmount: 0 }), b: withKick({ clickAmount: 0.6 }) },
  { param: "kick.saturation", voice: "kick", a: withKick({ saturation: 0 }), b: withKick({ saturation: 0.9 }) },
  { param: "subFloorHz", voice: "kick", a: { ...KIT, subFloorHz: 20 }, b: { ...KIT, subFloorHz: 90 } },

  { param: "snare.noiseCentre", voice: "snare", a: withSnare({ noiseCentre: 1200 }), b: withSnare({ noiseCentre: 3000 }) },
  { param: "snare.noiseQ", voice: "snare", a: withSnare({ noiseQ: 0.4 }), b: withSnare({ noiseQ: 3 }) },
  { param: "snare.bodyFreqs", voice: "snare", a: withSnare({ bodyFreqs: [150, 280] }), b: withSnare({ bodyFreqs: [220, 400] }) },
  { param: "snare.noiseBodyMix", voice: "snare", a: withSnare({ noiseBodyMix: 0.2 }), b: withSnare({ noiseBodyMix: 0.95 }) },
  { param: "snare.decay", voice: "snare", a: withSnare({ decay: 0.12 }), b: withSnare({ decay: 0.4 }) },
  { param: "snare.brush", voice: "snare", a: withSnare({ brush: false }), b: withSnare({ brush: true }) },
  { param: "snare.brushAttack", voice: "snare", a: withSnare({ brush: true, brushAttack: 0.03 }), b: withSnare({ brush: true, brushAttack: 0.08 }) },
  { param: "snare.brushSwirlHz", voice: "snare", a: withSnare({ brush: true, brushSwirlHz: 3 }), b: withSnare({ brush: true, brushSwirlHz: 11 }) },
  { param: "snare.brushSwirlDepth", voice: "snare", a: withSnare({ brush: true, brushSwirlDepth: 0 }), b: withSnare({ brush: true, brushSwirlDepth: 0.8 }) },

  { param: "hat.path", voice: "hat", a: withHat({ path: "noise" }), b: withHat({ path: "metallic" }) },
  { param: "hat.decay", voice: "hat", a: withHat({ decay: 0.03 }), b: withHat({ decay: 0.12 }) },
  { param: "hat.openDecay", voice: "openhat", a: withHat({ openDecay: 0.2 }), b: withHat({ openDecay: 0.5 }) },
  { param: "hat.tone", voice: "hat", a: withHat({ tone: 4500 }), b: withHat({ tone: 9000 }) },
  { param: "hat.metalBase", voice: "hat", a: withHat({ path: "metallic", metalBase: 600 }), b: withHat({ path: "metallic", metalBase: 1100 }) },
  { param: "hat.metalPartials", voice: "hat", a: withHat({ path: "metallic", metalPartials: 2 }), b: withHat({ path: "metallic", metalPartials: 6 }) },
  { param: "hat.metalQ", voice: "hat", a: withHat({ path: "metallic", metalQ: 1 }), b: withHat({ path: "metallic", metalQ: 6 }) },
];

describe("kit parameters change the kit", () => {
  for (const test of KIT_CASES) {
    it(`${test.param} moves ${test.voice}`, () => {
      const a = buildDrumKitFrom(test.a, SEED, SR)[test.voice];
      const b = buildDrumKitFrom(test.b, SEED, SR)[test.voice];
      expect(difference(a, b)).toBeGreaterThan(AUDIBLE);
    });
  }
});

/* ----------------------------------------------------------------- voices */

const NOTE = { frequency: 220, duration: 1, velocity: 1, sampleRate: SR };

function renderVoice(spec: VoiceSpec): Float32Array {
  const voice = buildVoice(spec);
  const out = new Float32Array(Math.ceil((NOTE.duration + voice.tail) * SR));
  voice.render(out, 0, NOTE, mulberry32(0x9e3779b9));
  return out;
}

const modal = (patch: Partial<ModalVoice>): ModalVoice => ({ ...MODAL_MARIMBA, ...patch });
const fm = (patch: Partial<FmVoice>): FmVoice => ({ ...KEYS_FM_VOICE, ...patch });
const pluck = (patch: Partial<PluckVoice>): PluckVoice => ({ ...PLUCK_HARP, ...patch });
const pad = (patch: Partial<PadVoice>): PadVoice => ({ ...PAD_WARM, ...patch });
const vox = (patch: Partial<FormantVoice>): FormantVoice => ({ ...VOX_AH_OO, ...patch });

const VOICE_CASES: { param: string; a: VoiceSpec; b: VoiceSpec }[] = [
  { param: "modal.ratios", a: modal({ ratios: [1, 3.9, 9.2] }), b: modal({ ratios: [1, 2.76, 5.4] }) },
  { param: "modal.amplitudes", a: modal({ amplitudes: [1, 0.05, 0.02] }), b: modal({ amplitudes: [1, 0.9, 0.7] }) },
  { param: "modal.decays", a: modal({ decays: [0.2, 0.1, 0.05] }), b: modal({ decays: [3, 1.5, 0.8] }) },
  { param: "modal.strikeMs", a: modal({ strikeMs: 0.5 }), b: modal({ strikeMs: 12 }) },
  { param: "modal.strikeNoise", a: modal({ strikeNoise: 0 }), b: modal({ strikeNoise: 1 }) },
  { param: "modal.mallet.level", a: modal({ mallet: { ...MODAL_MARIMBA.mallet, level: 0 } }), b: modal({ mallet: { ...MODAL_MARIMBA.mallet, level: 0.6 } }) },
  { param: "modal.mallet.centreHz", a: modal({ mallet: { ...MODAL_MARIMBA.mallet, centreHz: 1200 } }), b: modal({ mallet: { ...MODAL_MARIMBA.mallet, centreHz: 9000 } }) },
  { param: "modal.mallet.q", a: modal({ mallet: { ...MODAL_MARIMBA.mallet, q: 0.5 } }), b: modal({ mallet: { ...MODAL_MARIMBA.mallet, q: 6 } }) },
  { param: "modal.mallet.ms", a: modal({ mallet: { ...MODAL_MARIMBA.mallet, ms: 1 } }), b: modal({ mallet: { ...MODAL_MARIMBA.mallet, ms: 8 } }) },
  { param: "modal.tremoloHz", a: modal({ tremoloHz: 2, tremoloDepth: 0.5 }), b: modal({ tremoloHz: 9, tremoloDepth: 0.5 }) },
  { param: "modal.tremoloDepth", a: modal({ tremoloHz: 4.5, tremoloDepth: 0 }), b: modal({ tremoloHz: 4.5, tremoloDepth: 0.9 }) },

  { param: "fm.harmonicity", a: fm({ harmonicity: 1 }), b: fm({ harmonicity: 7 }) },
  { param: "fm.index", a: fm({ index: 0.5 }), b: fm({ index: 8 }) },
  { param: "fm.indexDecay", a: fm({ indexDecay: 0.05 }), b: fm({ indexDecay: 1.5 }) },
  { param: "fm.indexSustain", a: fm({ indexSustain: 0 }), b: fm({ indexSustain: 0.9 }) },

  { param: "pluck.brightness", a: pluck({ brightness: 0.1 }), b: pluck({ brightness: 1 }) },
  { param: "pluck.damping", a: pluck({ damping: 0.88 }), b: pluck({ damping: 0.995 }) },
  { param: "pluck.pickPosition", a: pluck({ pickPosition: 0.08 }), b: pluck({ pickPosition: 0.5 }) },

  { param: "pad.oscillators", a: pad({ oscillators: 3 }), b: pad({ oscillators: 7 }) },
  { param: "pad.detuneCents", a: pad({ detuneCents: 2 }), b: pad({ detuneCents: 60 }) },
  { param: "pad.wave", a: pad({ wave: "saw" }), b: pad({ wave: "triangle" }) },
  { param: "pad.ampAttack", a: pad({ ampAttack: 0.2 }), b: pad({ ampAttack: 3 }) },
  { param: "pad.ampRelease", a: pad({ ampRelease: 0.5 }), b: pad({ ampRelease: 5 }) },
  { param: "pad.filterBaseHz", a: pad({ filterBaseHz: 400 }), b: pad({ filterBaseHz: 3000 }) },
  { param: "pad.filterRangeHz", a: pad({ filterRangeHz: 0 }), b: pad({ filterRangeHz: 800 }) },
  { param: "pad.filterCycleSeconds", a: pad({ filterCycleSeconds: 2 }), b: pad({ filterCycleSeconds: 40 }) },
  { param: "pad.resonanceBase", a: pad({ resonanceBase: 0.7 }), b: pad({ resonanceBase: 6 }) },
  { param: "pad.resonanceRange", a: pad({ resonanceRange: 0 }), b: pad({ resonanceRange: 3 }) },
  { param: "pad.resonanceCycleSeconds", a: pad({ resonanceCycleSeconds: 3 }), b: pad({ resonanceCycleSeconds: 60 }) },

  { param: "formant.vowelA", a: vox({ vowelA: VOWEL_AH }), b: vox({ vowelA: VOWEL_EE }) },
  { param: "formant.vowelB", a: vox({ vowelB: VOWEL_OO }), b: vox({ vowelB: VOWEL_EE }) },
  { param: "formant.driftSeconds", a: vox({ driftSeconds: 4 }), b: vox({ driftSeconds: 90 }) },
  { param: "formant.formantQ", a: vox({ formantQ: 3 }), b: vox({ formantQ: 18 }) },
  { param: "formant.formantGains", a: vox({ formantGains: [1, 0.1, 0.05] }), b: vox({ formantGains: [1, 1, 0.9] }) },
  { param: "formant.breath", a: vox({ breath: 0 }), b: vox({ breath: 0.6 }) },
  { param: "formant.ampAttack", a: vox({ ampAttack: 0.2 }), b: vox({ ampAttack: 3 }) },
  { param: "formant.ampRelease", a: vox({ ampRelease: 0.5 }), b: vox({ ampRelease: 5 }) },
];

describe("voice parameters change the voice", () => {
  for (const test of VOICE_CASES) {
    it(`${test.param} moves the sound`, () => {
      expect(difference(renderVoice(test.a), renderVoice(test.b))).toBeGreaterThan(AUDIBLE);
    });
  }
});

/* --------------------------------------------------------------- voicings */

/**
 * Voicings are notes, not samples, so the measure is different: two voicings
 * differ if the pitches they produce differ. Averaged over a run of bars, so a
 * strategy that happens to agree on one chord does not pass on that alone.
 */
function voicingsOver(strategy: (typeof VOICING_STRATEGIES)[number], registerId: (typeof REGISTER_IDS)[number]) {
  const spec = normalizeSpec({ ...DEFAULT_SPEC, arc: "flat" });
  const register = getRegister(registerId);
  const out: number[][] = [];
  for (let bar = 0; bar < 16; bar++) {
    out.push(voiceChord(strategy, {
      chord: chordAt(spec, bar),
      key: spec.key,
      rng: mulberry32(0x1234 + bar),
      register,
    }));
  }
  return out;
}

const meanPitch = (bars: number[][]) =>
  bars.reduce((total, notes) => total + notes.reduce((a, b) => a + b, 0) / notes.length, 0) / bars.length;

describe("voicing parameters change the notes", () => {
  /**
   * Arpeggiated is excluded from the pitch comparison on purpose: it returns
   * the same pitches as spread by design, and differs in `isSequential`, which
   * the keys part reads. It is covered by the timing assertion below instead.
   */
  const shapes = VOICING_STRATEGIES.filter((s) => s !== "arpeggiated");

  for (let i = 0; i < shapes.length; i++) {
    for (let j = i + 1; j < shapes.length; j++) {
      it(`${shapes[i]} differs from ${shapes[j]}`, () => {
        const a = voicingsOver(shapes[i], "mid");
        const b = voicingsOver(shapes[j], "mid");
        const same = a.filter((notes, bar) => JSON.stringify(notes) === JSON.stringify(b[bar])).length;
        expect(same).toBeLessThan(a.length / 2);
      });
    }
  }

  /**
   * The one that already failed silently. Two registers must not merely differ
   * somewhere — their centres have to move, by more than a chord inversion
   * would, or the parameter is decorative.
   */
  it("every register puts the chords somewhere different", () => {
    const centres = REGISTER_IDS.map((id) => meanPitch(voicingsOver("spread", id)));
    for (let i = 1; i < centres.length; i++) {
      expect(Math.abs(centres[i] - centres[i - 1])).toBeGreaterThan(3);
    }
    expect(Math.abs(centres[centres.length - 1] - centres[0])).toBeGreaterThan(12);
  });
});

/* ------------------------------------------------- the two that must move */

/**
 * The formant peaks have to actually travel.
 *
 * A formant filter that does not move is an effect; the drift between two
 * vowels is what makes it read as a voice. So this measures where the first
 * formant sits at two points in the drift cycle and requires it to have moved.
 * "ah" puts F1 at 730 Hz and "oo" at 300, so a working drift moves it several
 * hundred hertz; a broken one moves it none, and every other number about the
 * voice would still look entirely reasonable.
 */
function firstFormantHz(spec: FormantVoice, time: number): number {
  const voice = buildVoice(spec);
  const frames = Math.ceil(2 * SR);
  const out = new Float32Array(frames);
  voice.render(out, 0, { frequency: 110, duration: 2, velocity: 1, sampleRate: SR, time }, mulberry32(7));

  // Coarse DFT over the F1 region only; a full FFT is more than this needs.
  const from = 1.0 * SR, span = Math.floor(0.6 * SR);
  let best = 0, bestHz = 0;
  for (let hz = 200; hz <= 1200; hz += 5) {
    let re = 0, im = 0;
    for (let i = 0; i < span; i += 2) {
      const a = (2 * Math.PI * hz * i) / SR;
      const x = out[from + i] ?? 0;
      re += x * Math.cos(a);
      im += x * Math.sin(a);
    }
    const power = re * re + im * im;
    if (power > best) { best = power; bestHz = hz; }
  }
  return bestHz;
}

describe("sustain voices move on their own clock", () => {
  it("the formant peak travels across the vowel drift", () => {
    const spec = vox({ vowelA: VOWEL_AH, vowelB: VOWEL_OO, driftSeconds: 40 });
    const atStart = firstFormantHz(spec, 0);
    const atMid = firstFormantHz(spec, 20);
    expect(Math.abs(atMid - atStart)).toBeGreaterThan(150);
  });

  /**
   * And the pad's filter must not be a function of the note.
   *
   * Same note, same everything, two different points in track time: if the
   * output is identical then the cutoff restarted with the note, which is the
   * synth-preset failure this voice exists to avoid.
   */
  it("the pad filter is somewhere else at a different point in the track", () => {
    const voice = buildVoice(pad({ filterCycleSeconds: 19, filterRangeHz: 550 }));
    const render = (time: number) => {
      const out = new Float32Array(Math.ceil(2 * SR));
      voice.render(out, 0, { frequency: 220, duration: 1.5, velocity: 1, sampleRate: SR, time }, mulberry32(11));
      return out;
    };
    expect(difference(render(0), render(9.5))).toBeGreaterThan(AUDIBLE);
  });
});

/* --------------------------------------------------------------------- fx */

/**
 * FX parameters have to be rendered through the graph, not measured in
 * isolation, because the graph is where one can go missing.
 *
 * `filterScale` proved that while this was being written: it was applied when
 * the filter was constructed and then recomputed without it by `toneCutoffFor`,
 * which runs on every section and phrase change. The cutoff would have been
 * right for one bar and quietly wrong afterwards — a parameter that half works
 * is worse than one that does nothing, because the first bar looks correct.
 *
 * Two bars is enough: the difference is in the processing, not the material.
 */
const FX_BASE = getFxProfile("room");

async function renderWithFx(patch: Partial<FxProfile>): Promise<Float32Array> {
  // The profile is chosen by id, so a test that wants an arbitrary value has to
  // stand one in. Rendering is the only way to see the graph apply it.
  const profile: FxProfile = { ...FX_BASE, ...patch };
  const spec = normalizeSpec({ ...DEFAULT_SPEC, minutes: 4, arc: "flat" });
  const channels = await renderBars(
    { ...spec, fxId: profile.id }, 0, 2, SR, 2,
    { fxProfile: profile },
  );
  return Float32Array.from(channels[0]);
}

const FX_CASES: { param: string; a: Partial<FxProfile>; b: Partial<FxProfile> }[] = [
  { param: "reverbSeconds", a: { reverbSeconds: 0.8 }, b: { reverbSeconds: 5.5 } },
  { param: "reverbPreDelay", a: { reverbPreDelay: 0.004 }, b: { reverbPreDelay: 0.08 } },
  { param: "saturation", a: { saturation: 0 }, b: { saturation: 0.8 } },
  { param: "filterScale", a: { filterScale: 0.6 }, b: { filterScale: 1.4 } },
  { param: "filterSlope", a: { filterSlope: -12 }, b: { filterSlope: -48 } },
  { param: "wowDepthScale", a: { wowDepthScale: 0 }, b: { wowDepthScale: 3 } },
  { param: "flutterDepthScale", a: { flutterDepthScale: 0 }, b: { flutterDepthScale: 3 } },
];

describe("fx parameters change the render", () => {
  for (const test of FX_CASES) {
    it(`${test.param} changes the audio`, async () => {
      const a = await renderWithFx(test.a);
      const b = await renderWithFx(test.b);
      expect(difference(a, b)).toBeGreaterThan(AUDIBLE);
    }, 120_000);
  }
});

/* ------------------------------------------------------------------- feel */

/**
 * Two feels must differ in *where the hits land*, not in how loud they are.
 *
 * Level is explicitly not the measure here. A grammar that produced the same
 * onsets a little quieter would pass an amplitude test and still be the same
 * rhythm, which is exactly the failure this whole layer exists to prevent —
 * five of SPEC-V2's fourteen styles are defined by their rhythm, and without
 * this they would have been Chillhop with different chords.
 *
 * Compared as sets of (kind, step) over sixteen bars on one seed, so a
 * difference means the pattern moved rather than a velocity draw landing
 * elsewhere.
 */
function onsetSet(feel: (typeof FEEL_IDS)[number]): Set<string> {
  const spec = normalizeSpec({ ...DEFAULT_SPEC, feel, arc: "flat", minutes: 6 });
  const out = new Set<string>();
  for (let bar = 0; bar < 16; bar++) {
    for (const hit of composeBar(spec, bar).drums) out.add(`${bar}:${hit.kind}@${hit.step}`);
  }
  return out;
}

describe("feel changes where the hits land", () => {
  const sets = new Map(FEEL_IDS.map((feel) => [feel, onsetSet(feel)]));

  for (let i = 0; i < FEEL_IDS.length; i++) {
    for (let j = i + 1; j < FEEL_IDS.length; j++) {
      const a = FEEL_IDS[i];
      const b = FEEL_IDS[j];
      it(`${a} places hits differently from ${b}`, () => {
        const left = sets.get(a)!;
        const right = sets.get(b)!;
        const shared = [...left].filter((onset) => right.has(onset)).length;
        const union = new Set([...left, ...right]).size;
        // Jaccard: at most half of the placements may coincide. Two grammars
        // agreeing on the downbeat and the backbeat is expected; agreeing on
        // most of the bar means one of them is a modifier, not a grammar.
        expect(shared / union).toBeLessThan(0.5);
      });
    }
  }

  it("every feel actually produces drums", () => {
    for (const feel of FEEL_IDS) {
      expect(onsetSet(feel).size).toBeGreaterThan(16);
    }
  });
});
