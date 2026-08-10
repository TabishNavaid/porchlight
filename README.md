# Porchlight

Generates lofi study music from scratch in the browser and renders it to WAV files
faster than realtime. No samples, no loops, no AI audio model: every note is synthesized
from a seeded generative composer, so a track is a number and a handful of settings
rather than a file.

Two halves, both of which have to work:

- **The studio** (`/studio`) — a live instrument you play with while it plays.
- **The render queue** (`/render`) — batch production. Queue twenty hour-long tracks and
  it writes them to a folder while you do something else.

Plus a guide (`/guide`) written for someone who has never opened music software.

## Running it

```bash
npm install
npm run dev
```

Then open <http://localhost:3000>. There is no backend, no database and nothing to sign
in to; everything happens on the machine it is running on.

```bash
npm test                                  # everything: unit run, then the browser run
npm run test:unit                         # engine, render pipeline, loudness
npm run test:browser                      # accessibility and the batch path, in Chromium
npm run render:bars -- --bars 8           # render eight bars to out/eight-bars.wav
npm run render:track -- --minutes 20      # render a whole track, with a JSON sidecar
npx tsx scripts/analyse.ts out/x.wav      # level over time, and a seam scan
npx tsx scripts/memory-check.ts           # drive a real browser through a 60-minute render
```

Writing directly into a folder needs the File System Access API, which today means Chrome
or Edge. Firefox and Safari fall back to building each file in memory and downloading it;
the app says so rather than producing a broken file quietly.

## How the engine is structured

### Everything is a pure function of the seed

`engine/rng.ts` derives a fresh random stream for every `(bar, voice)` pair from
`mulberry32(seed ^ imul(bar + 1, 2654435761))`. No mutable state is carried between bars,
so bar 847 is identical whether you arrived by playing for forty-five minutes or by
rendering it cold. That single property is what makes the preview an honest prediction of
the file, makes renders resumable, and makes a URL like
`/studio?seed=3f2a91c&mood=overcast&key=A&bpm=68&swing=58` reproduce a track note for note
on someone else's machine.

`tests/determinism.test.ts` renders bar 500 twice from cold starts and compares the
buffers sample by sample.

### The modules

```
engine/
  rng.ts        mulberry32, per-bar seed derivation, seed <-> text
  theory.ts     chord qualities, drop-2 spread voicings, key maths, chord labels
  moods.ts      the eight chord banks, each with its harmonic idea in a comment
  sections.ts   the arc: sections, their tempos, and the bar-to-time map
  compose.ts    scheduleBar's data half — every event in a bar, as plain data
  voices.ts     the melodic voices, synthesized as wavetables
  samples.ts    drums, vinyl noise, rain, crackle and the reverb impulse
  graph.ts      buildGraph and scheduleBar — the contract both paths share
render/
  offline.ts    the segmented render loop, pre-roll, and the whole pipeline
  wav.ts        streaming WAV writer and the target interface
  fs-target.ts  writing into a folder the user picked
  loudness.ts   ITU-R BS.1770 metering, true peak, and the limiter
  processor.ts  the sample crunching, behind an interface
  queue.ts      the batch runner
content/
  glossary.ts   every word of explanatory copy, for tooltips and the guide
```

`buildGraph` and `scheduleBar` are the only way audio gets scheduled. The studio and the
renderer both go through them and neither is allowed to schedule anything itself; if the
two ever diverge the preview stops predicting the file, which would break the product's
main promise.

### Rendering

An hour of stereo float32 is about 1.3 GB, and an `OfflineAudioContext` hands back a
single `AudioBuffer`, so long renders are done in one-minute segments streamed to disk as
they finish. Each segment is rendered with several seconds of pre-roll that is then thrown
away, so the reverb and delay tails from before its first bar are already in the audio it
keeps. Musical state needs no handling at all, because of the seed property above.

Loudness cannot be applied during that pass — integrated loudness is not known until the
last block, and a gain that changed partway through would be compression. So the finished
file is read back once, trimmed by a single static gain, true-peak limited, and written in
place. That pass is disk-bound and costs a fraction of the synthesis.

## Things that were not obvious

Four findings shaped the design more than any decision did. All four are pinned by tests.

**`Tone.Offline` is realtime-dependent.** It drives its clock asynchronously, yielding via
`setTimeout(fn, 1)` once per second of rendered audio. Browsers clamp timers in a
background tab to one per second, so an hour-long render took an hour of wall clock —
exactly the dependency the offline path exists to remove. `renderOffline` runs the clock
synchronously instead; the audio still renders off-thread.

**Chrome charges for finished source nodes.** In an `OfflineAudioContext`, a source node
keeps costing per render quantum after it has stopped playing, so a segment with a
thousand of them takes four times as long as one with five hundred over half the duration
— render time grew with the square of segment length. Notes and drum hits are now
synthesized and mixed into one buffer per window rather than each getting a node, which
makes it linear again and took the renderer from 3× realtime to about 19×. That is also
why the keys are a JS wavetable (`engine/voices.ts`) rather than a Tone `PolySynth`: Tone
creates a fresh oscillator per note, and ten thousand of them is the same problem. Tone
still owns the whole effects chain, where native code genuinely helps.

**`Tone.LFO`'s phase is a delay, not an advance.** `phase: 90` on a sine reads -1 at time
zero, not +1. The tape-wow phase lock was therefore inverted, which is inaudible in any
single render and a click at every segment join in a chunked one, because the delay line
the whole melodic bus passes through was in a different place either side of the seam.

**Tone seeds its own randomness.** `Tone.Noise` and `Tone.Reverb` use `Math.random()`,
which would have made two sessions produce different files from the same seed. Every noise
source, drum voice and the reverb impulse is synthesized from the track seed instead
(`engine/samples.ts`).

## Where it stands against its targets

Measured on an M-series laptop, in Chrome, against a production build.

| | Target | Measured |
| --- | --- | --- |
| 60-minute render | under 6 minutes | about 3.1 minutes of synthesis (19.6× realtime) |
| Integrated loudness | -14 LUFS ±0.5 | -14.15 to -14.18 LUFS across test renders |
| True peak | at or below -1.0 dBTP | -1.15 to -1.27 dBTP |
| Segment seams | inaudible | worst join is 4% of the largest neighbouring sample jump |
| Determinism | bit-identical across sessions | verified sample by sample in the test suite |
| axe-core | zero violations | zero on landing, studio, render, library and guide |
| Lighthouse | above 95 | 97-98 performance, 100 accessibility, best practices and SEO |
| Peak memory | under 100 MB | **not met — see below** |

`scripts/memory-check.ts` drives a real browser through a real render into a real file —
using the origin private file system, so there is no folder dialog to click — and samples
the renderer process's resident memory, which is the number Chrome's own task manager
would show. A 20-minute render peaks about 260 MB above an idle tab; a 40-minute render,
about 310 MB.

What the segmenting does deliver is the property that matters more, and the measurements
show it clearly: the peak arrives in the first fifth of a render and then stays flat for
the rest of it, however long that is. Memory is bounded rather than proportional to track
length, which is why a 90-minute track is no heavier than a 20-minute one.

The floor is higher than the 100 MB the spec asked for. A finished `OfflineAudioContext`
still owns every node created in it, and that memory is external to the JavaScript heap,
so it creates no collection pressure and several segments' worth can sit around waiting
for a collector that has no reason to run. Closing each context explicitly helped by about
5%. Shortening the segments did not help and measurably hurt — twenty-second segments
peaked *higher* than sixty-second ones, because there are three times as many contexts.
Getting under 100 MB looks like it needs the per-segment float buffers gone altogether,
which means moving synthesis into an `AudioWorklet` so nothing is pre-mixed at all. That
is a real change rather than a tuning exercise, and it is the next thing I would do.

## Not built, deliberately

No accounts, no backend, no database, no payments, no mobile app, no MIDI export, no
sample loading, no AI model, no social features. The output is a file; what happens to it
afterwards is not this program's business.
