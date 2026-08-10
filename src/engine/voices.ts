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
}

/**
 * Additive: a fixed harmonic series, with the upper partials fading shortly
 * after the attack. Good for struck and plucked things.
 */
export interface WavetableVoice extends VoiceCommon {
  kind: "wavetable";
  readonly envelope: Envelope;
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
  readonly envelope: Envelope;
  /** Modulator frequency as a multiple of the note. Non-integers go bell-like. */
  readonly harmonicity: number;
  /** How far the modulator bends the carrier at the start of the note, in radians. */
  readonly index: number;
  /** Seconds for the modulation to fall away. Short is a strike, long is a drone. */
  readonly indexDecay: number;
  /** Index the modulation settles to, as a fraction of `index`. */
  readonly indexSustain: number;
}

/**
 * Karplus-Strong: a noise burst circulating in a delay line one period long,
 * losing its high partials a little on every trip round.
 *
 * It sounds like a physical string because it approximately is one — the delay
 * line is the string, the averaging filter is the energy the string loses to
 * the air and the bridge, and the burst is the pluck. Forty lines of arithmetic
 * gets nylon guitar, harp, kalimba, koto and muted electric, none of which any
 * amount of additive or FM tinkering was going to reach.
 *
 * Three numbers carry the instrument:
 *
 *  - `brightness` is how much top end is in the pluck itself, which is most of
 *    the difference between a fingernail and a thumb.
 *  - `damping` is how much of the string's energy survives one trip round, so
 *    it is how long the note rings.
 *  - `pickPosition` notches out the harmonics that have a node where the string
 *    was plucked. Half way along is hollow, near the bridge is nasal and thin.
 *    This is a real string's geometry, not an effect bolted on afterwards.
 */
export interface PluckVoice extends VoiceCommon {
  kind: "pluck";
  /** High-frequency content in the excitation. 0 is a thumb, 1 is a fingernail. */
  readonly brightness: number;
  /**
   * Loop gain per *period*, not per sample. 0.99 sustains like a harp, 0.90 is
   * a muted thumb pluck. Per period rather than per sample so that a note an
   * octave up rings for the same length of time instead of a quarter as long.
   */
  readonly damping: number;
  /** Where the string was plucked, as a fraction of its length. 0.5 hollow, 0.1 nasal. */
  readonly pickPosition: number;
  /**
   * Seconds of ring-out to allow. A cap, not a decay time: a low note at
   * `damping` 0.99 would otherwise ring for twelve seconds and make every
   * mixing window in the graph that much larger.
   */
  readonly maxTail: number;
}

export type VoiceSpec = WavetableVoice | FmVoice | PluckVoice;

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

  if (spec.kind === "pluck") {
    return {
      id: spec.id,
      // A plucked string does not stop when the finger lifts, so the whole note
      // lives in the tail rather than in a hold plus a release.
      tail: spec.maxTail,
      render: (out, offset, note, rng) => renderPluck(out, offset, spec, note, rng),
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

/**
 * The excitation: a noise burst, dulled to taste and notched at the pick point.
 *
 * Normalised to unit peak so that `velocity` means the same thing whatever the
 * brightness and pick position do to the burst's amplitude on the way through.
 */
function pluckBurst(
  spec: PluckVoice,
  length: number,
  rng: Rng,
  frequency: number,
  sampleRate: number,
): Float32Array {
  const white = new Float32Array(length);
  for (let i = 0; i < length; i++) white[i] = rng() * 2 - 1;

  /*
   * Brightness adds top end rather than taking it away.
   *
   * Lowpassing the noise and renormalising, which is the obvious reading of the
   * algorithm, makes brightness a volume control: energy pushed up into the
   * high partials is destroyed by the loop filter within a few tens of
   * milliseconds, so renormalising on total energy leaves a bright pluck 13 dB
   * quieter than a dull one and, measured, not even reliably brighter.
   *
   * So: split the noise into a core that always survives and the top above it,
   * and let brightness scale only the top. The corner sits at twice the note,
   * so the core is the fundamental and the octave above whatever is being
   * played — at a fixed corner a high note would have no core at all.
   */
  const corner = 1 - Math.exp(-2 * Math.PI * Math.min(0.45, (2 * frequency) / sampleRate));
  const core = new Float32Array(length);
  let low = 0;
  // Twice round the circle, keeping the second lap. This buffer is a loop, not
  // a line: filtered from a standing start it ends somewhere other than where
  // it begins, and that step is broadband, identical at every brightness, and
  // loud enough to hide most of what this parameter does.
  for (let lap = 0; lap < 2; lap++) {
    for (let i = 0; i < length; i++) {
      low += corner * (white[i] - low);
      if (lap === 1) core[i] = low;
    }
  }

  const brightness = clamp01(spec.brightness);
  const mixed = new Float32Array(length);
  for (let i = 0; i < length; i++) mixed[i] = core[i] + brightness * (white[i] - core[i]);

  // Comb at the pick point. A string plucked a tenth of the way along cannot
  // excite the harmonics with a node there, and those missing harmonics are
  // what makes it sound nasal.
  const pick = Math.min(length - 1, Math.max(1, Math.round(length * clamp01(spec.pickPosition))));
  const burst = new Float32Array(length);
  for (let i = 0; i < length; i++) burst[i] = mixed[i] - mixed[(i - pick + length) % length];

  // Level is set by the part of the burst that survives the loop, so that
  // velocity means the same thing at every brightness and pick position.
  let sum = 0;
  let settled = 0;
  for (let lap = 0; lap < 2; lap++) {
    for (let i = 0; i < length; i++) {
      settled += corner * (burst[i] - settled);
      if (lap === 1) sum += settled * settled;
    }
  }
  const level = Math.sqrt(sum / length);
  if (level > 0) for (let i = 0; i < length; i++) burst[i] /= level * 4;
  return burst;
}

function clamp01(value: number): number {
  return value < 0 ? 0 : value > 1 ? 1 : value;
}

function renderPluck(
  out: Float32Array,
  offset: number,
  spec: PluckVoice,
  note: NoteRequest,
  rng: Rng,
): void {
  const { sampleRate } = note;
  const loop = sampleRate / note.frequency;
  if (!Number.isFinite(loop) || loop < 4) return;

  /*
   * Tuning.
   *
   * The loop has to delay by exactly one period. The averaging filter already
   * contributes half a sample, so the delay line and an allpass have to supply
   * the rest between them. Rounding the delay line to a whole number of samples
   * and leaving it there — which is what the textbook version does — quantises
   * the pitch, and the error grows as the note falls: at 44.1 kHz a low E comes
   * out several cents sharp, which reads as the bass and the pluck disagreeing
   * rather than as anything being out of tune.
   *
   * A first-order allpass supplies the fraction. Its coefficient is chosen so
   * the fractional delay lands in [0.5, 1.5), where the filter's phase response
   * is close enough to linear across the audible partials to be worth having.
   */
  const wanted = loop - 0.5;
  const n = Math.max(2, Math.floor(wanted - 0.5));
  const fraction = wanted - n;
  const allpass = (1 - fraction) / (1 + fraction);

  // Damping is per period; the loop runs per sample.
  const damping = Math.min(0.9999, Math.max(0.01, spec.damping));
  const perSample = Math.pow(damping, 1 / loop);

  // Periods to fall 60 dB, converted to seconds and capped.
  const naturalSeconds = (Math.log(1e-3) / Math.log(damping)) * (loop / sampleRate);
  const seconds = Math.min(spec.maxTail, naturalSeconds);
  const total = Math.min(Math.round(seconds * sampleRate), out.length - offset);
  if (total <= 0) return;

  const line = pluckBurst(spec, n, rng, note.frequency, sampleRate);
  const velocity = note.velocity;

  // Fade the last twenty milliseconds. If the string has already died away this
  // is inaudible; if `maxTail` cut it short, it is the difference between a
  // note ending and a click.
  const fade = Math.min(total, Math.round(0.02 * sampleRate));
  const fadeFrom = total - fade;

  let index = 0;
  let previous = 0;
  let lastFiltered = 0;
  let lastAllpassed = 0;

  for (let i = 0; i < total; i++) {
    const sample = line[index];
    const gain = i < fadeFrom ? 1 : 0.5 + 0.5 * Math.cos((Math.PI * (i - fadeFrom)) / fade);
    out[offset + i] += sample * velocity * gain;

    // The string loses its top end a little on every trip round. This one
    // filter is the whole reason the sound evolves instead of just repeating.
    const filtered = perSample * 0.5 * (sample + previous);
    previous = sample;

    const allpassed = allpass * filtered + lastFiltered - allpass * lastAllpassed;
    lastFiltered = filtered;
    lastAllpassed = allpassed;

    line[index] = allpassed;
    index = index + 1 === n ? 0 : index + 1;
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

/**
 * Harp: barely damped, plucked with a fingernail half way along the string.
 * Rings for seconds and keeps its top end while it does.
 */
export const PLUCK_HARP: PluckVoice = {
  id: "pluck-harp",
  kind: "pluck",
  brightness: 0.8,
  damping: 0.99,
  pickPosition: 0.5,
  maxTail: 6,
};

/**
 * Muted thumb pluck: heavily damped, caught near the bridge. Nasal, short, and
 * about as far from the harp as two numbers can put it.
 */
export const PLUCK_MUTED: PluckVoice = {
  id: "pluck-muted",
  kind: "pluck",
  brightness: 0.55,
  damping: 0.9,
  pickPosition: 0.1,
  maxTail: 1.5,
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
  KEYS_VOICE, KEYS_FM_VOICE, FM_HOLLOW, FM_WOODY, FM_BELL, FM_GLASS,
  PLUCK_HARP, PLUCK_MUTED, MELODY_VOICE, BASS_VOICE,
];
