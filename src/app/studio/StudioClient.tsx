"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";

import { Announcer } from "@/components/Announcer";
import { Fader } from "@/components/Fader";
import { GlossaryTip } from "@/components/GlossaryTip";
import { LoopStrip } from "@/components/LoopStrip";
import { Disc } from "@/components/studio/Disc";
import { Scales } from "@/components/studio/Scales";
import { TimeReadout } from "@/components/TimeReadout";
import { composeBar, progressionLabels } from "@/engine/compose";
import { MOODS, MOOD_IDS } from "@/engine/moods";
import { seedToHex } from "@/engine/rng";
import { getArrangement } from "@/engine/sections";
import { ARC_INTENSITIES, BPM_RANGE, LENGTH_PRESETS, type ArcIntensity } from "@/engine/spec";
import { KEYS } from "@/engine/theory";
import { useStudio } from "@/studio/store";
import { useStudioEngine } from "@/studio/useStudioEngine";

const ARC_LABELS: Record<ArcIntensity, string> = {
  flat: "Flat",
  gentle: "Gentle",
  wandering: "Wandering",
  restless: "Restless",
};

export function StudioClient() {
  const spec = useStudio((state) => state.spec);
  const store = useStudio();
  const { running, loading, bar, events, audioError, bands, toggle, seek, subscribeToFrames } = useStudioEngine();
  const [copied, setCopied] = useState(false);

  const arrangement = useMemo(() => getArrangement(spec), [spec]);
  const labels = useMemo(() => progressionLabels(spec, bar), [spec, bar]);

  // One composeBar per slot, on bar changes only. It is arithmetic with no
  // audio in it, and it is the same call the strip is already drawn from.
  const voicings = useMemo(() => {
    const slots = labels.length || 1;
    const active = ((bar - events.section.startBar) % slots + slots) % slots;
    return Array.from({ length: slots }, (_, i) => {
      const slotBar = Math.max(0, bar - active + i);
      const at = composeBar(spec, slotBar, arrangement);
      // Onsets as well as pitches: the keys part rolls its chord and often
      // plays a second stab late in the bar, and neither shows without them.
      return {
        keys: at.keys.map((note) => ({ midi: note.midi, t: note.t, dur: note.dur })),
        bass: at.bass.map((note) => ({ midi: note.midi, t: note.t, dur: note.dur })),
        seconds: at.barSeconds,
      };
    });
  }, [spec, bar, labels.length, events.section.startBar, arrangement]);

  // Load a shared link once, on mount.
  useEffect(() => {
    const query = window.location.search.replace(/^\?/, "");
    if (query) store.loadFromQuery(query);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Keep the address bar in step, so the page can just be copied out of it.
  useEffect(() => {
    const url = `${window.location.pathname}?${useStudio.getState().shareQuery()}`;
    window.history.replaceState(null, "", url);
  }, [spec]);

  const shareUrl = typeof window === "undefined"
    ? ""
    : `${window.location.origin}/studio?${store.shareQuery()}`;

  // Only the things worth interrupting someone for: the chord, and the two
  // phrase events that change what they are hearing.
  const announcement = [
    events.label,
    `section ${events.section.index + 1}`,
    events.section.rest ? "resting, no drums" : "",
    events.phrase.phrase.dropout ? "drums out" : "",
    events.phrase.fill > 0.6 ? "fill" : "",
  ].filter(Boolean).join(", ");

  return (
    <main className="flex-1 pb-24">
      {audioError ? (
        <p role="alert" className="mx-auto mb-4 w-full max-w-6xl px-5 pt-6 text-sm text-rust">
          {audioError}
        </p>
      ) : null}

      <Announcer message={announcement} />

      {/*
        The page needs a level-one heading and the design does not need a title
        above the strip — the nav marks which page this is and the loop strip is
        the one thing allowed to be loud here. Removing the old "Studio" header
        took the h1 with it, which axe caught.
      */}
      <h1 className="sr-only">Studio</h1>

      {/*
        Three tiers, and the whole point of the page is that they do not look
        alike. One: the loop strip, alone, lit, unbordered. Two: what is playing
        and which track it is, grouped by a tonal shift and nothing else.
        Three: the controls, as rows on the page surface with no container at
        all. Five cards at one elevation is what made this read as a settings
        panel, and the mood list — the tallest, densest thing here — outranked
        the strip that is supposed to be the signature.
      */}

      <section className="relative mx-auto w-full max-w-6xl px-5 pb-14 pt-10">
        {/* The lamp reaches the strip and nothing else. */}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-0 -top-10 h-[420px]"
          style={{
            background:
              "radial-gradient(70% 100% at 50% 0%, rgba(242,206,126,0.075), transparent 70%)",
          }}
        />
        <LoopStrip
          events={events}
          labels={labels}
          voicings={voicings}
          subscribeToFrames={subscribeToFrames}
          onSeekSlot={(slot) => seek(events.section.startBar + slot)}
        />
      </section>

      <section aria-label="Transport" className="border-y border-edge/60 bg-room/45">
        <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center gap-x-8 gap-y-6 px-5 py-8">
          <Disc seed={spec.seed} packId={spec.moodId} running={running} bands={bands} />

          <div className="flex min-w-[240px] flex-1 flex-col gap-4">
            <div className="flex flex-wrap items-center gap-4">
              <button
                type="button"
                onClick={toggle}
                disabled={loading}
                className={[
                  "flex min-h-[44px] min-w-[116px] items-center justify-center rounded-full px-6 font-medium transition-colors",
                  running
                    ? "bg-sage text-void hover:bg-sage/90"
                    : "border border-edge-bright text-bone hover:border-lamp",
                  loading ? "opacity-70" : "",
                ].join(" ")}
              >
                {loading ? "Loading…" : running ? "Stop" : "Play"}
              </button>

              <TimeReadout subscribeToFrames={subscribeToFrames} totalSeconds={arrangement.totalSeconds} />

              <span
                className={[
                  "flex items-center gap-2 font-mono text-xs uppercase tracking-wider",
                  running ? "text-sage" : "text-bone-faint",
                ].join(" ")}
              >
                <span aria-hidden="true">{running ? "▶" : "■"}</span>
                {running ? "Playing" : "Stopped"}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
              <label htmlFor="seed-input" className="font-mono text-xs uppercase tracking-[0.16em] text-dim">
                Seed
              </label>
              {/* Keyed on the seed so rolling a new one refills the box,
                  without an effect mirroring state that already exists. */}
              <input
                id="seed-input"
                key={spec.seed}
                defaultValue={seedToHex(spec.seed)}
                onBlur={(event) => store.setSeed(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") store.setSeed(event.currentTarget.value);
                }}
                className="h-10 w-[15ch] rounded-sm border-b border-edge-bright bg-transparent px-1 font-mono text-base text-bone focus:border-lamp"
              />
              <button
                type="button"
                onClick={store.rollSeed}
                className="min-h-[44px] text-sm text-sage underline decoration-dotted underline-offset-4 hover:text-bone"
              >
                New seed
              </button>
              <button
                type="button"
                onClick={async () => {
                  await navigator.clipboard.writeText(shareUrl);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 2500);
                }}
                className="min-h-[44px] text-sm text-dim underline decoration-dotted underline-offset-4 hover:text-bone"
              >
                {copied ? "Link copied" : "Copy link"}
              </button>
              <GlossaryTip id="seed" />
              <p className="font-mono text-xs text-bone-faint">
                {arrangement.sections.length} section{arrangement.sections.length === 1 ? "" : "s"} ·{" "}
                {arrangement.totalBars} bars
              </p>
            </div>
          </div>

          <Scales
            bands={bands}
            running={running}
            className={[
              "hidden h-24 w-24 text-lamp/70 transition-opacity duration-500 xl:block",
              running ? "opacity-100" : "opacity-0",
            ].join(" ")}
          />

          <Link
            href={`/render?${store.shareQuery()}`}
            className="flex min-h-[44px] items-center rounded-full border border-sage-dim px-5 text-sm text-sage transition-colors hover:bg-sage/10"
          >
            Send to render queue
          </Link>
        </div>
      </section>

      <div className="mx-auto grid w-full max-w-6xl gap-x-14 gap-y-12 px-5 pt-12 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
        <Group title="Mood" tip="mood">
          <fieldset>
            <legend className="sr-only">Mood bank</legend>
            <div className="-mx-2 flex flex-col">
              {MOOD_IDS.map((id) => {
                const mood = MOODS[id];
                const selected = spec.moodId === id;
                return (
                  <label
                    key={id}
                    className={[
                      "flex cursor-pointer items-baseline gap-3 rounded-sm px-2 py-2 transition-colors",
                      selected ? "bg-room" : "hover:bg-room/60",
                    ].join(" ")}
                  >
                    <input
                      type="radio"
                      name="mood"
                      value={id}
                      checked={selected}
                      onChange={() => store.setMood(id)}
                      className="mt-1 accent-lamp"
                    />
                    <span>
                      <span className={selected ? "block text-sm text-bone" : "block text-sm text-bone-dim"}>
                        {mood.label}
                      </span>
                      <span className="block text-xs leading-relaxed text-bone-faint">{mood.blurb}</span>
                    </span>
                  </label>
                );
              })}
            </div>
          </fieldset>
        </Group>

        <div className="grid gap-x-14 gap-y-12 sm:grid-cols-2">
          <Group title="Shape">
            <div className="grid gap-4">
              <div className="grid grid-cols-[1fr_auto] items-center gap-x-3">
                <label htmlFor="key-select" className="text-sm text-bone-dim">Key</label>
                <span className="flex items-center gap-2">
                  <select
                    id="key-select"
                    value={spec.key}
                    onChange={(event) => store.setKey(event.target.value as (typeof KEYS)[number])}
                    className="h-9 rounded-sm border-b border-edge-bright bg-transparent pr-6 font-mono text-sm text-bone focus:border-lamp"
                  >
                    {KEYS.map((key) => (
                      <option key={key} value={key} className="bg-room">{key}</option>
                    ))}
                  </select>
                  <GlossaryTip id="key-signature" />
                </span>
              </div>

              <Fader label="Tempo" tip="tempo" min={BPM_RANGE[0]} max={BPM_RANGE[1]} value={spec.bpm} unit="bpm" onChange={store.setBpm} />
              <Fader label="Swing" tip="swing" value={spec.swing} onChange={store.setSwing} />

              <Chooser
                legend="Arc intensity"
                tip="arc"
                name="arc"
                options={ARC_INTENSITIES.map((arc) => ({ value: arc, label: ARC_LABELS[arc] }))}
                value={spec.arc}
                onChange={(value) => store.setArc(value as ArcIntensity)}
              />

              <Chooser
                legend="Length"
                tip="length"
                name="length"
                mono
                options={LENGTH_PRESETS.map((m) => ({ value: String(m), label: `${m}m` }))}
                value={String(spec.minutes)}
                onChange={(value) => store.setMinutes(Number(value))}
                extra={
                  <label className="flex items-center gap-2">
                    <span className="sr-only">Custom length in minutes</span>
                    <input
                      type="number"
                      min={1}
                      max={180}
                      value={spec.minutes}
                      onChange={(event) => store.setMinutes(Number(event.target.value))}
                      className="h-8 w-20 rounded-sm border-b border-edge-bright bg-transparent px-1 font-mono text-xs text-bone focus:border-lamp"
                    />
                  </label>
                }
              />
            </div>
          </Group>

          <div className="grid gap-12">
            <Group title="Balance">
              <div className="grid gap-3">
                <Fader label="Keys" tip="keys" value={spec.mix.keys} onChange={(v) => store.setMix("keys", v)} />
                <Fader label="Bass" tip="bass" value={spec.mix.bass} onChange={(v) => store.setMix("bass", v)} />
                <Fader label="Melody" tip="melody" value={spec.mix.melody} onChange={(v) => store.setMix("melody", v)} />
                <Fader label="Drums" tip="drums" value={spec.mix.drums} onChange={(v) => store.setMix("drums", v)} />
                <Fader label="Duck" tip="duck" value={spec.mix.duck} onChange={(v) => store.setMix("duck", v)} />
              </div>
            </Group>

            <Group title="Air">
              <div className="grid gap-3">
                <Fader label="Tape dust" tip="tapeDust" value={spec.mix.tapeDust} onChange={(v) => store.setMix("tapeDust", v)} />
                <Fader label="Crackle" tip="crackle" value={spec.mix.crackle} onChange={(v) => store.setMix("crackle", v)} />
                <Fader
                  label="Rain"
                  tip="rain"
                  value={spec.mix.rain}
                  format={(v) => (v === 0 ? "off" : String(v))}
                  onChange={(v) => store.setMix("rain", v)}
                />
                <Fader label="Warmth" tip="warmth" value={spec.mix.warmth} onChange={(v) => store.setMix("warmth", v)} />
                <Fader label="Space" tip="space" value={spec.mix.space} onChange={(v) => store.setMix("space", v)} />
                <Fader label="Wobble" tip="wobble" value={spec.mix.wobble} onChange={(v) => store.setMix("wobble", v)} />
              </div>
            </Group>
          </div>
        </div>
      </div>
    </main>
  );
}

/**
 * Tier three: a label and its rows, sitting on the page. No border, no fill, no
 * padding of its own — the grid gap is the only thing separating one group from
 * the next.
 */
function Group({
  title,
  tip,
  children,
}: {
  title: string;
  tip?: string;
  children: React.ReactNode;
}) {
  return (
    <section>
      <h2 className="mb-4 flex items-center gap-2 font-mono text-xs uppercase tracking-[0.2em] text-dim">
        {title}
        {tip ? <GlossaryTip id={tip} /> : null}
      </h2>
      {children}
    </section>
  );
}

/** A row of mutually exclusive choices, as real radios with the chrome removed. */
function Chooser({
  legend,
  tip,
  name,
  options,
  value,
  onChange,
  mono,
  extra,
}: {
  legend: string;
  tip?: string;
  name: string;
  options: { value: string; label: string }[];
  value: string;
  onChange: (value: string) => void;
  mono?: boolean;
  extra?: React.ReactNode;
}) {
  return (
    <fieldset>
      <legend className="mb-2 flex items-center gap-2 text-sm text-bone-dim">
        {legend}
        {tip ? <GlossaryTip id={tip} /> : null}
      </legend>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        {options.map((option) => (
          <label
            key={option.value}
            className={[
              "flex min-h-[32px] cursor-pointer items-center border-b text-xs transition-colors",
              mono ? "font-mono" : "",
              value === option.value
                ? "border-lamp text-bone"
                : "border-transparent text-bone-faint hover:text-bone",
            ].join(" ")}
          >
            <input
              type="radio"
              name={name}
              value={option.value}
              checked={value === option.value}
              onChange={() => onChange(option.value)}
              className="sr-only"
            />
            {option.label}
          </label>
        ))}
        {extra}
      </div>
    </fieldset>
  );
}

