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

/** How far ahead of the audio clock bars are scheduled. */
const LOOKAHEAD_SECONDS = 0.7;

/** How often we check whether another bar needs scheduling. */
const TICK_MS = 60;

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
  return `${spec.seed}|${spec.moodId}|${spec.key}|${spec.bpm}|${spec.swing}|${spec.arc}|${spec.minutes}`;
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

  async start(fromBar = 0): Promise<void> {
    if (this.running) return;
    // Browsers only allow audio to begin from a user gesture; this resolves the
    // context that Tone created lazily.
    await Tone.start();
    this.begin(fromBar);
    this.running = true;
    this.listeners.onRunningChange?.(true);
    this.timer = setInterval(() => this.pump(), TICK_MS);
    this.pump();
  }

  stop(): void {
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
    const start = context.currentTime + 0.12;
    this.originBar = bar;
    this.originTime = start;
    this.nextBar = bar;

    const graph = buildGraph(this.spec, {
      timeOffset: timeAtBar(this.arrangement, bar),
      windowSeconds: 0,
      preallocateTextures: true,
    });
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
    const now = Tone.getContext().currentTime;
    const originAt = timeAtBar(this.arrangement, this.originBar);

    while (this.nextBar < this.arrangement.totalBars) {
      const when = this.originTime + (timeAtBar(this.arrangement, this.nextBar) - originAt);
      if (when > now + LOOKAHEAD_SECONDS) break;
      const events = scheduleBar(graph, this.spec, this.nextBar, when);
      this.listeners.onBarScheduled?.(events);
      this.nextBar++;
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
