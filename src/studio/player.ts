/**
 * Live playback.
 *
 * The studio previews the file it would render, so it schedules bars through
 * exactly the same `buildGraph` and `scheduleBar` the offline renderer uses.
 * The only difference is *when* bars are handed over:
 * offline schedules the whole segment at once, live schedules a little ahead of
 * the playhead, because you cannot hand the audio thread a buffer that was
 * supposed to start a second ago.
 *
 * Timing comes from the audio clock, never from `setTimeout`. The interval only
 * decides how often we look; what we schedule is always an exact audio time.
 */

import * as Tone from "tone";

import { applyMix, buildGraph, scheduleBar, primeGraph, type Graph } from "@/engine/graph";
import { getArrangement, timeAtBar, type Arrangement } from "@/engine/sections";
import type { BarEvents } from "@/engine/compose";
import type { TrackSpec } from "@/engine/spec";
import { instrumentsFor } from "@/styles";
import { ensureRecordings, missingRecordings } from "@/lib/load-recordings";

/**
 * How far ahead of the audio clock bars are scheduled.
 *
 * Measured rather than chosen (`scripts/live-timing.ts`). A bar's buffer opens
 * half a second before the bar does, so at the 0.7 seconds this used to be, a
 * bar reached the audio thread with about 150 ms to spare on a quiet page and
 * late whenever the page was busy for longer than that. In a background tab,
 * where the browser holds timers to once a second, three bars in four were
 * late, by up to 0.7 seconds, and a late bar played in full over the next one.
 *
 * Two seconds leaves a bar at least half a second early even when the check
 * below only runs once a second. The cost is that a keys, bass or melody fader
 * is heard from the next bar not yet written, which is now a bar or so later.
 */
const LOOKAHEAD_SECONDS = 2;

/**
 * Inside this, the next bar is written in the same pass rather than left for
 * the next tick. Normally one bar is written per tick, so the page is never
 * held for two bars' worth of synthesis at once; this is for when ticks are
 * arriving a second apart and the bars are shorter than that.
 */
const URGENT_SECONDS = 1.2;

/** How often we check whether another bar needs scheduling. */
const TICK_MS = 60;

/**
 * The shortest gap between starting and the first bar sounding, and the
 * longest. The actual gap scales with how long the graph took to build, which
 * is the best available measure of how long this machine will take to write
 * the first bar.
 */
const START_DELAY_MIN = 0.15;
const START_DELAY_MAX = 0.6;

/** Fade used when the graph has to be rebuilt under a playing track. */
const SWAP_SECONDS = 0.08;

export interface PlayerListeners {
  /** Called when a bar is scheduled, with the events it will play. */
  onBarScheduled?: (events: BarEvents) => void;
  /** Called when playback starts or stops. */
  onRunningChange?: (running: boolean) => void;
  /**
   * Called once the last bar of the arrangement has played out.
   *
   * Without it a finished track wraps to its own first bar, which is right for
   * a studio preview of one piece and wrong for a radio: a station that plays
   * one track forever is a loop. Radio hands this in and advances the seed, so
   * "continues indefinitely" means more music rather than the same music again.
   */
  onEnded?: () => void;
}

/** Fields that change what the notes are, rather than how loud they sound. */
function structuralKey(spec: TrackSpec): string {
  // The pack, the kit and the room are in here because they are built into
  // the graph: the instruments, the drum samples and the reverb are made once
  // when it is. Changing one of them has to rebuild it, or the change is not
  // heard until the track is stopped and started.
  return [
    spec.seed, spec.moodId, spec.key, spec.bpm, spec.swing, spec.arc, spec.minutes,
    spec.packId ?? "", spec.kitId, spec.fxId,
  ].join("|");
}

export class LivePlayer {
  private graph: Graph | null = null;
  private arrangement: Arrangement;
  private timer: ReturnType<typeof setInterval> | null = null;
  /** Audio time at which the current playback run's `originBar` begins. */
  private originTime = 0;
  private originBar = 0;
  private nextBar = 0;
  private running = false;
  private key: string;

  constructor(private spec: TrackSpec, private listeners: PlayerListeners = {}) {
    this.arrangement = getArrangement(spec);
    this.key = structuralKey(spec);
  }

  get isRunning(): boolean {
    return this.running;
  }

  /**
   * Seconds into the track, from the audio clock. Read this from a rAF loop
   * rather than storing it in component state; sixty React renders a second
   * would fight the audio thread for the main thread.
   */
  position(): number {
    if (!this.running) return timeAtBar(this.arrangement, this.originBar);
    const elapsed = Tone.getContext().currentTime - this.originTime;
    return timeAtBar(this.arrangement, this.originBar) + Math.max(0, elapsed);
  }

  /** Counts starts and stops, so a start that was waiting knows it has been overtaken. */
  private startToken = 0;

  async start(fromBar = 0): Promise<void> {
    if (this.running) return;
    const token = ++this.startToken;
    // Browsers only allow audio to begin from a user gesture; this resolves the
    // context that Tone created lazily.
    await Tone.start();
    // The station's recorded instruments, if it has any and they are not in
    // memory yet. Waited for here, before the sound is built, because a voice
    // decides between its recording and its stand-in once, when it is made.
    await ensureRecordings(this.spec);
    // Stopped, or started again, while the instruments were arriving.
    if (token !== this.startToken || this.running) return;
    this.begin(fromBar);
    this.running = true;
    this.listeners.onRunningChange?.(true);
    this.timer = setInterval(() => this.pump(), TICK_MS);
    this.pump();
  }

  stop(): void {
    this.startToken++;
    if (!this.running) return;
    const restingBar = this.currentBar();
    this.running = false;
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.teardown();
    this.originBar = restingBar;
    this.listeners.onRunningChange?.(false);
  }

  /** Jump to a bar. Safe whether or not anything is playing. */
  seek(bar: number): void {
    const target = Math.max(0, Math.min(bar, this.arrangement.totalBars - 1));
    if (!this.running) {
      this.originBar = target;
      return;
    }
    this.teardown();
    this.begin(target);
    this.pump();
  }

  currentBar(): number {
    const time = this.position();
    const { sections } = this.arrangement;
    const last = sections[sections.length - 1];
    if (time >= last.endTime) return last.endBar - 1;
    let lo = 0;
    let hi = sections.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (time < sections[mid].endTime) hi = mid;
      else lo = mid + 1;
    }
    const section = sections[lo];
    return section.startBar + Math.floor((time - section.startTime) / ((60 / section.bpm) * 4));
  }

  /**
   * Take a new spec. Faders move on the running graph; anything that changes
   * the notes themselves rebuilds it and picks up from the current bar.
   */
  update(spec: TrackSpec): void {
    const nextKey = structuralKey(spec);
    const structural = nextKey !== this.key;
    this.spec = spec;
    this.key = nextKey;
    this.arrangement = getArrangement(spec);

    if (!this.running) return;

    if (!structural) {
      if (this.graph) applyMix(this.graph, spec.mix, this.currentBar());
      return;
    }

    // A change of station can need instruments that have not been fetched.
    // The old track keeps playing while they arrive, then the swap happens;
    // if the spec has moved on again by then, that later change does its own.
    if (missingRecordings(spec).length > 0) {
      void ensureRecordings(spec).then(() => {
        if (this.running && this.key === nextKey) this.swap();
      });
      return;
    }
    this.swap();
  }

  /** Fade the playing graph out and start a new one from the top of the next bar. */
  private swap(): void {
    // Rebuilding under a playing track would click, so duck the old graph out
    // first and start the new one from the top of the next bar.
    const resumeAt = this.currentBar() + 1;
    const old = this.graph;
    if (old) {
      old.master.gain.rampTo(0, SWAP_SECONDS);
      setTimeout(() => old.dispose(), SWAP_SECONDS * 1000 + 120);
      this.graph = null;
    }
    this.begin(resumeAt, SWAP_SECONDS);
    this.pump();
  }

  dispose(): void {
    this.stop();
    this.teardown();
  }

  /* ------------------------------------------------------------ internals */

  private begin(bar: number, fadeIn = 0): void {
    const context = Tone.getContext();

    // The graph first, and the clock read afterwards. Building it synthesises
    // the drum kit, the room and the textures, which is a few hundred
    // milliseconds of work; a start time chosen before that has gone by before
    // the first bar exists, and the track opened with its first bar late.
    const before = performance.now();
    const graph = buildGraph(this.spec, {
      // The pack's own voices. Without this every station plays the default
      // piano, lead and bass over its own drums.
      instruments: instrumentsFor(this.spec),
      timeOffset: timeAtBar(this.arrangement, bar),
      windowSeconds: 0,
      preallocateTextures: true,
      realtime: true,
    });
    const buildSeconds = (performance.now() - before) / 1000;

    const delay = Math.min(START_DELAY_MAX, Math.max(START_DELAY_MIN, buildSeconds * 0.6));
    const start = context.currentTime + delay;
    this.originBar = bar;
    this.originTime = start;
    this.nextBar = bar;

    primeGraph(graph, bar, start);
    if (fadeIn > 0) {
      graph.master.gain.setValueAtTime(0, start);
      graph.master.gain.linearRampToValueAtTime(1, start + fadeIn);
    }
    this.graph = graph;
  }

  private teardown(): void {
    this.graph?.dispose();
    this.graph = null;
  }

  /** Schedule whatever bars fall inside the look-ahead window. */
  private pump(): void {
    const graph = this.graph;
    if (!graph || !this.running) return;
    const context = Tone.getContext();
    const now = context.currentTime;
    const originAt = timeAtBar(this.arrangement, this.originBar);

    let horizon = LOOKAHEAD_SECONDS;
    while (this.nextBar < this.arrangement.totalBars) {
      const when = this.originTime + (timeAtBar(this.arrangement, this.nextBar) - originAt);
      // Read again each time round: writing a bar takes real time.
      if (when > context.currentTime + horizon) break;
      const events = scheduleBar(graph, this.spec, this.nextBar, when);
      this.listeners.onBarScheduled?.(events);
      this.nextBar++;
      // One bar a tick, unless the one after it is already close.
      horizon = URGENT_SECONDS;
    }

    // Reached the end of the track. Whoever owns the player decides what that
    // means; with nobody listening it wraps rather than falling silent.
    if (this.nextBar >= this.arrangement.totalBars) {
      const endsAt = this.originTime + (this.arrangement.totalSeconds - originAt);
      if (now >= endsAt) {
        const ended = this.listeners.onEnded;
        if (ended) ended();
        else this.seek(0);
      }
    }
  }
}
