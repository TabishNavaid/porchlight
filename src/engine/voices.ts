/**
 * The melodic voices, rendered in JavaScript rather than as Web Audio nodes.
 *
 * This is a deliberate departure from the obvious design, made for a measured
 * reason. Chrome's OfflineAudioContext keeps charging for a source node every
 * render quantum after it has finished playing, and Tone.js creates a fresh
 * oscillator per note. A sixty-minute track is roughly ten thousand notes, so
 * render time grows with the square of the segment length: the synths alone
 * cost more than six seconds per minute of audio, against a budget of about
 * two.
 *
 * Writing the notes into a buffer instead makes the cost proportional to the
 * notes actually sounding. Tone still owns everything downstream (buses,
 * ducking, filter, tape wow, reverb, delay) because native code is good at
 * those and there is one of each.
 *
 * A note on FM. Tone's FM synth is expensive because it uses two oscillator
 * *nodes* and a modulation envelope per voice, which is a property of the node
 * graph rather than of the technique. Written out here, an FM voice costs two
 * table lookups per sample against the wavetable's two, so the engine offers
 * both and a style pack chooses.
 *
 * Because a voice is per-sample arithmetic rather than a node, twenty of them
 * cost about what three do, which is what lets the engine afford a different
 * set of instruments per style pack.
 */

import { getRecording, RECORDING_RATE, type Recording } from "./recordings";
import { mulberry32, type Rng } from "./rng";
import { biquadInPlace } from "./samples";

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
 * It sounds like a physical string because it approximately is one: the delay
 * line is the string, the averaging filter is the energy the string loses to
 * the air and the bridge, and the burst is the pluck. Forty lines of arithmetic
 * gets nylon guitar, harp, kalimba, koto and muted electric, none of which
 * additive or FM synthesis reaches.
 *
 * Three numbers carry the instrument:
 *
 *  - `brightness` is how much top end is in the pluck itself, which is most of
 *    the difference between a fingernail and a thumb.
 *  - `damping` is how much of the string's energy survives one trip round, so
 *    it is how long the note rings.
 *  - `pickPosition` notches out the harmonics that have a node where the string
 *    was plucked. Half way along is hollow, near the bridge is nasal and thin.
 *    This is a real string's geometry rather than an effect bolted on after.
 */
export interface PluckVoice extends VoiceCommon {
  kind: "pluck";
  /** High-frequency content in the excitation. 0 is a thumb, 1 is a fingernail. */
  readonly brightness: number;
  /**
   * Loop gain per *period* rather than per sample. 0.99 sustains like a harp,
   * 0.90 is a muted thumb pluck. Per period, so that a note an octave up rings
   * for the same length of time instead of a quarter as long.
   */
  readonly damping: number;
  /** Where the string was plucked, as a fraction of its length. 0.5 hollow, 0.1 nasal. */
  readonly pickPosition: number;
  /**
   * Seconds of ring-out to allow. A cap rather than a decay time: a low note at
   * `damping` 0.99 would otherwise ring for twelve seconds and make every
   * mixing window in the graph that much larger.
   */
  readonly maxTail: number;
}

/**
 * Modal: a bank of resonators, struck once.
 *
 * A struck bar has no harmonic series. Its modes sit wherever the geometry of
 * the bar puts them (a marimba's second mode is 3.9 times its first) and that
 * ratio set *is* the material. Wood, metal and glass differ by these numbers
 * before they differ by anything else, which is why one voice covers marimba,
 * vibraphone, kalimba and bell.
 *
 * Each mode is a two-pole resonator hit by the same short exciter, which is the
 * physical picture: one strike, many things ringing at once, each losing energy
 * at its own rate.
 *
 * `decays` is the parameter that gets left out, and leaving it out is what
 * makes a modal voice sound synthetic. Real bars shed their high modes far
 * faster than their fundamental, and a marimba's ninth-partial ring is gone in
 * a tenth of the time the body takes. Give every mode the same decay and the
 * result is a chord of sine waves.
 */
export interface ModalVoice extends VoiceCommon {
  kind: "modal";
  /** Mode frequencies as multiples of the note. The first is 1. */
  readonly ratios: readonly number[];
  /** Level of each mode at the strike. Same length as `ratios`. */
  readonly amplitudes: readonly number[];
  /** Seconds to -60 dB for each mode. Must fall as the ratios rise. */
  readonly decays: readonly number[];
  /**
   * How hard and how broad the strike is.
   *
   * `strikeMs` is the exciter's length: a short one excites every mode evenly,
   * a longer one favours the lower modes, which is the difference between a
   * hard mallet and a soft one. `strikeNoise` mixes noise into the impulse; at
   * zero it is a pure click and the bar rings cleanly, higher and there is wood
   * or felt in the hit.
   */
  readonly strikeMs: number;
  readonly strikeNoise: number;
  /**
   * The mallet, which is separate from the bar.
   *
   * A struck bar has two sources and the resonator bank is only one of them.
   * The other is the object doing the striking: a broadband click, two to eight
   * milliseconds, that carries most of what identifies the instrument in the
   * first twenty. Without it the modal voices measure 26 to 28 dB down on the
   * FM tine through 3 to 8 kHz and 22 dB down above that, with a centroid of
   * 511 Hz against the tine's 1474, which is an instrument with no attack.
   *
   * It cannot be recovered from the modes. The upper partials are deliberately
   * steep, so by the time they would supply any top they are already gone, and
   * slowing them to fix the attack would make the bar wrong to fix the mallet.
   * So it is its own burst, filtered and levelled per instrument: a hard wood
   * mallet on rosewood is brighter and shorter than a felt hammer on metal, and
   * a thumb is neither.
   */
  readonly mallet: {
    /** Level relative to the resonator output, before the voice trim. */
    readonly level: number;
    /** Band centre of the burst, Hz. Brightness of the striking object. */
    readonly centreHz: number;
    /** Band width as a Q. Higher is more of a tick, lower more of a thud. */
    readonly q: number;
    /** Length of the burst, milliseconds. Two to eight. */
    readonly ms: number;
  };
  /** Slow output tremolo, as a vibraphone's rotating discs do. 0 depth is off. */
  readonly tremoloHz: number;
  readonly tremoloDepth: number;
  /** Cap on ring-out, seconds. Same role as the pluck's `maxTail`. */
  readonly maxTail: number;
}

/**
 * Subtractive pad: several detuned oscillators behind a filter with a life of
 * its own.
 *
 * The two envelopes must not agree. A pad whose cutoff opens as its amplitude
 * opens reads as a synth preset: the filter sweep is heard as part of the note,
 * one gesture per chord, and it stops sounding like a pad as soon as a listener
 * notices it. A real one has a slow amplitude swell and a filter that is
 * already somewhere else in its own cycle when the chord arrives, so no two
 * chords are coloured the same way. That is why the filter runs off
 * `NoteRequest.time`, which is absolute track seconds, rather than off the note.
 *
 * The detuning is the other half. Three to seven copies a few cents apart beat
 * against each other at a rate set by the spread, which is what fills the sound
 * out; one oscillator through the same filter is thin however it is filtered.
 */
export interface PadVoice extends VoiceCommon {
  kind: "pad";
  /** How many detuned copies. Three to seven. */
  readonly oscillators: number;
  /** Total spread across the stack, in cents. */
  readonly detuneCents: number;
  readonly wave: "saw" | "triangle";
  /** Seconds to full amplitude. One to three: this is the swell. */
  readonly ampAttack: number;
  readonly ampRelease: number;
  /** Cutoff drift, in Hz, and the period of its own slow cycle. */
  readonly filterBaseHz: number;
  readonly filterRangeHz: number;
  readonly filterCycleSeconds: number;
  /** Resonance drift, on a period deliberately unrelated to the cutoff's. */
  readonly resonanceBase: number;
  readonly resonanceRange: number;
  readonly resonanceCycleSeconds: number;
  readonly maxTail: number;
}

/**
 * Formant: a buzzing source through three fixed resonances, drifting between
 * two vowels.
 *
 * What makes something read as a voice rather than as a filtered saw is that
 * the formants do not move with the pitch (a soprano and a bass singing "ah"
 * put energy in the same places) and that they move *slowly on their own*, the
 * way a mouth changes shape. A static formant filter sounds like an effect. The
 * drift between two vowels over eight to sixteen bars is the instrument.
 *
 * Formant frequencies in Hz: ah 730/1090/2440, oo 300/870/2240, ee
 * 270/2290/3010.
 */
export interface FormantVoice extends VoiceCommon {
  kind: "formant";
  /** The two vowels it moves between, as three formant frequencies each. */
  readonly vowelA: readonly [number, number, number];
  readonly vowelB: readonly [number, number, number];
  /** Seconds for one full round trip between them. Eight to sixteen bars. */
  readonly driftSeconds: number;
  /** Resonance of each formant. Higher is more nasal, more obviously a vowel. */
  readonly formantQ: number;
  /** Relative level of the three formants. */
  readonly formantGains: readonly [number, number, number];
  /** Breath mixed into the source, 0-1. A voice is not a pure oscillator. */
  readonly breath: number;
  readonly ampAttack: number;
  readonly ampRelease: number;
  readonly maxTail: number;
}

/** Every voice that is computed rather than recorded. */
export type ComputedVoice =
  | WavetableVoice | FmVoice | PluckVoice | ModalVoice | PadVoice | FormantVoice;

/**
 * A recording of a real instrument.
 *
 * One recorded note every few semitones, played faster or slower to reach the
 * ones between. It is the only voice here that is not arithmetic, and it is
 * here because arithmetic gets the notes right and misses the instrument: the
 * hammer, the wood, the finger on the string.
 *
 * The recording is looked up when the graph is built. If nobody has loaded it,
 * because the file failed to arrive or because this is a test that never asked,
 * the voice plays `standIn` instead, so a missing file costs realism and
 * nothing else.
 */
export interface SampledVoice extends VoiceCommon {
  kind: "sampled";
  /** Which recording: an id `recordings.ts` knows. */
  recording: string;
  /** Seconds to fade in. The recording has its own attack; this only stops a click. */
  attack: number;
  /** Seconds a note takes to die away once it is let go. */
  release: number;
  /**
   * Whether the note rings on after it is let go. True for anything struck or
   * plucked with nothing to damp it: a kalimba, a marimba, a harp.
   */
  ringsOn: boolean;
  /** How much darker a soft note is than a hard one, 0 to 1. A real instrument's is not zero. */
  soften: number;
  /** Longest a note can sound past its hold, in seconds. */
  maxTail: number;
  /** What to play when the recording is not there. */
  standIn: ComputedVoice;
}

export type VoiceSpec = ComputedVoice | SampledVoice;

/** One note, as a voice sees it. */
export interface NoteRequest {
  frequency: number;
  /** Seconds the note is held down, before any ring-out. */
  duration: number;
  /** 0-1, already multiplied by the part's fader. */
  velocity: number;
  sampleRate: number;
  /**
   * Absolute seconds from the start of the track, for anything that must not
   * restart per note.
   *
   * A pad's filter is the case this exists for. If its cutoff sweep begins when
   * a note begins, the sweep is heard as part of the note and the result reads
   * as a synth preset. The whole character of a pad is that the filter is
   * somewhere else in its own cycle each time a chord arrives. Phase-locking to
   * track time also keeps a chunked render identical to a continuous one, which
   * is the same reason the graph's own LFOs take a phase rather than a start.
   *
   * Defaults to 0 for callers that have no clock, which costs them only the
   * drift they were not using.
   */
  time?: number;
}

/**
 * The contract between an instrument and the mixer.
 *
 * A voice writes samples into a buffer someone else owns. It gets no nodes, no
 * context and no state that survives the call, which is what keeps a voice
 * cheap enough that a style pack can have its own set of them.
 *
 * `rng` is deterministic in (seed, bar, part, note index); see `noteRng`. A
 * voice that needs noise, and a plucked string does, must take it from there
 * rather than from `Math.random`, or two renders of the same bar stop matching.
 */
export interface Voice {
  readonly id: string;
  /**
   * Seconds a note keeps sounding past the end of its hold.
   *
   * The mixer sizes its working buffer from the longest tail in the graph. A
   * voice that under-reports gets truncated, and truncated at a different point
   * either side of a segment join, because the two sides tile their windows
   * differently, which gives a click rather than a shortened note.
   */
  readonly tail: number;
  render(out: Float32Array, offset: number, note: NoteRequest, rng: Rng): void;
}

/**
 * One note, rendered at build time purely to find out how loud a voice is.
 *
 * A4 for a second at full velocity. The seed is fixed and local, so calibrating
 * consumes nothing from the note streams and cannot move a single sample of the
 * music.
 */
const CALIBRATION_NOTE: NoteRequest = {
  frequency: 220,
  duration: 1,
  velocity: 1,
  sampleRate: 44100,
};

/**
 * Energy per second of the default keys voice, at the calibration note.
 *
 * Every voice is trimmed to this. Peak-normalising per note, which is what the
 * pluck and the modal renderer do internally and rightly for headroom, says
 * nothing about how loud a voice *is*: a marimba whose partials are gone in a
 * tenth of a second and a bell that rings for three can share a peak and sit
 * 6 dB apart, which is what they measure at (-18.0 against -15.5 dBFS, with the
 * FM tine 6.4 dB above the marimba). Swapping a voice would then swap the
 * perceived level of the part for reasons unrelated to the music, and whatever
 * a pack does next has to fight that.
 *
 * The default keys voice is the reference because the mix was balanced against
 * it. Untrimmed, the library spans 12.6 dB: pluck-harp 4.06 dB above it, the
 * marimba 8.56 dB below. Set this to 0 to disable the trim and re-measure.
 */
const REFERENCE_VOICE_ENERGY = 0.11073;

function calibrationGain(voice: Voice): number {
  // A reference of zero means "leave every voice alone", which is how the
  // reference is measured without the trim measuring its own output.
  if (REFERENCE_VOICE_ENERGY <= 0) return 1;

  const frames = Math.ceil(
    (CALIBRATION_NOTE.duration + voice.tail) * CALIBRATION_NOTE.sampleRate,
  );
  const scratch = new Float32Array(frames);
  voice.render(scratch, 0, CALIBRATION_NOTE, mulberry32(0x9e3779b9));

  let sum = 0;
  for (let i = 0; i < scratch.length; i++) sum += scratch[i] * scratch[i];
  const perSecond = sum / CALIBRATION_NOTE.sampleRate;
  if (perSecond <= 0) return 1;

  // Bounded: a voice that measures absurdly quiet is a bug, and a 20 dB
  // automatic boost would bury the bug under a gain stage.
  return Math.min(4, Math.max(0.25, Math.sqrt(REFERENCE_VOICE_ENERGY / perSecond)));
}

/** Wrap a voice so every note it writes is trimmed to the common reference. */
function levelled(voice: Voice): Voice {
  const gain = calibrationGain(voice);
  if (Math.abs(gain - 1) < 0.005) return voice;
  return {
    id: voice.id,
    tail: voice.tail,
    render: (out, offset, note, rng) => {
      const before = offset;
      const length = Math.min(
        out.length - offset,
        Math.ceil((note.duration + voice.tail) * note.sampleRate),
      );
      if (length <= 0) return;
      // Render into scratch so the trim cannot touch anyone else's samples.
      const scratch = new Float32Array(length);
      voice.render(scratch, 0, note, rng);
      for (let i = 0; i < length; i++) out[before + i] += scratch[i] * gain;
    },
  };
}

/**
 * Play one note of a recording.
 *
 * The nearest recorded note is read faster or slower to land on the pitch
 * asked for: the measured pitch of the recording, not its nominal one, so a
 * tine that was recorded a quarter-tone flat still comes out in tune. Reading
 * between samples uses a curve through four of them rather than a straight
 * line through two, which is the difference between a piano and a piano heard
 * down a telephone once it has been moved a few semitones.
 *
 * A soft note is also a darker one. On a real instrument that is physics; here
 * it is a gentle lowpass that opens with velocity, and without it a quiet
 * chord is a loud chord turned down, which is exactly what a sampler sounds
 * like when it sounds like a sampler.
 */
function renderSampled(
  out: Float32Array,
  offset: number,
  spec: SampledVoice,
  recording: Recording,
  note: NoteRequest,
): void {
  const target = 69 + 12 * Math.log2(note.frequency / 440);
  let zone = recording.zones[0];
  for (const candidate of recording.zones) {
    if (Math.abs(candidate.midi - target) < Math.abs(zone.midi - target)) zone = candidate;
  }
  const data = zone.data;
  const step = (RECORDING_RATE / note.sampleRate) * Math.pow(2, (target - zone.midi) / 12);

  const sr = note.sampleRate;
  const hold = Math.round(note.duration * sr);
  const length = Math.min(
    out.length - offset,
    Math.ceil((note.duration + spec.maxTail) * sr),
    Math.floor((data.length - 2) / step),
  );
  if (length <= 0) return;

  const attack = Math.max(1, Math.round(spec.attack * sr));
  // Down sixty decibels over the release time.
  const fall = Math.pow(10, -3 / Math.max(1, spec.release * sr));
  // Brighter with velocity. Fully open is past anything the recording holds.
  const openness = Math.min(1, note.velocity * 1.8);
  const cutoff = 11000 - spec.soften * 8200 * (1 - openness);
  const smooth = 1 - Math.exp((-2 * Math.PI * cutoff) / sr);

  let level = note.velocity;
  let filtered = 0;
  for (let i = 0; i < length; i++) {
    const position = i * step;
    const index = position | 0;
    const t = position - index;
    const a = index > 0 ? data[index - 1] : data[index];
    const b = data[index];
    const c = data[index + 1];
    const d = index + 2 < data.length ? data[index + 2] : c;
    // Catmull-Rom: the curve through b and c that agrees with a and d about its slope.
    const sample = b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));

    filtered += (sample - filtered) * smooth;
    if (!spec.ringsOn && i >= hold) level *= fall;
    out[offset + i] += filtered * level * (i < attack ? i / attack : 1);
    if (level < 1e-5) break;
  }
}

/** Build a voice from its spec. Once per graph, never per note. */
export function buildVoice(spec: VoiceSpec): Voice {
  return levelled(buildVoiceRaw(spec));
}

function buildVoiceRaw(spec: VoiceSpec): Voice {
  if (spec.kind === "sampled") {
    const recording = getRecording(spec.recording);
    // Not loaded: the computed stand-in, under this voice's name.
    if (!recording || recording.zones.length === 0) return { ...buildVoiceRaw(spec.standIn), id: spec.id };
    return {
      id: spec.id,
      tail: spec.maxTail,
      render: (out, offset, note) => renderSampled(out, offset, spec, recording, note),
    };
  }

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

  if (spec.kind === "pad") {
    return {
      id: spec.id,
      tail: spec.maxTail,
      render: (out, offset, note, rng) => renderPad(out, offset, spec, note, rng),
    };
  }

  if (spec.kind === "formant") {
    return {
      id: spec.id,
      tail: spec.maxTail,
      render: (out, offset, note, rng) => renderFormant(out, offset, spec, note, rng),
    };
  }

  if (spec.kind === "modal") {
    return {
      id: spec.id,
      // Same as a pluck: a struck bar ignores the key being released.
      tail: spec.maxTail,
      render: (out, offset, note, rng) => renderModal(out, offset, spec, note, rng),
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
   * played. At a fixed corner a high note would have no core at all.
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

/**
 * Strike a bank of resonators and let them ring.
 *
 * Each mode is a two-pole resonator: `y = x + 2r·cos(w)·y[-1] - r²·y[-2]`. Fed
 * an impulse it produces a decaying sinusoid at `w`, losing 60 dB over the
 * mode's own decay time, which is a struck bar's physics written out in three
 * multiplies. The same exciter goes into every mode, because a bar is hit once.
 *
 * Modes above Nyquist are skipped rather than aliased. A bell's 8.93 ratio on a
 * high note is past 20 kHz, and folding it back would put a whistle exactly
 * where the instrument is supposed to be silent.
 */
function renderModal(
  out: Float32Array,
  offset: number,
  spec: ModalVoice,
  note: NoteRequest,
  rng: Rng,
): void {
  const { sampleRate } = note;
  const nyquist = sampleRate * 0.5;

  const length = Math.min(
    out.length - offset,
    Math.ceil((note.duration + spec.maxTail) * sampleRate),
  );
  if (length <= 0) return;

  /**
   * The exciter. A short burst, noise mixed into it to taste, shaped so it
   * starts instantly and is gone in a few milliseconds. Its length is what a
   * mallet's hardness is: brief excites every mode alike, longer rolls off the
   * high ones before they get going.
   */
  const strike = Math.max(1, Math.round((spec.strikeMs / 1000) * sampleRate));
  const exciter = new Float32Array(strike);
  for (let i = 0; i < strike; i++) {
    const shape = 1 - i / strike;
    const noise = rng() * 2 - 1;
    exciter[i] = (1 - spec.strikeNoise + spec.strikeNoise * noise) * shape * shape;
  }

  const count = spec.ratios.length;
  const y1 = new Float64Array(count);
  const y2 = new Float64Array(count);
  const coefA = new Float64Array(count);
  const coefB = new Float64Array(count);
  const gain = new Float64Array(count);
  let live = 0;

  for (let m = 0; m < count; m++) {
    const freq = note.frequency * spec.ratios[m];
    if (freq >= nyquist * 0.98) continue;
    const w = (2 * Math.PI * freq) / sampleRate;
    // Ten to the minus three per T60 is a 60 dB fall over that many seconds.
    const r = Math.pow(10, -3 / (Math.max(0.01, spec.decays[m]) * sampleRate));
    coefA[m] = 2 * r * Math.cos(w);
    coefB[m] = -(r * r);
    // Resonator gain rises with Q; normalising by (1 - r) keeps a long mode
    // from arriving thirty decibels louder than a short one.
    gain[m] = spec.amplitudes[m] * (1 - r);
    live++;
  }
  if (live === 0) return;

  /**
   * The mallet. Drawn unconditionally, even at zero level, so that changing an
   * instrument's attack cannot shift the noise every later note is given.
   */
  const malletLength = Math.max(1, Math.round((spec.mallet.ms / 1000) * sampleRate));
  const mallet = new Float32Array(malletLength);
  for (let i = 0; i < malletLength; i++) mallet[i] = rng() * 2 - 1;
  biquadInPlace(mallet, "bandpass", spec.mallet.centreHz, spec.mallet.q, sampleRate);
  for (let i = 0; i < malletLength; i++) {
    // Instant on, gone by the end of the burst. A mallet is not an envelope.
    const shape = 1 - i / malletLength;
    mallet[i] *= shape * shape;
  }

  const tremolo = spec.tremoloDepth > 0;
  const tremoloStep = (2 * Math.PI * spec.tremoloHz) / sampleRate;
  let peak = 0;
  const scratch = new Float32Array(length);

  for (let i = 0; i < length; i++) {
    const x = i < strike ? exciter[i] : 0;
    let sum = 0;
    for (let m = 0; m < count; m++) {
      if (gain[m] === 0) continue;
      const y = gain[m] * x + coefA[m] * y1[m] + coefB[m] * y2[m];
      y2[m] = y1[m];
      y1[m] = y;
      sum += y;
    }
    if (tremolo) {
      sum *= 1 - spec.tremoloDepth + spec.tremoloDepth * (0.5 + 0.5 * Math.cos(tremoloStep * i));
    }
    // The mallet sits outside the tremolo: the discs modulate the ringing bar,
    // not the sound of being hit.
    if (i < malletLength) sum += mallet[i] * spec.mallet.level;
    scratch[i] = sum;
    const a = Math.abs(sum);
    if (a > peak) peak = a;
  }

  // The resonator's output level depends on where the modes land relative to
  // the sample rate, so it is normalised here rather than trusted.
  const scale = peak > 0 ? (note.velocity * 0.9) / peak : 0;
  for (let i = 0; i < length; i++) out[offset + i] += scratch[i] * scale;
}


/* ------------------------------------------------------------- sustain voices */

/**
 * Topology-preserving state-variable lowpass, one sample at a time.
 *
 * Chosen over a biquad because its cutoff and resonance can be changed every
 * sample without the filter blowing up or clicking, which is the entire point
 * here: the cutoff is never still.
 */
interface SvfState { ic1: number; ic2: number }

function svfLowpass(state: SvfState, x: number, cutoffHz: number, q: number, sr: number): number {
  const g = Math.tan((Math.PI * Math.min(cutoffHz, sr * 0.45)) / sr);
  const k = 1 / Math.max(0.5, q);
  const a1 = 1 / (1 + g * (g + k));
  const a2 = g * a1;
  const v1 = a1 * state.ic1 + a2 * (x - state.ic2);
  const v2 = state.ic2 + g * v1;
  state.ic1 = 2 * v1 - state.ic1;
  state.ic2 = 2 * v2 - state.ic2;
  return v2;
}

/** Naive saw, corrected at the discontinuity so a sustained pad does not alias. */
function polyBlepSaw(phase: number, increment: number): number {
  let value = 2 * phase - 1;
  if (phase < increment) {
    const t = phase / increment;
    value -= t + t - t * t - 1;
  } else if (phase > 1 - increment) {
    const t = (phase - 1) / increment;
    value -= t * t + t + t + 1;
  }
  return value;
}

function triangleAt(phase: number): number {
  return phase < 0.5 ? 4 * phase - 1 : 3 - 4 * phase;
}

/** Attack-hold-release, the amplitude side only. Nothing else reads this. */
function sustainEnvelope(t: number, duration: number, attack: number, release: number): number {
  if (t < 0) return 0;
  const open = attack > 0 ? Math.min(1, t / attack) : 1;
  if (t <= duration) return open;
  const fading = Math.exp(-(t - duration) / Math.max(0.01, release / 4.6));
  return open * fading;
}

function renderPad(
  out: Float32Array,
  offset: number,
  spec: PadVoice,
  note: NoteRequest,
  rng: Rng,
): void {
  const sr = note.sampleRate;
  const length = Math.min(out.length - offset, Math.ceil((note.duration + spec.maxTail) * sr));
  if (length <= 0) return;

  const count = Math.max(1, Math.min(9, Math.round(spec.oscillators)));
  const phases = new Float64Array(count);
  const increments = new Float64Array(count);
  for (let i = 0; i < count; i++) {
    // Spread symmetrically about the note, and start each copy somewhere of its
    // own so the stack does not begin in phase and thump.
    const position = count === 1 ? 0 : i / (count - 1) - 0.5;
    const cents = position * spec.detuneCents;
    increments[i] = (note.frequency * Math.pow(2, cents / 1200)) / sr;
    phases[i] = rng();
  }

  const state: SvfState = { ic1: 0, ic2: 0 };
  const start = note.time ?? 0;
  const filterRate = (2 * Math.PI) / Math.max(0.5, spec.filterCycleSeconds);
  const resRate = (2 * Math.PI) / Math.max(0.5, spec.resonanceCycleSeconds);
  const scale = (note.velocity * 0.9) / count;

  for (let i = 0; i < length; i++) {
    const t = i / sr;
    // Absolute track seconds. The filter does not know a note started.
    const clock = start + t;

    let sum = 0;
    for (let o = 0; o < count; o++) {
      sum += spec.wave === "saw"
        ? polyBlepSaw(phases[o], increments[o])
        : triangleAt(phases[o]);
      phases[o] += increments[o];
      if (phases[o] >= 1) phases[o] -= 1;
    }

    const cutoff = spec.filterBaseHz + spec.filterRangeHz * Math.sin(filterRate * clock);
    const q = spec.resonanceBase + spec.resonanceRange * Math.sin(resRate * clock + 1.7);
    const filtered = svfLowpass(state, sum, Math.max(60, cutoff), Math.max(0.5, q), sr);

    out[offset + i] += filtered * sustainEnvelope(t, note.duration, spec.ampAttack, spec.ampRelease) * scale;
  }
}

function renderFormant(
  out: Float32Array,
  offset: number,
  spec: FormantVoice,
  note: NoteRequest,
  rng: Rng,
): void {
  const sr = note.sampleRate;
  const length = Math.min(out.length - offset, Math.ceil((note.duration + spec.maxTail) * sr));
  if (length <= 0) return;

  const increment = note.frequency / sr;
  let phase = rng();

  // Three resonators, re-tuned as the vowel drifts. Same SVF, run as a band by
  // taking the difference of two lowpasses a little apart.
  const low: SvfState[] = [{ ic1: 0, ic2: 0 }, { ic1: 0, ic2: 0 }, { ic1: 0, ic2: 0 }];
  const high: SvfState[] = [{ ic1: 0, ic2: 0 }, { ic1: 0, ic2: 0 }, { ic1: 0, ic2: 0 }];

  const start = note.time ?? 0;
  const driftRate = (2 * Math.PI) / Math.max(1, spec.driftSeconds);
  const width = 1 + 1 / Math.max(1, spec.formantQ);

  for (let i = 0; i < length; i++) {
    const t = i / sr;
    const clock = start + t;

    // The mouth changes shape on its own schedule rather than on the note's.
    const blend = 0.5 - 0.5 * Math.cos(driftRate * clock);

    const source = polyBlepSaw(phase, increment) * (1 - spec.breath) + (rng() * 2 - 1) * spec.breath;
    phase += increment;
    if (phase >= 1) phase -= 1;

    let voiced = 0;
    for (let f = 0; f < 3; f++) {
      const centre = spec.vowelA[f] + (spec.vowelB[f] - spec.vowelA[f]) * blend;
      const band = svfLowpass(low[f], source, centre * width, spec.formantQ, sr)
        - svfLowpass(high[f], source, centre / width, spec.formantQ, sr);
      voiced += band * spec.formantGains[f];
    }

    out[offset + i] += voiced
      * sustainEnvelope(t, note.duration, spec.ampAttack, spec.ampRelease)
      * note.velocity * 0.9;
  }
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
   * and leaving it there, which is what the textbook version does, quantises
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
 * These sit one number apart from each other and from the tine above, and each
 * is a different instrument rather than a variation on one sound. That is the
 * argument for style packs owning this parameter: a chord bank changes which
 * notes play, and only this changes what plays them.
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


/* ------------------------------------------------------ pads and vowels */

/** Vowel formants, in Hz. */
export const VOWEL_AH: readonly [number, number, number] = [730, 1090, 2440];
export const VOWEL_OO: readonly [number, number, number] = [300, 870, 2240];
export const VOWEL_EE: readonly [number, number, number] = [270, 2290, 3010];

/**
 * A slow pad. Two-second swell, five saws across twenty cents, and a filter on
 * a nineteen-second cycle against a resonance on a twenty-nine-second one.
 *
 * The two periods are deliberately coprime-ish: if they shared a period the
 * pair would read as one gesture repeating, which is the thing a pad must not
 * do. Neither is a multiple of any bar length at any tempo the engine allows,
 * so nothing lines up with the music either.
 */
export const PAD_WARM: PadVoice = {
  id: "pad-warm",
  kind: "pad",
  oscillators: 5,
  detuneCents: 20,
  wave: "saw",
  ampAttack: 2,
  ampRelease: 3.5,
  filterBaseHz: 900,
  filterRangeHz: 550,
  filterCycleSeconds: 19,
  resonanceBase: 2.2,
  resonanceRange: 1.4,
  resonanceCycleSeconds: 29,
  maxTail: 5,
};

/** Thinner and higher, triangles rather than saws. Drift and Haze. */
export const PAD_GLASS: PadVoice = {
  id: "pad-glass",
  kind: "pad",
  oscillators: 7,
  detuneCents: 34,
  wave: "triangle",
  ampAttack: 3,
  ampRelease: 4.5,
  filterBaseHz: 1800,
  filterRangeHz: 900,
  filterCycleSeconds: 23,
  resonanceBase: 1.6,
  resonanceRange: 0.9,
  resonanceCycleSeconds: 37,
  maxTail: 6,
};

/** Ah to oo, one round trip a minute. The most obviously vocal of the two. */
export const VOX_AH_OO: FormantVoice = {
  id: "vox-ah-oo",
  kind: "formant",
  vowelA: VOWEL_AH,
  vowelB: VOWEL_OO,
  driftSeconds: 42,
  formantQ: 9,
  formantGains: [1, 0.62, 0.32],
  breath: 0.14,
  ampAttack: 1.4,
  ampRelease: 3,
  maxTail: 4.5,
};

/** Oo to ee. Darker at one end, much brighter at the other. */
export const VOX_OO_EE: FormantVoice = {
  id: "vox-oo-ee",
  kind: "formant",
  vowelA: VOWEL_OO,
  vowelB: VOWEL_EE,
  driftSeconds: 58,
  formantQ: 11,
  formantGains: [1, 0.7, 0.4],
  breath: 0.1,
  ampAttack: 1.8,
  ampRelease: 3.4,
  maxTail: 4.5,
};

/* ----------------------------------------------------- struck bars and bells */

/**
 * The decays below matter as much as the mode ratios: every one of them falls
 * steeply with the mode, because that is what separates a struck bar from a
 * chord of sine waves. The fundamental carries the note; the upper modes are
 * the strike, and they are gone long before it is.
 */

/** Marimba: rosewood. 3.9 and 9.2, and the top mode is gone in a sixteenth of a second. */
export const MODAL_MARIMBA: ModalVoice = {
  id: "modal-marimba",
  kind: "modal",
  ratios: [1, 3.9, 9.2],
  amplitudes: [1, 0.34, 0.12],
  decays: [0.62, 0.16, 0.06],
  strikeMs: 2.2,
  strikeNoise: 0.35,
  // Hard mallet on rosewood: the brightest and shortest click in the set.
  mallet: { level: 0.14, centreHz: 4800, q: 2.0, ms: 2.5 },
  tremoloHz: 0,
  tremoloDepth: 0,
  maxTail: 1.4,
};

/**
 * Vibraphone: aluminium, so it rings far longer than wood, and the discs
 * rotating in the top of each resonator tube give it the tremolo it is known by.
 */
export const MODAL_VIBRAPHONE: ModalVoice = {
  id: "modal-vibraphone",
  kind: "modal",
  ratios: [1, 4, 10],
  amplitudes: [1, 0.28, 0.09],
  decays: [2.6, 0.9, 0.3],
  strikeMs: 3.4,
  strikeNoise: 0.18,
  // Yarn-wound mallet on aluminium: soft, and the softest of the four.
  mallet: { level: 0.06, centreHz: 2100, q: 1.8, ms: 5.5 },
  tremoloHz: 4.5,
  tremoloDepth: 0.3,
  maxTail: 3.2,
};

/** Kalimba: a short tine at 5.4 and 13, with almost no body under it. */
export const MODAL_KALIMBA: ModalVoice = {
  id: "modal-kalimba",
  kind: "modal",
  ratios: [1, 5.4, 13],
  amplitudes: [1, 0.4, 0.14],
  decays: [0.85, 0.2, 0.07],
  strikeMs: 1.6,
  strikeNoise: 0.45,
  // A thumbnail rather than a mallet: between the two, and drier than either.
  mallet: { level: 0.11, centreHz: 3400, q: 2.2, ms: 3.5 },
  tremoloHz: 0,
  tremoloDepth: 0,
  maxTail: 1.6,
};

/**
 * Bell: four modes, and 2.76 is the one doing the work. It is an interval above
 * the fundamental that no harmonic instrument has, which is why a bell
 * announces itself within a single note.
 */
export const MODAL_BELL: ModalVoice = {
  id: "modal-bell",
  kind: "modal",
  ratios: [1, 2.76, 5.4, 8.93],
  amplitudes: [1, 0.62, 0.35, 0.18],
  decays: [3.4, 1.7, 0.7, 0.28],
  strikeMs: 1.2,
  strikeNoise: 0.22,
  // Felt hammer on bronze: softer and a little longer than the marimba's.
  mallet: { level: 0.07, centreHz: 2600, q: 1.8, ms: 6.5 },
  tremoloHz: 0,
  tremoloDepth: 0,
  maxTail: 4,
};

/* ------------------------------------------------------ recorded voices */

/**
 * An upright piano, played quietly. A Yamaha upright from the Versilian
 * Community Sample Library. The computed piano is its stand-in.
 */
export const REAL_UPRIGHT: SampledVoice = {
  id: "real-upright-piano",
  kind: "sampled",
  recording: "upright-piano",
  attack: 0.002,
  release: 0.5,
  ringsOn: false,
  soften: 0.7,
  maxTail: 1.2,
  standIn: KEYS_VOICE,
};

/** An electric piano: the bell-and-bark tone lofi borrowed from seventies jazz and eighties pop. */
export const REAL_ELECTRIC_PIANO: SampledVoice = {
  id: "real-electric-piano",
  kind: "sampled",
  recording: "electric-piano",
  attack: 0.002,
  release: 0.4,
  ringsOn: false,
  soften: 0.6,
  maxTail: 1,
  standIn: KEYS_FM_VOICE,
};

/** A nylon-string guitar, one finger at a time. What a bossa is played on. */
export const REAL_NYLON_GUITAR: SampledVoice = {
  id: "real-nylon-guitar",
  kind: "sampled",
  recording: "nylon-guitar",
  attack: 0.001,
  release: 0.35,
  ringsOn: false,
  soften: 0.5,
  maxTail: 0.9,
  standIn: PLUCK_MUTED,
};

/** A folk harp. Nothing damps a harp string, so every note rings until it is gone. */
export const REAL_HARP: SampledVoice = {
  id: "real-harp",
  kind: "sampled",
  recording: "harp",
  attack: 0.001,
  release: 1.2,
  ringsOn: true,
  soften: 0.4,
  maxTail: 3.4,
  standIn: PLUCK_HARP,
};

/** A vibraphone with soft mallets and the motor off. */
export const REAL_VIBRAPHONE: SampledVoice = {
  id: "real-vibraphone",
  kind: "sampled",
  recording: "vibraphone",
  attack: 0.001,
  release: 1.4,
  ringsOn: true,
  soften: 0.4,
  maxTail: 3.4,
  standIn: MODAL_VIBRAPHONE,
};

/** A marimba: rosewood, short, and gone almost as soon as it is struck. */
export const REAL_MARIMBA: SampledVoice = {
  id: "real-marimba",
  kind: "sampled",
  recording: "marimba",
  attack: 0.001,
  release: 0.8,
  ringsOn: true,
  soften: 0.35,
  maxTail: 1.8,
  standIn: MODAL_MARIMBA,
};

/** A kalimba from Kenya, tuned by hand and played back in tune. */
export const REAL_KALIMBA: SampledVoice = {
  id: "real-kalimba",
  kind: "sampled",
  recording: "kalimba",
  attack: 0.001,
  release: 0.8,
  ringsOn: true,
  soften: 0.3,
  maxTail: 2,
  standIn: MODAL_KALIMBA,
};

/** A double bass, plucked, at the volume of somebody practising late at night. */
export const REAL_UPRIGHT_BASS: SampledVoice = {
  id: "real-upright-bass",
  kind: "sampled",
  recording: "upright-bass",
  attack: 0.003,
  release: 0.25,
  ringsOn: false,
  soften: 0.3,
  maxTail: 0.6,
  standIn: BASS_VOICE,
};

/** A bass guitar, fingered softly. */
export const REAL_ELECTRIC_BASS: SampledVoice = {
  id: "real-electric-bass",
  kind: "sampled",
  recording: "electric-bass",
  attack: 0.003,
  release: 0.2,
  ringsOn: false,
  soften: 0.3,
  maxTail: 0.5,
  standIn: BASS_VOICE,
};

/** Every recorded voice the engine ships. */
export const RECORDED_VOICES: readonly SampledVoice[] = [
  REAL_UPRIGHT, REAL_ELECTRIC_PIANO, REAL_NYLON_GUITAR, REAL_HARP, REAL_VIBRAPHONE,
  REAL_MARIMBA, REAL_KALIMBA, REAL_UPRIGHT_BASS, REAL_ELECTRIC_BASS,
];

/** The recordings a set of instruments needs, by id. */
export function recordingsFor(instruments: InstrumentSpec | undefined): string[] {
  if (!instruments) return [];
  const ids = [instruments.keys, instruments.melody, instruments.bass]
    .filter((voice): voice is SampledVoice => voice.kind === "sampled")
    .map((voice) => voice.recording);
  return [...new Set(ids)];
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
  MODAL_MARIMBA, MODAL_VIBRAPHONE, MODAL_KALIMBA, MODAL_BELL,
  PAD_WARM, PAD_GLASS, VOX_AH_OO, VOX_OO_EE,
];
