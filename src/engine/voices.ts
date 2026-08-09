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
 */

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

/**
 * Additive: a fixed harmonic series, with the upper partials fading shortly
 * after the attack. Good for struck and plucked things.
 */
export interface WavetableVoice {
  kind: "wavetable";
  /** Amplitude of each harmonic, fundamental first. */
  readonly partials: readonly number[];
  /** How many partials belong to the sustaining body; the rest fade. */
  readonly brightFrom: number;
  /** Time constant of the bright layer's decay, seconds. */
  readonly brightDecay: number;
  readonly envelope: Envelope;
}

/**
 * Frequency modulation: one sine bending another. The classic electric piano
 * and bell sound, and much better than additive at anything with a metallic
 * or glassy attack, because the spectrum moves as the note decays.
 */
export interface FmVoice {
  kind: "fm";
  /** Modulator frequency as a multiple of the note. Non-integers go bell-like. */
  readonly harmonicity: number;
  /** How far the modulator bends the carrier at the start of the note. */
  readonly index: number;
  /** Seconds for the modulation to fall away. Short is a strike, long is a drone. */
  readonly indexDecay: number;
  /** Index the modulation settles to, as a fraction of `index`. */
  readonly indexSustain: number;
  readonly envelope: Envelope;
}

export type VoiceSpec = WavetableVoice | FmVoice;

/** A voice with its tables built. Build once per graph, not per note. */
export interface Voice {
  spec: VoiceSpec;
  body: Float32Array;
  bright: Float32Array;
}

export function buildVoice(spec: VoiceSpec): Voice {
  if (spec.kind === "fm") return { spec, body: SINE, bright: SINE };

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
  return { spec, body, bright };
}

function normalize(data: Float32Array, peak = 1): void {
  let max = 0;
  for (let i = 0; i < data.length; i++) max = Math.max(max, Math.abs(data[i]));
  if (max === 0) return;
  const gain = peak / max;
  for (let i = 0; i < data.length; i++) data[i] *= gain;
}

/**
 * Render one note into `out`, starting at sample `offset`, adding to whatever
 * is already there.
 *
 * The envelope is a plain ADSR: linear attack, exponential decay to the sustain
 * level, then an exponential release. Everything is a running multiply, so
 * there is no `Math.exp` in the inner loop.
 */
export function renderNote(
  out: Float32Array,
  offset: number,
  voice: Voice,
  frequency: number,
  duration: number,
  velocity: number,
  sampleRate: number,
): void {
  const { spec } = voice;
  const envelope = spec.envelope;
  const step = (frequency * TABLE_SIZE) / sampleRate;
  const attackSamples = Math.max(1, Math.round(envelope.attack * sampleRate));
  const decaySamples = Math.max(1, Math.round(envelope.decay * sampleRate));
  const holdSamples = Math.max(attackSamples, Math.round(duration * sampleRate));
  const releaseSamples = Math.max(1, Math.round(envelope.release * sampleRate));
  const total = Math.min(holdSamples + releaseSamples, out.length - offset);
  if (total <= 0) return;

  const decayCoefficient = Math.exp(-4 / decaySamples);
  const releaseCoefficient = Math.exp(-5 / releaseSamples);
  const sustain = envelope.sustain;

  let amplitude = 0;
  let phase = 0;

  if (spec.kind === "fm") {
    const modStep = step * spec.harmonicity;
    const indexFloor = spec.index * spec.indexSustain;
    const indexCoefficient = Math.exp(-1 / Math.max(1, spec.indexDecay * sampleRate));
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
      out[offset + i] += lookup(SINE, phase + bend) * amplitude * velocity;

      phase += step;
      if (phase >= TABLE_SIZE) phase -= TABLE_SIZE;
      modPhase += modStep;
      if (modPhase >= TABLE_SIZE) modPhase -= TABLE_SIZE;
    }
    return;
  }

  const { body, bright } = voice;
  const brightCoefficient = Math.exp(-1 / Math.max(1, spec.brightDecay * sampleRate));
  let brightness = 1;

  for (let i = 0; i < total; i++) {
    amplitude = i < attackSamples
      ? i / attackSamples
      : i < holdSamples
        ? sustain + (amplitude - sustain) * decayCoefficient
        : amplitude * releaseCoefficient;
    brightness *= brightCoefficient;

    const sample = lookup(body, phase) + lookup(bright, phase) * brightness;
    out[offset + i] += sample * amplitude * velocity;

    phase += step;
    if (phase >= TABLE_SIZE) phase -= TABLE_SIZE;
  }
}

/* ------------------------------------------------------------ the presets */

/**
 * Electric piano, additive. A strong fundamental with a quiet upper structure
 * that dies away in a fifth of a second.
 */
export const KEYS_VOICE: WavetableVoice = {
  kind: "wavetable",
  partials: [1, 0.3, 0.14, 0.07, 0.05, 0.03, 0.018, 0.01],
  brightFrom: 3,
  brightDecay: 0.22,
  envelope: { attack: 0.004, decay: 1.6, sustain: 0.1, release: 1.1 },
};

/**
 * Electric piano, FM. Harmonicity just off 3 and a fast-falling index is the
 * shape of a struck tine: a glassy bark that resolves to something close to a
 * sine within a couple of hundred milliseconds.
 */
export const KEYS_FM_VOICE: FmVoice = {
  kind: "fm",
  harmonicity: 3.01,
  index: 3.2,
  indexDecay: 0.16,
  indexSustain: 0.08,
  envelope: { attack: 0.004, decay: 1.6, sustain: 0.1, release: 1.1 },
};

/** Lead: soft and hollow, closer to a whistle than a saw. */
export const MELODY_VOICE: WavetableVoice = {
  kind: "wavetable",
  partials: [1, 0.14, 0.09, 0.03, 0.015],
  brightFrom: 2,
  brightDecay: 0.12,
  envelope: { attack: 0.018, decay: 0.9, sustain: 0.25, release: 0.7 },
};

/** Bass: nearly a sine, with just enough second harmonic to hear on a phone. */
export const BASS_VOICE: WavetableVoice = {
  kind: "wavetable",
  partials: [1, 0.22, 0.06, 0.02],
  brightFrom: 2,
  brightDecay: 0.09,
  envelope: { attack: 0.012, decay: 0.7, sustain: 0.45, release: 0.45 },
};
