/**
 * The plain-language glossary.
 *
 * This is the single source of truth for explanatory copy. The studio tooltips
 * look entries up by id (fader ids match the `MixSpec` keys, mood ids match the
 * `MoodId` union) and the /guide page renders the same entries grouped, so the
 * two can never disagree.
 *
 * Everything in here is written for someone who has never used music software.
 * Every claim is checked against the engine: `spec.ts` for ranges and defaults,
 * `graph.ts` for what each fader does to the audio, `compose.ts` for swing and
 * note generation, `sections.ts` for the arc, and `render/` for the file.
 */

export interface GlossaryEntry {
  id: string;
  label: string;
  /** One line, for a tooltip header. Under ~60 chars. */
  short: string;
  /** Two to five sentences. The main explanation. */
  plain: string;
  /** A concrete thing to try, so the reader can hear the difference. */
  hear?: string;
  /** What the ends of the range mean. Omit for entries with no range. */
  range?: string;
  /** Grouping for the /guide page. */
  group: "sound" | "texture" | "structure" | "files" | "using-it";
}

export const GLOSSARY: GlossaryEntry[] = [
  /* ------------------------------------------------------------- the faders */

  {
    id: "keys",
    label: "Keys",
    short: "The instrument playing the chords.",
    plain:
      "Keys is whatever plays the chords on the station you are on: an electric piano on Chillhop, a nylon guitar on Bossa, an upright piano on Café Jazz. How it plays them changes with the station too, from short stabs to chords held for a whole bar. It is the part most people hear as the music, so it is the first thing you notice missing. At 0 the chords disappear and you are left with bass, drums and the occasional lead line.",
    hear: "Set it to 0 for a few bars, then back to 72, and listen to what fills the middle of the sound.",
    range:
      "0 is silent. 72 is the default. Above about 85 the chords start covering the lead line.",
    group: "sound",
  },
  {
    id: "bass",
    label: "Bass",
    short: "The low note under each chord.",
    plain:
      "Bass plays the low note that names each chord, at the start of every bar. Each section of a track settles into one of four small patterns and stays in it: holding that note, repeating it just before the third beat, answering it higher up, or taking one short step toward the next chord. The sound is close to a pure tone with just enough extra harmonics to survive a phone speaker. It carries more of the overall loudness than it seems to, so raising it moves the level of the whole track and not just the low end.",
    hear: "Play a minute at 68, then a minute at 100, and notice how much less room the piano seems to have.",
    range:
      "0 is silent. 68 is the default. Past about 85 the low end starts to swallow everything else.",
    group: "sound",
  },
  {
    id: "melody",
    label: "Melody",
    short: "The single-note lead line, often absent.",
    plain:
      "Melody is one soft voice playing a short tune, two bars long, that keeps coming back. Each section of a track has its own tune, and every other time round its last note changes. It does not play all the time: depending on the mood it rests for a third to a half of the track, and the gaps are deliberate. It is the quietest of the three instruments on purpose, because a lead line you keep noticing is a lead line you keep listening to instead of working.",
    hear: "Set it to 100 and work for ten minutes. Then set it to 40 and notice how much less often you look up.",
    range:
      "0 removes the lead entirely, which is a reasonable setting for studying. 52 is the default.",
    group: "sound",
  },
  {
    id: "drums",
    label: "Drums",
    short: "The whole kit, on one control.",
    plain:
      "Drums is a single control for the entire kit. There is a kick on the first beat of every bar plus one to three more, a snare on beats two and four that is nudged a few milliseconds late so it does not sound stamped out, hi-hats on the eighths or the sixteenths, quiet ghost taps between them, and an occasional wooden rim click. Moving this fader changes how loud the kit is, never what it plays. The kick is also what triggers the duck control, so at 0 the ducking stops happening too.",
    hear: "Set it to 0, then to 64, and listen for the very quiet snare taps between the main hits.",
    range:
      "0 is silent. 64 is the default. Above 80 the kit stops sitting behind the music and starts leading it.",
    group: "sound",
  },
  {
    id: "tapeDust",
    label: "Tape dust",
    short: "Steady hiss under everything.",
    plain:
      "Tape dust is the surface noise of a real vinyl record, recorded and played on a loop under everything. It is meant to sit underneath and hold things together, and you are not supposed to pick it out. On laptop speakers you may not hear it at all; on headphones it is most of the difference between the track sounding like a recording and sounding like a computer. It is not affected by the warmth control, so it stays equally bright however dark you make the instruments.",
    hear: "Put headphones on, set it to 0, then to 60, and listen to the silence between chords rather than to the chords.",
    range:
      "0 turns the layer off completely. 38 is the default. Above 70 it becomes an obvious hiss rather than a background.",
    group: "texture",
  },
  {
    id: "crackle",
    label: "Crackle",
    short: "Individual clicks and pops, like a dusty record.",
    plain:
      "Crackle is discrete clicks, up to seven per bar, at positions and loudnesses drawn from the seed. Those positions never change: moving this fader changes how loud the clicks are, never which clicks you get. It is a different thing from tape dust, which is one recorded layer that loops. Crackle is countable, and once you start counting it you tend to keep counting it, which is why the default is low.",
    hear: "Set it to 100 for a minute. You will hear how few clicks there actually are, because only their loudness changed.",
    range:
      "0 is no clicks. 30 is the default, which reads as texture. Above 60 people start hearing them one at a time.",
    group: "texture",
  },
  {
    id: "rain",
    label: "Rain",
    short: "A wash of rain noise. Off by default.",
    plain:
      "Rain is a recording of quiet early-morning rain, played on a loop. It is off by default. Turned up it is a wash of noise behind everything; some people find it helps and some find it distracting. It sits outside the tone control and outside the ducking, so it never reacts to the music. It just runs.",
    hear: "Set it to 40 and work for ten minutes. If you stop noticing it, keep it. If you keep noticing it, it is not for you.",
    range:
      "0 is off, and off is the default. Around 40 it sits behind the music. Above about 70 it stops being a background.",
    group: "texture",
  },
  {
    id: "warmth",
    label: "Warmth",
    short: "How much top end is taken off the instruments.",
    plain:
      "Warmth is a tone control. Turning it up removes high frequencies from the piano, bass and lead, roughly the way a blanket over a speaker would. At 0 the top is left alone and everything sounds crisp and slightly digital; at 100 almost all of the brightness is gone and the instruments sound like they are in the next room. It does not touch the drums, the hiss, the crackle or the rain, so at high settings you get dark instruments with a brighter surface layer over them, which is what an old record sounds like.",
    hear: "Set it to 0, then to 90, and listen to the start of each piano chord. The little click of the note beginning is the first thing to go.",
    range:
      "0 leaves everything below about 14 kHz alone, which is effectively everything. 100 starts rolling the sound off from around 1.4 kHz. 55 is the default. The mood shifts this too: dark banks like Overcast start darker than bright ones like Two Sugars at the same setting.",
    group: "sound",
  },
  {
    id: "space",
    label: "Space",
    short: "Reverb and echo on the instruments.",
    plain:
      "Space feeds the piano, bass and lead into a synthetic room about three seconds long, plus a quieter echo timed to the beat. At 0 everything is completely dry and sounds like it is happening inside your headphones. Turning it up pushes the instruments backward and softens the edges of the notes. Only the frequencies above about 260 Hz are sent into the room, so the low notes stay tight however wet you make it, which is why turning it up does not turn the bass to mud.",
    hear: "Set it to 0, then to 90, and pause the track in the middle of a chord. At 90 you can hear the room carry on without it.",
    range:
      "0 is bone dry. 45 is the default. Above 80 the notes start running into each other and the track loses its edges.",
    group: "sound",
  },
  {
    id: "wobble",
    label: "Wobble",
    short: "Slow pitch drift, like tape that has stretched.",
    plain:
      "Wobble makes the pitch of the piano, bass and lead waver instead of sitting perfectly still. Two speeds run at once: a slow drift taking about two seconds per cycle, and a faster shimmer around six times a second. At the default it is subtle, and most people could not name it unless you told them. Turn it off, though, and the track sounds more like a computer. The drums and the noise layers are not affected.",
    hear: "Play a long chord, then switch between 0 and 100. At 100 it sounds seasick; at 0 it sounds like a keyboard.",
    range:
      "0 is perfectly stable pitch. 35 is the default and is barely noticeable. Above 70 it stops being a texture and becomes something you are listening to.",
    group: "sound",
  },
  {
    id: "duck",
    label: "Duck",
    short: "How far the music dips under each kick drum.",
    plain:
      "Duck pulls the piano, bass and lead down the instant a kick drum lands, then lets them climb back up over about a third of a second. This is the pumping sound most lofi has, and it is what makes the kick audible without making it loud. The drums and the noise layers are not ducked, so what you hear is the music breathing around the beat rather than the whole track getting quieter and louder.",
    hear: "Set it to 0, then to 80, and listen to the piano rather than the drums. At 80 you can hear it drop and climb back on every kick.",
    range:
      "0 is off, which means the kick has to be loud to be heard at all. 30 is the default. 100 silences the instruments completely on every kick, which is a rhythmic effect rather than a mix decision.",
    group: "sound",
  },

  /* ----------------------------------------------------------- the controls */

  {
    id: "seed",
    label: "Seed",
    short: "The number that decides every note.",
    plain:
      "The seed is a number. Every choice the generator makes is worked out from it: which extra kick drums, which melody notes, how the chords are spaced, where the sections fall. Change it and you get a completely different track from the same mood and tempo. You can type a number, or you can type a phrase and it gets turned into one, so \"tuesday\" and \"wednesday\" are two different tracks. The same seed with the same settings always gives exactly the same audio, from the same version of the engine. When the engine changes how an instrument is built, older tracks cannot be reproduced by it; the library marks those, and the file you already have stays the only copy of that particular recording.",
    hear: "Keep everything else fixed and change the last digit of the seed. The track stays recognizably the same style and shares none of the same notes.",
    range:
      "Any whole number up to about 4.3 billion, shown as seven hexadecimal digits. Any typed phrase works too, and gets hashed into one of those numbers.",
    group: "structure",
  },
  {
    id: "key-signature",
    label: "Key",
    short: "Which note everything is built around.",
    plain:
      "The key sets the pitch that everything else is measured from. Each mood stores its chords as distances rather than as fixed notes, so changing the key moves the whole track up or down without changing anything about how it is put together. Low keys sound heavier and high keys sound thinner, because the bass note moves with them. If you have no reason to prefer one, it does not matter.",
    hear: "Play the same seed in C, then in B. Same track, noticeably different weight underneath it.",
    range: "Twelve choices, C through B. A is the default.",
    group: "structure",
  },
  {
    id: "tempo",
    label: "Tempo",
    short: "The speed of the beat, in beats per minute.",
    plain:
      "Tempo is how fast the pulse goes. Porchlight runs from 50 to 180 beats per minute. Most of what it makes sits at the slow end (a brisk pop song is around 120), but the faster styles need the room: a halftime track at 140 feels like 70, and drum and bass at 170 feels slower still. Lower leaves more air between the notes and feels calmer; higher starts to feel like something is happening. Each mood was written with a range in mind, and pushing a mood far outside its range usually just sounds wrong. The echo in the space control is timed to the beat, so changing the tempo changes the rhythm of the repeats too.",
    hear: "Set 58, then 88, with everything else the same. The same notes arrive in the same order and the room feels completely different.",
    range:
      "50 to 180 beats per minute. 68 is the default. Chalk Dust was written for 58 to 68; Slow Elevator for 70 to 82.",
    group: "structure",
  },
  {
    id: "swing",
    label: "Swing",
    short: "How far the off-beats are pushed late.",
    plain:
      "Swing decides whether the beat is even or lopsided. Each bar is divided into sixteen equal steps, and swing delays every other one of them. At 0 the steps are evenly spaced and the result is stiff and mechanical. As you raise it, the off-beat steps drift later, so the rhythm goes long-short-long-short instead of even-even-even. This is most of what separates lofi from a metronome.",
    hear: "Set it to 0, then to 80, and listen to the hi-hats.",
    range:
      "0 is a rigid grid. At 100 the off-beat steps land exactly halfway to the next step. 58 is the default, which is a fairly heavy shuffle.",
    group: "structure",
  },
  {
    id: "arc",
    label: "Arc",
    short: "How much the track drifts over its length.",
    plain:
      "An hour of unchanging music stops being heard after ten minutes. The arc decides how much a track drifts. Except on the flattest setting the track is cut into sections of six to ten minutes, and each new section may nudge the tempo, open or close the tone, switch to a different mood bank, or drop the drums entirely for its whole length. Section changes ease in over a couple of seconds rather than switching hard, and they always land on the first beat of a bar.",
    hear: "Render twenty minutes on Flat and twenty on Restless from the same seed, then skip through both. Flat sounds the same everywhere. Restless does not.",
    range:
      "Flat is one section for the whole track: one tempo, one mood, no surprises. Gentle nudges the tempo by a beat and the tone slightly, rests the drums for about one section in eight, and never changes mood bank. Wandering adds a mood change about four times in ten. Restless does all of it harder: three times Gentle's tone swing, and a drumless section about one time in three. A drumless section is a whole section, so it can be eight minutes with no beat.",
    group: "structure",
  },
  {
    id: "length",
    label: "Length",
    short: "How many minutes of audio get written.",
    plain:
      "Length is how long the finished file is. The presets are 20, 30, 45, 60 and 90 minutes, and you can set anything from 1 to 180. Length does not reshuffle the music that comes before the end. A 20-minute and a 60-minute render of the same settings open the same way; it only decides where to stop, and trims the final section to fit. Render time and file size both scale with it, at roughly 10 MB of WAV per minute.",
    hear: "Render 1 minute first. It is the fastest way to check a set of faders before committing to an hour.",
    range: "1 to 180 minutes. 30 is the default. An hour is about 635 MB of WAV.",
    group: "structure",
  },
  {
    id: "mp4",
    label: "MP4",
    short: "The track as a video file with one still picture, ready to upload.",
    plain:
      "Most places that host music want a video file rather than an audio one. This makes one: your track, with a single picture held on screen for its whole length. By default the picture is the track's own mark, the same shape shown next to it in the library, drawn from the same number that made the music. You can supply your own image instead. Nothing is uploaded to make it; the conversion happens in this tab, like everything else here.",
    hear: "Make one from a short track first. The file plays in any browser, so you can check it before you use it for something long.",
    range:
      "The first MP4 you make in a session downloads a 31 MB converter, which takes a few seconds on a normal connection and is then reused for the rest of the session. After that an hour of audio takes a few minutes to convert. The file is roughly a tenth the size of the WAV, because the audio is compressed and a picture that never changes costs almost nothing.",
    group: "files",
  },
  {
    id: "style-pack",
    label: "Style",
    short: "Which kind of music this is. The biggest choice on the page.",
    plain:
      "A style decides almost everything you hear: which drums play, how the rhythm is laid out, what the chords are played on, how they are spaced, and what kind of room it all sits in. Chillhop and Halftime from the same seed are two different pieces of music. Picking one replaces all of that at once and keeps your seed, so you can hear the same idea as fourteen different records.",
    hear: "Pick a style, press play, then pick the one next to it without changing anything else. If it does not sound like a different record, something is wrong.",
    range:
      "Fourteen. Each one names the tempo it runs at, and each brings its own chord banks. A style owns which banks belong to it, so the list under it changes when you switch.",
    group: "structure",
  },
  {
    id: "composition",
    label: "How it is built",
    short: "The five parts a style sets, laid out so you can see them.",
    plain:
      "Every style is made of the same five decisions: the drum kit, the rhythm, the shape of the chords, how high they sit, and the room. They are shown here so you can look at what Halftime is made of and change any one part. Changing one moves you off the style, which the line underneath will tell you, and you can put it back in one click.",
    hear: "Change the room from hall to close on a slow style. The notes are identical and it sounds like a different recording.",
    group: "structure",
  },
  {
    id: "kit",
    label: "Kit",
    short: "Which drums play the pattern.",
    plain:
      "The rhythm decides where the drums land; this decides what they sound like when they get there. A boom bap kick is a short thud with a hard edge on it; an 808 is a low sine that rings for over a second. Same pattern, different instrument, and it is usually the first thing anyone notices about a track.",
    hear: "Leave everything else and switch between Boom bap and 808 sub. The pattern does not move at all; the record changes completely.",
    range:
      "Six. Boom bap is the dusty default, 808 sub is the long low one, House is tight and machine-like, Brushed is a jazz kit played with wire brushes, Afro-lofi adds a tuned log drum and a shaker, and Breaks is short and bright for fast patterns.",
    group: "sound",
  },
  {
    id: "feel",
    label: "Rhythm",
    short: "Where the drums land in the bar.",
    plain:
      "This is the pattern, and it has nothing to do with speed. A straight rhythm puts the kick on every beat; a halftime one puts a single snare a long way after it and leaves the space around it empty; a bossa clave is a two-bar figure that takes two bars to come round. Each one is its own piece of drumming.",
    hear: "Halftime at a fast tempo sounds slow. That is the trick the style is built on, and you can hear it by switching the rhythm without touching the tempo.",
    range: "Six, and every one is a different way of filling a bar.",
    group: "sound",
  },
  {
    id: "register",
    label: "Chord height",
    short: "Whether the chords sit under the melody or above it.",
    plain:
      "The same chord played low is weight and played high is air. Under the melody, the chords crowd in around the bass and the track feels heavy and close; above it, they thin out and the middle of the mix opens up. It changes the feel of a track more than most people expect from something that does not change a single note name.",
    hear: "Move it from under to above with everything else fixed. Nothing new is played; the whole thing lifts.",
    range: "Three positions, two octaves each, with the middle one overlapping both.",
    group: "sound",
  },
  {
    id: "room-profile",
    label: "Room",
    short: "The space the track sounds like it was played in.",
    plain:
      "Four rooms, and each one is a different size of space with a different amount of the wall coming back at you. Room is an ordinary space and the default. Hall is large and far away, with a gap before the reflections arrive. Close is small and dry, so the attacks stay sharp. Tape is darker than the others, as though the whole thing went through a worn machine.",
    hear: "Switch a piano-led style from close to hall. The playing is identical; the distance is not.",
    range: "Four. The Space fader decides how much of the room you get; this decides which room it is.",
    group: "texture",
  },
  {
    id: "what-you-get",
    label: "What you get",
    short: "Every render writes the audio, a settings file, and a paste-ready description.",
    plain:
      "Three files land in your folder for every track. The WAV is the audio. The JSON holds every setting that made it, so the same track can be rebuilt later or opened back up in the studio. The TXT is written for you rather than for the machine: a description with the seed, the style and the licence, and a list of chapter timestamps, both ready to paste under a video. Render twenty tracks and you get twenty of each, so you never have to open this app twenty times to copy text out of it.",
    hear: "Open the TXT next to any finished track. The top half goes in the description box; the bottom half is the chapter list.",
    group: "files",
  },
  {
    id: "loop-safe",
    label: "Loops seamlessly",
    short: "The end of the file runs back into the start, so it can repeat with no join.",
    plain:
      "A background video repeats, and an ordinary track cannot repeat with it: the file ends, there is a moment of nothing, and it starts again. Turning this on makes the last few bars run underneath the first few, so playing the file on repeat sounds like one continuous piece of music. The reverb from the ending carries over the beginning rather than being cut off, and the join is put somewhere quiet, away from drum fills, dropouts and section changes, so there is nothing to notice even if you are listening for it.",
    hear: "Render one minute of it, then play the file on repeat. You should not be able to tell where it starts.",
    range:
      "Two things change when this is on. The track holds one tempo the whole way through, because two ends at different speeds cannot be run over each other. And the file comes out slightly shorter than the length you asked for, by up to about twenty bars, because it stops at the quietest place it can find near that length rather than exactly on it.",
    group: "files",
  },
  {
    id: "mood",
    label: "Mood",
    short: "Which bank of chords the track draws from.",
    plain:
      "The mood picks one of eight banks of chords. Each bank commits to a single idea and stays with it. The bank also sets a comfortable tempo range, how bright the instruments start out, and how often the lead line plays.",
    hear: "Fix a seed and step through all eight banks without touching anything else. The differences are large and immediate.",
    group: "structure",
  },

  /* -------------------------------------------------------------- the moods */

  {
    id: "late-library",
    label: "Late Library",
    short: "Warm and unhurried. It keeps coming home.",
    plain:
      "Late Library is the chord pattern most lofi is built on, borrowed from old jazz records: two chords that each lean into the next, then a third that feels like arriving, then one more to turn it round and start again. Because every chord belongs to the same key, the tune and the bass always agree with it. It is the most familiar-sounding of the eight, and that is the point. Pick it when you want the thing people mean when they say lofi.",
    hear: "Count four bars. The third one is where it settles, and the fourth is the turn back to the start.",
    group: "structure",
  },
  {
    id: "overcast",
    label: "Overcast",
    short: "Gray and low, without being sad about it.",
    plain:
      "Overcast is the dark one: low, flat light, slightly closed in. It uses the same family of chords as the brighter banks but treats the minor one as home, and it softens the one chord that would normally push the music forward, so it never builds toward anything. It just stays gray. Pick it for late nights, or for work you are slightly dreading.",
    hear: "Switch between Overcast and Two Sugars with the same seed. Overcast sounds like somebody turned a light off.",
    group: "structure",
  },
  {
    id: "two-sugars",
    label: "Two Sugars",
    short: "Warm and a little sweet. Each change lifts.",
    plain:
      "Two Sugars is the bright one. Home is a major chord, and each bar steps away from it and then back, in the patterns pop songs have used for sixty years, so every change feels like a small lift. It plays a tune more often than most of the others. Pick it for morning work, or when a darker bank is making the room feel heavier than you wanted.",
    hear: "Switch between Two Sugars and Overcast with the same seed. It is the same family of chords with a different one treated as home.",
    group: "structure",
  },
  {
    id: "night-bus",
    label: "Night Bus",
    short: "Moving and a bit noir. The low notes walk down.",
    plain:
      "Night Bus is built on a bass line that steps steadily downward, one note of the scale at a time, through the loop, and then starts again. Your ear follows that descent, which is what makes the bank feel like it is traveling even though it only ever goes down. It is dark, but unlike Overcast it moves. Pick it when Overcast is too still.",
    hear: "Ignore everything except the lowest note. You will hear it walk downward and reset every four bars.",
    group: "structure",
  },
  {
    id: "paper-cranes",
    label: "Paper Cranes",
    short: "Light and weightless. Neither happy nor sad.",
    plain:
      "Paper Cranes mostly leaves out the note that decides between a bright chord and a sad one, and puts its neighbour there instead, so nothing here has a mood in the usual sense. It reads as shape rather than as feeling, light and a little unfinished. The tune plays less often than in any bank except Chalk Dust. Pick it when you want something to be almost not there.",
    hear: "Try to decide whether it is happy or sad music. The question has no answer here, and the absence of an answer is what it sounds like.",
    group: "structure",
  },
  {
    id: "slow-elevator",
    label: "Slow Elevator",
    short: "Smooth, faintly lounge. Two chords, back and forth.",
    plain:
      "Slow Elevator sounds like a hotel lobby that is trying quite hard. Instead of a progression it rocks between two chords, a bar of one and a bar of the other, which is the smoothest thing harmony can do: there is nowhere to get to. It is the busiest of the eight and the one written for the fastest tempos. Pick it when the others feel too sleepy to work to.",
    hear: "Play it against Chalk Dust at the same tempo. Slow Elevator has a lead line in most bars; Chalk Dust leaves long gaps.",
    group: "structure",
  },
  {
    id: "chalk-dust",
    label: "Chalk Dust",
    short: "Hazy and wide. The changes barely register.",
    plain:
      "Chalk Dust rests on the brightest chord in the key instead of the usual home chord, and its changes are small and keep returning there, so a change alters the color of the sound without really going anywhere. Over an hour it reads as one very long chord that keeps shifting its light. It is written for the slowest tempos and has the sparsest tune of the eight, so long stretches have no melody at all. Pick it when you want the smallest possible amount of anything happening.",
    hear: "Set melody to 40 and play ten minutes. This is the closest Porchlight gets to ambient.",
    group: "structure",
  },
  {
    id: "wet-pavement",
    label: "Wet Pavement",
    short: "Still and dark, with something moving above it.",
    plain:
      "Wet Pavement puts the same low note on the first beat of every bar while the chords above it change. Because the bottom never moves, those changes register as color rather than as the music going anywhere. Every chord it uses already contains that low note or sits comfortably over it, so nothing rubs. It is dark and very still. Pick it when you want something with weight that stays put.",
    hear: "Listen only to the bass. It lands on the same note every bar while everything above it moves, and that is the whole trick.",
    group: "structure",
  },

  /* ---------------------------------------------------- files and delivery */

  {
    id: "lufs",
    label: "Loudness (LUFS)",
    short: "How loud the file is over its whole length.",
    plain:
      "LUFS measures how loud something sounds across its whole length, rather than how tall its highest peak is. Porchlight measures the finished file and then applies one single volume change to land it at -14 LUFS, which is what YouTube and the streaming services normalize everything to. Delivering louder than that just means the platform turns it back down, so there is nothing to gain by trying. The gain is applied once and never moves, because a volume that moved during the track would be compression and would change the music.",
    hear: "Put a Porchlight track in a playlist next to a commercial release. Neither should make you reach for the volume.",
    range:
      "The target is -14 LUFS. The number actually achieved is written into the sidecar file beside every render.",
    group: "files",
  },
  {
    id: "true-peak",
    label: "True peak",
    short: "The highest level the file reaches, measured properly.",
    plain:
      "A digital file stores individual measurements, not a continuous wave, and the real wave between two measurements can rise higher than either of them. True peak is that in-between level. Porchlight keeps the file below -1 dBTP, which leaves a decibel of room so that converting to MP3 or AAC, which shifts peaks around slightly, cannot push it into distortion. A limiter catches the last decibel on the loudest hits. It is a safety net, and you will not hear it working.",
    range:
      "The ceiling is -1 dBTP. The limiter actually aims a further 0.3 dB below that, so the delivered file lands safely inside.",
    group: "files",
  },
  {
    id: "wav-vs-mp3",
    label: "WAV or MP3",
    short: "Why the output is a large uncompressed file.",
    plain:
      "Porchlight writes 16-bit stereo WAV at 44,100 samples per second. WAV stores every measurement exactly, so it is large: about 10 MB per minute, or 635 MB for an hour. MP3 throws away detail you are unlikely to notice and is roughly a tenth of the size. Upload the WAV wherever the site will take it, because every platform re-encodes what you give it and it is better for them to compress the original once than to compress something already compressed. Convert to MP3 for a phone, or for sending to someone.",
    hear: "Convert a track to MP3 at 320k and play both. On speakers you will probably not tell them apart; the reason to keep the WAV is the next re-encode, not this one.",
    group: "files",
  },
  {
    id: "sample-rate",
    label: "Sample rate",
    short: "How many times a second the sound is measured.",
    plain:
      "Sound is stored as a long list of numbers, each one a measurement of air pressure at an instant. The sample rate is how many of those happen per second. Porchlight uses 44,100, which is what CDs use and is enough to store everything a person can hear. There is no setting for this and no reason to want one.",
    range: "Fixed at 44,100 samples per second, in stereo, at 16 bits per sample.",
    group: "files",
  },
  {
    id: "offline-render",
    label: "Offline render",
    short: "Writing the file faster than it plays.",
    plain:
      "When you press render, the track is computed. Nothing is played back and captured. Your browser works out the audio as fast as it can, so an hour of music usually takes a few minutes rather than an hour. It works a minute at a time so it never has to hold the whole track in memory. Each of those minutes is quietly started about nine seconds early and those nine seconds are thrown away, which is how the reverb tail from the previous minute is already present at the join. Nothing you do with the faders while a render is running affects it; the settings are taken once, at the start.",
    hear: "Render one minute and watch the progress bar. It finishes long before a minute of real time has passed.",
    group: "files",
  },
  {
    id: "sidecar",
    label: "Sidecar file",
    short: "The small JSON file written beside each WAV.",
    plain:
      "Every render produces two files: the WAV, and a small text file with the same name ending in .json. That file holds every setting used (seed, mood, key, tempo, swing, arc, length and all eleven faders), plus the engine version, the loudness actually measured, and a link that opens the studio with those exact settings loaded. It is how you get a track back later, or render it again at a different length. Keep it with the WAV; it is a few kilobytes.",
    hear: "Open one in a text editor. All of it is readable, and the shareUrl line will reproduce the track.",
    group: "files",
  },
  {
    id: "output-folder",
    label: "Output folder",
    short: "Where renders land, with no save prompt.",
    plain:
      "You pick a folder once and every render is written straight into it, with no download dialog per file. This uses a browser feature that Chrome and Edge have and that Firefox and Safari do not. In those browsers Porchlight falls back to building the whole file in memory and handing it to you as a download, which works but can run out of memory on a long track. If the browser has forgotten your permission since last time it will ask again, which is the browser being careful rather than a fault.",
    hear: "Pick a folder and render two one-minute tracks. Both files should appear without you clicking anything.",
    group: "files",
  },
  {
    id: "fade",
    label: "Fade in and out",
    short: "Four seconds of fade at each end of the file.",
    plain:
      "Every rendered file fades up over its first four seconds and back down over its last four. This exists so the file has a defined beginning and end instead of starting mid-chord and stopping mid-reverb. The preview in the studio never fades, because a fade you cannot hear the end of is only a volume drop. If you plan to loop the file, the fades are where the loop will be audible.",
    range: "Fixed at four seconds at each end, and only in the file.",
    group: "files",
  },

  /* ----------------------------------------------------------- the concepts */

  {
    id: "bars-and-bpm",
    label: "Bars and beats",
    short: "How the music is cut up in time.",
    plain:
      "A beat is one tick of the pulse you would tap along to. A bar is four of them, and the music repeats and changes in whole bars. Beats per minute is exactly what it says: at 68 bpm you get 68 beats a minute, so a bar takes about three and a half seconds. Inside each bar the generator works on a grid of sixteen steps, four per beat, and that grid is where drum hits and melody notes are allowed to land before swing pushes half of them late. Everything you can see counts from one: the first bar of a track is bar 1, the first beat of a bar is beat 1, its first section is section 1. The engine's own numbering starts at zero, so what the studio calls bar 848 is bar 847 in the code and in anything written about how the generator works.",
    hear: "Count one-two-three-four along with the track. Every time you get back to one, a new chord has started.",
    group: "structure",
  },
  {
    id: "phrase",
    label: "Phrase",
    short: "The four-to-eight bar unit the track breathes in.",
    plain:
      "Sections change every six to ten minutes, which is far too slow to stop an hour sounding the same. A phrase is the shorter unit underneath: four to eight bars, fifteen to thirty seconds, which is about as long as you can listen without something needing to happen. Each phrase ends with a fill, and some drop the drums for their whole length and bring them back at the next one. The filter also sits at its own brightness for the length of a phrase, drifting open and closed across the track rather than flickering bar to bar. The studio shows which phrase you are in and how far through it you are.",
    hear: "Watch the phrase counter in the studio and listen to the last bar of each one. Something small happens there almost every time.",
    group: "structure",
  },
  {
    id: "fill",
    label: "Fill",
    short: "The small break in the drums at the end of a phrase.",
    plain:
      "A fill is what a drummer plays instead of the groove for a moment, to mark that one stretch has ended and another has started. Nearly all of Porchlight's are small: an open hi-hat where a closed one would have been, or one extra kick leaning into the next bar. Every sixteen to thirty-two bars a larger one clears the last beat and rebuilds it as a run of snare hits that get louder towards the bar line. Fills never take more than the last beat, because a break any longer than that stops sounding like a fill and starts sounding like the track dropping out. The one place a fill is guaranteed is the bar before the drums return from a dropout.",
    hear: "Wait for the drums to disappear for a few bars. The beat before they come back is a fill, and it is there so their return is not a shock.",
    group: "structure",
  },
  {
    id: "chord",
    label: "Chord",
    short: "Several notes sounding at the same time.",
    plain:
      "A chord is what you get when more than one note sounds at once. Which notes you choose decides whether the result feels bright, heavy, unsettled or calm, and that is all a mood bank is: a short list of chords chosen to sit next to each other in a particular way. Porchlight loops a short list of them, usually four. You do not need to know any of their names to hear the difference between two banks.",
    hear: "Play any two moods back to back with everything else identical. The chords are what changed, and nothing else did.",
    group: "structure",
  },
  {
    id: "voicing",
    label: "Voicing",
    short: "How the notes of a chord are spread out.",
    plain:
      "The same chord can be played with its notes bunched together or spread far apart, low down or high up. That choice is the voicing, and it changes the character more than most people expect. Porchlight spreads them out, leaves off the bottom note because the bass is already playing it, and picks the arrangement closest to the previous bar's, so chords change without any single note jumping. That last part is why the piano sounds like a pair of hands rather than a machine stamping out shapes.",
    hear: "Follow just the highest piano note across several chord changes. It moves by very small steps, or does not move at all.",
    group: "structure",
  },
  {
    id: "filter",
    label: "Filter",
    short: "A control that removes a range of frequencies.",
    plain:
      "A filter takes some frequencies out and leaves the rest. The one in Porchlight is a low-pass: it keeps the low frequencies and removes the high ones above a point that the warmth control sets. Taking the highs away makes something sound further off, softer and older, because distance and old recordings both lose the top end first. It is not a volume control. The notes are all still there, minus their brightness and their edge.",
    hear: "Sweep warmth slowly from 0 to 100 while a chord is ringing. It gets duller far more than it gets quieter.",
    group: "sound",
  },
  {
    id: "reverb",
    label: "Reverb",
    short: "The sound of a room around the instruments.",
    plain:
      "Reverb is what a room does: sound bounces off the walls and keeps arriving for a while after the note itself has stopped. Porchlight computes a room about three seconds long and mixes some of the instruments into it, by an amount the space control sets. A little makes the music sound like it is somewhere; a lot makes it sound distant and blurred. The low frequencies are deliberately kept out of the room, because reverb on a bass note is the difference between a warm low end and a muddy one.",
    hear: "Set space to 0 and then to 80, and stop playback in the middle of a chord. At 80 the room carries on without it.",
    group: "sound",
  },

  /* ------------------------------------------------------------- using it */

  {
    id: "determinism",
    label: "Why the same seed sounds the same",
    short: "The same settings always produce the same audio.",
    plain:
      "No track is stored anywhere. Every note is worked out when it is needed, using a random number generator that starts from your seed. A generator given the same starting number produces the same sequence of numbers forever, so the same choices get made in the same order. Nothing carries over from one bar to the next either: bar 847 is calculated from the seed and the number 847, so it sounds identical whether you played all the way there or skipped straight to it. Two people with the same settings and the same engine version get the same track, note for note, because both machines did the same arithmetic. In the same browser, the two files match byte for byte. The engine version is the part people forget, and it is recorded beside every render for this reason: when a new version changes how a drum or a voice is built, the same seed through it is a different piece of music, and no amount of matching settings brings the old one back.",
    hear: "Render the same seed twice into two files and compare them with a checksum tool. They match exactly.",
    group: "using-it",
  },
  {
    id: "licence",
    label: "What you can do with the output",
    short: "You own it. No credit, no clearance, no limits.",
    plain:
      "Everything you render is yours. The music is written in your browser from your seed. The instrument, drum, vinyl and rain sounds on most stations are recordings that their makers released into the public domain (CC0), so anyone may use them for anything, with no credit; they are listed in /recordings/SOURCES.md on this site. Everything else is calculated. You do not have to credit anything or clear anything, and you can upload it, stream it, sell it, monetize it, or put it behind a paywall. One caveat: this describes how the software works, and it is not legal advice.",
    group: "using-it",
  },
];

export const GLOSSARY_BY_ID: Record<string, GlossaryEntry> = Object.fromEntries(
  GLOSSARY.map((entry) => [entry.id, entry]),
);

export function getEntry(id: string): GlossaryEntry | undefined {
  return GLOSSARY_BY_ID[id];
}

export const GLOSSARY_GROUPS: { id: GlossaryEntry["group"]; title: string; blurb: string }[] = [
  {
    id: "sound",
    title: "The sound",
    blurb:
      "The instruments, and the four controls that shape them. If you only ever touch one thing, make it warmth.",
  },
  {
    id: "texture",
    title: "Texture and noise",
    blurb:
      "The layers that are not music: hiss, clicks, rain. They sit outside everything else and never react to the track.",
  },
  {
    id: "structure",
    title: "Structure and generation",
    blurb:
      "Where the notes come from. The seed, the eight mood banks, and the settings that decide the shape of an hour.",
  },
  {
    id: "files",
    title: "Files and delivery",
    blurb:
      "What lands on your disk, how loud it is, and why it is that size. Everything here is decided at render time.",
  },
  {
    id: "using-it",
    title: "Using what you make",
    blurb:
      "Why the same settings always give the same track, and what you are allowed to do with it afterward.",
  },
];

/* ------------------------------------------------ the guide's prose blocks */

/** Prose for the /guide page's "How this works" walkthrough. */
export const PIPELINE_STEPS: { title: string; body: string }[] = [
  {
    title: "1. It starts with a number",
    body:
      "The seed is one whole number, and it is the only source of randomness in the entire program. It feeds a small piece of arithmetic called a random number generator, which is not really random: it takes a number, scrambles it in a fixed way, and hands back the result along with a new number to scramble next time. Start it from the same place and it produces the same sequence every time, forever. Porchlight never asks the browser for a random number, and never asks the audio library for one either, because those would differ between two machines and the whole promise would break.",
  },
  {
    title: "2. The track is laid out",
    body:
      "Before a single note exists, the seed is used to plan the whole track: how many sections it has, how long each one runs, whether a section nudges the tempo, opens or closes the tone, switches mood bank, or drops the drums entirely. The arc setting decides how adventurous that plan is allowed to be. This plan is worked out from the settings alone, which is why a render can stop halfway and pick up later at exactly the right place.",
  },
  {
    title: "3. The chords are chosen",
    body:
      "Each section draws from a mood bank: a short list of four-chord loops built around one idea, stored as distances from the key rather than as fixed notes so that any bank works in any key. A chord lasts one bar on most stations and two or four on the slow-moving ones, and the loop repeats for the length of the section. Which of a bank's loops a section gets is another draw from the seed.",
  },
  {
    title: "4. Each bar is written out",
    body:
      "For every bar, the generator produces a plain list of events: which chord notes, when, how long and how hard; the bass notes; whether the lead plays at all this bar and what it plays; every drum hit; every crackle click. This is where swing pushes the off-beat steps late, and where the small human imperfections go in, like the snare landing a few milliseconds behind the grid. A bar is calculated from just two things: the settings and the bar number. Nothing is carried forward from the previous bar, so bar 847 is bar 847 no matter how you arrived at it. Each instrument also draws from its own separate stream of numbers, so a change to the melody cannot shift the drums.",
  },
  {
    title: "5. The notes become sound",
    body:
      "Most stations play real instruments. Each one is a set of recordings, one note of a real piano, guitar, bass or vibraphone every few semitones, played a little faster or slower to reach the notes in between. The acoustic drum kits are recorded too, with three takes of every drum so a hi-hat is never one hit repeated. All of the recordings are public domain. Some sounds are still built in software by adding sine waves together and shaping them, among them the pads on Haze, Drift and Drone, the square waves on Chiptune, the drum machines, the crackle clicks and the reverb's room. The recordings are stored uncompressed, so every machine reads the same numbers and the same seed still gives the same file.",
  },
  {
    title: "6. The mix and the effects",
    body:
      "The piano, bass and lead go down one path together: they get ducked by every kick drum, then pass through the tone filter, then through a small delay whose length wobbles to imitate stretched tape. Some of that is sent into the reverb room and the beat-timed echo, with the low frequencies filtered out of the send first. The drums take their own path and are not ducked, since they are what causes the ducking. The hiss, crackle and rain bypass all of it and go straight to the output.",
  },
  {
    title: "7. Segments, then one final pass",
    body:
      "An hour of audio is too large to build in one piece, so it is rendered a minute at a time. Each minute is started about nine seconds early and those nine seconds are discarded. That pre-roll is what carries the reverb tail across the join, so the seams cannot be heard. When every segment has been written, the file is read back once, measured for loudness, and multiplied by a single fixed gain that lands it at -14 LUFS, with a limiter catching any peak that would go above -1 dBTP. Then the fades are in place, the WAV header is patched with the final size, and the sidecar JSON is written beside it.",
  },
];

/** Prose for the /guide page's "Can I put this on YouTube?" section. */
export const LICENSING: { question: string; answer: string }[] = [
  {
    question: "Can I put this on YouTube?",
    answer:
      "Yes. Upload it, stream it, loop it for eight hours, put it under a video. There is nothing to ask permission for.",
  },
  {
    question: "Will Content ID flag it?",
    answer:
      "It should not. Content ID compares an upload against finished recordings that rights holders have registered. The music in a Porchlight track is written from your seed, so the track as a whole exists nowhere else. The instrument and drum sounds on most stations are public-domain recordings, the same kind of thing as a free sample pack, and anyone is allowed to use them. Nobody can promise an automated system never makes a mistake, but nobody holds rights over any part of the file either.",
  },
  {
    question: "Do I have to credit Porchlight?",
    answer:
      "No. Credit it if you feel like it, but nothing requires you to, and nothing changes if you do not.",
  },
  {
    question: "Can I monetize it, or sell it?",
    answer:
      "Yes. Run ads on it, sell it as an album, license it to someone else, use it in a game or a paid course. You own what comes out.",
  },
  {
    question: "Someone else used my seed and got the same track. Is that a problem?",
    answer:
      "No. Here is what happens. The two files are identical, because the same settings always produce the same audio. YouTube does not stop two channels from uploading the same audio, and neither of you has a claim over the other, since neither of you wrote it. A program did, from a number you both happened to type. If you would rather be the only person with a particular track, change one digit of the seed. There are more than four billion of them, and every one is a different piece of music.",
  },
];

/** ffmpeg commands for turning a WAV into an uploadable video. */
export const FFMPEG_RECIPES: { title: string; note: string; command: string }[] = [
  {
    title: "Still image plus the track, as an MP4",
    note:
      "The usual way to get a long track onto YouTube: one image held for the whole duration. Swap cover.png and track.wav for your filenames. The filter pads any image out to 1920x1080 so the dimensions are always valid, -tune stillimage tells the encoder nothing is moving, and -shortest ends the video when the audio does.",
    command:
      `ffmpeg -loop 1 -framerate 2 -i cover.png -i track.wav -vf "scale=1920:1080:force_original_aspect_ratio=decrease,pad=1920:1080:(ow-iw)/2:(oh-ih)/2,format=yuv420p" -c:v libx264 -tune stillimage -preset veryfast -c:a aac -b:a 320k -shortest -movflags +faststart track.mp4`,
  },
  {
    title: "WAV to MP3",
    note:
      "For a phone, a music player, or anywhere the WAV is too big to be practical. 320k is the highest MP3 bitrate and is the right choice if the file is going to be listened to rather than re-encoded again.",
    command: `ffmpeg -i track.wav -c:a libmp3lame -b:a 320k track.mp3`,
  },
  {
    title: "Check the loudness of a finished file",
    note:
      "Prints the integrated loudness and true peak of any file, so you can confirm a render landed on target or check what a conversion did to it. It writes no output file. Look at the summary printed at the end, not the running numbers.",
    command: `ffmpeg -i track.wav -af ebur128=peak=true -f null -`,
  },
];

/* -------------------------------------------------------- the landing page */

/**
 * The two halves of a track's name.
 *
 * A seed is a number and a number is not a thing anybody remembers, so every
 * track also gets a name drawn from the same seed. The words are deliberately
 * ordinary — the kind of thing somebody writes on a record sleeve in biro,
 * which is where they are shown. `lib/track-name.ts` does the drawing.
 */
export const TRACK_WORDS: { first: readonly string[]; second: readonly string[] } = {
  first: [
    "night", "second", "paper", "slow", "late", "quiet", "long", "cold",
    "half", "east", "low", "soft", "grey", "small", "far", "warm",
  ],
  second: [
    "shift", "coffee", "window", "traffic", "signal", "harbour", "static",
    "lantern", "kitchen", "platform", "rainfall", "orbit", "current",
    "hallway", "meadow", "junction",
  ],
};

/** The landing page's opening block. */
export const LANDING_HERO = {
  eyebrow: "Generative lofi · real instruments",
  headline: "Lofi you can keep.",
  /** Under the headline: an invitation, not a description. */
  tagline: "Pull up a chair. It writes itself.",
  lead:
    "Press play and this page starts writing a track. It is being worked out a bar at a time in your browser, from one number, right now. The music is not streamed from anywhere.",
  /** Under the play control, where somebody decides whether to press it. */
  note: "No account, nothing uploaded, and the audio engine only loads when you press it.",
};

/**
 * The middle band: what the thing actually is.
 *
 * Three claims, each one measurable and each one measured. The numbers here are
 * the ones in the README's table, and they come from `scripts/`.
 */
export const LANDING_CLAIMS: { title: string; body: string }[] = [
  {
    title: "A track is a number.",
    body:
      "One seed decides every note, every drum hit and every click of surface noise. Type it again tomorrow, or send it to somebody else, and you get the same file back, sample for sample.",
  },
  {
    title: "It writes faster than it plays.",
    body:
      "An hour of audio takes about three minutes to render, straight onto your own disk as a WAV at -14 LUFS. It works a minute at a time, so a ninety-minute track costs about what a twenty-minute one does.",
  },
  {
    title: "Fourteen stations, each its own band.",
    body:
      "Each one has its own drum kit, rhythm, instruments, chord layout and room, and most play recordings of real instruments. Chillhop and Atmospheric DnB from one seed are two different pieces of music.",
  },
];

/** The closing band: the doors out of the landing page. */
export const LANDING_DOORS: { href: string; title: string; body: string }[] = [
  {
    href: "/studio",
    title: "Open the studio",
    body: "Every fader, the seed, the key and the tempo, with a live preview that is an exact prediction of the file.",
  },
  {
    href: "/render",
    title: "Render an hour",
    body: "Queue a length, pick a folder, and let it write. It runs offline in the tab and never asks for the network.",
  },
  {
    href: "/guide",
    title: "Read the guide",
    body: "What every control does, in plain language, and the seven steps between a number and a finished file.",
  },
];

/**
 * The radio.
 *
 * The announcements are here rather than inline because they are read aloud and
 * nothing else is: they have to say what changed without the visual context the
 * sighted reader has, and they get edited like copy rather than like markup.
 */
export const RADIO = {
  stationsTitle: "Fourteen stations.",
  stationsBlurb:
    "Each one has its own instruments, its own kit and its own room. Pick one and the radio moves to it.",
  announcePlaying: "Playing",
  announceSilent: "Ready to play",
  announceLoading: "Working out a track.",
};

/**
 * The track page at `/t/<seed>`.
 *
 * The determinism claim is the reason this page can exist at all, so it is
 * stated in the same words the guide uses rather than implied by the link
 * working.
 */
export const TRACK_PAGE = {
  same:
    "Anybody who opens this link hears exactly this. The track is worked out from the seed above, so the same number gives the same notes, the same drums and the same surface noise, sample for sample, on any machine that runs it.",
  own:
    "The music is written from the seed and the instruments are public-domain recordings, so there is nothing to clear. Render it and the file is yours to publish, sell or monetize.",
  play: "Play this track",
  loading: "Working it out…",
};
