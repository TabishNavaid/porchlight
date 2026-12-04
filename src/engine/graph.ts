/**
 * The audio graph, and the one function that plays a bar through it.
 *
 * This module is the contract between the live studio and the offline renderer.
 * Both call `buildGraph` and `scheduleBar` and neither is allowed to schedule
 * anything by itself. If the two paths ever diverge, the preview stops
 * predicting the file.
 *
 * Three details make chunked, faster-than-realtime rendering work:
 *
 *  - Every note and every drum hit is mixed into a small number of buffers
 *    rather than given its own node. See `OneShotMixer` for why.
 *  - Every periodic modulator (tape wow, the vinyl loop position) is phase
 *    locked to absolute track time via `timeOffset`, so a segment starting
 *    twenty minutes in has its LFOs exactly where the previous one left them.
 *  - Reverb and delay tails are handled by pre-roll in the renderer, not by
 *    this module.
 */

import * as Tone from "tone";

import { composeBar, type BarEvents } from "./compose";
import { getMood } from "./moods";
import { densityLevelDb } from "./feels";
import { getFxProfile, saturationCurve, type FxProfile } from "./fx";
import { getDrumKit, LOG_DRUM_DEGREES } from "./kits";
import { drumTakesAt, RECORDED_DRUM_VOICES, TEXTURE_RECORDINGS, textureAt } from "./recordings";
import { buildCrackle, buildDrumKit, buildImpulse, buildRain, buildVinylNoise, type DrumVoice } from "./samples";
import { phraseAt } from "./phrases";
import { noteRng, Stream, type Rng } from "./rng";
import { barSecondsAtBpm, getArrangement, sectionAtBar, type Arrangement } from "./sections";
import type { MixSpec, TrackSpec } from "./spec";
import { keyRootPc, midiToFreq } from "./theory";
import { buildVoice, DEFAULT_INSTRUMENTS, type InstrumentSpec, type Voice } from "./voices";

/** Seconds of reverb and delay tail to let ring out past the last note. */
export const TAIL_SECONDS = 6;

/** Peak level the graph aims for before loudness normalisation. */
const MASTER_TRIM_DB = 0;

/** Playback rates for the three copies of each drum voice. */
const DRUM_RATES = [0.985, 1, 1.017];

/** Seconds to -40 dB past which a kick is heard as a note and gets tuned. */
const KICK_HAS_A_PITCH = 0.5;

/**
 * Slack added to the computed overhang. Covers rounding and the odd note held
 * fractionally past its bar; it is working space rather than a guess at a tail.
 */
const OVERHANG_MARGIN_SECONDS = 0.5;

/**
 * Room the mixer has to keep past the end of a window for notes ringing into it.
 *
 * The worst case is a note starting at the very end of the window's last bar,
 * held for a whole bar of the slowest section, and then ringing for as long as
 * its voice says it does. A fixed constant does not serve: six seconds suits
 * the electric piano, and a plucked string or a struck bar rings for longer. A
 * note cut off at a window edge is cut off at a different sample either side of
 * a segment join, which gives a click rather than a shortened note.
 */
export function overhangFor(arrangement: Arrangement, voices: readonly Voice[]): number {
  const slowestBpm = Math.min(...arrangement.sections.map((section) => section.bpm));
  const longestTail = Math.max(...voices.map((voice) => voice.tail));
  return barSecondsAtBpm(slowestBpm) + longestTail + OVERHANG_MARGIN_SECONDS;
}

/**
 * Room kept *before* the first bar of a window. The keys part anticipates a
 * chord by up to a sixteenth, which at the slowest tempo is about a quarter of
 * a second.
 */
const LEAD_SECONDS = 0.5;

/**
 * How close to the audio clock a live window may be asked to start before it
 * is treated as late. The audio thread runs a few render quanta ahead of the
 * `currentTime` the page can read, so a start time a few milliseconds away has
 * in practice already gone.
 */
const LATE_GUARD_SECONDS = 0.03;

/** Fade applied where a late window is joined part-way through. */
const LATE_FADE_SECONDS = 0.004;

/** Channels of the pre-mix buffer, and where each one is routed. */
const CH_MELODIC = 0;
const CH_DRUMS = 1;
const CH_TEXTURE = 2;
const MIX_CHANNELS = 3;

export interface GraphOptions {
  /**
   * Override the FX profile the spec names.
   *
   * Only `tests/parameters.test.ts` uses it, to stand in an arbitrary value and
   * check the graph applies it. A track always gets its profile by id.
   */
  fxProfile?: FxProfile;
  /**
   * Absolute time, in seconds from the start of the track, that this graph's
   * local time zero corresponds to. Phase-locks the modulators.
   */
  timeOffset?: number;
  /** Where the master bus goes. Defaults to the context destination. */
  destination?: Tone.InputNode;
  /**
   * How much audio one mixing window covers. Zero means close a window every
   * bar, which is what live playback needs because a buffer cannot be handed
   * to the graph after its start time has already passed. The offline renderer
   * passes a few seconds so it creates far fewer nodes.
   */
  windowSeconds?: number;
  /**
   * Build the rain and vinyl loops even when their faders are at zero, so the
   * studio can turn them up without rebuilding the graph. The offline renderer
   * leaves them out, because generating ten seconds of rain nobody asked for
   * costs real time on every segment.
   */
  preallocateTextures?: boolean;
  /**
   * The graph is playing against a running clock rather than being rendered.
   *
   * Only live playback sets it. It lets the mixer join a window part-way
   * through when the window reaches it after its start time, instead of
   * playing the whole of it late. An offline render has no clock to be late
   * against, never sets this, and is untouched by it.
   */
  realtime?: boolean;
  /**
   * Which voice plays which part. Defaults to `DEFAULT_INSTRUMENTS`; a style
   * pack supplies its own. Partial, so a caller can swap one part (usually the
   * electric piano) without restating the rest.
   */
  instruments?: Partial<InstrumentSpec>;
}

export interface Graph {
  spec: TrackSpec;
  arrangement: Arrangement;
  timeOffset: number;
  master: Tone.Gain;
  toneFilter: Tone.Filter;
  /**
   * The resolved FX profile.
   *
   * Resolved once, here, rather than looked up from `spec.fxId` wherever it is
   * needed. Looking it up twice, at construction and again in `toneCutoffFor`
   * (which runs on every section change), makes the two routes disagree as soon
   * as anything overrides the profile: the cutoff is set correctly once and
   * overwritten a bar later, and `filterScale` appears to make no difference at
   * all. `tests/parameters.test.ts` covers this.
   */
  fx: FxProfile;
  duck: Tone.Gain;
  mixer: OneShotMixer;
  voices: { keys: Voice; melody: Voice; bass: Voice };
  /**
   * Room the mixer keeps past a window for notes still ringing. Derived from
   * the slowest bar in the arrangement and the longest tail among the voices,
   * so a pack with a sustaining instrument gets a bigger window rather than a
   * quietly clipped one. Exposed so the contract can be checked.
   */
  overhangSeconds: number;
  levels: { keys: number; melody: number; bass: number };
  drumVariants: Record<DrumVoice, Float32Array[]>;
  crackleVariants: Float32Array[];
  flushEveryBar: boolean;
  duckDepth: number;
  /** Nodes the studio can move while the music is playing. */
  controls: GraphControls;
  dispose(): void;
}

/**
 * The parameters a fader can change without rebuilding anything. Everything
 * else (seed, key, tempo, mood, arc) changes what the notes *are*, so it needs
 * a new graph.
 */
export interface GraphControls {
  drums: Tone.Gain;
  crackle: Tone.Gain;
  vinyl: Tone.Gain;
  rain: Tone.Gain | null;
  reverbSend: Tone.Gain;
  delaySend: Tone.Gain;
  wowLfo: Tone.LFO;
  flutterLfo: Tone.LFO;
}

/* ---------------------------------------------------------------- helpers */

/**
 * Fader (0-100) to linear gain. Curved so the middle of the travel is useful
 * rather than everything happening in the top fifth, and exactly zero at zero.
 */
function faderGain(value: number, maxDb: number): number {
  if (value <= 0) return 0;
  return Math.pow(value / 100, 1.5) * Tone.dbToGain(maxDb);
}

/** Warmth fader to a lowpass cutoff. High warmth means less top end. */
export function warmthToCutoff(warmth: number): number {
  return 14000 * Math.pow(1400 / 14000, warmth / 100);
}

const WOW_HZ = 0.48;
const FLUTTER_HZ = 5.7;

/**
 * The `phase` an LFO needs so that, starting at local time zero, it is exactly
 * where a free-running one would be at `timeOffset` into the track.
 *
 * The sign is not a typo. Tone treats phase as a delay rather than an advance,
 * so `phase: 90` on a sine reads -1 at time zero and the offset has to be
 * negated. Getting this backwards is silent in a single render and audible at
 * every join in a chunked one.
 */
function lfoPhaseAt(frequencyHz: number, timeOffset: number): number {
  return (((-frequencyHz * timeOffset * 360) % 360) + 360) % 360;
}

function makeBuffer(channels: Float32Array[], sampleRate: number): AudioBuffer {
  const ctx = Tone.getContext();
  const buffer = ctx.createBuffer(channels.length, channels[0].length, sampleRate);
  for (let c = 0; c < channels.length; c++) buffer.getChannelData(c).set(channels[c]);
  return buffer;
}

/**
 * A recorded texture as a stereo pair, or undefined if it is not loaded.
 *
 * The recording is mono. The right channel is the same loop half a loop
 * later, so the two sides are never playing the same crackle at the same
 * moment and the noise sits around the music instead of in the middle of it.
 */
function recordedTexture(id: string, sampleRate: number): Float32Array[] | undefined {
  const left = textureAt(id, sampleRate);
  if (!left) return undefined;
  const half = left.length >> 1;
  const right = new Float32Array(left.length);
  right.set(left.subarray(half), 0);
  right.set(left.subarray(0, half), left.length - half);
  return [left, right];
}

function sumOfSquares(data: Float32Array): number {
  let sum = 0;
  for (let i = 0; i < data.length; i++) sum += data[i] * data[i];
  return sum;
}

function resample(data: Float32Array, rate: number): Float32Array {
  if (rate === 1) return data;
  const length = Math.max(1, Math.floor(data.length / rate));
  const out = new Float32Array(length);
  for (let i = 0; i < length; i++) {
    const x = i * rate;
    const index = Math.floor(x);
    const frac = x - index;
    const a = data[index] ?? 0;
    const b = data[index + 1] ?? 0;
    out[i] = a + (b - a) * frac;
  }
  return out;
}

/* ------------------------------------------------------------- the mixer */

/**
 * Everything that starts and stops (notes, drum hits, crackle) is written into
 * one multi-channel buffer per window instead of getting its own node.
 *
 * The reason is measured. In Chrome's OfflineAudioContext a source node keeps
 * costing per render quantum after it has finished playing, so a segment with a
 * thousand of them takes four times as long as one with five hundred over half
 * the duration. Mixing makes render time proportional to the audio again.
 *
 * Window size is a policy rather than a musical choice. Offline uses several
 * seconds; live closes a window every bar, because a buffer cannot be scheduled
 * into the past. The events and their sample positions are identical either
 * way, and only the order in which some already-identical numbers get added
 * together differs, which is a question of the last bit of a float.
 *
 * That holds in Chrome and fails under `node-web-audio-api`, which mis-renders
 * one particular node layout and lands about 49 dB below signal at window
 * boundaries. The buffers this class emits are identical either way; the
 * polyfill's playback of them is not. The practical consequence: no test may
 * compare two window sizes and assert sample equality, because that fails in CI
 * and passes in the browser.
 */
export class OneShotMixer {
  private readonly splitter: ChannelSplitterNode;
  /**
   * Windows that have been handed to the audio thread and not yet finished.
   *
   * A set rather than a list, and emptied as each node ends, because a live
   * graph flushes a window every bar and the radio never stops. This used to be
   * an array cleared only on `dispose`, which is one node per bar for the life
   * of the session: at Chillhop's tempo a window is 8.5 seconds over three
   * channels, 4.3 MB, arriving 18.8 times a minute.
   *
   * The retained *audio* turned out not to show up in a ten-minute soak, so
   * Chrome is already releasing a finished source's samples whether or not
   * anything still points at the node. What was unbounded either way is this
   * collection, and a collection that only grows is not a thing to leave under
   * the one surface designed to be left on for hours.
   */
  private readonly nodes = new Set<AudioBufferSourceNode>();
  private readonly leadSamples: number;
  /** Time of the first sample of the working buffer, and its sample index. */
  private bufferStart = 0;
  private bufferSample = 0;
  /** Time of the first bar in the open window. */
  private windowStart = 0;
  /** Time the last bar added to the open window finishes. */
  private barEnd = 0;
  private open = false;
  /** The working buffer: a lead-in, one window, and room for the overhang. */
  private data: Float32Array[] | null = null;
  /** Tails that ran past the end of the last window, waiting for the next one. */
  private carry: Float32Array[] | null = null;

  constructor(
    private readonly sampleRate: number,
    private readonly windowSeconds: number,
    /**
     * Room kept past the end of a window for notes that ring over it. Must be
     * at least the longest a note can be held plus the longest tail any voice
     * in the graph declares, or the ring-out is silently cut, and cut in a
     * different place either side of a segment join, which is a click.
     */
    private readonly overhangSeconds: number,
    destinations: Tone.InputNode[],
    /** Playing against a running clock. See `GraphOptions.realtime`. */
    private readonly realtime = false,
  ) {
    this.leadSamples = Math.round(LEAD_SECONDS * sampleRate);
    const ctx = Tone.getContext();
    this.splitter = ctx.createChannelSplitter(MIX_CHANNELS);
    destinations.forEach((destination, channel) => {
      Tone.connect(this.splitter, destination, channel, 0);
    });
  }

  /** Called at the top of every bar, so a window never splits one. */
  openBar(barStart: number, barSeconds: number): void {
    const span = Math.max(this.windowSeconds, barSeconds);
    if (!this.open) {
      this.begin(barStart, span);
    } else if (barStart + barSeconds > this.windowStart + span) {
      this.close(false);
      this.begin(barStart, span);
    }
    this.barEnd = barStart + barSeconds;
  }

  private begin(start: number, span: number): void {
    // The buffer opens slightly before the bar. The keys part anticipates a
    // chord by up to a sixteenth, and without the lead-in those notes would be
    // written at a negative offset and silently dropped. That is audible at
    // every segment join, because the two sides tile their windows differently.
    const lead = Math.min(this.leadSamples, Math.round(start * this.sampleRate));
    const frames = Math.ceil((span + this.overhangSeconds) * this.sampleRate) + this.leadSamples;
    this.windowStart = start;
    // Snap the buffer's start to a whole sample. Everything written into it is
    // then addressed in absolute samples, so a note lands on exactly the same
    // sample no matter which segment rendered it. Without this the two sides of
    // a join can disagree by one sample, which is a small but real click.
    this.bufferSample = Math.round(start * this.sampleRate) - lead;
    this.bufferStart = this.bufferSample / this.sampleRate;
    this.barEnd = start;
    this.data = Array.from({ length: MIX_CHANNELS }, () => new Float32Array(frames));
    // Whatever rang past the end of the previous window starts this one, placed
    // after the lead-in so it lands at the time it actually belongs to.
    if (this.carry) {
      for (let c = 0; c < MIX_CHANNELS; c++) this.data[c].set(this.carry[c], lead);
      this.carry = null;
    }
    this.open = true;
  }

  private offsetOf(at: number): number {
    return Math.round(at * this.sampleRate) - this.bufferSample;
  }

  /** Mix a pre-rendered one-shot in. */
  add(channel: number, source: Float32Array, at: number, gain: number): void {
    const destination = this.data?.[channel];
    if (!destination) return;
    const offset = this.offsetOf(at);
    if (offset < 0) return;
    const count = Math.min(source.length, destination.length - offset);
    for (let i = 0; i < count; i++) destination[offset + i] += source[i] * gain;
  }

  /** Synthesise a note straight into the window. */
  note(
    channel: number,
    voice: Voice,
    frequency: number,
    duration: number,
    velocity: number,
    at: number,
    rng: Rng,
    time = 0,
  ): void {
    const destination = this.data?.[channel];
    if (!destination) return;
    const offset = this.offsetOf(at);
    if (offset < 0 || offset >= destination.length) return;
    voice.render(
      destination, offset,
      { frequency, duration, velocity, sampleRate: this.sampleRate, time },
      rng,
    );
  }

  /**
   * Turn the open window into a node.
   *
   * Windows tile exactly: a window ends where the next bar begins, and anything
   * still ringing at that point is carried into the next window rather than cut
   * off. Getting this wrong is audible: a note clipped at a window edge is a
   * click, and because two segments tile their windows differently, the click
   * appears in one render of a passage and not in another.
   */
  flush(): void {
    this.close(true);
  }

  private close(final: boolean): void {
    if (!this.open || !this.data) return;
    const frames = final
      ? this.data[0].length
      : Math.min(this.data[0].length, this.offsetOf(this.barEnd));

    const ctx = Tone.getContext();
    const buffer = ctx.createBuffer(MIX_CHANNELS, Math.max(1, frames), this.sampleRate);
    for (let c = 0; c < MIX_CHANNELS; c++) {
      buffer.getChannelData(c).set(this.data[c].subarray(0, frames));
    }
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.channelCount = MIX_CHANNELS;
    source.channelCountMode = "explicit";
    source.channelInterpretation = "discrete";
    source.connect(this.splitter);
    const startAt = Math.max(0, this.bufferStart);
    const skip = this.realtime
      ? Math.ceil((ctx.currentTime + LATE_GUARD_SECONDS - startAt) * this.sampleRate)
      : 0;
    if (skip <= 0) {
      source.start(startAt);
    } else if (skip < frames) {
      /**
       * The window arrived after it was due to start.
       *
       * Asked to start in the past, a source starts now, from its first sample,
       * so the whole bar sounds late by however much it missed by and runs over
       * the top of the next one. That is a stumble every time the page is busy
       * for a moment, and every bar when the tab is in the background and its
       * timers are held to once a second.
       *
       * So a late window is joined where the clock already is, a whole number
       * of samples in, which keeps every note on the sample it was written
       * to. What is lost is what has already gone by, and a window opens with
       * half a second of lead-in that is almost always silent, so that much
       * lateness costs nothing that can be heard. The short fade is for the
       * case where it lands in sound.
       */
      const fade = Math.min(Math.round(LATE_FADE_SECONDS * this.sampleRate), frames - skip);
      for (let c = 0; c < MIX_CHANNELS; c++) {
        const channel = buffer.getChannelData(c);
        for (let i = 0; i < fade; i++) channel[skip + i] *= i / fade;
      }
      source.start(startAt + skip / this.sampleRate, skip / this.sampleRate);
    }

    if (skip < frames) {
      this.nodes.add(source);
      // Dropping the reference is what lets the buffer go. `onended` fires once
      // a window has played out, which for a live graph is a second or two
      // after the bar it belongs to.
      source.onended = () => {
        source.disconnect();
        this.nodes.delete(source);
      };
    } else {
      // Late by more than its own length: nothing of it is left to play, so it
      // is never started, and never held.
      source.disconnect();
    }

    if (!final && frames < this.data[0].length) {
      this.carry = this.data.map((channel) => Float32Array.from(channel.subarray(frames)));
    }

    this.open = false;
    this.data = null;
  }

  dispose(): void {
    for (const node of this.nodes) {
      node.onended = null;
      try {
        node.stop();
      } catch {
        /* never started, or already stopped */
      }
      node.disconnect();
    }
    this.nodes.clear();
    this.carry = null;
    this.splitter.disconnect();
  }
}

/* -------------------------------------------------------------- the graph */

export function buildGraph(spec: TrackSpec, options: GraphOptions = {}): Graph {
  const timeOffset = options.timeOffset ?? 0;
  const ctx = Tone.getContext();
  const sampleRate = ctx.sampleRate;
  const arrangement = getArrangement(spec);
  const mix = spec.mix;

  const master = new Tone.Gain(Tone.dbToGain(MASTER_TRIM_DB));
  // Nothing musical lives below 30 Hz; leaving it in only eats headroom.
  const dcBlock = new Tone.Filter({ type: "highpass", frequency: 30, rolloff: -12 });
  master.connect(dcBlock);
  if (options.destination) dcBlock.connect(options.destination);
  else dcBlock.toDestination();

  /* ---- shared room -------------------------------------------------- */

  // The room comes from the pack rather than from the engine. Size and
  // pre-delay between them are most of what separates a felt piano in a hall
  // from a Rhodes in a booth.
  const fx = options.fxProfile ?? getFxProfile(spec.fxId);
  const impulse = makeBuffer(
    buildImpulse(spec.seed, sampleRate, fx.reverbSeconds, fx.reverbPreDelay),
    sampleRate,
  );
  const reverb = new Tone.Convolver({ normalize: true });
  reverb.buffer = impulse as unknown as Tone.ToneAudioBuffer;
  reverb.connect(master);

  const delay = new Tone.FeedbackDelay({
    delayTime: (60 / spec.bpm) * 0.75, // dotted eighth
    feedback: 0.32,
    wet: 1,
    maxDelay: 2,
  });
  delay.connect(master);

  // The sends are high-passed. Reverb on a bass note is the difference between
  // a warm low end and a muddy one, and this way the bass can share the ducked
  // bus with everything else instead of needing a path of its own.
  const sendFilter = new Tone.Filter({ type: "highpass", frequency: 260, rolloff: -12 });
  const reverbSend = new Tone.Gain(faderGain(mix.space, -3));
  const delaySend = new Tone.Gain(faderGain(mix.space, -11));
  sendFilter.connect(reverbSend);
  sendFilter.connect(delaySend);
  reverbSend.connect(reverb);
  delaySend.connect(delay);

  /* ---- melodic bus (ducked) ----------------------------------------- */

  const duck = new Tone.Gain(1);

  const mood = getMood(spec.moodId);
  const toneFilter = new Tone.Filter({
    type: "lowpass",
    frequency: warmthToCutoff(mix.warmth) * (0.75 + mood.brightness * 0.5) * fx.filterScale,
    // Slope matters as much as the cutoff: -12 is a tilt with the top still
    // present, -48 is a wall at the same frequency.
    rolloff: fx.filterSlope,
    Q: 0.6,
  });

  // Tape wow and flutter. Built by hand rather than with Tone.Vibrato so the
  // LFO phase can be locked to absolute track time. This matters more than it
  // sounds like it should: these two modulate a delay line that the whole
  // melodic bus passes through, so an LFO half a cycle out of step shifts the
  // music by a millisecond or so. That is inaudible on its own and a loud click
  // at a segment join, where one side is shifted and the other is not.
  const wow = new Tone.Delay(0.006, 0.05);
  const wowDepth = (mix.wobble / 100) * 0.0035 * fx.wowDepthScale;
  const wowLfo = new Tone.LFO({
    frequency: WOW_HZ,
    min: 0.006 - wowDepth,
    max: 0.006 + wowDepth,
    phase: lfoPhaseAt(WOW_HZ, timeOffset),
  });
  wowLfo.connect(wow.delayTime);
  wowLfo.start(0);

  const flutter = new Tone.Delay(0.003, 0.02);
  const flutterDepth = (mix.wobble / 100) * 0.0007 * fx.flutterDepthScale;
  const flutterLfo = new Tone.LFO({
    frequency: FLUTTER_HZ,
    min: 0.003 - flutterDepth,
    max: 0.003 + flutterDepth,
    phase: lfoPhaseAt(FLUTTER_HZ, timeOffset),
  });
  flutterLfo.connect(flutter.delayTime);
  flutterLfo.start(0);

  /**
   * Tape saturation, after the filter and before the wobble.
   *
   * That order is the physical one: the tape is what saturates and the tape is
   * what wows. It matters, because saturating after the wobble would generate
   * new harmonics from an already-modulated signal and smear them. At zero the
   * curve is the identity, so the default profile is bit-for-bit untouched.
   */
  const saturator = new Tone.WaveShaper(Array.from(saturationCurve(fx.saturation)));

  const melodicBus = new Tone.Gain(1);
  melodicBus.connect(duck);
  duck.connect(toneFilter);
  toneFilter.connect(saturator);
  saturator.connect(wow);
  wow.connect(flutter);
  flutter.connect(master);
  flutter.connect(sendFilter);

  /* ---- drums (not ducked; they cause the ducking) --------------------- */

  const kit = buildDrumKit(spec.seed, sampleRate, spec.kitId);

  /**
   * Drums that have a pitch are tuned to the track's key.
   *
   * The log drum is built at A and plays a scale, so in any key but the one
   * it happened to suit it was playing a tune in A minor over chords in
   * something else. It is moved, the shorter way round, to where its scale is
   * the key's own.
   *
   * A long kick has a note too. The 808's is a second of 45 Hz under a bass
   * line; left where it was built it sits a semitone off the bass in some
   * keys, which is heard as the low end being out of tune rather than as a
   * drum. It is moved to
   * the key's root or fifth, whichever is nearer, which is never more than
   * three semitones and so never changes what kind of kick it is. Short kicks
   * are left alone: under about half a second the ear hears a thump, not a
   * pitch, so in practice this is the 808.
   */
  const keyPc = keyRootPc(spec.key);
  // Its five notes are a minor pentatonic. Rooted on the key's sixth degree
  // that is the same five notes as the key's own pentatonic scale, which is
  // the one the melody is in, so the two play out of one set of notes.
  const logShift = ((keyPc + 18) % 12) - 6;
  const kick = getDrumKit(spec.kitId).kick;
  let kickTune = 1;
  if (kick.bodyDecay >= KICK_HAS_A_PITCH) {
    const built = Math.round(69 + 12 * Math.log2(kick.baseFreq / 440));
    const offsets = [0, 1, -1, 2, -2, 3, -3];
    const move = offsets.find((offset) => {
      const pc = (((built + offset - keyPc) % 12) + 12) % 12;
      return pc === 0 || pc === 7;
    }) ?? 0;
    kickTune = Math.pow(2, move / 12);
  }
  // Three slightly detuned copies of each voice, so repeated hits are not
  // stamped out identically. Resampling once costs nothing; doing it per hit
  // with playbackRate would mean a node per hit.
  const drumVariants = {} as Record<DrumVoice, Float32Array[]>;
  for (const voice of Object.keys(kit) as DrumVoice[]) {
    /**
     * The log drum is resampled to scale degrees rather than to a detune.
     *
     * Every other voice gets three copies a cent or two apart so repeated hits
     * are not identical. The log drum's variants are pitches, and the composer
     * chooses one per hit, because it plays notes rather than the same thump
     * with a different grain.
     */
    drumVariants[voice] = voice === "logdrum"
      ? LOG_DRUM_DEGREES.map((semitones) => resample(kit[voice], Math.pow(2, (semitones + logShift) / 12)))
      : DRUM_RATES.map((rate) => resample(kit[voice], voice === "kick" ? rate * kickTune : rate));
  }

  /**
   * A real kit, where the station has one and it has been loaded.
   *
   * Each recorded take replaces the computed copies of its drum. The takes are
   * different hits by a drummer rather than one hit detuned three ways, so the
   * rotation that used to disguise a repeated sample now plays three real
   * ones. Every take is brought to the energy of the computed drum it stands
   * in for: that level was set so that changing kit is not changing volume,
   * and a recording should not undo it.
   */
  const realKit = getDrumKit(spec.kitId).recording;
  const takes = realKit ? drumTakesAt(realKit.id, sampleRate, realKit.rate) : undefined;
  if (takes) {
    for (const voice of RECORDED_DRUM_VOICES) {
      const recorded = takes[voice];
      if (!recorded || recorded.length === 0) continue;
      const wanted = sumOfSquares(kit[voice]);
      drumVariants[voice] = recorded.map((take) => {
        const have = sumOfSquares(take);
        const gain = have > 0 && wanted > 0 ? Math.min(8, Math.max(0.1, Math.sqrt(wanted / have))) : 1;
        const out = new Float32Array(take.length);
        for (let i = 0; i < take.length; i++) out[i] = take[i] * gain;
        return out;
      });
    }
  }

  const drumBus = new Tone.Gain(faderGain(mix.drums, -8));
  const drumTone = new Tone.Filter({ type: "lowpass", frequency: 9000, rolloff: -12 });
  drumBus.connect(drumTone);
  drumTone.connect(master);
  const drumRoom = new Tone.Gain(0.16);
  drumTone.connect(drumRoom);
  drumRoom.connect(sendFilter);

  /* ---- texture (outside the ducking path entirely) -------------------- */

  const textureBus = new Tone.Gain(1);
  textureBus.connect(master);

  const loops: AudioBufferSourceNode[] = [];

  const vinylGain = new Tone.Gain(faderGain(mix.tapeDust, -26));
  vinylGain.connect(textureBus);
  if (mix.tapeDust > 0 || options.preallocateTextures) {
    // A real record's surface if one has been loaded, the computed one if not.
    const vinylBuffer = makeBuffer(
      recordedTexture(TEXTURE_RECORDINGS.vinyl, sampleRate) ?? buildVinylNoise(spec.seed, sampleRate, 8),
      sampleRate,
    );
    loops.push(startLoop(vinylBuffer, vinylGain, timeOffset));
  }

  let rainGain: Tone.Gain | null = null;
  if (mix.rain > 0 || options.preallocateTextures) {
    const rainBuffer = makeBuffer(
      recordedTexture(TEXTURE_RECORDINGS.rain, sampleRate) ?? buildRain(spec.seed, sampleRate, 10),
      sampleRate,
    );
    rainGain = new Tone.Gain(faderGain(mix.rain, -18));
    rainGain.connect(textureBus);
    loops.push(startLoop(rainBuffer, rainGain, timeOffset));
  }

  const crackleVariants = buildCrackle(spec.seed, sampleRate, 6);
  const crackleBus = new Tone.Gain(faderGain(mix.crackle, -20));
  crackleBus.connect(textureBus);

  /* ---- the mixer ------------------------------------------------------ */

  const windowSeconds = options.windowSeconds ?? 0;
  const instruments: InstrumentSpec = { ...DEFAULT_INSTRUMENTS, ...options.instruments };
  const voices = {
    keys: buildVoice(instruments.keys),
    melody: buildVoice(instruments.melody),
    bass: buildVoice(instruments.bass),
  };

  const overhang = overhangFor(arrangement, [voices.keys, voices.melody, voices.bass]);
  const mixer = new OneShotMixer(
    sampleRate, windowSeconds, overhang, [melodicBus, drumBus, crackleBus], options.realtime ?? false,
  );

  const graph: Graph = {
    spec,
    arrangement,
    timeOffset,
    master,
    toneFilter,
    fx,
    duck,
    mixer,
    voices,
    overhangSeconds: overhang,
    levels: {
      keys: faderGain(mix.keys, -11),
      melody: faderGain(mix.melody, -15),
      bass: faderGain(mix.bass, -7),
    },
    drumVariants,
    crackleVariants,
    flushEveryBar: windowSeconds <= 0,
    duckDepth: mix.duck / 100,
    controls: {
      drums: drumBus,
      crackle: crackleBus,
      vinyl: vinylGain,
      rain: rainGain,
      reverbSend,
      delaySend,
      wowLfo,
      flutterLfo,
    },
    dispose() {
      mixer.dispose();
      for (const loop of loops) {
        try {
          loop.stop();
        } catch {
          /* already stopped */
        }
        loop.disconnect();
      }
      for (const node of [
        master, dcBlock, reverb, delay, sendFilter, reverbSend, delaySend, duck, toneFilter,
        wow, wowLfo, flutter, flutterLfo, melodicBus, drumBus, drumTone, drumRoom,
        textureBus, vinylGain, crackleBus, ...(rainGain ? [rainGain] : []),
      ]) {
        try {
          node.dispose();
        } catch {
          /* disposed already */
        }
      }
    },
  };

  return graph;
}

/**
 * Start a looping texture at the position it would be in at `timeOffset`.
 *
 * The offset is quantised to a whole sample. Noise is uncorrelated from one
 * sample to the next, so starting the loop half a sample out gives a completely
 * different waveform, which at a segment join is a click, however quiet the
 * hiss is underneath everything else.
 */
function startLoop(buffer: AudioBuffer, destination: Tone.InputNode, timeOffset: number): AudioBufferSourceNode {
  const ctx = Tone.getContext();
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  source.loop = true;
  Tone.connect(source, destination);
  const frames = buffer.length;
  const offset = ((Math.round(timeOffset * buffer.sampleRate) % frames) + frames) % frames;
  source.start(0, offset / buffer.sampleRate);
  return source;
}

/* ------------------------------------------------------------- scheduling */

/**
 * Move every fader that can move without rebuilding the graph.
 *
 * Levels for the three melodic voices are applied when a note is written into a
 * buffer, so changing them takes effect from the next bar. Everything else is a
 * node parameter and takes effect immediately, ramped over a few milliseconds
 * so a dragged fader does not click.
 */
export function applyMix(graph: Graph, mix: MixSpec, bar: number): void {
  const { controls } = graph;
  const ramp = 0.03;

  graph.levels.keys = faderGain(mix.keys, -11);
  graph.levels.melody = faderGain(mix.melody, -15);
  graph.levels.bass = faderGain(mix.bass, -7);
  graph.duckDepth = mix.duck / 100;

  controls.drums.gain.rampTo(faderGain(mix.drums, -8), ramp);
  controls.crackle.gain.rampTo(faderGain(mix.crackle, -20), ramp);
  controls.vinyl.gain.rampTo(faderGain(mix.tapeDust, -26), ramp);
  controls.rain?.gain.rampTo(faderGain(mix.rain, -18), ramp);
  controls.reverbSend.gain.rampTo(faderGain(mix.space, -3), ramp);
  controls.delaySend.gain.rampTo(faderGain(mix.space, -11), ramp);

  // The faders can move while a track plays; the profile cannot, so it comes
  // from the graph rather than being resolved again here.
  const wowDepth = (mix.wobble / 100) * 0.0035 * graph.fx.wowDepthScale;
  controls.wowLfo.min = 0.006 - wowDepth;
  controls.wowLfo.max = 0.006 + wowDepth;
  const flutterDepth = (mix.wobble / 100) * 0.0007 * graph.fx.flutterDepthScale;
  controls.flutterLfo.min = 0.003 - flutterDepth;
  controls.flutterLfo.max = 0.003 + flutterDepth;

  graph.spec = { ...graph.spec, mix };
  setTone(graph, bar, Tone.getContext().currentTime, ramp);
}

/**
 * Set every section-dependent parameter to the value it should already have at
 * `bar`, with no ramp. Call once before scheduling a segment that starts in the
 * middle of a section, otherwise the filter would open from the wrong place.
 */
export function primeGraph(graph: Graph, bar: number, when = 0): void {
  setTone(graph, bar, when, 0);
}

/**
 * Where the tone filter should sit at a given bar.
 *
 * Four things multiply: the warmth fader, the mood's own brightness, the
 * section's, and the phrase's. The phrase term is the one that moves on a
 * timescale a listener notices: the filter opening across eight bars and
 * closing again over the next twelve is most of what stops a long stretch
 * sounding flat.
 */
function toneCutoffFor(graph: Graph, bar: number): number {
  const section = sectionAtBar(graph.arrangement, bar);
  const mood = getMood(section.moodId);
  const phrase = phraseAt(graph.spec, section, bar);
  // The profile's scale has to be here as well as at construction. This runs on
  // every section and phrase change, so leaving it out would set the cutoff
  // correctly once and then quietly overwrite it a bar later.
  const cutoff = warmthToCutoff(graph.spec.mix.warmth)
    * (0.75 + mood.brightness * 0.5)
    * section.brightness
    * phrase.brightness
    * graph.fx.filterScale;
  return Math.max(220, Math.min(16000, cutoff));
}

function setTone(graph: Graph, bar: number, when: number, rampSeconds: number): void {
  const target = toneCutoffFor(graph, bar);
  // A segment's first bar can land a few microseconds before zero once the
  // times have been through a subtraction, and automation will not take a
  // negative moment.
  const at = Math.max(0, when);
  if (rampSeconds <= 0) graph.toneFilter.frequency.setValueAtTime(target, at);
  else graph.toneFilter.frequency.rampTo(target, rampSeconds, at);
}

/**
 * Play one bar. `when` is an absolute time in the current audio context.
 *
 * This is the only place either path is allowed to schedule audio.
 */
export function scheduleBar(graph: Graph, spec: TrackSpec, bar: number, when: number): BarEvents {
  const events = composeBar(spec, bar, graph.arrangement);
  const section = events.section;

  // A section change eases in over two seconds rather than switching hard; a
  // phrase change moves the filter over a bar or so. Both are well inside the
  // pre-roll a segment throws away, so a chunked render and a continuous one
  // arrive at the same place.
  if (bar === section.startBar && bar > 0) setTone(graph, bar, when, 2);
  else if (events.phrase.isFirstBar) setTone(graph, bar, when, 1.5);

  // Anticipated chords can sit slightly before their bar, which is negative
  // time at the very start of a render. Clamping only ever affects the first
  // bar of a segment, and in a real render that bar is pre-roll and discarded.
  const at = (offset: number) => Math.max(0, when + offset);

  const { mixer, voices, levels } = graph;
  mixer.openBar(Math.max(0, when), events.barSeconds);

  // Each note gets an rng keyed to its own index rather than drawn from a
  // running stream, so a voice that needs noise gets the same noise for the
  // same note however many of its neighbours were scheduled first.
  /**
   * The parts that carry the energy follow the phrase wave in level.
   *
   * Bass is 62.7% of the mix and keys 18.4%, so this is where a thin phrase can
   * actually be heard to be thin. Applied as gain rather than as fewer notes,
   * which makes it an arrangement gesture rather than a compositional one: the
   * line underneath is unchanged and only its weight moves.
   */
  const density = events.phrase.density;
  const bassSwing = Tone.dbToGain(densityLevelDb(spec.feel, density, 2.5));
  const keysSwing = Tone.dbToGain(densityLevelDb(spec.feel, density, 1.5));

  const parts = [
    { notes: events.keys, voice: voices.keys, level: levels.keys * keysSwing, stream: Stream.KEYS },
    { notes: events.melody, voice: voices.melody, level: levels.melody, stream: Stream.MELODY },
    { notes: events.bass, voice: voices.bass, level: levels.bass * bassSwing, stream: Stream.BASS },
  ] as const;

  for (const part of parts) {
    for (let i = 0; i < part.notes.length; i++) {
      const note = part.notes[i];
      mixer.note(
        CH_MELODIC, part.voice, midiToFreq(note.midi), note.dur, note.vel * part.level,
        at(note.t), noteRng(spec.seed, bar, part.stream, i),
        // Absolute track time, so a pad's filter keeps drifting across bars and
        // across segment joins instead of restarting under every chord.
        graph.timeOffset + at(note.t),
      );
    }
  }

  for (const hit of events.drums) {
    const variants = graph.drumVariants[hit.kind];
    const index = hit.variant ?? hit.step;
    mixer.add(CH_DRUMS, variants[index % variants.length], at(hit.t), hit.vel);
    if (hit.kind === "kick") duckAt(graph, at(hit.t));
  }

  for (let i = 0; i < events.crackle.length; i++) {
    const click = events.crackle[i];
    const variant = graph.crackleVariants[(bar + i) % graph.crackleVariants.length];
    mixer.add(CH_TEXTURE, variant, at(click.t), click.vel);
  }

  // Live playback must hand each window to the graph before its start time
  // arrives, so it closes the window every bar. Offline lets it fill.
  if (graph.flushEveryBar) mixer.flush();

  return events;
}

/** Close the final window. The offline renderer calls this after the last bar. */
export function finishScheduling(graph: Graph): void {
  graph.mixer.flush();
}

/** Kick-triggered ducking: down by the duck depth, back up over 300 ms. */
function duckAt(graph: Graph, at: number): void {
  if (graph.duckDepth <= 0) return;
  const floor = 1 - graph.duckDepth;
  graph.duck.gain.setValueAtTime(floor, Math.max(0, at));
  graph.duck.gain.linearRampToValueAtTime(1, Math.max(0, at) + 0.3);
}
