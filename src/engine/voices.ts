/**
 * The melodic voices, rendered in JavaScript rather than as Web Audio nodes.
 *
 * This is a deliberate departure from the obvious design, made for a measured
 * reason. Chrome's OfflineAudioContext keeps charging for a source node every
 * render quantum after it has finished playing, and Tone.js creates a fresh
 * oscillator per note. A sixty-minute track is roughly ten thousand notes, so
 * render time grew with the square of the segment length: the synths alone cost
 * more than six seconds per minute of audio, against a budget of about two.
 *
 * Writing the notes into a buffer instead makes the cost proportional to the
 * notes actually sounding, which is what it should have been. Tone still owns
 * everything downstream — buses, ducking, filter, tape wow, reverb, delay —
 * because native code is genuinely good at those and there is one of each.
 *
 * A note on FM. The first version of this file assumed frequency modulation was
 * the expensive option, because Tone's FM synth was: two oscillator *nodes* and
 * a modulation envelope per voice. That is a property of the node graph, not of
 * the technique. Done here, an FM voice is two table lookups per sample against
 * the wavetable's two — the same cost — so the engine offers both and styles
 * choose. What was actually expensive has been removed either way.
 *
 * Because a voice is per-sample arithmetic rather than a node, twenty of them
 * cost about what three do. That is the whole reason the engine can afford a
 * different set of instruments per style pack instead of the same six routed
 * through different chords.
 */

import type { Rng } from "./rng";

const TABLE_SIZE = 2048;
const TABLE_MASK = TABLE_SIZE - 1;

/** One shared sine table. Every voice reads from it. */
const SINE = (() => {
  const table = new Float32Array(TABLE_SIZE);
  for (let i = 0; i < TABLE_SIZE; i++) table[i] = Math.sin((2 * Math.PI * i) / TABLE_SIZE);
  return table;
})();

function lookup(table: Float32Array, phase: number): number {
  const index = phase | 0;
  const frac = phase - index;
  const a = table[index & TABLE_MASK];
  const b = table[(index + 1) & TABLE_MASK];
  return a + (b - a) * frac;
}

export interface Envelope {
  attack: number;
  decay: number;
  sustain: number;
  release: number;
}

interface VoiceCommon {
  /** Stable name. Identifies the voice in the timbre sheet and in a mix report. */
  readonly id: string;
  readonly envelope: Envelope;
}

/**
 * Additive: a fixed harmonic series, with the upper partials fading shortly
 * after the attack. Good for struck and plucked things.
 */
export interface WavetableVoice extends VoiceCommon {
  kind: "wavetable";
  /** Amplitude of each harmonic, fundamental first. */
  readonly partials: readonly number[];
  /** How many partials belong to the sustaining body; the rest fade. */
  readonly brightFrom: number;
  /** Time constant of the bright layer's decay, seconds. */
  readonly brightDecay: number;
}

/**
 * Frequency modulation: one sine bending another. The classic electric piano
 * and bell sound, and much better than additive at anything with a metallic
 * or glassy attack, because the spectrum moves as the note decays.
 *
 * `harmonicity` is the instrument. One is hollow and organ-like, two is woody,
 * three-ish is the electric piano tine, seven is a bell, and anything
 * irrational is glassy and unplaceable. It is one number and it changes the
 * instrument completely, which is why style packs set it rather than inherit it.
 */
export interface FmVoice extends VoiceCommon {
  kind: "fm";
  /** Modulator frequency as a multiple of the note. Non-integers go bell-like. */
  readonly harmonicity: number;
  /** How far the modulator bends the carrier at the start of the note, in radians. */
  readonly index: number;
  /** Seconds for the modulation to fall away. Short is a strike, long is a drone. */
  readonly indexDecay: number;
  /** Index the modulation settles to, as a fraction of `index`. */
  readonly indexSustain: number;
}

export type VoiceSpec = WavetableVoice | FmVoice;

/** One note, as a voice sees it. */
export interface NoteRequest {
  frequency: number;
  /** Seconds the note is held down, before any ring-out. */
  duration: number;
  /** 0-1, already multiplied by the part's fader. */
  velocity: number;
  sampleRate: number;
}

/**
 * The contract between an instrument and the mixer.
 *
 * A voice writes samples into a buffer someone else owns. It gets no nodes, no
 * context and no state that survives the call, which is what keeps a voice
 * cheap enough that a style pack can have its own set of them.
 *
 * `rng` is deterministic in (seed, bar, part, note index) — see `noteRng`. A
 * voice that needs noise, and a plucked string does, must take it from there
 * rather than from `Math.random`, or two renders of the same bar stop matching.
 */
export interface Voice {
  readonly id: string;
  /**
   * Seconds a note keeps sounding past the end of its hold.
   *
   * The mixer sizes its working buffer from the longest tail in the graph. A
   * voice that under-reports gets truncated — and truncated at a different
   * point either side of a segment join, because the two sides tile their
   * windows differently, which is a click rather than a shortened note.
   */
  readonly tail: number;
  render(out: Float32Array, offset: number, note: NoteRequest, rng: Rng): void;
}

/** Build a voice from its spec. Once per graph, never per note. */
export function buildVoice(spec: VoiceSpec): Voice {
  if (spec.kind === "fm") {
    return {
      id: spec.id,
      tail: spec.envelope.release,
      render: (out, offset, note) => renderFm(out, offset, spec, note),
    };
  }

  const body = new Float32Array(TABLE_SIZE);
  const bright = new Float32Array(TABLE_SIZE);
  for (let i = 0; i < TABLE_SIZE; i++) {
    const phase = (2 * Math.PI * i) / TABLE_SIZE;
    let low = 0;
    let high = 0;
    for (let h = 0; h < spec.partials.length; h++) {
      const value = spec.partials[h] * Math.sin(phase * (h + 1));
      if (h < spec.brightFrom) low += value;
      else high += value;
    }
    body[i] = low;
    bright[i] = high;
  }
  normalize(body);
  normalize(bright, 0.85);

  return {
    id: spec.id,
    tail: spec.envelope.release,
    render: (out, offset, note) => renderWavetable(out, offset, spec, body, bright, note),
  };
}

function normalize(data: Float32Array, peak = 1): void {
  let max = 0;
  for (let i = 0; i < data.length; i++) max = Math.max(max, Math.abs(data[i]));
  if (max === 0) return;
  const gain = peak / max;
  for (let i = 0; i < data.length; i++) data[i] *= gain;
}

/**
 * The sample counts and envelope coefficients a note needs, worked out once.
 *
 * The envelope is a plain ADSR: linear attack, exponential decay to the sustain
 * level, then an exponential release. Everything downstream is a running
 * multiply, so there is no `Math.exp` in any inner loop.
 */
function planNote(envelope: Envelope, note: NoteRequest, out: Float32Array, offset: number) {
  const { sampleRate } = note;
  const attackSamples = Math.max(1, Math.round(envelope.attack * sampleRate));
  const decaySamples = Math.max(1, Math.round(envelope.decay * sampleRate));
  const holdSamples = Math.max(attackSamples, Math.round(note.duration * sampleRate));
  const releaseSamples = Math.max(1, Math.round(envelope.release * sampleRate));
  return {
    attackSamples,
    holdSamples,
    total: Math.min(holdSamples + releaseSamples, out.length - offset),
    decayCoefficient: Math.exp(-4 / decaySamples),
    releaseCoefficient: Math.exp(-5 / releaseSamples),
    step: (note.frequency * TABLE_SIZE) / sampleRate,
  };
}

function renderFm(out: Float32Array, offset: number, spec: FmVoice, note: NoteRequest): void {
  const envelope = spec.envelope;
  const plan = planNote(envelope, note, out, offset);
  if (plan.total <= 0) return;

  const { attackSamples, holdSamples, total, decayCoefficient, releaseCoefficient, step } = plan;
  const sustain = envelope.sustain;
  const modStep = step * spec.harmonicity;
  const indexFloor = spec.index * spec.indexSustain;
  const indexCoefficient = Math.exp(-1 / Math.max(1, spec.indexDecay * note.sampleRate));
  let amplitude = 0;
  let phase = 0;
  let modPhase = 0;
  let index = spec.index;

  for (let i = 0; i < total; i++) {
    amplitude = i < attackSamples
      ? i / attackSamples
      : i < holdSamples
        ? sustain + (amplitude - sustain) * decayCoefficient
        : amplitude * releaseCoefficient;
    index = indexFloor + (index - indexFloor) * indexCoefficient;

    // The modulator's output is a phase offset on the carrier. Scaling it by
    // TABLE_SIZE turns "radians of bend" into "steps through the table".
    const bend = lookup(SINE, modPhase) * index * TABLE_SIZE * 0.159154943;
    out[offset + i] += lookup(SINE, phase + bend) * amplitude * note.velocity;

    phase += step;
    if (phase >= TABLE_SIZE) phase -= TABLE_SIZE;
    modPhase += modStep;
    if (modPhase >= TABLE_SIZE) modPhase -= TABLE_SIZE;
  }
}

function renderWavetable(
  out: Float32Array,
  offset: number,
  spec: WavetableVoice,
  body: Float32Array,
  bright: Float32Array,
  note: NoteRequest,
): void {
  const envelope = spec.envelope;
  const plan = planNote(envelope, note, out, offset);
  if (plan.total <= 0) return;

  const { attackSamples, holdSamples, total, decayCoefficient, releaseCoefficient, step } = plan;
  const sustain = envelope.sustain;
  const brightCoefficient = Math.exp(-1 / Math.max(1, spec.brightDecay * note.sampleRate));
  let amplitude = 0;
  let phase = 0;
  let brightness = 1;

  for (let i = 0; i < total; i++) {
    amplitude = i < attackSamples
      ? i / attackSamples
      : i < holdSamples
        ? sustain + (amplitude - sustain) * decayCoefficient
        : amplitude * releaseCoefficient;
    brightness *= brightCoefficient;

    const sample = lookup(body, phase) + lookup(bright, phase) * brightness;
    out[offset + i] += sample * amplitude * note.velocity;

    phase += step;
    if (phase >= TABLE_SIZE) phase -= TABLE_SIZE;
  }
}

/* ------------------------------------------------------------ the presets */

/** The keys envelope. Shared, so the two electric pianos differ only in timbre. */
const EP_ENVELOPE: Envelope = { attack: 0.004, decay: 1.6, sustain: 0.1, release: 1.1 };

/**
 * Electric piano, additive. A strong fundamental with a quiet upper structure
 * that dies away in a fifth of a second.
 */
export const KEYS_VOICE: WavetableVoice = {
  id: "ep-wavetable",
  kind: "wavetable",
  partials: [1, 0.3, 0.14, 0.07, 0.05, 0.03, 0.018, 0.01],
  brightFrom: 3,
  brightDecay: 0.22,
  envelope: EP_ENVELOPE,
};

/**
 * Electric piano, FM. Harmonicity just off 3 and a fast-falling index is the
 * shape of a struck tine: a glassy bark that resolves to something close to a
 * sine within a couple of hundred milliseconds.
 *
 * The index is 3.2 rather than the 5-to-7 that the ratio table suggests,
 * because this is the one that was measured against the additive piano and
 * held: 14 dB more at 1.7 kHz, 13 dB more at 3.5 kHz. The others below use the
 * table, having nothing to be compared against yet.
 */
export const KEYS_FM_VOICE: FmVoice = {
  id: "ep-fm-tine",
  kind: "fm",
  harmonicity: 3.01,
  index: 3.2,
  indexDecay: 0.16,
  indexSustain: 0.08,
  envelope: EP_ENVELOPE,
};

/**
 * The rest of the harmonicity family.
 *
 * These are one number apart from each other and from the tine above, and they
 * are not variations on a sound — they are different instruments. That is the
 * argument for style packs owning this parameter: a chord bank can change which
 * notes play, and only this can change what plays them.
 */
export const FM_HOLLOW: FmVoice = {
  id: "fm-hollow",
  kind: "fm",
  harmonicity: 1,
  index: 3,
  indexDecay: 0.5,
  indexSustain: 0.55,
  envelope: { attack: 0.02, decay: 2.2, sustain: 0.5, release: 0.9 },
};

export const FM_WOODY: FmVoice = {
  id: "fm-woody",
  kind: "fm",
  harmonicity: 2,
  index: 4.5,
  indexDecay: 0.35,
  indexSustain: 0.4,
  envelope: { attack: 0.03, decay: 1.4, sustain: 0.4, release: 0.7 },
};

export const FM_BELL: FmVoice = {
  id: "fm-bell",
  kind: "fm",
  harmonicity: 7,
  index: 6,
  indexDecay: 0.12,
  indexSustain: 0.05,
  envelope: { attack: 0.002, decay: 2.8, sustain: 0.02, release: 2.2 },
};

/** Root two. Nothing lines up with anything, which is the point. */
export const FM_GLASS: FmVoice = {
  id: "fm-glass",
  kind: "fm",
  harmonicity: Math.SQRT2,
  index: 8,
  indexDecay: 0.4,
  indexSustain: 0.12,
  envelope: { attack: 0.006, decay: 2, sustain: 0.06, release: 1.6 },
};

/** Lead: soft and hollow, closer to a whistle than a saw. */
export const MELODY_VOICE: WavetableVoice = {
  id: "lead-wavetable",
  kind: "wavetable",
  partials: [1, 0.14, 0.09, 0.03, 0.015],
  brightFrom: 2,
  brightDecay: 0.12,
  envelope: { attack: 0.018, decay: 0.9, sustain: 0.25, release: 0.7 },
};

/** Bass: nearly a sine, with just enough second harmonic to hear on a phone. */
export const BASS_VOICE: WavetableVoice = {
  id: "bass-wavetable",
  kind: "wavetable",
  partials: [1, 0.22, 0.06, 0.02],
  brightFrom: 2,
  brightDecay: 0.09,
  envelope: { attack: 0.012, decay: 0.7, sustain: 0.45, release: 0.45 },
};

/* --------------------------------------------------------- the instruments */

/**
 * Which voice plays which part.
 *
 * This is the seam style packs will attach to. Everything above is a sound;
 * this is a choice of sounds, and it is the only thing that has to change for
 * two packs to be different instruments rather than different chords.
 */
export interface InstrumentSpec {
  keys: VoiceSpec;
  melody: VoiceSpec;
  bass: VoiceSpec;
}

export const DEFAULT_INSTRUMENTS: InstrumentSpec = {
  keys: KEYS_VOICE,
  melody: MELODY_VOICE,
  bass: BASS_VOICE,
};

/** Every voice the engine ships, by id. The timbre sheet renders all of them. */
export const VOICE_LIBRARY: readonly VoiceSpec[] = [
  KEYS_VOICE, KEYS_FM_VOICE, FM_HOLLOW, FM_WOODY, FM_BELL, FM_GLASS, MELODY_VOICE, BASS_VOICE,
];
