/**
 * A listening sheet for comparing voice configurations.
 *
 * The same eight bars, the same seed and the same chords, rendered through each
 * configuration in turn and concatenated with two seconds of silence between
 * them. Nothing varies except the instrument, so any audible difference is the
 * instrument. Writes `out/timbre/timbre-<subject>.wav` and prints the running
 * order with each entry's render time and peak level.
 *
 * The result cannot be judged programmatically. It answers whether two entries
 * are different instruments or the same instrument twice. Two configurations
 * that are indistinguishable back to back mean the parameterisation is wrong,
 * and the fix is a different voice or a different voicing strategy rather than
 * a different chord bank.
 *
 *   npx tsx scripts/timbre-sheet.ts [--subject keys|kits|modal|voicing|sustain]
 */

import "node-web-audio-api/polyfill.js";

import { mkdir, writeFile } from "node:fs/promises";

import { DRUM_KIT_IDS, getDrumKit } from "@/engine/kits";
import { DEFAULT_MIX, DEFAULT_SPEC, SAMPLE_RATE, normalizeSpec, type TrackSpec } from "@/engine/spec";
import {
  KEYS_FM_VOICE, MODAL_BELL, MODAL_MARIMBA, PAD_WARM, PLUCK_HARP, PLUCK_MUTED, VOX_AH_OO,
  type VoiceSpec,
} from "@/engine/voices";
import { renderBars } from "@/render/offline";
import { floatToInt16Interleaved, wavHeader } from "@/render/wav";

const OUT = "out/timbre";
const BARS = 8;
const GAP_SECONDS = 2;

interface Entry {
  label: string;
  spec: TrackSpec;
  keys?: VoiceSpec;
}

/** Only the thing under test is audible. Everything else is muted to zero. */
function soloed(part: "keys" | "drums", extra: Partial<TrackSpec> = {}): TrackSpec {
  const silent = { bass: 0, melody: 0, drums: 0, keys: 0, crackle: 0, tapeDust: 0, rain: 0 };
  return normalizeSpec({
    ...DEFAULT_SPEC,
    minutes: 6,
    arc: "flat",
    ...extra,
    mix: { ...DEFAULT_MIX, ...silent, [part]: DEFAULT_MIX[part] },
  });
}

/**
 * Melodic voices. Two entries, which is enough to hear whether moving these
 * parameters moves the instrument.
 */
function keysSheet(): Entry[] {
  return [
    { label: "pluck, harp — damping 0.99, brightness 0.8, pick 0.5", spec: soloed("keys"), keys: PLUCK_HARP },
    { label: "pluck, muted — damping 0.90, brightness 0.55, pick 0.1", spec: soloed("keys"), keys: PLUCK_MUTED },
  ];
}

/**
 * Struck bars, against the FM tine.
 *
 * Marimba and bell are the widest pair in the modal set: 1 : 3.9 : 9.2 of wood
 * that is gone in half a second, against 1 : 2.76 : 5.40 : 8.93 of metal that
 * rings for three. If those two do not separate, the ratios and the per-partial
 * decays are not carrying the instrument and further presets will not help. The
 * tine is the reference point, so the sheet asks both whether the two modal
 * voices differ from each other and whether they differ from the tine.
 */
function modalSheet(): Entry[] {
  return [
    { label: "modal, marimba — 1 : 3.9 : 9.2, decays 0.62 / 0.16 / 0.06 s", spec: soloed("keys"), keys: MODAL_MARIMBA },
    { label: "modal, bell — 1 : 2.76 : 5.40 : 8.93, decays 3.4 / 1.7 / 0.7 / 0.28 s", spec: soloed("keys"), keys: MODAL_BELL },
    { label: "fm tine — reference, harmonicity 3.2 (unchanged)", spec: soloed("keys"), keys: KEYS_FM_VOICE },
  ];
}

/**
 * Drum kits, same seed and same pattern, so the only difference is the kit.
 *
 * The two furthest apart come first: boom bap against 808 sub. If a
 * three-octave 25 ms drop with hard saturation is not obviously a different
 * instrument from a two-octave 60 ms drop ringing for 1.2 seconds, the
 * parameterisation has no range and further kits will not add any.
 */
/**
 * The pair that measurement cannot settle.
 *
 * Arpeggiated and spread return identical pitches by design. The difference is
 * entirely in when the notes land, and no number says whether that reads as a
 * different instrument or as the same chord played sloppily. Close against open
 * covers register and span: 10 semitones of span in the middle against 34 with
 * a hole in it.
 */
function voicingSheet(): Entry[] {
  const at = (voicing: TrackSpec["voicing"], register: TrackSpec["register"], label: string): Entry => ({
    label,
    spec: soloed("keys", { voicing, register }),
  });
  return [
    at("spread", "mid", "spread, mid — block chord, onsets inside 1.30 s"),
    at("arpeggiated", "mid", "arpeggiated, mid — same pitches, onsets across 2.90 s"),
    at("close", "mid", "close, mid — 10.0 st span, mean gap 2.5"),
    at("open", "low", "open, low — 34.0 st span, root and fifth low, colour two octaves up"),
  ];
}

/**
 * Sustain voices, and one struck voice to place them against.
 *
 * A pad and a vowel pad are both "a sound that is just there", so the question
 * is whether they are two instruments or one with different filtering. The FM
 * tine is the third entry for a reason that has nothing to do with either: a
 * sustain voice and a struck voice occupy the mix completely differently, and
 * without a struck reference there is no way to judge whether the pad is
 * sitting where a pad should.
 */
function sustainSheet(): Entry[] {
  return [
    { label: "pad, warm — 5 saws / 20 cents, 2 s swell, filter 19 s vs resonance 29 s", spec: soloed("keys"), keys: PAD_WARM },
    { label: "vox, ah→oo — 730/1090/2440 to 300/870/2240 over 42 s, Q 9", spec: soloed("keys"), keys: VOX_AH_OO },
    { label: "fm tine — reference, a struck voice for comparison", spec: soloed("keys"), keys: KEYS_FM_VOICE },
  ];
}

function kitsSheet(): Entry[] {
  return DRUM_KIT_IDS.filter((id) => id === "boomBap" || id === "sub808").map((id) => {
    const kit = getDrumKit(id);
    return {
      label:
        `${kit.label} — kick ${kit.kick.baseFreq}Hz, ${kit.kick.pitchDropOctaves}oct in ` +
        `${Math.round(kit.kick.pitchDropTime * 1000)}ms, decay ${kit.kick.bodyDecay}s, ` +
        `click ${kit.kick.clickAmount}, sat ${kit.kick.saturation}; ` +
        `hat ${kit.hat.path}; snare ${kit.snare.brush ? "brush" : "stick"}`,
      spec: soloed("drums", { kitId: id }),
    };
  });
}

async function main(): Promise<void> {
  await mkdir(OUT, { recursive: true });

  const argIndex = process.argv.indexOf("--subject");
  const subject = argIndex >= 0 ? process.argv[argIndex + 1] : "keys";
  const sheet = subject === "kits" ? kitsSheet()
    : subject === "modal" ? modalSheet()
    : subject === "voicing" ? voicingSheet()
    : subject === "sustain" ? sustainSheet()
    : keysSheet();

  const gap = Math.round(GAP_SECONDS * SAMPLE_RATE);
  const segments: Float32Array[][] = [];

  for (const entry of sheet) {
    const started = Date.now();
    const channels = await renderBars(
      entry.spec, 0, BARS, SAMPLE_RATE, 4,
      entry.keys ? { instruments: { keys: entry.keys } } : {},
    );
    segments.push(channels.map((channel) => Float32Array.from(channel)));
    let peak = 0;
    for (let i = 0; i < channels[0].length; i++) peak = Math.max(peak, Math.abs(channels[0][i]));
    console.log(
      `  ${((Date.now() - started) / 1000).toFixed(1)}s  ` +
      `peak ${(20 * Math.log10(peak || 1e-9)).toFixed(1)} dBFS   ${entry.label}`,
    );
  }

  const frames = segments.reduce((total, s) => total + s[0].length, 0) + gap * (segments.length - 1);
  const joined = [new Float32Array(frames), new Float32Array(frames)];
  let at = 0;
  segments.forEach((segment, index) => {
    for (let c = 0; c < 2; c++) joined[c].set(segment[c], at);
    at += segment[0].length + (index === segments.length - 1 ? 0 : gap);
  });

  const pcm = floatToInt16Interleaved(joined);
  const header = wavHeader({ channels: 2, sampleRate: SAMPLE_RATE, dataBytes: pcm.byteLength });
  const path = `${OUT}/timbre-${subject}.wav`;
  await writeFile(path, Buffer.concat([
    Buffer.from(header),
    Buffer.from(pcm.buffer, pcm.byteOffset, pcm.byteLength),
  ]));

  console.log(`\nwrote ${path} — ${(frames / SAMPLE_RATE).toFixed(1)}s`);
  console.log("running order:");
  sheet.forEach((entry, index) => console.log(`  ${index + 1}. ${entry.label}`));
}

main().then(
  () => process.exit(0),
  (error) => {
    console.error(error);
    process.exit(1);
  },
);
