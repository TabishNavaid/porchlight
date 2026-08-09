/**
 * The audio graph, and the one function that plays a bar through it.
 *
 * This module is the contract between the live studio and the offline renderer.
 * Both call `buildGraph` and `scheduleBar` and neither is allowed to schedule
 * anything by itself — if the two paths ever diverge, the preview stops
 * predicting the file and the product is broken.
 *
 * Two details make chunked rendering seamless:
 *
 *  - Every periodic modulator (tape wow, the vinyl loop position) is phase
 *    locked to absolute track time via `timeOffset`, so a chunk that starts 20
 *    minutes in has its LFOs exactly where the previous chunk left them.
 *  - Reverb and delay tails are handled by pre-roll in the renderer, not here.
 */

import * as Tone from "tone";

import { composeBar, type BarEvents, type DrumHit } from "./compose";
import { getMood } from "./moods";
import { buildCrackle, buildDrumKit, buildImpulse, buildRain, buildVinylNoise, type DrumVoice } from "./samples";
import { getArrangement, sectionAtBar, type Arrangement, type Section } from "./sections";
import type { MixSpec, TrackSpec } from "./spec";
import { midiToFreq } from "./theory";

/** Seconds of reverb and delay tail to let ring out past the last note. */
export const TAIL_SECONDS = 6;

/** Peak level the graph aims for before loudness normalisation. */
const MASTER_TRIM_DB = -6;

export interface GraphOptions {
  /**
   * Absolute time, in seconds from the start of the track, that this graph's
   * local time zero corresponds to. Phase-locks the modulators.
   */
  timeOffset?: number;
  /** Where the master bus goes. Defaults to the context destination. */
  destination?: Tone.InputNode;
}

export interface Graph {
  spec: TrackSpec;
  arrangement: Arrangement;
  timeOffset: number;
  master: Tone.Gain;
  toneFilter: Tone.Filter;
  duckNodes: Tone.Gain[];
  keys: Tone.PolySynth;
  melody: Tone.PolySynth;
  bass: Tone.PolySynth;
  drumBus: Tone.Gain;
  crackleBus: Tone.Gain;
  drumBuffers: Record<DrumVoice, AudioBuffer>;
  crackleBuffers: AudioBuffer[];
  loops: AudioBufferSourceNode[];
  duckDepth: number;
  dispose(): void;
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

function makeBuffer(channels: Float32Array[], sampleRate: number): AudioBuffer {
  const ctx = Tone.getContext();
  const buffer = ctx.createBuffer(channels.length, channels[0].length, sampleRate);
  for (let c = 0; c < channels.length; c++) buffer.getChannelData(c).set(channels[c]);
  return buffer;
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

  const impulse = makeBuffer(buildImpulse(spec.seed, sampleRate, 2.9, 0.022), sampleRate);
  const reverb = new Tone.Convolver({ normalize: true });
  reverb.buffer = impulse as unknown as Tone.ToneAudioBuffer;
  const reverbSend = new Tone.Gain(faderGain(mix.space, -3));
  reverbSend.connect(reverb);
  reverb.connect(master);

  const delay = new Tone.FeedbackDelay({
    delayTime: (60 / spec.bpm) * 0.75, // dotted eighth
    feedback: 0.32,
    wet: 1,
    maxDelay: 2,
  });
  const delaySend = new Tone.Gain(faderGain(mix.space, -10));
  delaySend.connect(delay);
  delay.connect(master);

  /* ---- melodic bus (ducked) ----------------------------------------- */

  const duckDepth = mix.duck / 100;

  const melodicDuck = new Tone.Gain(1);
  const bassDuck = new Tone.Gain(1);

  const section0 = sectionAtBar(arrangement, 0);
  const mood = getMood(spec.moodId);
  const baseCutoff = warmthToCutoff(mix.warmth) * (0.75 + mood.brightness * 0.5);
  const toneFilter = new Tone.Filter({
    type: "lowpass",
    frequency: baseCutoff * section0.brightness,
    rolloff: -12,
    Q: 0.6,
  });

  // Tape wow and flutter. Built by hand rather than with Tone.Vibrato so the
  // LFO phase can be locked to absolute track time — a free-running LFO would
  // jump at every chunk boundary and you would hear it.
  const wow = new Tone.Delay(0.006, 0.05);
  const wowDepth = (mix.wobble / 100) * 0.0035;
  const wowLfo = new Tone.LFO({
    frequency: 0.48,
    min: 0.006 - wowDepth,
    max: 0.006 + wowDepth,
    phase: (((0.48 * timeOffset * 360) % 360) + 360) % 360,
  });
  wowLfo.connect(wow.delayTime);
  wowLfo.start(0);

  const flutter = new Tone.Delay(0.003, 0.02);
  const flutterDepth = (mix.wobble / 100) * 0.0007;
  const flutterLfo = new Tone.LFO({
    frequency: 5.7,
    min: 0.003 - flutterDepth,
    max: 0.003 + flutterDepth,
    phase: (((5.7 * timeOffset * 360) % 360) + 360) % 360,
  });
  flutterLfo.connect(flutter.delayTime);
  flutterLfo.start(0);

  const melodicBus = new Tone.Gain(1);
  melodicBus.connect(melodicDuck);
  melodicDuck.connect(toneFilter);
  toneFilter.connect(wow);
  wow.connect(flutter);
  flutter.connect(master);
  flutter.connect(reverbSend);
  flutter.connect(delaySend);

  /* ---- instruments --------------------------------------------------- */

  // Electric-piano-ish: FM with a low modulation index is most of the sound.
  const keys = new Tone.PolySynth(Tone.FMSynth, {
    harmonicity: 3.01,
    modulationIndex: 3.2,
    oscillator: { type: "sine" },
    envelope: { attack: 0.006, decay: 1.6, sustain: 0.12, release: 1.9 },
    modulation: { type: "sine" },
    modulationEnvelope: { attack: 0.004, decay: 0.42, sustain: 0, release: 0.4 },
  });
  keys.maxPolyphony = 24;
  const keysGain = new Tone.Gain(faderGain(mix.keys, -9));
  keys.connect(keysGain);
  keysGain.connect(melodicBus);

  const melody = new Tone.PolySynth(Tone.Synth, {
    oscillator: { type: "triangle" },
    envelope: { attack: 0.02, decay: 0.4, sustain: 0.25, release: 0.9 },
  });
  melody.maxPolyphony = 8;
  const melodyTone = new Tone.Filter({ type: "lowpass", frequency: 3200, rolloff: -12 });
  const melodyGain = new Tone.Gain(faderGain(mix.melody, -14));
  melody.connect(melodyTone);
  melodyTone.connect(melodyGain);
  melodyGain.connect(melodicBus);

  // The bass ducks with everything else but stays out of the reverb, which is
  // the difference between a warm low end and a muddy one.
  const bass = new Tone.PolySynth(Tone.Synth, {
    oscillator: { type: "triangle" },
    envelope: { attack: 0.014, decay: 0.5, sustain: 0.45, release: 0.5 },
  });
  bass.maxPolyphony = 6;
  const bassTone = new Tone.Filter({ type: "lowpass", frequency: 340, rolloff: -12, Q: 0.8 });
  const bassGain = new Tone.Gain(faderGain(mix.bass, -7));
  bass.connect(bassTone);
  bassTone.connect(bassGain);
  bassGain.connect(bassDuck);
  bassDuck.connect(master);

  /* ---- drums (not ducked; they cause the ducking) --------------------- */

  const kit = buildDrumKit(spec.seed, sampleRate);
  const drumBuffers = {} as Record<DrumVoice, AudioBuffer>;
  for (const voice of Object.keys(kit) as DrumVoice[]) {
    drumBuffers[voice] = makeBuffer([kit[voice]], sampleRate);
  }
  const drumBus = new Tone.Gain(faderGain(mix.drums, -8));
  const drumTone = new Tone.Filter({ type: "lowpass", frequency: 9000, rolloff: -12 });
  drumBus.connect(drumTone);
  drumTone.connect(master);
  const drumRoom = new Tone.Gain(0.18);
  drumTone.connect(drumRoom);
  drumRoom.connect(reverbSend);

  /* ---- texture (outside the ducking path entirely) -------------------- */

  const textureBus = new Tone.Gain(1);
  textureBus.connect(master);

  const loops: AudioBufferSourceNode[] = [];

  const vinylBuffer = makeBuffer(buildVinylNoise(spec.seed, sampleRate, 8), sampleRate);
  const vinylGain = new Tone.Gain(faderGain(mix.tapeDust, -26));
  vinylGain.connect(textureBus);
  if (mix.tapeDust > 0) {
    loops.push(startLoop(vinylBuffer, vinylGain, timeOffset));
  }

  if (mix.rain > 0) {
    const rainBuffer = makeBuffer(buildRain(spec.seed, sampleRate, 10), sampleRate);
    const rainGain = new Tone.Gain(faderGain(mix.rain, -18));
    rainGain.connect(textureBus);
    loops.push(startLoop(rainBuffer, rainGain, timeOffset));
  }

  const crackleBuffers = buildCrackle(spec.seed, sampleRate, 6).map((c) => makeBuffer([c], sampleRate));
  const crackleBus = new Tone.Gain(faderGain(mix.crackle, -20));
  crackleBus.connect(textureBus);

  const graph: Graph = {
    spec,
    arrangement,
    timeOffset,
    master,
    toneFilter,
    duckNodes: [melodicDuck, bassDuck],
    keys,
    melody,
    bass,
    drumBus,
    crackleBus,
    drumBuffers,
    crackleBuffers,
    loops,
    duckDepth,
    dispose() {
      for (const loop of loops) {
        try {
          loop.stop();
        } catch {
          /* already stopped */
        }
        loop.disconnect();
      }
      for (const node of [
        master, dcBlock, reverb, reverbSend, delay, delaySend, melodicDuck, bassDuck,
        toneFilter, wow, wowLfo, flutter, flutterLfo, melodicBus, keys, keysGain, melody,
        melodyTone, melodyGain, bass, bassTone, bassGain, bassDuck, drumBus, drumTone,
        drumRoom, textureBus, vinylGain, crackleBus,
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

/** Start a looping texture at the position it would be in at `timeOffset`. */
function startLoop(buffer: AudioBuffer, destination: Tone.InputNode, timeOffset: number): AudioBufferSourceNode {
  const ctx = Tone.getContext();
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  source.loop = true;
  Tone.connect(source, destination);
  const offset = ((timeOffset % buffer.duration) + buffer.duration) % buffer.duration;
  source.start(0, offset);
  return source;
}

/* ------------------------------------------------------------- scheduling */

/**
 * Set every section-dependent parameter to the value it should already have at
 * `bar`, with no ramp. Call once before scheduling a chunk that starts in the
 * middle of a section, otherwise the filter would open from the wrong place.
 */
export function primeGraph(graph: Graph, bar: number, when = 0): void {
  const section = sectionAtBar(graph.arrangement, bar);
  applySection(graph, section, when, 0);
}

function applySection(graph: Graph, section: Section, when: number, rampSeconds: number): void {
  const mood = getMood(section.moodId);
  const cutoff = warmthToCutoff(graph.spec.mix.warmth) * (0.75 + mood.brightness * 0.5) * section.brightness;
  const clamped = Math.max(220, Math.min(16000, cutoff));
  if (rampSeconds <= 0) {
    graph.toneFilter.frequency.setValueAtTime(clamped, when);
  } else {
    graph.toneFilter.frequency.rampTo(clamped, rampSeconds, when);
  }
}

/**
 * Play one bar. `when` is an absolute time in the current audio context.
 *
 * This is the only place either path is allowed to schedule audio.
 */
export function scheduleBar(graph: Graph, spec: TrackSpec, bar: number, when: number): BarEvents {
  const events = composeBar(spec, bar, graph.arrangement);
  const section = events.section;

  // A section change eases in over two seconds rather than switching hard.
  if (bar === section.startBar && bar > 0) {
    applySection(graph, section, when, 2);
  }

  // Anticipated chords can sit slightly before their bar, which is negative
  // time at the very start of a render. Clamping only ever affects the first
  // bar of a segment, and in a real render that bar is pre-roll and discarded.
  const at = (offset: number) => Math.max(0, when + offset);

  for (const note of events.keys) {
    graph.keys.triggerAttackRelease(midiToFreq(note.midi), note.dur, at(note.t), note.vel);
  }
  for (const note of events.bass) {
    graph.bass.triggerAttackRelease(midiToFreq(note.midi), note.dur, at(note.t), note.vel);
  }
  for (const note of events.melody) {
    graph.melody.triggerAttackRelease(midiToFreq(note.midi), note.dur, at(note.t), note.vel);
  }

  for (const hit of events.drums) {
    playDrum(graph, hit, at(hit.t));
    if (hit.kind === "kick") duck(graph, at(hit.t));
  }

  for (let i = 0; i < events.crackle.length; i++) {
    const click = events.crackle[i];
    const buffer = graph.crackleBuffers[(bar + i) % graph.crackleBuffers.length];
    playBuffer(buffer, graph.crackleBus, at(click.t), click.vel, 1);
  }

  return events;
}

const DRUM_RATE: Record<DrumVoice, number> = {
  kick: 1, snare: 1, ghost: 1, hat: 1, openhat: 1, rim: 1,
};

function playDrum(graph: Graph, hit: DrumHit, at: number): void {
  const buffer = graph.drumBuffers[hit.kind];
  // A touch of pitch variation stops repeated hits sounding stamped out.
  const rate = DRUM_RATE[hit.kind] * (1 + ((hit.step % 5) - 2) * 0.004);
  playBuffer(buffer, graph.drumBus, at, hit.vel, rate);
}

function playBuffer(
  buffer: AudioBuffer,
  destination: Tone.InputNode,
  at: number,
  gain: number,
  rate: number,
): void {
  const ctx = Tone.getContext();
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  source.playbackRate.value = rate;
  const amp = ctx.createGain();
  amp.gain.value = gain;
  source.connect(amp);
  Tone.connect(amp, destination);
  source.start(Math.max(0, at));
  source.onended = () => {
    source.disconnect();
    amp.disconnect();
  };
}

/** Kick-triggered ducking: down by the duck depth, back up over 300 ms. */
function duck(graph: Graph, at: number): void {
  if (graph.duckDepth <= 0) return;
  const floor = 1 - graph.duckDepth;
  for (const node of graph.duckNodes) {
    node.gain.setValueAtTime(floor, Math.max(0, at));
    node.gain.linearRampToValueAtTime(1, Math.max(0, at) + 0.3);
  }
}
