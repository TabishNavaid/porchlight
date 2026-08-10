"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";

import { Announcer } from "@/components/Announcer";
import { Fader } from "@/components/Fader";
import { GlossaryTip } from "@/components/GlossaryTip";
import { SeedSigil, sigilTint } from "@/components/SeedSigil";
import { LoopStrip } from "@/components/LoopStrip";
import { TimeReadout } from "@/components/TimeReadout";
import { progressionLabels } from "@/engine/compose";
import { MOODS, MOOD_IDS } from "@/engine/moods";
import { seedToHex } from "@/engine/rng";
import { getArrangement } from "@/engine/sections";
import { ARC_INTENSITIES, LENGTH_PRESETS, type ArcIntensity } from "@/engine/spec";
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
  const { running, loading, bar, events, audioError, toggle, seek, subscribeToFrames } = useStudioEngine();
  const [copied, setCopied] = useState(false);

  const arrangement = useMemo(() => getArrangement(spec), [spec]);
  const labels = useMemo(() => progressionLabels(spec, bar), [spec, bar]);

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
    <main className="mx-auto w-full max-w-6xl flex-1 px-5 py-6">
      <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl tracking-tight text-bone">Studio</h1>
          <p className="mt-1 max-w-prose text-sm text-bone-dim">
            Everything here is generated live from the seed. What you hear is what the file
            will contain, note for note.
          </p>
        </div>
        <Link
          href={`/render?${store.shareQuery()}`}
          className="flex min-h-[36px] items-center rounded-lg border border-sage-dim bg-sage/10 px-4 text-sm text-sage transition-colors hover:bg-sage/20"
        >
          Send to render queue
        </Link>
      </div>

      {audioError ? (
        <p role="alert" className="mb-4 rounded-lg border border-rust/50 bg-rust/10 px-4 py-3 text-sm text-bone">
          {audioError}
        </p>
      ) : null}

      <Announcer message={announcement} />

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="flex flex-col gap-5">
          <LoopStrip
            events={events}
            labels={labels}
            subscribeToFrames={subscribeToFrames}
            onSeekSlot={(slot) => seek(events.section.startBar + slot)}
          />

          <section
            aria-label="Transport"
            className="flex flex-wrap items-center gap-4 rounded-xl border border-edge bg-panel p-4"
          >
            <button
              type="button"
              onClick={toggle}
              disabled={loading}
              className={[
                "flex min-h-[40px] min-w-[112px] items-center justify-center rounded-lg px-5 font-medium transition-colors",
                running
                  ? "bg-sage text-chassis hover:bg-sage/90"
                  : "border border-edge-bright bg-panel-raised text-bone hover:border-lamp",
                loading ? "opacity-70" : "",
              ].join(" ")}
            >
              {loading ? "Loading…" : running ? "Stop" : "Play"}
            </button>

            <TimeReadout subscribeToFrames={subscribeToFrames} totalSeconds={arrangement.totalSeconds} />

            <p className="font-mono text-xs text-bone-faint">
              {arrangement.sections.length} section{arrangement.sections.length === 1 ? "" : "s"} ·{" "}
              {arrangement.totalBars} bars
            </p>

            <span
              className={[
                "ml-auto flex items-center gap-2 font-mono text-xs uppercase tracking-wider",
                running ? "text-sage" : "text-bone-faint",
              ].join(" ")}
            >
              <span aria-hidden="true">{running ? "▶" : "■"}</span>
              {running ? "Playing" : "Stopped"}
            </span>
          </section>

          <section aria-labelledby="seed-heading" className="rounded-xl border border-edge bg-panel p-4">
            <h2 id="seed-heading" className="mb-3 flex items-center gap-2 font-display text-lg">
              Seed
              <GlossaryTip id="seed" />
            </h2>
            <div className="flex flex-wrap items-end gap-3">
              {/*
                The mark comes from the same number the music does, so it is the
                track's identity rather than decoration. Hidden from the reader:
                the seed itself is right beside it and says the same thing.
              */}
              <SeedSigil seed={spec.seed} size={56} tint={sigilTint(spec.moodId, spec.seed)} className="shrink-0" />
              <div className="flex-1 min-w-[200px]">
                <label htmlFor="seed-input" className="mb-1 block text-sm text-bone-dim">
                  Seed or phrase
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
                  className="h-10 w-full rounded-lg border border-edge bg-panel-raised px-3 font-mono text-sm text-bone"
                />
              </div>
              <button
                type="button"
                onClick={store.rollSeed}
                className="h-10 rounded-lg border border-edge-bright bg-panel-raised px-4 text-sm text-bone hover:border-lamp"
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
                className="h-10 rounded-lg border border-edge bg-panel-raised px-4 text-sm text-bone-dim hover:border-edge-bright hover:text-bone"
              >
                {copied ? "Link copied" : "Copy link"}
              </button>
            </div>
            <p className="mt-2 text-xs text-bone-faint">
              Anyone who opens this link hears exactly this track. Type words instead of a
              number if you prefer — they get turned into one.
            </p>
          </section>
        </div>

        <div className="flex flex-col gap-5">
          <Panel title="Mood" tip="mood">
            <fieldset>
              <legend className="sr-only">Mood bank</legend>
              <div className="grid gap-1">
                {MOOD_IDS.map((id) => {
                  const mood = MOODS[id];
                  const selected = spec.moodId === id;
                  return (
                    <label
                      key={id}
                      className={[
                        "flex cursor-pointer items-start gap-2 rounded-lg border px-3 py-2 transition-colors",
                        selected
                          ? "border-lamp/50 bg-panel-raised"
                          : "border-transparent hover:bg-panel-raised/60",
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
                        <span className="block text-sm text-bone">{mood.label}</span>
                        <span className="block text-xs text-bone-faint">{mood.blurb}</span>
                      </span>
                    </label>
                  );
                })}
              </div>
            </fieldset>
          </Panel>

          <Panel title="Shape">
            <div className="grid gap-4">
              <div>
                <label htmlFor="key-select" className="mb-1 flex items-center gap-2 text-sm text-bone-dim">
                  Key
                  <GlossaryTip id="key-signature" />
                </label>
                <select
                  id="key-select"
                  value={spec.key}
                  onChange={(event) => store.setKey(event.target.value as (typeof KEYS)[number])}
                  className="h-10 w-full rounded-lg border border-edge bg-panel-raised px-3 text-sm text-bone"
                >
                  {KEYS.map((key) => (
                    <option key={key} value={key}>
                      {key}
                    </option>
                  ))}
                </select>
              </div>

              <Fader
                label="Tempo"
                tip="tempo"
                min={56}
                max={92}
                value={spec.bpm}
                unit="bpm"
                onChange={store.setBpm}
              />
              <Fader label="Swing" tip="swing" value={spec.swing} onChange={store.setSwing} />

              <fieldset>
                <legend className="mb-1 flex items-center gap-2 text-sm text-bone-dim">
                  Arc intensity
                  <GlossaryTip id="arc" />
                </legend>
                <div className="flex flex-wrap gap-1">
                  {ARC_INTENSITIES.map((arc) => (
                    <label
                      key={arc}
                      className={[
                        "flex min-h-[32px] cursor-pointer items-center rounded-lg border px-3 text-xs transition-colors",
                        spec.arc === arc
                          ? "border-lamp/50 bg-panel-raised text-bone"
                          : "border-edge text-bone-dim hover:border-edge-bright",
                      ].join(" ")}
                    >
                      <input
                        type="radio"
                        name="arc"
                        value={arc}
                        checked={spec.arc === arc}
                        onChange={() => store.setArc(arc)}
                        className="sr-only"
                      />
                      {ARC_LABELS[arc]}
                    </label>
                  ))}
                </div>
              </fieldset>

              <fieldset>
                <legend className="mb-1 flex items-center gap-2 text-sm text-bone-dim">
                  Length
                  <GlossaryTip id="length" />
                </legend>
                <div className="flex flex-wrap gap-1">
                  {LENGTH_PRESETS.map((minutes) => (
                    <label
                      key={minutes}
                      className={[
                        "flex min-h-[32px] cursor-pointer items-center rounded-lg border px-3 font-mono text-xs transition-colors",
                        spec.minutes === minutes
                          ? "border-lamp/50 bg-panel-raised text-bone"
                          : "border-edge text-bone-dim hover:border-edge-bright",
                      ].join(" ")}
                    >
                      <input
                        type="radio"
                        name="length"
                        value={minutes}
                        checked={spec.minutes === minutes}
                        onChange={() => store.setMinutes(minutes)}
                        className="sr-only"
                      />
                      {minutes}m
                    </label>
                  ))}
                  <label className="flex items-center gap-2">
                    <span className="sr-only">Custom length in minutes</span>
                    <input
                      type="number"
                      min={1}
                      max={180}
                      value={spec.minutes}
                      onChange={(event) => store.setMinutes(Number(event.target.value))}
                      className="h-8 w-20 rounded-lg border border-edge bg-panel-raised px-2 font-mono text-xs text-bone"
                    />
                  </label>
                </div>
              </fieldset>
            </div>
          </Panel>

          <Panel title="Balance">
            <div className="grid gap-3">
              <Fader label="Keys" tip="keys" value={spec.mix.keys} onChange={(v) => store.setMix("keys", v)} />
              <Fader label="Bass" tip="bass" value={spec.mix.bass} onChange={(v) => store.setMix("bass", v)} />
              <Fader label="Melody" tip="melody" value={spec.mix.melody} onChange={(v) => store.setMix("melody", v)} />
              <Fader label="Drums" tip="drums" value={spec.mix.drums} onChange={(v) => store.setMix("drums", v)} />
              <Fader label="Duck" tip="duck" value={spec.mix.duck} onChange={(v) => store.setMix("duck", v)} />
            </div>
          </Panel>

          <Panel title="Air">
            <div className="grid gap-3">
              <Fader
                label="Tape dust"
                tip="tapeDust"
                value={spec.mix.tapeDust}
                onChange={(v) => store.setMix("tapeDust", v)}
              />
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
          </Panel>
        </div>
      </div>
    </main>
  );
}

function Panel({
  title,
  tip,
  children,
}: {
  title: string;
  tip?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-xl border border-edge bg-panel p-4">
      <h2 className="mb-3 flex items-center gap-2 font-display text-lg text-bone">
        {title}
        {tip ? <GlossaryTip id={tip} /> : null}
      </h2>
      {children}
    </section>
  );
}
