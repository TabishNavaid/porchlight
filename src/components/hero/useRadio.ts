"use client";

/**
 * The radio: music that starts on one press and keeps going.
 *
 * The hard part is not the music. The engine already writes any bar of any
 * track as a pure function of the seed and the bar number, and `LivePlayer`
 * already schedules bars a little ahead of the audio clock. Radio is the
 * scheduling around that — which seed, which style, and what happens when a
 * track runs out — plus one constraint the studio does not have: it has to
 * survive being left on.
 *
 * Three sources sit behind one interface, because a browser will not let an
 * AudioContext advance before a gesture and the page still has to be moving
 * when somebody arrives.
 *
 * The opening passage's band energies are measured ahead of time by
 * `scripts/hero-timeline.ts`, from a real render of the seed the page opens on.
 * They are the engine's own numbers, produced by the same arithmetic in
 * `bands.ts` that measures the live ones, and they cost the tab nothing, so the
 * ribbons move on their first frame instead of after a second of blocking work.
 *
 * Ask for a different track and it renders that one here, offline, on idle; a
 * gesture is a reasonable moment to spend a thread. Press play and the numbers
 * come from a `Tone.Analyser` on the destination instead.
 *
 * Nothing here is React state that moves at frame rate. Band energies belong in
 * a ref the drawing loop reads; what reaches state is the seed, the style, the
 * status and the share query, which change when somebody does something.
 *
 * What keeps it alive for hours:
 *
 *  - One player at a time. Advancing disposes the old one before building the
 *    next, and the effect that owns it disposes on unmount.
 *  - Nothing accumulates per bar. `onBarScheduled` is not subscribed, so no
 *    array grows and no React render happens at the tempo.
 *  - The mixer releases each window when it finishes (see `OneShotMixer`),
 *    which is what stops a bar's buffers piling up for the length of a session.
 */

import { useCallback, useEffect, useRef, useState } from "react";

import {
  BAND_COUNT, FFT_SIZE, FRAMES_PER_SECOND,
  PREVIEW_BARS, PREVIEW_CHUNK_BARS, PREVIEW_RATE,
  measure, unpackTimeline, type BandTimeline,
} from "@/components/hero/bands";
import { readBands, smoothBands } from "@/lib/bands";
import { HERO_SEED, HERO_TIMELINE } from "@/content/hero-timeline";
import { PACK_INDEX } from "@/content/pack-index";
import type { MixKey, MixSpec, TrackSpec } from "@/engine/spec";

export { BAND_COUNT };

/**
 * Where the sliders sit before anything has been played.
 *
 * These are the engine's own defaults, written out here rather than imported:
 * the import would pull the spec module, and with it the moods, keys and
 * feels, into a page that has promised to load no engine until somebody
 * presses something. Once a station has been played the sliders move to that
 * style's own balance, which is the real answer.
 */
const RESTING_MIX: MixSpec = {
  keys: 72, bass: 68, melody: 52, drums: 64, tapeDust: 38, crackle: 30,
  rain: 0, warmth: 55, space: 45, wobble: 35, duck: 30,
};

/** The style the shipped timeline was measured from. */
export const RADIO_PACK_ID = "chillhop";

/**
 * How long a radio track runs before the station moves on.
 *
 * About the length of a song. Each track is a different key, tempo and set of
 * chords, so this is how often somebody who leaves the page on hears
 * something new: fifteen times an hour rather than three. At twenty minutes,
 * which this used to be, a station played what was in effect one long piece,
 * and the radio was endless only in the sense that it did not stop.
 */
const RADIO_MINUTES = 4;

export type RadioStatus = "loading" | "silent" | "playing";

/** A whole number that is never zero, since zero is not a usable seed. */
function rollSeed(): number {
  return (Math.floor(Math.random() * 0xfffffff) >>> 0) || 1;
}

export function useRadio(enabled: boolean) {
  // Starts muted with a passage already available to show, so the page has no
  // state in which nothing is happening before the engine is asked for
  // anything.
  const [status, setStatus] = useState<RadioStatus>("silent");
  const [seed, setSeed] = useState<number>(HERO_SEED);
  const [packId, setPackId] = useState<string>(RADIO_PACK_ID);
  /**
   * The query the two secondary actions link to, built after the engine has
   * loaded rather than on render. `specToQuery` lives in `engine/spec`, and a
   * static import of it here would put the spec module, the moods, the keys and
   * the feels into the landing page's first chunk to render two hrefs that
   * nobody can use until they have pressed play.
   */
  const [shareQuery, setShareQuery] = useState<string | null>(null);
  /** Bumped by the player when a track runs out. See the effect below. */
  const [ended, setEnded] = useState(0);

  const bands = useRef<Float32Array>(new Float32Array(BAND_COUNT));

  /**
   * Unpacked on the first render rather than in an effect, so the very first
   * frame the drawing loop asks for already has numbers behind it, which is the
   * point of shipping them. Decoding 3 kB of base64 is cheap enough not to
   * defer, and the clock starts with it so the passage opens at its first frame
   * rather than wherever `now % count` happens to land.
   */
  const [opening] = useState(() => ({
    timeline: unpackTimeline(HERO_TIMELINE),
    started: performance.now(),
  }));

  const timeline = useRef<BandTimeline>(opening.timeline);
  const started = useRef(opening.started);
  const analyser = useRef<{ getValue(): Float32Array | Float32Array[] } | null>(null);
  const player = useRef<{
    start(b?: number): Promise<void>; stop(): void; dispose(): void; update(spec: TrackSpec): void;
  } | null>(null);

  /**
   * The mix, in three pieces.
   *
   * `mix` is what the sliders show. `touched` is only the faders somebody has
   * actually moved, and it is what survives a change of station: a style
   * arrives with its own balance (Felt Piano has no drums at all), and that
   * balance should win everywhere the listener has not said otherwise.
   * `current` is the spec that is sounding, so a slider can move the running
   * graph instead of restarting the track.
   */
  const [mix, setMixState] = useState<MixSpec>(RESTING_MIX);
  const touched = useRef<Partial<MixSpec>>({});
  const current = useRef<TrackSpec | null>(null);
  const encode = useRef<((spec: TrackSpec) => string) | null>(null);
  const smoothed = useRef<Float32Array>(new Float32Array(BAND_COUNT));
  /**
   * Read by `onEnded`, which is a callback the player holds for as long as it
   * lives and therefore cannot close over this render's values.
   */
  const packRef = useRef(packId);
  useEffect(() => { packRef.current = packId; }, [packId]);
  /**
   * Wander: when a track ends, move to another station instead of staying.
   *
   * Off, the radio is one station that never repeats. On, it is all fourteen,
   * a few minutes of each, which is the nearest thing here to leaving a
   * playlist running. Mirrored into a ref the same way the station is, because
   * the effect that starts the next track reads it at the moment a track ends
   * and should not restart when the switch is flipped.
   */
  const [wander, setWander] = useState(false);
  const wanderRef = useRef(wander);
  useEffect(() => { wanderRef.current = wander; }, [wander]);
  /** Counts starts, so an overtaken one can stand down. See `play`. */
  const attempt = useRef(0);

  /* ---- building a spec, without the engine on the first chunk ------------ */

  const specFor = useCallback(async (nextSeed: number, nextPack: string) => {
    const [{ getPack, stationSpec, instrumentsFor }, { specToQuery }] = await Promise.all([
      import("@/styles"),
      import("@/engine/spec"),
    ]);
    const pack = getPack(nextPack);
    if (!pack) throw new Error(`no style pack called ${nextPack}`);
    // The seed chooses the key, the tempo and the chords as well as the
    // notes, so two tracks on one station are two different pieces.
    const base = stationSpec(pack, nextSeed, { minutes: RADIO_MINUTES });
    const spec: TrackSpec = { ...base, mix: { ...base.mix, ...touched.current } };
    encode.current = specToQuery;
    return { spec, query: specToQuery(spec), instruments: instrumentsFor(spec) };
  }, []);

  /* ---- a track we have no timeline for: render one, on idle -------------- */

  useEffect(() => {
    if (!enabled) return;
    /**
     * The opening track is already measured and shipped, so the common case
     * (somebody arrives, reads, and leaves) never runs the engine at all. This
     * runs only after a press, which is a moment where a little work is
     * expected.
     */
    if (seed === HERO_SEED && packId === RADIO_PACK_ID) return;
    /**
     * Nothing to draw ahead of time while something is sounding: the bands come
     * from the analyser on the destination, and this would spend a second of
     * offline rendering on numbers that are never read. Checked through the ref
     * rather than through `status`, so that starting and stopping does not
     * re-enter this effect.
     */
    if (player.current) return;

    let cancelled = false;

    const build = async () => {
      setStatus((s) => (s === "playing" ? s : "loading"));
      try {
        const [{ renderBars }, { spec, instruments }] = await Promise.all([
          import("@/render/offline"),
          specFor(seed, packId),
        ]);
        if (cancelled) return;

        /**
         * A bar at a time, yielding in between. The total work is the same;
         * what changes is that it arrives as several short tasks instead of one
         * long one, so a click during the render is answered rather than
         * queued behind it.
         */
        const pieces: BandTimeline[] = [];
        for (let bar = 0; bar < PREVIEW_BARS; bar += PREVIEW_CHUNK_BARS) {
          const last = bar + PREVIEW_CHUNK_BARS >= PREVIEW_BARS;
          const channels = await renderBars(
            { ...spec, mix: { ...spec.mix, rain: 0 } },
            bar,
            Math.min(bar + PREVIEW_CHUNK_BARS, PREVIEW_BARS),
            PREVIEW_RATE,
            last ? 2 : 0,
            // The station's own voices, so the picture moves to what will play.
            { instruments },
          );
          if (cancelled) return;
          pieces.push(measure(channels[0], PREVIEW_RATE));
          await new Promise((resolve) => setTimeout(resolve, 0));
          if (cancelled) return;
        }

        const count = pieces.reduce((total, piece) => total + piece.count, 0);
        const frames = new Float32Array(count * BAND_COUNT);
        let at = 0;
        for (const piece of pieces) {
          frames.set(piece.frames, at);
          at += piece.count * BAND_COUNT;
        }

        timeline.current = { frames, count };
        started.current = performance.now();
        setStatus((s) => (s === "playing" ? s : "silent"));
      } catch (error) {
        // The page still reads without this, but a silent catch here reports
        // the same state as success and hides a broken engine, so say so.
        console.error("[porchlight] radio preview failed to render", error);
        if (!cancelled) setStatus((s) => (s === "playing" ? s : "silent"));
      }
    };

    // On idle rather than on a timer. The page is long since interactive by the
    // time anyone clicks, so there is nothing left to stay out of the way of.
    const idle = window.requestIdleCallback
      ? window.requestIdleCallback(() => void build(), { timeout: 2000 })
      : window.setTimeout(() => void build(), 0);

    return () => {
      cancelled = true;
      if (window.cancelIdleCallback) window.cancelIdleCallback(idle as number);
      else window.clearTimeout(idle as number);
    };
  }, [enabled, seed, packId, specFor]);

  useEffect(() => () => {
    player.current?.dispose();
    player.current = null;
  }, []);

  /* ---- the gesture: real audio, and the analyser moves to the graph ----- */

  /** Tear the current player down. Safe to call when there is not one. */
  const release = useCallback(() => {
    player.current?.dispose();
    player.current = null;
    analyser.current = null;
  }, []);

  /**
   * Start, or restart, on a given track.
   *
   * Everything that begins sound goes through here — the first press, a skip
   * while playing, a style change while playing, and the station moving on by
   * itself — so there is one place where a player is disposed before another is
   * built, and one place that can leave two of them running if it is wrong.
   */
  const play = useCallback(async (nextSeed: number, nextPack: string) => {
    /**
     * Which start this is.
     *
     * Everything below waits on a dynamic import and on `Tone.start()`, and a
     * second press during that wait would otherwise finish behind the first:
     * two players, both sounding, and only one of them in `player.current` to
     * be disposed. The counter makes the older attempt notice it was overtaken
     * and stand down.
     */
    const generation = ++attempt.current;
    const latest = () => generation === attempt.current;

    setStatus("loading");
    const Tone = await import("tone");
    const [{ LivePlayer }, { spec, query }, { ensureRecordings }] = await Promise.all([
      import("@/studio/player"),
      specFor(nextSeed, nextPack),
      import("@/lib/load-recordings"),
    ]);
    if (!latest()) return;

    await Tone.start();
    if (!latest()) return;
    // The new station's recorded instruments and drums, fetched while the old track is
    // still playing. Letting go of the old one first would leave a silence
    // exactly as long as the download.
    await ensureRecordings(spec);
    if (!latest()) return;
    release();

    const node = new Tone.Analyser("fft", FFT_SIZE / 2);
    Tone.getDestination().connect(node);
    analyser.current = node;

    const live = new LivePlayer(spec, {
      /**
       * The station moves on rather than repeating. A new seed in the same
       * style is exactly what skip does, so the end of a track is a skip
       * nobody had to press.
       */
      onEnded: () => setEnded((count) => count + 1),
    });
    player.current = live;
    current.current = spec;
    setMixState(spec.mix);
    setSeed(nextSeed);
    setPackId(nextPack);
    setShareQuery(query);
    await live.start(0);
    if (!latest()) {
      live.dispose();
      return;
    }
    setStatus("playing");
  }, [release, specFor]);

  /**
   * The station moving on by itself, as a counter rather than a call.
   *
   * `play` builds the player that will one day call `onEnded`, so a callback
   * that starts the next track is a function defined in terms of itself. The
   * counter breaks that: the player raises a number, and the effect below —
   * which can name `play` because it comes after it — starts the next track.
   * `setEnded` is stable, so the callback the player holds for the length of
   * a track closes over nothing that can go stale in the meantime.
   */
  useEffect(() => {
    if (ended === 0) return;
    // Wandering, the next track is on some other station; otherwise it is a
    // new track on this one.
    let next = packRef.current;
    if (wanderRef.current) {
      const others = PACK_INDEX.filter((pack) => pack.id !== next);
      next = others[Math.floor(Math.random() * others.length)].id;
    }
    void play(rollSeed(), next);
  }, [ended, play]);

  const unmute = useCallback(() => play(seed, packId), [play, seed, packId]);

  /**
   * Move one fader.
   *
   * With something sounding, the new level goes to the running graph: the
   * player treats a change of mix as a fader move rather than a new track, so
   * the music carries on under the slider. With nothing sounding there is no
   * graph, and the value simply waits in `touched` for the next press.
   */
  const setMix = useCallback((key: MixKey, value: number) => {
    touched.current = { ...touched.current, [key]: value };
    setMixState((levels) => ({ ...levels, [key]: value }));
    const spec = current.current;
    if (!spec) return;
    const next: TrackSpec = { ...spec, mix: { ...spec.mix, [key]: value } };
    current.current = next;
    player.current?.update(next);
    if (encode.current) setShareQuery(encode.current(next));
  }, []);

  const mute = useCallback(() => {
    attempt.current++;
    release();
    started.current = performance.now();
    setStatus("silent");
  }, [release]);

  /**
   * What a silent change costs.
   *
   * With previews enabled the new track has to be rendered before there is
   * anything to draw, so the status says so. Under reduced motion nothing is
   * being drawn and no render is queued, so the same "loading" would be a state
   * the page never leaves.
   */
  const settle = enabled ? "loading" : "silent";

  /** A different track in the same style. */
  const skip = useCallback(() => {
    const next = rollSeed();
    if (status === "playing") {
      void play(next, packId);
      return;
    }
    attempt.current++;
    release();
    /**
     * The old timeline keeps running while the new one is worked out. Clearing
     * it here drops the ribbons to a flat line for the length of a render,
     * which reads as the page breaking rather than as it working.
     */
    setStatus(settle);
    setSeed(next);
  }, [status, play, packId, release, settle]);

  /** A different style, and a new track in it. */
  const choosePack = useCallback((id: string) => {
    if (!PACK_INDEX.some((pack) => pack.id === id)) return;
    const next = rollSeed();
    if (status === "playing") {
      void play(next, id);
      return;
    }
    attempt.current++;
    release();
    setStatus(settle);
    setSeed(next);
    setPackId(id);
  }, [status, play, release, settle]);

  /**
   * Fill `bands` for this frame. Called from the drawing loop, so it allocates
   * nothing and returns nothing.
   */
  const read = useCallback((now: number) => {
    const out = bands.current;
    const live = analyser.current;

    if (live) {
      // The same reader the studio's meters use, so the two surfaces cannot
      // drift into showing the same audio differently.
      readBands(live, out, smoothed.current);
      return;
    }

    const line = timeline.current;
    if (!line) {
      out.fill(0);
    } else {
      const elapsed = ((now - started.current) / 1000) * FRAMES_PER_SECOND;
      const f = ((elapsed % line.count) + line.count) % line.count;
      const a = Math.floor(f);
      const b2 = (a + 1) % line.count;
      const t = f - a;
      for (let b = 0; b < BAND_COUNT; b++) {
        const lo = line.frames[a * BAND_COUNT + b];
        const hi = line.frames[b2 * BAND_COUNT + b];
        out[b] = Math.min(1, (lo + (hi - lo) * t) * 9);
      }
    }
    // Eased the same way the live reader eases, or the switch from the shipped
    // passage to the analyser is a visible jump.
    smoothBands(out, smoothed.current);
  }, []);

  return {
    bands, read, status, seed, packId, shareQuery, mix, wander,
    unmute, mute, skip, choosePack, setMix, setWander, minutes: RADIO_MINUTES,
  };
}
