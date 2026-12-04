/**
 * Deterministic one-shot and texture synthesis.
 *
 * Nothing in this file is a recording. Every buffer here is computed from
 * arithmetic and a seeded RNG: the drums, the room, and the surface noise a
 * track falls back on. (Some instruments are recordings now; those live in
 * `recordings.ts`, and every one is public-domain material.) Computing these
 * matters for two separate reasons:
 *
 *  1. Licensing. Nothing here was taken from anybody's record, so nothing
 *     can be matched by Content ID.
 *  2. Determinism. Tone.js seeds its own noise sources and its reverb impulse
 *     with `Math.random()`, so two sessions would produce different files from
 *     the same seed. We never use them; we build our own from `mulberry32`.
 *
 * These are plain Float32Arrays. Turning them into AudioBuffers is the graph's
 * job, so this module stays testable without an audio context.
 */

import {
  DEFAULT_KIT_ID, METAL_RATIOS, getDrumKit,
  type DrumKitId, type DrumKitParams, type HatParams, type KickParams, type SnareParams,
} from "./kits";
import { mulberry32, type Rng } from "./rng";

/* ------------------------------------------------------------ tiny filters */

/** One-pole lowpass coefficient for a cutoff in Hz. */
function onePole(cutoffHz: number, sampleRate: number): number {
  return 1 - Math.exp((-2 * Math.PI * cutoffHz) / sampleRate);
}

function lowpassInPlace(data: Float32Array, cutoffHz: number, sampleRate: number, passes = 1): void {
  const a = onePole(cutoffHz, sampleRate);
  for (let p = 0; p < passes; p++) {
    let y = 0;
    for (let i = 0; i < data.length; i++) {
      y += (data[i] - y) * a;
      data[i] = y;
    }
  }
}

function highpassInPlace(data: Float32Array, cutoffHz: number, sampleRate: number): void {
  const a = onePole(cutoffHz, sampleRate);
  let y = 0;
  for (let i = 0; i < data.length; i++) {
    y += (data[i] - y) * a;
    data[i] -= y;
  }
}

/**
 * A biquad, because one-poles cannot be resonant and resonance is the point.
 *
 * The one-pole filters above roll off at 6 dB per octave and have no Q at all.
 * That is fine for taking the top off noise and useless for anything that has
 * to ring: six squares behind a one-pole highpass measure 0.727 spectral
 * flatness against filtered noise's 0.733, which is to say they measure as
 * noise. RBJ coefficients, applied in direct form 1.
 */
export function biquadInPlace(
  data: Float32Array,
  kind: "highpass" | "bandpass",
  freqHz: number,
  q: number,
  sampleRate: number,
  passes = 1,
): void {
  const w0 = (2 * Math.PI * Math.min(freqHz, sampleRate * 0.49)) / sampleRate;
  const cos = Math.cos(w0);
  const alpha = Math.sin(w0) / (2 * Math.max(0.05, q));

  const a0 = 1 + alpha;
  const a1 = -2 * cos;
  const a2 = 1 - alpha;
  const [b0, b1, b2] = kind === "highpass"
    ? [(1 + cos) / 2, -(1 + cos), (1 + cos) / 2]
    : [alpha, 0, -alpha];

  for (let p = 0; p < passes; p++) {
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    for (let i = 0; i < data.length; i++) {
      const x0 = data[i];
      const y0 = (b0 / a0) * x0 + (b1 / a0) * x1 + (b2 / a0) * x2 - (a1 / a0) * y1 - (a2 / a0) * y2;
      x2 = x1; x1 = x0; y2 = y1; y1 = y0;
      data[i] = y0;
    }
  }
}

/** Total energy. What integrated loudness actually responds to. */
function energy(data: Float32Array): number {
  let sum = 0;
  for (let i = 0; i < data.length; i++) sum += data[i] * data[i];
  return sum;
}

function white(rng: Rng, length: number): Float32Array {
  const out = new Float32Array(length);
  for (let i = 0; i < length; i++) out[i] = rng() * 2 - 1;
  return out;
}

/** Normalise to a target peak. Keeps every kit piece in a predictable range. */
function normalize(data: Float32Array, peak = 1): Float32Array {
  let max = 0;
  for (let i = 0; i < data.length; i++) {
    const a = Math.abs(data[i]);
    if (a > max) max = a;
  }
  if (max > 0) {
    const g = peak / max;
    for (let i = 0; i < data.length; i++) data[i] *= g;
  }
  return data;
}

/** Short fade at the tail so a truncated buffer cannot click. */
function fadeOut(data: Float32Array, samples: number): void {
  const n = Math.min(samples, data.length);
  for (let i = 0; i < n; i++) {
    data[data.length - n + i] *= 1 - i / n;
  }
}

/* -------------------------------------------------------------- drum voices */

export type DrumVoice =
  | "kick" | "snare" | "ghost" | "hat" | "openhat" | "rim" | "shaker" | "logdrum";

/**
 * A kick, from six numbers.
 *
 * A sine whose pitch falls from `pitchDropOctaves` above `baseFreq` down to it,
 * with an optional filtered noise transient on the front. The two parameters
 * that decide what instrument this is are `pitchDropTime` and `bodyDecay`: fall
 * in fifteen milliseconds and it is a machine, fall in sixty and decay for a
 * second and it is an 808.
 */
function kick(rng: Rng, sr: number, p: KickParams, subFloorHz: number): Float32Array {
  /**
   * `bodyDecay` is a time to -40 dB, so the time constant is that over 4.6.
   *
   * Read as a time constant, the 808's 1.2 s would mean -8.7 dB at 1.2 s and
   * 5.5 s to -40 dB. At 68 bpm that kick is still sounding when the next one
   * arrives, every time, so its low band never falls far enough between hits to
   * be measured at all, the sub stays continuously energised, and every LUFS
   * pass pays for it.
   */
  const tau = p.bodyDecay / 4.6;
  const len = Math.floor(sr * (p.bodyDecay + 0.15));
  const out = new Float32Array(len);
  const top = p.baseFreq * Math.pow(2, p.pitchDropOctaves);
  let phase = 0;
  // `tanh` needs to be driven to do anything; 1 + 6x reaches audible fatness at
  // saturation 0.5 and hard clipping at 1.
  const drive = 1 + p.saturation * 6;
  for (let i = 0; i < len; i++) {
    const t = i / sr;
    const f = p.baseFreq + (top - p.baseFreq) * Math.exp(-t / p.pitchDropTime);
    phase += (2 * Math.PI * f) / sr;
    const amp = Math.exp(-t / tau) * (1 - Math.exp(-t / 0.002));
    const body = Math.sin(phase);
    out[i] = (p.saturation > 0 ? Math.tanh(body * drive) / Math.tanh(drive) : body) * amp;
  }

  // Drawn whether or not it is used: a kit with no click must not shift the
  // noise every later voice in this kit gets.
  const click = white(rng, Math.floor(sr * 0.006));
  lowpassInPlace(click, 2600, sr);
  for (let i = 0; i < click.length; i++) {
    out[i] += click[i] * p.clickAmount * Math.exp(-(i / sr) / 0.0015);
  }

  // Everything under the floor is headroom spent on air nobody can move.
  biquadInPlace(out, "highpass", subFloorHz, 0.707, sr, 2);

  fadeOut(out, Math.floor(sr * 0.02));
  return normalize(out, 0.98);
}

/**
 * A snare, or a brush, which is a different instrument wearing the same name.
 *
 * The ordinary path is a band of noise over two detuned sines, with the sharp
 * front edge that makes a stick hit read as a stick hit. The brush path removes
 * exactly that: no transient, a 30 to 80 ms swell instead, and a slow amplitude
 * modulation over the top so the noise moves the way wire moves across a head.
 * Turning the treble down on the ordinary path does not reach it: the envelope
 * is a different shape and the body sines are nearly gone.
 */
function snare(rng: Rng, sr: number, p: SnareParams, scale: number): Float32Array {
  const decay = p.decay * scale;
  const len = Math.floor(sr * (decay + (p.brush ? p.brushAttack + 0.1 : 0.05)));

  const noise = white(rng, len);
  /**
   * A real band, from the centre and Q the kit names.
   *
   * A one-pole either side of the centre is not a Q: no resonance, 6 dB an
   * octave, and `noiseQ` moves the corners around without ever making the band
   * narrow. A biquad bandpass gives the parameter the meaning its name implies,
   * so a nasal snare and a broad one are both reachable.
   */
  biquadInPlace(noise, "bandpass", p.noiseCentre, p.noiseQ, sr);

  const out = new Float32Array(len);
  let p1 = 0;
  let p2 = 0;
  for (let i = 0; i < len; i++) {
    const t = i / sr;

    let env: number;
    let swirl = 1;
    if (p.brush) {
      // No `1 - exp(-t/0.0008)` here. That term *is* the transient.
      env = (1 - Math.exp(-t / p.brushAttack)) * Math.exp(-t / (decay * 0.6));
      swirl = 1 - p.brushSwirlDepth + p.brushSwirlDepth
        * (0.5 - 0.5 * Math.cos(2 * Math.PI * p.brushSwirlHz * t));
    } else {
      env = Math.exp(-t / (decay * 0.34)) * (1 - Math.exp(-t / 0.0008));
    }

    p1 += (2 * Math.PI * p.bodyFreqs[0]) / sr;
    p2 += (2 * Math.PI * p.bodyFreqs[1]) / sr;
    const body = (Math.sin(p1) * 0.5 + Math.sin(p2) * 0.32) * Math.exp(-t / 0.055);

    out[i] = (noise[i] * p.noiseBodyMix + body * (1 - p.noiseBodyMix)) * env * swirl;
  }

  fadeOut(out, Math.floor(sr * 0.01));
  return normalize(out, scale < 1 ? 0.85 : 0.98);
}

/**
 * A hat, by one of two routes that share nothing but a name.
 *
 * Noise is bandpassed white. Metallic is six squares at inharmonic ratios,
 * summed and highpassed (the 808 construction). Filtering noise cannot get you
 * there: what makes the metallic one metallic is that the partials beat against
 * each other, and noise has no partials to beat.
 */
function hat(rng: Rng, sr: number, p: HatParams, decay: number): Float32Array {
  const len = Math.floor(sr * (decay + 0.03));

  // Always drawn, even on the metallic path, which does not use it.
  const noise = white(rng, len);
  highpassInPlace(noise, p.tone, sr);

  /**
   * How many partials, and how much of the square each keeps.
   *
   * The noise path takes four for its faint ring. The metallic path takes what
   * the kit asks for, which is three or four rather than six. Six squares carry
   * something like thirty audible partials between them once the odd harmonics
   * are counted, spread inharmonically across the top of the spectrum, which is
   * a definition of noise, and they measure as noise: 0.727 flatness against
   * the noise path's 0.733.
   */
  const count = p.path === "metallic"
    ? Math.max(2, Math.min(METAL_RATIOS.length, Math.round(p.metalPartials)))
    : 4;

  const out = new Float32Array(len);
  const phases = new Float32Array(count);

  for (let i = 0; i < len; i++) {
    const t = i / sr;
    const env = Math.exp(-t / (decay * 0.3)) * (1 - Math.exp(-t / 0.0004));

    let metal = 0;
    for (let r = 0; r < count; r++) {
      phases[r] += (2 * Math.PI * p.metalBase * METAL_RATIOS[r]) / sr;
      // Square rather than sine. The odd harmonics are half of the character.
      metal += Math.sin(phases[r]) >= 0 ? 1 : -1;
    }
    metal /= count;

    out[i] = p.path === "metallic"
      ? metal * env
      : (noise[i] * 0.85 + metal * 0.18) * env;
  }

  if (p.path === "metallic") {
    // A resonant band is what turns a bank of squares into an object with a
    // pitch. A one-pole highpass cannot do it: no Q, 6 dB an octave.
    biquadInPlace(out, "bandpass", p.tone, p.metalQ, sr, 2);
    biquadInPlace(out, "highpass", p.tone * 0.7, 0.707, sr);
  } else {
    highpassInPlace(out, p.tone * 0.84, sr);
  }

  fadeOut(out, Math.floor(sr * 0.008));
  return normalize(out, 0.9);
}

/** Rim: a dry wooden click. Almost all transient. */
function rim(rng: Rng, sr: number): Float32Array {
  const len = Math.floor(sr * 0.09);
  const noise = white(rng, len);
  const out = new Float32Array(len);
  let p = 0;
  for (let i = 0; i < len; i++) {
    const t = i / sr;
    const env = Math.exp(-t / 0.012);
    p += (2 * Math.PI * 1720) / sr;
    out[i] = (Math.sin(p) * 0.7 + noise[i] * 0.5) * env;
  }
  highpassInPlace(out, 700, sr);
  lowpassInPlace(out, 7000, sr);
  fadeOut(out, Math.floor(sr * 0.006));
  return normalize(out, 0.85);
}

/**
 * Energy per second of each voice, as boom bap makes it.
 *
 * Boom bap is the reference because it is the default kit and the one the mix
 * was balanced against; every other kit is trimmed to match it rather than the
 * other way round, so the existing balance survives. Measured at 44.1 kHz and
 * expressed per second, which makes the numbers sample-rate independent.
 *
 * Regenerate these if the boom-bap parameters move; they are a snapshot of one
 * kit.
 */
const REFERENCE_ENERGY: Record<DrumVoice, number> = {
  kick: 0.02516,
  snare: 0.00484,
  ghost: 0.00174,
  hat: 0.00185,
  openhat: 0.00639,
  rim: 0.00122,
  shaker: 0.00061,
  logdrum: 0.00790,
};

/**
 * Build every voice of a kit from one seeded stream.
 *
 * The order of these calls is load-bearing. Each voice draws its noise from the
 * same `rng`, so adding, removing or reordering a call changes every voice
 * after it. Each of them also draws unconditionally, including the kick's click
 * at zero amount and the hat's noise on the metallic path, so that two kits
 * differ by their parameters rather than by where they sit in the stream.
 */
/**
 * Shaker: seeds in a gourd rather than a hi-hat.
 *
 * Noise with a fast attack and a faster decay, weighted to 6 to 8 kHz, plus a
 * second, quieter hit a few milliseconds behind the first. That double is what
 * makes it a shaker rather than a short hat: it is the sound of the contents
 * hitting the far wall on the way back. Without it the ear files this under
 * "closed hat" and stops hearing it.
 */
function shaker(rng: Rng, sr: number): Float32Array {
  const len = Math.floor(sr * 0.09);
  const noise = white(rng, len);
  biquadInPlace(noise, "bandpass", 7000, 0.8, sr);

  const out = new Float32Array(len);
  const hit = (start: number, level: number, decay: number) => {
    for (let i = 0; i < len - start; i++) {
      const t = i / sr;
      out[start + i] += noise[i] * level * Math.exp(-t / decay) * (1 - Math.exp(-t / 0.0006));
    }
  };
  hit(0, 1, 0.014);
  hit(Math.floor(sr * 0.011), 0.42, 0.02);

  fadeOut(out, Math.floor(sr * 0.008));
  return normalize(out, 0.9);
}

/**
 * Log drum: a pitched wooden tongue.
 *
 * A sine whose pitch falls a couple of semitones in about thirty milliseconds,
 * with a woody knock on the front. It is close to a kick in construction and
 * nothing like one in use, because it plays *notes*: the composer tunes it to
 * scale degrees, which is why Afro-lofi is recognisable within a bar. Built at
 * a reference pitch and resampled per degree by the graph.
 */
function logDrum(rng: Rng, sr: number): Float32Array {
  const len = Math.floor(sr * 0.55);
  const out = new Float32Array(len);
  const base = 220;
  let phase = 0;
  for (let i = 0; i < len; i++) {
    const t = i / sr;
    const f = base * (1 + 0.14 * Math.exp(-t / 0.03));
    phase += (2 * Math.PI * f) / sr;
    const amp = Math.exp(-t / 0.075) * (1 - Math.exp(-t / 0.0015));
    // A little second harmonic is what stops it reading as a sine tone.
    out[i] = (Math.sin(phase) + 0.22 * Math.sin(phase * 2)) * amp;
  }

  const knock = white(rng, Math.floor(sr * 0.008));
  biquadInPlace(knock, "bandpass", 1800, 1.1, sr);
  for (let i = 0; i < knock.length; i++) out[i] += knock[i] * 0.3 * Math.exp(-(i / sr) / 0.004);

  fadeOut(out, Math.floor(sr * 0.02));
  return normalize(out, 0.95);
}

export function buildDrumKit(
  seed: number,
  sampleRate: number,
  kitId: DrumKitId = DEFAULT_KIT_ID,
): Record<DrumVoice, Float32Array> {
  return buildDrumKitFrom(getDrumKit(kitId), seed, sampleRate);
}

/**
 * The same, from parameters rather than from a registered kit.
 *
 * Exists so `tests/parameters.test.ts` can move one field at a time and check
 * that the output changes. Nothing in the app calls it, because a kit is always
 * chosen by id, but a parameter that only the type system knows about is a
 * parameter that can silently do nothing.
 */
export function buildDrumKitFrom(
  kit: DrumKitParams,
  seed: number,
  sampleRate: number,
): Record<DrumVoice, Float32Array> {
  const rng = mulberry32((seed ^ 0x5f3a11) >>> 0);
  const built: Record<DrumVoice, Float32Array> = {
    kick: kick(rng, sampleRate, kit.kick, kit.subFloorHz),
    snare: snare(rng, sampleRate, kit.snare, 1),
    // A ghost is the same instrument played lighter: shorter and quieter, but
    // the same envelope shape, which is what keeps a brushed ghost a brush.
    ghost: snare(rng, sampleRate, kit.snare, 0.45),
    hat: hat(rng, sampleRate, kit.hat, kit.hat.decay),
    openhat: hat(rng, sampleRate, kit.hat, kit.hat.openDecay),
    rim: rim(rng, sampleRate),
    // Appended, never inserted: these draw after everything above so adding
    // them cannot shift a single sample of the six voices that came first.
    shaker: shaker(rng, sampleRate),
    logdrum: logDrum(rng, sampleRate),
  };

  /**
   * Level parity across kits.
   *
   * Every voice above is peak-normalised, which is right for headroom and wrong
   * for loudness: an 808 kick and a house kick can share a peak and differ by
   * 4.5 dB in what a meter and an ear both call level, because one of them is
   * ringing for a second afterwards. That turns "change the kit" into "change
   * the volume", and a pack that swaps kits would swap perceived loudness for
   * reasons that have nothing to do with the music.
   *
   * So each voice is trimmed to a reference energy for its role. Energy rather
   * than peak, because energy is what integrated loudness responds to. Roles
   * are normalised against each other only in the sense that a hat keeps a
   * hat's reference; kick against kick is the comparison being fixed.
   */
  for (const voice of Object.keys(built) as DrumVoice[]) {
    const perSecond = energy(built[voice]) / sampleRate;
    // A reference of zero means "leave this alone", which is how the reference
    // itself gets measured without the trim measuring its own output.
    if (perSecond <= 0 || REFERENCE_ENERGY[voice] <= 0) continue;
    const gain = Math.sqrt(REFERENCE_ENERGY[voice] / perSecond);
    const buffer = built[voice];
    // Never at the cost of clipping: peak wins if the trim would push past it.
    let peak = 0;
    for (let i = 0; i < buffer.length; i++) peak = Math.max(peak, Math.abs(buffer[i]) * gain);
    const safe = peak > 0.99 ? gain * (0.99 / peak) : gain;
    for (let i = 0; i < buffer.length; i++) buffer[i] *= safe;
  }

  return built;
}

/* ---------------------------------------------------------------- textures */

/**
 * Vinyl surface noise: pink-ish noise with a slow amplitude wander, so it
 * breathes instead of sitting there as a flat hiss. Looped, so it needs to be
 * long enough that the loop point is not a rhythm of its own.
 */
export function buildVinylNoise(seed: number, sampleRate: number, seconds = 8): Float32Array[] {
  const rng = mulberry32((seed ^ 0x71c2ab) >>> 0);
  const len = Math.floor(sampleRate * seconds);
  const fade = Math.floor(sampleRate * 0.05);
  const channels: Float32Array[] = [];
  for (let c = 0; c < 2; c++) {
    const data = white(rng, len + fade);
    // Leaky integration turns white into something close to pink.
    let acc = 0;
    for (let i = 0; i < data.length; i++) {
      acc = acc * 0.985 + data[i] * 0.015;
      data[i] = acc * 6 + data[i] * 0.35;
    }
    lowpassInPlace(data, 5200, sampleRate);
    highpassInPlace(data, 40, sampleRate);
    for (let i = 0; i < data.length; i++) {
      const t = i / sampleRate;
      data[i] *= 0.8 + 0.2 * Math.sin(2 * Math.PI * 0.13 * t + c);
    }
    channels.push(normalize(sealLoop(data, fade, len), 0.7));
  }
  return channels;
}

/** Rain: a wide band of noise with slow gusts. Optional, and off by default. */
export function buildRain(seed: number, sampleRate: number, seconds = 10): Float32Array[] {
  const rng = mulberry32((seed ^ 0x2ad91f) >>> 0);
  const len = Math.floor(sampleRate * seconds);
  const fade = Math.floor(sampleRate * 0.08);
  const channels: Float32Array[] = [];
  for (let c = 0; c < 2; c++) {
    const data = white(rng, len + fade);
    highpassInPlace(data, 420, sampleRate);
    lowpassInPlace(data, 7200, sampleRate, 2);
    // Sparse louder droplets on top of the wash.
    const drops = Math.floor(seconds * 26);
    for (let d = 0; d < drops; d++) {
      const at = Math.floor(rng() * (data.length - 2000));
      const amp = 0.25 + rng() * 0.5;
      const tau = 0.0016 + rng() * 0.004;
      for (let i = 0; i < 1800; i++) {
        data[at + i] += (rng() * 2 - 1) * amp * Math.exp(-(i / sampleRate) / tau);
      }
    }
    for (let i = 0; i < data.length; i++) {
      const t = i / sampleRate;
      data[i] *= 0.72 + 0.28 * Math.sin(2 * Math.PI * 0.07 * t + c * 1.7);
    }
    channels.push(normalize(sealLoop(data, fade, len), 0.75));
  }
  return channels;
}

/** A handful of crackle variants, so repeated clicks don't sound identical. */
export function buildCrackle(seed: number, sampleRate: number, count = 6): Float32Array[] {
  const rng = mulberry32((seed ^ 0x13ff07) >>> 0);
  const out: Float32Array[] = [];
  for (let v = 0; v < count; v++) {
    const ms = 3 + rng() * 11;
    const len = Math.max(8, Math.floor((sampleRate * ms) / 1000));
    const data = white(rng, len);
    const tau = (ms / 1000) * 0.22;
    for (let i = 0; i < len; i++) data[i] *= Math.exp(-(i / sampleRate) / tau);
    highpassInPlace(data, 900 + rng() * 1600, sampleRate);
    lowpassInPlace(data, 4000 + rng() * 4000, sampleRate);
    fadeOut(data, Math.min(len, 24));
    out.push(normalize(data, 0.9));
  }
  return out;
}

/**
 * Reverb impulse: exponentially decaying noise with a short predelay and a
 * progressively darker tail, which is roughly what a real room does to air.
 * Deterministic, and cheaper to build than Tone's own offline-rendered one.
 */
export function buildImpulse(
  seed: number,
  sampleRate: number,
  decaySeconds = 2.8,
  preDelaySeconds = 0.02,
): Float32Array[] {
  const rng = mulberry32((seed ^ 0x6b1de3) >>> 0);
  const pre = Math.floor(sampleRate * preDelaySeconds);
  const len = pre + Math.floor(sampleRate * decaySeconds);
  const channels: Float32Array[] = [];
  for (let c = 0; c < 2; c++) {
    const data = new Float32Array(len);
    for (let i = pre; i < len; i++) {
      const t = (i - pre) / sampleRate;
      const env = Math.exp((-6.9 * t) / decaySeconds);
      // Build-up over the first 30 ms rather than an instant wall of tail.
      const onset = 1 - Math.exp(-t / 0.03);
      data[i] = (rng() * 2 - 1) * env * onset;
    }
    lowpassInPlace(data, 3400, sampleRate);
    highpassInPlace(data, 110, sampleRate);
    // A few early reflections give the tail a sense of size.
    for (let r = 0; r < 7; r++) {
      const at = pre + Math.floor(sampleRate * (0.006 + rng() * 0.05));
      const amp = 0.35 * Math.exp(-r / 3);
      if (at < len) data[at] += (rng() < 0.5 ? -1 : 1) * amp;
    }
    fadeOut(data, Math.floor(sampleRate * 0.05));
    channels.push(normalize(data, 0.6));
  }
  return channels;
}

/**
 * Make a buffer loop without a click.
 *
 * The array is generated `fadeSamples` longer than needed; that surplus is the
 * material that would have followed the loop point, so crossfading it over the
 * head makes the last sample flow into the first. Returns the trimmed buffer.
 */
function sealLoop(data: Float32Array, fadeSamples: number, length: number): Float32Array {
  const n = Math.min(fadeSamples, Math.floor(length / 4));
  for (let i = 0; i < n; i++) {
    const x = i / n;
    data[i] = data[i] * x + data[length + i] * (1 - x);
  }
  return data.subarray(0, length);
}
