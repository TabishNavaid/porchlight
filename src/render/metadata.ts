/**
 * The text a creator pastes under a video.
 *
 * Three things that look separate and are one formatting step over data that
 * already exists: a description block, a chapter list, and the `.txt` written
 * beside every rendered WAV so a batch of twenty needs no visits to the library
 * at all. Everything here is derived from the sidecar and the arrangement;
 * nothing is stored and nothing is asked for twice.
 *
 * Pure and DOM-free on purpose: the queue calls it while rendering and the
 * library calls it behind a copy button, and neither should be the only place a
 * given sentence exists.
 */

import { getArrangement, type Arrangement } from "@/engine/sections";
import { getMood } from "@/engine/moods";
import { seedToHex } from "@/engine/rng";
import type { Sidecar, TrackSpec } from "@/engine/spec";
import { GLOSSARY_BY_ID } from "@/content/glossary";
import { getPack } from "@/styles";

/**
 * YouTube's rules for chapters, which are not negotiable and are not documented
 * anywhere near the box you paste them into.
 *
 * If any of the three is broken, YouTube ignores the whole list silently and
 * renders the timestamps as plain text. So they are checked here and reported,
 * rather than being written out and quietly doing nothing.
 */
export const CHAPTER_RULES = {
  /** The first one has to be the start of the video. */
  firstAtZero: "0:00",
  /** Fewer than three and none of them appear. */
  minimum: 3,
  /** Each has to last at least this long. */
  minimumSeconds: 10,
} as const;

/** `0:00`, `4:37`, `1:02:15`. No leading zero on the first field, ever. */
export function timestamp(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds));
  const s = whole % 60;
  const m = Math.floor(whole / 60) % 60;
  const h = Math.floor(whole / 3600);
  const pad = (value: number) => String(value).padStart(2, "0");
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

export interface Chapter {
  seconds: number;
  label: string;
}

/**
 * One chapter per section, labelled with what actually changes at it.
 *
 * Sections are where the track genuinely moves: a new chord bank, a different
 * brightness, or the drums out entirely for six minutes. They are the only
 * granularity that works here, since a phrase lasts about fifteen seconds and
 * would produce two hundred markers.
 *
 * The base label is a part number, which is what somebody navigating a long
 * video uses. Labelling by chord bank instead produces repeats: a `gentle` arc
 * never changes bank, so an hour of Chillhop comes out as seven consecutive
 * chapters all reading "Late Library". The bank is named only where it carries
 * information: on the first section, and wherever it changes. A resting section
 * says so, so that skipping to 34:00 and finding no drums is not a surprise.
 */
export function chapters(spec: TrackSpec, arrangement?: Arrangement): Chapter[] {
  const arr = arrangement ?? getArrangement(spec);
  return arr.sections.map((section, index) => {
    const changed = index === 0 || section.moodId !== arr.sections[index - 1].moodId;
    const notes = [
      changed ? getMood(section.moodId).label : null,
      section.rest ? "no drums" : null,
    ].filter(Boolean);
    // A short track is a song, and its parts have names a listener knows.
    const named = section.part === "intro" ? "Intro"
      : section.part === "break" ? "Breakdown"
      : section.part === "outro" ? "Outro"
      : section.part ? `${section.part} part` : null;
    const label = named
      ? `${named}${changed ? ` · ${getMood(section.moodId).label}` : ""}`
      : `Part ${index + 1}${notes.length > 0 ? ` · ${notes.join(", ")}` : ""}`;
    return { seconds: section.startTime, label };
  });
}

/** Why this chapter list would be ignored, if it would be. Empty is good. */
export function chapterProblems(list: Chapter[]): string[] {
  const problems: string[] = [];
  if (list.length === 0) return ["there are no sections to mark"];
  if (timestamp(list[0].seconds) !== CHAPTER_RULES.firstAtZero) {
    problems.push(`the first chapter is at ${timestamp(list[0].seconds)} rather than 0:00`);
  }
  if (list.length < CHAPTER_RULES.minimum) {
    problems.push(
      `there ${list.length === 1 ? "is" : "are"} only ${list.length}, and fewer than `
      + `${CHAPTER_RULES.minimum} are ignored`,
    );
  }
  for (let i = 1; i < list.length; i++) {
    if (list[i].seconds - list[i - 1].seconds < CHAPTER_RULES.minimumSeconds) {
      problems.push(`two chapters are less than ${CHAPTER_RULES.minimumSeconds} seconds apart`);
      break;
    }
  }
  return problems;
}

/** The chapter list as pasted text. One per line, timestamp first. */
export function chapterText(spec: TrackSpec, arrangement?: Arrangement): string {
  return chapters(spec, arrangement)
    .map((chapter) => `${timestamp(chapter.seconds)} ${chapter.label}`)
    .join("\n");
}

/** What this track is, in the words the product uses everywhere else. */
export function styleName(spec: TrackSpec): string {
  const pack = spec.packId ? getPack(spec.packId) : undefined;
  return pack?.name ?? getMood(spec.moodId).label;
}

function lengthPhrase(seconds: number): string {
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} minutes`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest === 0
    ? `${hours} hour${hours === 1 ? "" : "s"}`
    : `${hours} hour${hours === 1 ? "" : "s"} ${rest} minutes`;
}

/**
 * The block a creator pastes into a video description.
 *
 * Written to the same brief as the glossary: say what someone will hear, no
 * jargon without a plain definition, no marketing voice. The licence sentence
 * comes from `GLOSSARY_BY_ID.licence.short` rather than being written out here.
 * The in-app guide, the README and this block all have to state the licence in
 * the same words, and a single source is the only way to keep three copies
 * identical.
 */
export function describeTrack(sidecar: Sidecar): string {
  const spec = sidecar.spec;
  const pack = spec.packId ? getPack(spec.packId) : undefined;
  const mood = getMood(spec.moodId);

  const facts = [
    styleName(spec),
    `${spec.key} · ${spec.bpm} bpm`,
    lengthPhrase(sidecar.audio.durationSeconds),
    spec.loopSafe ? "loops seamlessly" : null,
  ].filter(Boolean).join(" · ");

  return [
    sidecar.name,
    facts,
    "",
    pack?.blurb ?? mood.blurb,
    "",
    `Seed ${seedToHex(spec.seed)}. Every note in this track was calculated from that `
    + "number. The same seed always makes the same music, so anyone can make this one again "
    + "exactly.",
    "",
    GLOSSARY_BY_ID.licence.short,
    "",
    `Made with Porchlight: ${sidecar.shareUrl}`,
  ].join("\n");
}

/**
 * Description and chapters in one file, ready to paste in two goes.
 *
 * This is what lands beside every WAV. The chapter list carries a heading so
 * the block of prose and the block of timestamps are easy to tell apart, and
 * when YouTube would ignore the list the reason is printed next to it.
 */
export function trackMetadataText(sidecar: Sidecar): string {
  const list = chapters(sidecar.spec);
  const problems = chapterProblems(list);
  const lines = [
    describeTrack(sidecar),
    "",
    "--- chapters ---",
    "",
  ];

  if (problems.length > 0) {
    lines.push(
      `YouTube will not show these as chapters: ${problems.join("; ")}.`,
      "They are still the section boundaries, so they are worth having as plain text.",
      "",
    );
  }
  lines.push(list.map((chapter) => `${timestamp(chapter.seconds)} ${chapter.label}`).join("\n"));
  return `${lines.join("\n")}\n`;
}

/** `chillhop-3f2a91c.wav` → `chillhop-3f2a91c.txt`. */
export function metadataFileName(trackName: string): string {
  return `${trackName}.txt`;
}
