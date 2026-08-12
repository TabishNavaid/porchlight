/**
 * The text a creator pastes under a video.
 *
 * Three things that look separate and are one formatting step over data that
 * already exists: a description block, a chapter list, and the `.txt` written
 * beside every rendered WAV so a batch of twenty needs no visits to the library
 * at all. Everything here is derived from the sidecar and the arrangement —
 * nothing is stored, nothing is asked for twice.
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
 * If any of the three is broken the whole list is ignored — silently, with the
 * timestamps rendered as plain text. So they are checked here and reported,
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
 * Sections are where the track genuinely moves — a new chord bank, a different
 * brightness, or the drums out entirely for six minutes — so they are the only
 * honest place to put a marker. A phrase is fifteen seconds and would produce
 * two hundred of them.
 *
 * **The label is not the chord bank.** That was the first attempt and the
 * output settled it: a `gentle` arc never changes bank, so an hour of Chillhop
 * came out as seven consecutive chapters all reading "Late Library". Seven
 * identical labels are not a chapter list, they are a list of times with a word
 * after each. So the base label is a part number — which is what somebody
 * navigating actually uses — and the bank is named only where it is news: on the
 * first section, and wherever it changes. A resting section says so, because
 * skipping to 34:00 and finding no drums should not be a surprise.
 */
export function chapters(spec: TrackSpec, arrangement?: Arrangement): Chapter[] {
  const arr = arrangement ?? getArrangement(spec);
  return arr.sections.map((section, index) => {
    const changed = index === 0 || section.moodId !== arr.sections[index - 1].moodId;
    const notes = [
      changed ? getMood(section.moodId).label : null,
      section.rest ? "no drums" : null,
    ].filter(Boolean);
    const label = `Part ${index + 1}${notes.length > 0 ? ` — ${notes.join(", ")}` : ""}`;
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
 * Written to the same brief as the glossary, which is the best copy in the
 * product: say what someone will hear, no jargon without a plain definition,
 * no marketing voice. The licence sentence is not written here at all — it is
 * `GLOSSARY_BY_ID.licence.short`, because SPEC-V2 §6 asks for the same words in
 * the guide, the README and this block, and the only way to keep three copies
 * identical is to have one.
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
    + "number — the same seed always makes the same music, so this one can be made again "
    + "exactly, by anyone.",
    "",
    GLOSSARY_BY_ID.licence.short,
    "",
    `Made with Porchlight — ${sidecar.shareUrl}`,
  ].join("\n");
}

/**
 * Description and chapters in one file, ready to paste in two goes.
 *
 * This is what lands beside every WAV. The chapter list is labelled rather than
 * left bare, because a `.txt` with a block of prose and a block of timestamps in
 * it is otherwise a small puzzle; and when the list would be ignored, it says
 * so, next to the list, rather than in a release note nobody reads.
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
