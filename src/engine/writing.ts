/**
 * How each station writes its parts.
 *
 * A style pack chooses the instruments, the kit, the rhythm grammar and the
 * room. For a long time that was all a station was, and the notes themselves
 * came from one recipe shared by all fourteen: the same bass logic under a
 * bossa and a house track, the same chord-a-bar under a boom-bap beat and a
 * pad that takes three seconds to speak. Stations differed in their sound and
 * were the same piece of writing.
 *
 * This is the other half. For each station it says how the bass moves, how the
 * chords are played, what kind of tune goes over them, how long a chord lasts
 * and whether a short track is a song with parts or one unbroken stretch.
 * A bossa gets a root-and-fifth bass and a syncopated comp. House gets
 * off-beat stabs. A café gets a walking bass. Anything played on a pad holds
 * each chord for two or four bars, because a sound with a two-second attack
 * under chords that change every second and a half is three chords at once.
 *
 * Keyed by pack id, because that is the one thing about a pack a spec carries.
 * The engine cannot import the pack registry (the registry imports the
 * engine), and a track that belongs to no pack is a real state, so anything
 * not named here gets the reference style.
 */

/** How the bass plays a bar. Every one uses only the chord and the key. */
export type BassStyle =
  | "hold"     // the root, for most of the bar
  | "pulse"    // the root, again before the third beat, sometimes once more
  | "octave"   // the root, answered an octave or a fifth up
  | "walk"     // the root, and a step into the next bar
  | "walking"  // four quarter notes: root, third, fifth, a step toward the next chord
  | "bossa"    // root, fifth, fifth, root: the two-feel under every bossa nova
  | "offbeat"  // short notes between the kicks
  | "sub";     // one long low note, the way an 808 is played

/** How the chords are played. Chosen once for a track. */
export type CompStyle =
  | "held"        // struck on the downbeat and left to ring, with the odd second stab
  | "charleston"  // a short hit, then a long one before the third beat
  | "halves"      // two hits, one each half of the bar
  | "pulse"       // soft quarter notes
  | "offbeat"     // short stabs between the beats
  | "bossa"       // the syncopated five-hit guitar pattern
  | "rolled"      // one note after another, slowly, the way a quiet piano is played
  | "swell";      // one long chord with no second attack, for pads

/** What kind of tune: how many notes, and how long they last. */
export type MelodyStyle = "sparse" | "normal" | "busy" | "long";

export interface Writing {
  /** Bass styles and how likely each is. One is chosen per part of a track. */
  bass: Partial<Record<BassStyle, number>>;
  /** Comping styles and how likely each is. One is chosen per track. */
  comp: Partial<Record<CompStyle, number>>;
  melody: {
    style: MelodyStyle;
    /** How much more or less often than the chord bank asks for. */
    play: number;
    /** Semitones to move the tune's centre: up for a bright station, down for a dark one. */
    lift: number;
  };
  /** Bars each chord lasts. More than one where the keys are a pad. */
  chordBars: number;
  /**
   * Whether a short track is planned as a song with parts. `arc` leaves it to
   * the pack's arc, which is right for most; `always` is for a style whose
   * whole shape is build and breakdown; `never` is for the ones meant to be
   * one unbroken stretch.
   */
  song: "always" | "arc" | "never";
  /**
   * The shapes a short track may take, if the station has its own. Letters
   * are parts, `i` an intro, `k` a breakdown, `o` an outro; see `sections.ts`.
   */
  forms?: readonly string[];
}

/** Chillhop's: a little of everything, which is what the reference style is. */
const REFERENCE: Writing = {
  bass: { hold: 2, pulse: 3, octave: 2, walk: 2 },
  comp: { held: 3, charleston: 3, halves: 2, pulse: 1 },
  melody: { style: "normal", play: 1, lift: 0 },
  chordBars: 1,
  song: "arc",
};

export const WRITING: Record<string, Writing> = {
  chillhop: REFERENCE,

  // Bossa nova is its rhythm section: a two-feel bass and a guitar comping
  // across the beat. Take those away and it is a fast pop song.
  bossa: {
    bass: { bossa: 1 },
    comp: { bossa: 3, charleston: 1 },
    melody: { style: "normal", play: 1, lift: 0 },
    chordBars: 1,
    song: "arc",
    forms: ["iAABAo", "iABABo", "AABAkBAo"],
  },

  // House: everything that is not the kick lives between the kicks, chords
  // change slowly, and the track is a build and a breakdown or it is nothing.
  "lofi-house": {
    bass: { offbeat: 3, pulse: 1 },
    comp: { offbeat: 3, halves: 1 },
    melody: { style: "sparse", play: 0.8, lift: 0 },
    chordBars: 2,
    song: "always",
    // Build, breakdown, build: the drums leave twice and come back twice.
    forms: ["iAkABkAo", "iAABkBAo", "iABkAkBo"],
  },

  // A fast break under a slow chord. The chord is a pad with a three-second
  // attack, so it holds for four bars; at a bar each it never finished
  // arriving before the next one started.
  "atmospheric-dnb": {
    bass: { hold: 2, sub: 2 },
    comp: { swell: 1 },
    melody: { style: "sparse", play: 0.8, lift: 0 },
    chordBars: 4,
    song: "arc",
    // The pad alone, the break arrives, it leaves, it comes back.
    forms: ["iAkABo", "iABkAo", "iAkBAo"],
  },

  // One piano. The writing is in how the chord is rolled.
  "felt-piano": {
    bass: { hold: 1 },
    comp: { rolled: 3, held: 1 },
    melody: { style: "sparse", play: 0.8, lift: 0 },
    chordBars: 1,
    song: "never",
  },

  // "Two chords an age apart." Four bars a chord at fifty beats a minute is
  // about eighteen seconds, and the tune is long held notes or none.
  drone: {
    bass: { hold: 1 },
    comp: { swell: 1 },
    melody: { style: "long", play: 1.2, lift: -2 },
    chordBars: 4,
    song: "never",
  },

  // A small band: the bass walks, the piano comps short and long, vibes on top.
  "cafe-jazz": {
    bass: { walking: 3, walk: 1 },
    comp: { charleston: 3, halves: 1 },
    melody: { style: "normal", play: 1.1, lift: 0 },
    chordBars: 1,
    song: "arc",
    // The shape of a standard: the head twice, a bridge, the head again.
    forms: ["AABAo", "iAABAo", "AABAkAo", "iAABACAo"],
  },

  // "The most tune of any of them": a busy line, an octave bass, bright keys.
  "city-pop": {
    bass: { octave: 3, pulse: 1 },
    comp: { halves: 2, pulse: 2, charleston: 1 },
    melody: { style: "busy", play: 1.25, lift: 2 },
    chordBars: 1,
    song: "arc",
  },

  // An organ holds; it does not stab. The bass is a player's, not a loop's.
  soul: {
    bass: { pulse: 2, walk: 1, hold: 1 },
    comp: { held: 3, charleston: 1 },
    melody: { style: "normal", play: 1, lift: 0 },
    chordBars: 1,
    song: "arc",
  },

  // The chords are an arpeggio already, so the tune is busy and high and the
  // bass bounces, the way two more channels of the same chip would.
  chiptune: {
    bass: { pulse: 2, octave: 2 },
    comp: { held: 1 },
    melody: { style: "busy", play: 1.2, lift: 5 },
    chordBars: 1,
    song: "arc",
  },

  // The log drum has the hook, so the tune leaves it room.
  "afro-lofi": {
    bass: { pulse: 2, hold: 1 },
    comp: { charleston: 2, bossa: 2 },
    melody: { style: "normal", play: 0.85, lift: 0 },
    chordBars: 1,
    song: "arc",
  },

  // Pads and a voice. Two bars a chord, and a tune of long notes, because a
  // voice that takes a second to swell in cannot sing a short one.
  haze: {
    bass: { hold: 2, sub: 1 },
    comp: { swell: 1 },
    melody: { style: "long", play: 1, lift: 0 },
    chordBars: 2,
    song: "arc",
  },

  // For falling asleep to: nothing arrives and nothing leaves.
  drift: {
    bass: { hold: 1 },
    comp: { swell: 1 },
    melody: { style: "long", play: 1, lift: -2 },
    chordBars: 2,
    song: "never",
  },

  // An 808 is the bass, played as one long note, under a pad that needs four
  // bars to say a chord at this tempo.
  halftime: {
    bass: { sub: 3, hold: 1 },
    comp: { swell: 1 },
    melody: { style: "sparse", play: 0.9, lift: 0 },
    chordBars: 4,
    song: "arc",
  },
};

/** The writing for a pack, or the reference style for a track that has none. */
export function writingFor(packId?: string): Writing {
  return (packId && WRITING[packId]) || REFERENCE;
}

/** Pick a key of a weight table. `roll` is a number from 0 to 1. */
export function weighted<K extends string>(table: Partial<Record<K, number>>, roll: number): K {
  const entries = Object.entries(table) as [K, number][];
  let total = 0;
  for (const [, weight] of entries) total += weight;
  let at = roll * total;
  for (const [key, weight] of entries) {
    at -= weight;
    if (at <= 0) return key;
  }
  return entries[entries.length - 1][0];
}
