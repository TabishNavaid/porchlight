"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";

import { Announcer } from "@/components/Announcer";
import { Fader } from "@/components/Fader";
import { GlossaryTip } from "@/components/GlossaryTip";
import { LoopStrip } from "@/components/LoopStrip";
import { PixelStage } from "@/pixel/PixelStage";
import { TimeReadout } from "@/components/TimeReadout";
import { PackShelf } from "@/components/studio/PackShelf";
import { composeBar, progressionLabels } from "@/engine/compose";
import { FEEL_IDS, FEEL_LABELS, type FeelId } from "@/engine/feels";
import { FX_PROFILE_IDS, getFxProfile, type FxProfileId } from "@/engine/fx";
import { getDrumKit, SHIPPING_KIT_IDS, type DrumKitId } from "@/engine/kits";
import { MOODS, MOOD_IDS } from "@/engine/moods";
import { seedToHex } from "@/engine/rng";
import { CopyLink } from "@/components/CopyLink";
import { trackHref } from "@/lib/track-link";
import { getArrangement } from "@/engine/sections";
import { ARC_INTENSITIES, BPM_RANGE, LENGTH_PRESETS, type ArcIntensity } from "@/engine/spec";
import { KEYS } from "@/engine/theory";
import {
  REGISTER_IDS, REGISTER_LABELS, VOICING_LABELS, VOICING_STRATEGIES,
  type RegisterId, type VoicingStrategy,
} from "@/engine/voicings";
import { getPack } from "@/styles";
import { useStudio } from "@/studio/store";
import { usePrefersReducedMotion, useStudioEngine } from "@/studio/useStudioEngine";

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
  const reduced = usePrefersReducedMotion();

  const arrangement = useMemo(() => getArrangement(spec), [spec]);
  const pack = spec.packId ? getPack(spec.packId) : undefined;
  // A pack owns its banks; a hand-built spec can reach all eight.
  const moodChoices = pack ? pack.moodIds : MOOD_IDS;
  // Whether the five composition fields still match the pack that set them.
  const departed = pack !== undefined && (
    spec.kitId !== pack.kitId
    || spec.feel !== pack.feel
    || spec.voicing !== pack.voicing
    || spec.register !== pack.register
    || spec.fxId !== pack.fxId
  );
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

  /**
   * The picture's numbers. The studio's engine already fills `bands` from its
   * own frame, so there is nothing for the picture to read: it only looks.
   */
  const noRead = useCallback(() => {}, []);

  return (
    <main className="mx-auto grid w-full max-w-[88rem] flex-1 grid-cols-[minmax(0,1fr)] content-start gap-6 px-4 pb-16 pt-5 sm:px-8">
      {audioError ? (
        <p role="alert" className="box p-3 text-base text-rust">
          {audioError}
        </p>
      ) : null}

      <Announcer message={announcement} />

      {/*
        The same three things as the radio, side by side: what it is and the
        button that starts it, the picture, and the sliders. The studio is the
        radio with the lid off, so it opens on the same screen and puts
        everything else in boxes underneath.
      */}
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,21rem)_minmax(0,1fr)_minmax(0,18rem)]">
        <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-6">
          <div className="box px-5 py-4">
            <h1 className="font-display text-5xl leading-none text-ink">Studio</h1>
            <p className="mt-2 text-xl text-ink-soft">
              {pack ? `${pack.name}, with the lid off.` : "Built by hand, with the lid off."}
            </p>
          </div>

          <section aria-label="Transport" className="box p-4">
            <div className="flex flex-wrap items-center gap-4">
              <button
                type="button"
                onClick={toggle}
                disabled={loading}
                className={[
                  "flex min-h-[52px] min-w-[112px] items-center justify-center px-5 font-display text-2xl leading-none",
                  running ? "btn-soft" : "btn-pop",
                  loading ? "opacity-70" : "",
                ].join(" ")}
              >
                {loading ? "Loading…" : running ? "Stop" : "Play"}
              </button>
              <div>
                <TimeReadout subscribeToFrames={subscribeToFrames} totalSeconds={arrangement.totalSeconds} />
                <p className="mt-0.5 font-mono text-xs text-ink-soft">
                  <span aria-hidden="true">{running ? "▶ " : "■ "}</span>
                  {running ? "Playing" : "Stopped"} · {arrangement.sections.length} section
                  {arrangement.sections.length === 1 ? "" : "s"} · {arrangement.totalBars} bars
                </p>
              </div>
            </div>

            <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2 border-t-[3px] border-line pt-4">
              <label htmlFor="seed-input" className="font-semibold text-ink">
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
                className="h-10 w-[11ch] border-[3px] border-edge bg-card px-2 text-base text-ink"
              />
              <GlossaryTip id="seed" />
              <button
                type="button"
                onClick={store.rollSeed}
                className="min-h-[32px] text-sm font-semibold text-pop underline underline-offset-4 hover:text-ink"
              >
                New seed
              </button>
            </div>

            {/*
              Two links, because they are two different things. The track link
              is the short one — a seed, a style, a key and a tempo — and it
              opens the page a person can just listen on. The settings link
              carries every fader as well, so it reopens this desk exactly as
              it stands.
            */}
            <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
              <CopyLink
                href={trackHref(spec.seed, { packId: spec.packId, key: spec.key, bpm: spec.bpm })}
                label="Copy track link"
                className="min-h-[32px] font-semibold text-ink underline decoration-line-strong underline-offset-4 hover:text-pop"
              />
              <button
                type="button"
                onClick={async () => {
                  await navigator.clipboard.writeText(shareUrl);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 2500);
                }}
                className="min-h-[32px] font-semibold text-ink underline decoration-line-strong underline-offset-4 hover:text-pop"
              >
                {copied ? "Link copied" : "Copy settings link"}
              </button>
            </div>
          </section>

          <Link
            href={`/render?${store.shareQuery()}`}
            className="btn-soft inline-flex min-h-[44px] items-center justify-self-start px-4 text-base leading-none"
          >
            Send to render queue
          </Link>
        </div>

        <div className="box self-start">
          <PixelStage
            worldId={spec.packId ?? "chillhop"}
            playing={running}
            reduced={reduced}
            bands={bands}
            read={noRead}
          />
        </div>

        <div className="box grid min-w-0 gap-6 p-4 sm:grid-cols-2 lg:grid-cols-1">
          <Group title="Balance">
            <div className="grid gap-2">
              <Fader label="Keys" tip="keys" value={spec.mix.keys} onChange={(v) => store.setMix("keys", v)} />
              <Fader label="Bass" tip="bass" value={spec.mix.bass} onChange={(v) => store.setMix("bass", v)} />
              <Fader label="Melody" tip="melody" value={spec.mix.melody} onChange={(v) => store.setMix("melody", v)} />
              <Fader label="Drums" tip="drums" value={spec.mix.drums} onChange={(v) => store.setMix("drums", v)} />
              <Fader label="Duck" tip="duck" value={spec.mix.duck} onChange={(v) => store.setMix("duck", v)} />
            </div>
          </Group>

          <Group title="Air">
            <div className="grid gap-2">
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

      {/* What is being played, bar by bar. */}
      <section className="box p-4 sm:p-5">
        <LoopStrip
          events={events}
          labels={labels}
          voicings={voicings}
          subscribeToFrames={subscribeToFrames}
          onSeekSlot={(slot) => seek(events.section.startBar + slot)}
        />
      </section>

      {/*
        The primary creative choice. Everything below it is a refinement of
        what is picked here.
      */}
      <section aria-labelledby="style-heading" className="box p-4 sm:p-5">
        <h2 id="style-heading" className="mb-5 flex items-center gap-2 font-display text-2xl text-ink">
          Style
          <GlossaryTip id="style-pack" />
          <span className="ml-2 font-body text-base text-ink-soft">
            {pack ? pack.name : "built by hand"}
          </span>
        </h2>
        <PackShelf value={spec.packId} seed={spec.seed} onChange={store.setPack} />
      </section>

      <div className="box grid gap-x-12 gap-y-10 p-4 sm:p-5 md:grid-cols-2 lg:grid-cols-3">
        <Group title="Chord bank" tip="mood">
          {/*
            Inside the pack rather than beside it. A pack owns which banks
            belong to it (Chillhop's four are not Drone's two), so this offers
            the pack's own and nothing else.
          */}
          <fieldset>
            <legend className="sr-only">Chord bank</legend>
            <div className="-mx-2 flex flex-col">
              {moodChoices.map((id) => {
                const mood = MOODS[id];
                const selected = spec.moodId === id;
                return (
                  <label
                    key={id}
                    className={[
                      "flex cursor-pointer items-baseline gap-3 rounded-lg px-2 py-2 transition-colors",
                      selected ? "bg-card" : "hover:bg-card",
                    ].join(" ")}
                  >
                    <input
                      type="radio"
                      name="mood"
                      value={id}
                      checked={selected}
                      onChange={() => store.setMood(id)}
                      className="mt-1 accent-pop"
                    />
                    <span>
                      <span className={selected ? "block font-semibold text-ink" : "block font-semibold text-ink-soft"}>
                        {mood.label}
                      </span>
                      <span className="block text-sm leading-relaxed text-ink-soft">{mood.blurb}</span>
                    </span>
                  </label>
                );
              })}
            </div>
          </fieldset>
        </Group>

        {/*
          What the pack is made of: five spec fields that also travel as URL
          parameters. They are the whole reason two styles sound different, so
          they get controls of their own. Downstream of the pack by
          construction: choosing a pack sets all five, and changing one says so
          and offers the way back.
        */}
        <Group title="How it is built" tip="composition">
          <div className="grid gap-3">
            <Detail
              label="Kit"
              tip="kit"
              id="kit-select"
              value={spec.kitId}
              onChange={(value) => store.setKit(value as DrumKitId)}
              options={SHIPPING_KIT_IDS.map((id) => ({ value: id, label: getDrumKit(id).label }))}
            />
            <Detail
              label="Rhythm"
              tip="feel"
              id="feel-select"
              value={spec.feel}
              onChange={(value) => store.setFeel(value as FeelId)}
              options={FEEL_IDS.map((id) => ({ value: id, label: FEEL_LABELS[id] }))}
            />
            <Detail
              label="Chord shape"
              tip="voicing"
              id="voicing-select"
              value={spec.voicing}
              onChange={(value) => store.setVoicing(value as VoicingStrategy)}
              options={VOICING_STRATEGIES.map((id) => ({ value: id, label: VOICING_LABELS[id] }))}
            />
            <Detail
              label="Chord height"
              tip="register"
              id="register-select"
              value={spec.register}
              onChange={(value) => store.setRegister(value as RegisterId)}
              options={REGISTER_IDS.map((id) => ({ value: id, label: REGISTER_LABELS[id] }))}
            />
            <Detail
              label="Room"
              tip="room-profile"
              id="fx-select"
              value={spec.fxId}
              onChange={(value) => store.setFx(value as FxProfileId)}
              options={FX_PROFILE_IDS.map((id) => ({ value: id, label: getFxProfile(id).label }))}
            />

            <p aria-live="polite" className="mt-1 text-sm leading-relaxed text-ink-soft">
              {pack === undefined ? (
                "This track was built by hand and belongs to no style."
              ) : departed ? (
                <>
                  Changed from {pack.name}.{" "}
                  <button
                    type="button"
                    onClick={store.resetToPack}
                    className="min-h-[24px] font-semibold text-pop underline underline-offset-4 hover:text-ink"
                  >
                    Put it back
                  </button>
                </>
              ) : (
                `As ${pack.name} builds it.`
              )}
            </p>
          </div>
        </Group>

        <Group title="Shape">
          <div className="grid gap-4">
            <div className="grid grid-cols-[1fr_auto] items-center gap-x-3">
              <label htmlFor="key-select" className="font-semibold text-ink">Key</label>
              <span className="flex items-center gap-2">
                <select
                  id="key-select"
                  value={spec.key}
                  onChange={(event) => store.setKey(event.target.value as (typeof KEYS)[number])}
                  className="h-9 border-[3px] border-edge bg-card px-1 text-base text-ink"
                >
                  {KEYS.map((key) => (
                    <option key={key} value={key} className="bg-card">{key}</option>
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
                    className="h-9 w-20 border-[3px] border-edge bg-card px-1 text-sm text-ink"
                  />
                </label>
              }
            />
          </div>
        </Group>
      </div>
    </main>
  );
}

/**
 * Tier three: a label and its rows, sitting on the page. No border, no fill and
 * no padding of its own; the grid gap is the only thing separating one group
 * from the next.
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
      <h2 className="mb-4 flex items-center gap-2 font-display text-xl text-ink">
        {title}
        {tip ? <GlossaryTip id={tip} /> : null}
      </h2>
      {children}
    </section>
  );
}

/**
 * One line of the composition: what it is called, and what it is set to.
 *
 * A label and a value on one baseline rather than a labelled card, because
 * these five are a description of the pack that happens to be editable; the
 * reading comes first and the changing second.
 */
function Detail({
  label,
  tip,
  id,
  value,
  options,
  onChange,
}: {
  label: string;
  tip: string;
  id: string;
  value: string;
  options: { value: string; label: string }[];
  onChange: (value: string) => void;
}) {
  return (
    <div className="grid grid-cols-[1fr_auto] items-center gap-x-3">
      <label htmlFor={id} className="flex items-center gap-2 font-semibold text-ink">
        {label}
        <GlossaryTip id={tip} />
      </label>
      <select
        id={id}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="h-9 max-w-[12rem] border-[3px] border-edge bg-card px-1 text-base text-ink"
      >
        {options.map((option) => (
          <option key={option.value} value={option.value} className="bg-card">
            {option.label}
          </option>
        ))}
      </select>
    </div>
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
      <legend className="mb-2 flex items-center gap-2 font-semibold text-ink">
        {legend}
        {tip ? <GlossaryTip id={tip} /> : null}
      </legend>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        {options.map((option) => (
          <label
            key={option.value}
            className={[
              "flex min-h-[32px] cursor-pointer items-center border-b-[3px] text-base",
              mono ? "font-mono" : "",
              value === option.value
                ? "border-pop text-ink"
                : "border-transparent text-ink-soft hover:text-ink",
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

