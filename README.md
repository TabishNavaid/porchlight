# Porchlight

Porchlight is a lofi music generator that runs entirely in the browser. It writes
hour-long WAV files from a seed, with no server and no audio model.

![The Porchlight radio: a pixel-art rooftop with a record player on it, beside a play button, ten mix sliders and fourteen stations](.github/radio.png)

| At night | The studio | A track's own page |
| --- | --- | --- |
| ![The same radio in the night theme](.github/radio-night.png) | ![The studio, with every fader for one track](.github/studio.png) | ![The page for a single track, on a rainy Felt Piano station](.github/track.png) |

## What is interesting about it

**Every track is a pure function of its seed.** `composeBar(spec, bar)` returns every note,
drum hit and texture event in one bar as plain data, and it reads no state from the bar
before it. The same seed produces the same audio, sample for sample, in the same browser.
Bar 847 sounds the same whether you played the track from the start or skipped to it.

**Rendering runs offline at about 19x realtime.** A 60-minute track takes roughly three
minutes to synthesize. The renderer works in segments and hands each one to the file
writer, so peak memory depends on the segment size rather than on the length of the track.

**Fourteen style packs, each with its own synthesis.** A pack owns its drum kit, its
rhythm grammar, its instrument voices, its chord layout and its room. Chillhop and
Atmospheric DnB from the same seed come out as two different pieces of music, down to the
drum kit. Adding a pack means adding one data file; see
[CONTRIBUTING.md](CONTRIBUTING.md).

**The notes are computed and most of the instruments are real.** Ten stations play
recordings of real instruments, and eight play recorded drum kits, all from CC0
(public-domain) libraries listed in `public/recordings/SOURCES.md`. The rest is arithmetic:
the drum machines are synthesized from parameters, the synth voices are wavetable, FM,
Karplus-Strong or modal resonators, and the crackle and reverb impulse are generated from
the track seed. Nothing in the repository carries third-party rights.

## Quickstart

```bash
git clone https://github.com/tabishnavaid/porchlight.git
cd porchlight
npm install
npm run dev
```

Open http://localhost:3000. The landing page is a radio: one press and it starts writing
a track, fourteen styles to move between, and skip for a different one. The whole thing
is a small pixel-art game screen: a meadow with boxes on it, a player with one big
button, and a column of meters that change the mix while it plays. Each style is also a
place — a rooftop at dusk, a lily pond, a meadow in four shades of handheld green —
painted in pixels with a record player standing in it, and picking a station changes
the picture. The day and night switch is the time of day there. The studio opens every control on whatever it is
playing, and the render page writes files to a folder you choose.

Render a track from the command line without the browser:

```bash
npx tsx scripts/render-track.ts --minutes 20 --seed 3f2a91c
```

## Measured

Measured on an M-series laptop, in Chrome, against a production build. The scripts that
produce these numbers are in `scripts/`.

| | Target | Measured |
| --- | --- | --- |
| 60-minute render | under 6 minutes | 3.1 minutes of synthesis, 19.6x realtime |
| Integrated loudness | -14 LUFS, within 0.5 | -14.15 to -14.18 LUFS |
| True peak | at or below -1.0 dBTP | -1.15 to -1.27 dBTP |
| Peak memory, 20-minute render | flat across track length | 236 MB above an idle tab |
| Peak memory, 40-minute render | flat across track length | 290 MB above an idle tab |
| Segment joins | inaudible | worst join is 4% of the largest neighbouring sample jump |
| Lighthouse | above 95 | 95 to 97 performance, 100 accessibility, best practices and SEO |

Peak memory arrives in the first fifth of a render and stays flat, so a 90-minute track
costs about what a 20-minute one does. The absolute figure is higher than a browser tab
should ideally hold. A finished `OfflineAudioContext` retains every node it created, that
memory sits outside the JavaScript heap, and releasing it would require rewriting the
mixer as an AudioWorklet.

Segment length is the dial, and it moves memory in the direction the arithmetic does not
suggest. Across a 20-minute render, 20-second segments peak at 292 MB and take 1.88
minutes; 60-second segments peak at 236 MB and take 1.47. Fewer, larger segments mean
fewer audio contexts built and finished, and that churn costs more than the larger buffers
save. `src/render/offline.ts` carries the table.

## Why it does not clash

Every pitched note in a track comes from one major scale, the one on the track's key.
The chord banks are the progressions lofi inherited from jazz (two-five-one,
one-six-two-five, four-three-two-one), which never leave the key. Chord layouts add only
scale tones. The melody is a two-bar motif in the key's pentatonic scale that repeats and
is refitted to each chord, and it is told what the keys and bass are holding so it stays
off the note a semitone above them. The bass plays roots, fifths and octaves, plus one
short scale step into the next bar. Tuned drums are tuned to the key.

`tests/harmony.test.ts` holds this as a rule across all fourteen stations, and
`npx tsx scripts/clash-check.ts` measures what is left: notes sounding a semitone apart
went from 5.98 seconds per minute of music to 0.06 across every chord bank, and to none
on the tracks the radio plays. It reads the score rather than the audio, so it says the
parts agree, not that the result is good; that part needs ears.

## Real instruments

Ten of the fourteen stations play recordings of real instruments: an upright piano, an
electric piano, a nylon guitar, a harp, a vibraphone, a marimba, a kalimba, a double bass
and a bass guitar, plus a real record's surface noise and real rain. Eight play real
drums too: a jazz kit hit with sticks and recorded through a deliberately poor microphone,
and a kit played with brushes, three takes of every drum. The drum machines (the 808, the
house kit) stay computed, because a drum machine is a circuit and the computed one is the
real thing. A computed piano gets
the notes right and misses the wood and the felt, and that was most of the distance
between "correct" and "feels like something".

Every recording is public domain (CC0); `public/recordings/SOURCES.md` says where each
came from. The engine keeps one note every few semitones and plays it faster or slower
for the notes between, from the pitch it measured rather than the one the file was named
for (`src/engine/recordings.ts`, and the `sampled` voice in `src/engine/voices.ts`). A
station fetches only its own instruments, the first time it plays. If a file does not
arrive, the voice plays its computed stand-in, so the worst case is the sound from before
recordings existed. The files are plain 16-bit samples rather than a compressed format,
so every machine reads the same numbers and the same seed is still the same track.

`tests/recordings.test.ts` plays every instrument across its range and measures that the
note asked for is the note that comes out. `scripts/build-recordings.ts` is how the files
were made from the downloads.

## Why the stations are not one station

A station is two things: a band (`src/styles/packs/`) and a way of writing for it
(`src/engine/writing.ts`). The second is what stops fourteen sets of instruments playing
one recipe. Each station says how its bass moves, how its chords are played, what kind of
tune goes over them, how long a chord lasts and what shape a short track takes:

- Bossa has a two-feel bass (root, fifth, fifth, the next root an eighth early) and a
  syncopated guitar comp. Café Jazz has a bass that walks and tracks shaped like a
  standard, head-head-bridge-head.
- Lo-fi House plays its chords and its bass between the kicks and is always a build and
  a breakdown. Halftime's bass is one long 808 note.
- Anything whose chords are a pad (Haze, Drift, Drone, Halftime, Atmospheric DnB) holds
  each chord for two or four bars, because a sound that takes two seconds to arrive under
  chords that change every second and a half is three chords at once.
- City Pop and Chiptune get a busy tune, Haze and Drone a few long notes, Felt Piano a
  rolled left hand and a quiet right.

`npm run stations` prints what each station actually plays, one after another: its
shapes, seconds per chord, notes per bar and the range of each part, with a flag on
anything that would sound wrong without being a clash (chords packed tight in the bass
range, chords in whistle register, a pad that cannot keep up). `scripts/pack-sheet.ts`
measures their loudness on the same tracks; the trims hold them within about 2.5 dB.

## How the engine is structured

Generation is separated from audio. `src/engine/` contains no Web Audio calls at all: it
takes a `TrackSpec` and a bar number and returns data. `src/render/` and `src/studio/`
both schedule from that same function, which is why the live preview is an accurate
prediction of the file rather than an approximation of it.

Voices are synthesized sample by sample in JavaScript and mixed into one buffer per
window. Tone.js owns the buses and the effects chain, where native code helps.

```
src/engine/       generation. Pure functions of (spec, bar).
  compose.ts        every event in one bar: chords, a bass pattern, a repeating motif
  moods.ts          the chord banks: lofi's standard progressions, all inside one key
  spec.ts           the TrackSpec, its URL encoding and its sidecar
  sections.ts       the arc: six to ten minute sections, tempo and mood per section
  phrases.ts        four to eight bar phrases: fills, drop-outs, filter movement
  feels.ts          six rhythm grammars, one function each
  kits.ts           drum kits as parameters
  voices.ts         wavetable, FM, pluck, modal, pad and formant voices
  voicings.ts       six chord layouts and three registers
  theory.ts         chords, keys and melodic choice
  samples.ts        drum and texture synthesis, seeded from the track seed
  graph.ts          the audio graph, shared by playback and rendering
src/render/       offline rendering and delivery
  offline.ts        chunked rendering with pre-roll
  loudness.ts       ITU-R BS.1770 metering and a true-peak limiter
  loop.ts           loop-safe renders: where the wrap goes and how long the crossfade is
  metadata.ts       description block and chapter markers
  video.ts          MP4 with a still image, via ffmpeg.wasm
  queue.ts          the batch runner
src/styles/packs/  the fourteen style packs
src/worlds/        the fourteen places: a palette for day and one for night
src/pixel/         the pixel art: every landscape, the record player and the
                   icons, painted by arithmetic onto small canvases
src/app/           pages: landing, studio, render, library, guide
src/components/    interface
tests/             unit suites, plus browser suites that build and drive a real page
scripts/           measurement and rendering tools
```

## Notes on the platform

**Chrome charges for source nodes after they finish.** In an `OfflineAudioContext`, a
source node keeps costing time per render quantum once it has stopped playing, so render
time grew with the square of the segment length. Synthesizing notes into a shared buffer
instead of giving each note a node makes the cost linear, and took the renderer from 3x
realtime to about 19x. That is also why the instrument voices are JavaScript rather than
Tone synths.

**The determinism guarantee is scoped to one browser.** The same spec rendered twice in
the same environment comes out bit-identical. Across engines it drifts:
`node-web-audio-api`, which the test suite uses, diverges from Chrome by about -49 dBFS on
a handful of samples that sit exactly on mixing-window boundaries. Checksums generated in
one engine will fail to verify in the other, so fixtures record which engine produced
them.

## Accessibility

Porchlight targets WCAG 2.2 AA in both themes, verified separately because the two put
different text on different grounds. What that means on the page:

- **Everything that is read is in a box.** The page is a field of pixel grass, and text
  never sits on it. Body and secondary text are set at 7:1 or better against a box.
- **Movement can be stopped from the page.** The picture moves for as long as the page
  is open, so there is a Pause movement button next to the day and night switch, and it
  is remembered. `prefers-reduced-motion` does the same without being asked.
- **The pixel typeface is optional.** Easy-read text swaps it for the system's ordinary
  face everywhere at once. The pictures stay pixel art; the words become plain words.
- **More contrast on request.** Under `prefers-contrast: more`, secondary text becomes
  full-strength, faint rules become solid, and the grass loses its pattern.
- **The picture has words.** The canvas carries a description of the place and whether
  the record is turning, for anybody who cannot see it.
- **Every control is a real control.** Faders are range inputs with labels and their
  level in figures, the station picker is a radio group, focus is always drawn, the
  radio's buttons and the menu are at least 44 pixels each way and nothing anywhere is
  under 24, and colour never carries meaning alone.

Two gates enforce it against a production build in a real browser. `npm run
test:browser` runs axe-core over every page in both themes plus the guarantees axe
cannot see: the skip link, target sizes, the pause button actually stopping the picture,
and the easy-read switch actually changing the typeface. `npm run contrast` photographs
each page with the glyphs made transparent and measures every run of text against the
pixels actually behind it, because a page can pass axe and still put 4.3:1 text over a
pattern.

Passing these is not a legal certification of ADA compliance; it is the automated and
scripted part of one. It has not been tested with screen reader users.

## Licence

Code is MIT. See [LICENSE](LICENSE).

Audio you generate is yours. The music is written from your seed and every recording
Porchlight plays is CC0 (public domain), so there is nothing to clear and nothing to credit. You can publish it, sell
it, or monetize it. This describes how the software works and is not legal advice.
