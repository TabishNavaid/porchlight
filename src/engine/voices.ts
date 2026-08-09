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
 * As a side effect the voices became more deterministic, not less: this is
 * plain arithmetic with no dependence on a browser's oscillator implementation.
 */

const TABLE_SIZE = 2048;
const TABLE_MASK = TABLE_SIZE - 1;

export interface VoiceSpec {
  /** Amplitude of each harmonic, fundamental first. */
  readonly partials: readonly number[];
  /**
   * How many partials belong to the "bright" layer. Those fade out quickly
   * after the attack, which is most of what makes a struck tine sound struck
   * rather than blown.
   */
  readonly brightFrom: number;
  /** Time constant of the bright layer's decay, seconds. */
  readonly brightDecay: number;
  readonly attack: number;
  readonly decay: number;
  readonly sustain: number;
  readonly release: number;
}

/** Two wavetables: the sustaining body, and the part that fades after the attack. */
export interface VoiceTables {
  spec: VoiceSpec;
  body: Float32Array;
  bright: Float32Array;
}

export function buildVoice(spec: VoiceSpec): VoiceTables {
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
  voice: VoiceTables,
  frequency: number,
  duration: number,
  velocity: number,
  sampleRate: number,
): void {
  const { spec, body, bright } = voice;
  const step = (frequency * TABLE_SIZE) / sampleRate;
  const attackSamples = Math.max(1, Math.round(spec.attack * sampleRate));
  const decaySamples = Math.max(1, Math.round(spec.decay * sampleRate));
  const holdSamples = Math.max(attackSamples, Math.round(duration * sampleRate));
  const releaseSamples = Math.max(1, Math.round(spec.release * sampleRate));
  const total = Math.min(holdSamples + releaseSamples, out.length - offset);
  if (total <= 0) return;

  // Per-sample multipliers, so the envelope costs one multiply each.
  const decayCoefficient = Math.exp(-4 / decaySamples);
  const releaseCoefficient = Math.exp(-5 / releaseSamples);
  const brightCoefficient = Math.exp(-1 / Math.max(1, spec.brightDecay * sampleRate));

  let phase = 0;
  let envelope = 0;
  let brightness = 1;
  const sustain = spec.sustain;

  for (let i = 0; i < total; i++) {
    if (i < attackSamples) {
      envelope = i / attackSamples;
    } else if (i < holdSamples) {
      envelope = sustain + (envelope - sustain) * decayCoefficient;
    } else {
      envelope *= releaseCoefficient;
    }
    brightness *= brightCoefficient;

    const index = phase | 0;
    const frac = phase - index;
    const a = index & TABLE_MASK;
    const b = (index + 1) & TABLE_MASK;
    const sample = (body[a] + (body[b] - body[a]) * frac)
      + (bright[a] + (bright[b] - bright[a]) * frac) * brightness;

    out[offset + i] += sample * envelope * velocity;

    phase += step;
    if (phase >= TABLE_SIZE) phase -= TABLE_SIZE;
  }
}

/* ------------------------------------------------------------ the presets */

/**
 * Electric piano. A strong fundamental with a quiet upper structure that dies
 * away in a fifth of a second, which is the tine being struck.
 */
export const KEYS_VOICE: VoiceSpec = {
  partials: [1, 0.3, 0.14, 0.07, 0.05, 0.03, 0.018, 0.01],
  brightFrom: 3,
  brightDecay: 0.22,
  attack: 0.004,
  decay: 1.6,
  sustain: 0.1,
  release: 1.1,
};

/** Lead: soft and hollow, closer to a whistle than a saw. */
export const MELODY_VOICE: VoiceSpec = {
  partials: [1, 0.14, 0.09, 0.03, 0.015],
  brightFrom: 2,
  brightDecay: 0.12,
  attack: 0.018,
  decay: 0.9,
  sustain: 0.25,
  release: 0.7,
};

/** Bass: nearly a sine, with just enough second harmonic to hear on a phone. */
export const BASS_VOICE: VoiceSpec = {
  partials: [1, 0.22, 0.06, 0.02],
  brightFrom: 2,
  brightDecay: 0.09,
  attack: 0.012,
  decay: 0.7,
  sustain: 0.45,
  release: 0.45,
};
