# Porchlight

Porchlight is a lofi music generator that runs entirely in the browser. It writes
hour-long WAV files from a seed, with no server, no samples, and no audio model.

![The Porchlight studio](.github/studio.png)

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
drum synthesis. Adding a pack means adding one data file; see
[CONTRIBUTING.md](CONTRIBUTING.md).

**Nothing is sampled or recorded.** Every sound is arithmetic: drum voices are synthesized
from parameters, instrument voices are wavetable, FM, Karplus-Strong or modal resonators,
and the vinyl hiss, crackle and reverb impulse are generated from the track seed. There is
no sampled material in the repository, so output carries no third-party rights.

## Quickstart

```bash
git clone https://github.com/tabishnavaid/porchlight.git
cd porchlight
npm install
npm run dev
```

Open http://localhost:3000. The landing page is a radio: one press and it starts writing
a track, fourteen styles to move between, and skip for a different one. The studio opens
every control on whatever it is playing, and the render page writes files to a folder you
choose.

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

## How the engine is structured

Generation is separated from audio. `src/engine/` contains no Web Audio calls at all: it
takes a `TrackSpec` and a bar number and returns data. `src/render/` and `src/studio/`
both schedule from that same function, which is why the live preview is an accurate
prediction of the file rather than an approximation of it.

Voices are synthesized sample by sample in JavaScript and mixed into one buffer per
window. Tone.js owns the buses and the effects chain, where native code helps.

```
src/engine/       generation. Pure functions of (spec, bar).
  compose.ts        every event in one bar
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

Porchlight targets WCAG 2.2 AA in both themes, verified separately because the
two put different text on different grounds. Every fader is a real range input,
focus is always drawn, no target is under 24 by 24 pixels outside WCAG's own
exception for links inside a sentence, colour never carries meaning alone, and
everything that moves holds still under `prefers-reduced-motion` — including the
landing page's cassette, which is an animation frame rather than a CSS
transition. Two gates enforce it against a production build in a real browser:
`npm run test:browser` runs axe-core over every page in both themes plus the
guarantees axe cannot see, and `npm run contrast` photographs each page with the
glyphs made transparent and measures every run of text against the pixels
actually behind it, because a page can pass axe and still put 4.3:1 text under
the bright corner of a gradient.

## Licence

Code is MIT. See [LICENSE](LICENSE).

Audio you generate is yours. There is no sampled or recorded material anywhere in
Porchlight, so there is nothing to clear and nothing to credit. You can publish it, sell
it, or monetize it. This describes how the software works and is not legal advice.
