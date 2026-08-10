Porchlight — build spec
Save this as `SPEC.md` at the root of a new repo. Start Claude Code with `claude --model opus`, set effort to `xhigh`, and send:
Read SPEC.md and build it. Work through the milestones in order and stop at each checkpoint.
1. What this is
Porchlight is a website that generates lofi study music from scratch and renders it to audio files faster than realtime. No samples, no loops, no AI audio models — every note is synthesized in the browser from a seeded generative composer. Anyone can open it, pick a mood, and walk away with a 60-minute track they own outright.
The product has two halves that must both work well:

1. The studio — a live, playable instrument you tweak in realtime.
2. The render queue — batch production. Set it to make 20 hour-long tracks and it grinds through them in the background, writing files to disk.

There is also a guide written for someone who has never touched a DAW, explaining what every single control does in plain language.
A working prototype of the audio engine exists at `prototype/porchlight.jsx`. Port its musical logic; replace everything about how it produces files.
2. The hard parts (read this before designing anything)
These four constraints drive the whole architecture. Get them right and the rest is ordinary web development.
2.1 Rendering must be offline, not realtime
The prototype records the live output with `MediaRecorder`, so a 60-minute track takes 60 minutes and the tab must stay focused. That is the thing we are replacing.
Use `OfflineAudioContext` (via `Tone.Offline()`). The same synthesis graph runs as fast as the CPU allows — expect somewhere between 10x and 40x realtime. A 60-minute track should finish in two to six minutes.
2.2 Long renders must be chunked, or they will run out of memory
Sixty minutes of stereo float32 at 44.1kHz is roughly 635 MB held in RAM. `OfflineAudioContext` returns one `AudioBuffer`, so a naive long render will crash the tab.
Render in segments of about 2 minutes and stream each segment to disk as it completes. Peak memory then stays under ~25 MB regardless of track length.
2.3 Chunk boundaries must not be audible
Two problems at a seam: reverb and delay tails from the previous chunk don't exist yet, and the musical state (bar index, chord position, RNG stream) must continue exactly.
Solve both with pre-roll. To render the chunk covering bars 60–100, actually render bars 52–100 and discard the first 8 bars of samples. The reverb and delay tails from bars 52–59 are baked into the retained audio, so the seam is inaudible. Musical state is not a problem at all if §2.4 holds.

```ts
async function renderChunk(spec: TrackSpec, startBar: number, endBar: number) {
  const PRE_ROLL_BARS = 8;
  const from = Math.max(0, startBar - PRE_ROLL_BARS);
  const barSeconds = (60 / spec.bpm) * 4;
  const totalSeconds = (endBar - from) * barSeconds + TAIL_SECONDS;

  const buffer = await Tone.Offline(({ transport }) => {
    const graph = buildGraph(spec);              // identical to the live graph
    for (let bar = from; bar < endBar; bar++) {
      scheduleBar(graph, spec, bar, (bar - from) * barSeconds);
    }
    transport.start();
  }, totalSeconds, 2, 44100);

  const discard = Math.floor((startBar - from) * barSeconds * 44100);
  return sliceFrom(buffer, discard);
}

```

`buildGraph` and `scheduleBar` must be pure functions of `(spec, bar)` shared verbatim between the live studio and the offline renderer. If those two paths ever diverge, the preview stops predicting the file and the product is broken. Enforce this with a single module that neither path is allowed to bypass.
2.4 Everything is a pure function of the seed
Bar N's drum pattern, ghost snares, melody, and voicing derive from `mulberry32(seed ^ imul(bar + 1, 2654435761))`. Bar 847 is identical whether you arrive there by playing for 45 minutes or by rendering it cold. Never carry mutable RNG state between bars.
This gives you three things for free: exact preview, resumable renders, and shareable tracks — a URL like `/studio?seed=3f2a91c&mood=overcast&key=A&bpm=68&swing=58` reproduces a track note for note on anyone's machine. Ship that.
Write a test that renders bar 500 twice from cold starts and asserts the sample buffers are bit-identical.
3. Writing files
Use the File System Access API. The user picks an output folder once, then renders write directly into it with no download prompts — essential when producing 20 files.
WAV is the primary format: 16-bit PCM, 44.1kHz, stereo. Write the 44-byte header with placeholder sizes, append each converted chunk, then seek back to patch the two size fields at the end.

```ts
const handle = await dirHandle.getFileHandle(`${name}.wav`, { create: true });
const stream = await handle.createWritable();
await stream.write(wavHeader({ channels: 2, sampleRate: 44100, dataBytes: 0 }));
let written = 0;
for await (const chunk of chunks) {
  const pcm = floatToInt16Interleaved(chunk);   // do this in a Worker
  await stream.write(pcm);
  written += pcm.byteLength;
}
await stream.write({ type: "write", position: 4,  data: u32(36 + written) });
await stream.write({ type: "write", position: 40, data: u32(written) });
await stream.close();

```

Firefox and Safari don't support this API. Detect it and fall back to accumulating Blob parts in memory with a warning that long renders may fail — do not silently produce a broken file.
Alongside each `.wav`, write a `.json` sidecar with the full `TrackSpec`: seed, mood id, key, bpm, swing, all fader values, engine version, and the render timestamp. Any track can be reproduced or re-rendered at a different length from its sidecar.
Loudness
YouTube normalizes to about -14 LUFS. Rendering hot and letting YouTube turn it down wastes headroom and sounds worse than delivering close to target.
Measure integrated loudness across the finished render with a K-weighting filter (ITU-R BS.1770: a high-shelf around 1681 Hz plus a high-pass around 38 Hz, then mean square over 400ms gated blocks). Apply a single static gain trim to land within ±0.5 LU of -14 LUFS, and hard-limit true peak to -1.0 dBTP. Show the measured value in the library so it's verifiable, not a claim.
4. Stack

* Next.js (App Router) + TypeScript, strict mode
* Tailwind
* Tone.js for synthesis
* Zustand for studio state
* `idb` for the track library (metadata and small previews only — never store full renders in IndexedDB)
* Web Workers for PCM conversion and loudness measurement
* Vitest for the determinism and music-theory tests
* Deploys to Vercel as a static-ish client app. No backend, no database, no auth, no accounts.

5. Repo layout

```
src/
  engine/
    theory.ts        chord qualities, voicing, key math, chord labels
    moods.ts         the chord banks
    rng.ts           mulberry32 + bar-seed derivation
    graph.ts         buildGraph — the synth + FX chain
    compose.ts       scheduleBar — the generator
    spec.ts          TrackSpec type, URL encode/decode, sidecar schema
  render/
    offline.ts       chunked render loop with pre-roll
    wav.ts           streaming WAV writer
    loudness.ts      K-weighted LUFS measurement
    queue.ts         batch job runner, progress events, cancel, resume
  content/
    glossary.ts      SINGLE SOURCE OF TRUTH for plain-language copy
  app/
    page.tsx         landing
    studio/          the live instrument
    render/          the batch queue
    library/         finished tracks
    guide/           the plain-language guide
prototype/
  porchlight.jsx     reference implementation — read it, don't ship it

```

6. The engine
Port from the prototype and extend:

* Six chord banks (`moods.ts`) — Late Library, Overcast, Two Sugars, Night Bus, Paper Cranes, Slow Elevator. Add two more of your own with the same design principle: progressions that avoid the four chords every lofi generator uses. Document each one's harmonic idea in a comment.
* Spread voicings with the root omitted; bass covers it.
* Manual swing applied only to odd 16ths.
* Kick-triggered ducking on the melodic bus (down 30%, released over 300ms).
* Per-bar regenerated drums with probabilistic ghost snares.
* Vinyl surface noise, crackle, optional rain — all outside the ducking path.

New for the platform:
Sections. A 60-minute track that never changes gets boring. Add an arc: a track is divided into sections of 6–10 minutes, each of which may shift the mood bank, nudge tempo by ±3 bpm, open or close the filter, or drop the drums entirely for a "rest" section. Section boundaries are also derived from the seed, so they stay deterministic. Expose an "arc intensity" control from `flat` (one mood the whole way) to `restless`.
Track length presets — 20, 30, 45, 60, 90 minutes, plus custom.
Fade in/out — 4 seconds at each end, applied at render time only, never in the live preview.
7. The plain-language guide
This is a first-class deliverable, not documentation appended at the end. The target reader has never used music software and does not know what a filter is.
`content/glossary.ts` is the single source of truth. Every entry has:

```ts
{
  id: "swing",
  label: "Swing",
  short: "How laid-back the drums feel.",
  plain: "On a strict grid, every drum hit lands exactly on time and it sounds like a machine. Swing delays every other hit slightly, so the rhythm limps in a pleasant way. Almost all lofi uses some. Too much and it starts to sound drunk.",
  hear: "Set it to 0, then to 80, and listen to the hi-hats.",
  range: "0 means a rigid grid. 100 delays the off-beats by half a step.",
}

```

Tooltips in the studio and the `/guide` page both read from this file, so the two can never disagree.
Cover, at minimum: every fader, every mood, seed, key, tempo, swing, tape dust, rain, warmth, arc intensity, LUFS, WAV vs MP3, sample rate, what "offline render" means, why the same seed always gives the same track, and what you're allowed to do with the output.
Rules for the writing:

* No music-production jargon without immediately defining it in the same sentence.
* Every entry answers "what will I hear if I change this," not "what does this do technically."
* Second person, present tense, short sentences.
* No marketing voice. No exclamation marks. If a control is subtle, say it's subtle.

The `/guide` page also needs a "How this works" section covering the pipeline end to end in plain language: seed → chord progression → notes → synthesis → effects → chunked render → file. A diagram is welcome. Someone should be able to read it in five minutes and correctly explain to a friend why two people with the same seed get the same song.
And a "Can I put this on YouTube?" section that says plainly: yes, everything is synthesized from scratch, no samples are used, nothing can be Content ID matched, you own the output, no attribution required. Include the ffmpeg commands for converting the WAV to an uploadable MP4 with a still image.
8. Accessibility bar
WCAG 2.2 AA, and treat it as a hard gate rather than a nice-to-have.

* Every control reachable and operable by keyboard, with a visible focus indicator that meets contrast requirements.
* All sliders are real `<input type="range">` with associated `<label>`. No div-based fake sliders.
* Current chord and section changes announced through a polite live region, throttled so it doesn't flood a screen reader during playback.
* The animated playhead and any decorative motion respect `prefers-reduced-motion`.
* Render progress exposed as text, not only as a progress bar fill.
* Colour is never the only carrier of meaning in the step grid — kick, snare, and hat need distinct shapes or positions as well as distinct colours.
* Target sizes of at least 24×24 CSS pixels.

Add an axe-core check to the test suite covering the studio, guide, and render pages.
9. Visual direction
Dusk-toned, not the default dark-mode-with-one-neon-accent look. The prototype's palette is a reasonable starting point: deep plum-indigo chassis, sage green for running state, lamp yellow for the playhead, bone for text. Fraunces for display, Space Mono for numeric readouts and timecode, Karla for body.
The memorable element is the loop strip: the chord progression laid out flat with a playhead sliding across it, and the actual generated drum pattern for the current bar shown underneath. Keep that. Drive the playhead with `requestAnimationFrame` writing directly to a ref's style, not through React state — 60fps re-renders will fight the audio thread.
Keep the render queue and library visually quiet. One place for boldness, and it's the strip.
10. Milestones
Stop after each and report status in two or three sentences before continuing.

1. Engine extraction. `engine/` ported from the prototype, fully typed, with unit tests for voicing, chord labelling, and RNG determinism. No UI yet. Prove it by rendering 8 bars offline to a WAV via a Node script.
2. Offline render. Chunked rendering with pre-roll, streaming WAV writer, loudness measurement. Prove it by producing a clean 20-minute file and confirming the chunk seams are inaudible.
3. Studio. The live UI, feature-matched to the prototype, plus sections and shareable seed URLs.
4. Render queue. Batch jobs, per-job progress, cancel, resume after a crash, folder picker, sidecar JSON.
5. Library. Finished tracks with metadata, replay, re-render at a different length from the sidecar.
6. Guide and landing page. Glossary wired into both tooltips and `/guide`.
7. Accessibility and performance pass. axe-core clean, Lighthouse above 95, and a check that a 60-minute render holds peak memory under 100 MB.

11. Definition of done

* Rendering a 60-minute track takes under 6 minutes on a mid-range laptop and produces a file within ±0.5 LU of -14 LUFS with true peak at or below -1.0 dBTP.
* Queueing 10 tracks writes 10 WAVs and 10 sidecars into the chosen folder with no interaction after the first click.
* The same seed produces bit-identical audio across separate sessions, verified by test.
* A shared seed URL reproduces a track exactly on a different machine.
* Every control in the studio has a glossary entry and a working tooltip.
* axe-core reports zero violations on studio, render, library, and guide.
* `README.md` explains how to run it locally and how the engine is structured, in about a page.

12. How to work
Deliver what this spec asks for, at the scope it intends. Make routine judgment calls yourself and check in only where different readings would lead to materially different work. If something here is mistaken or a better approach exists, say so in a sentence and continue rather than quietly substituting your own plan.
Delegate to a subagent only for large, genuinely independent tracks of work — the guide content and the engine port could reasonably run in parallel. Do not delegate anything you can finish in a handful of tool calls, and do not spawn subagents to check your own work. Keep the count low.
Before your first tool call, say in one sentence what you're about to do. While working, give a brief update only when you find something important or change direction. At each milestone checkpoint, lead with the outcome.
Match the length of any documents you write to what the task needs. No filler sections, no redundant summaries, no boilerplate.
Commit at each milestone with a short conventional-commit message.
13. Out of scope
Do not build: user accounts, a backend, a database, payments, a mobile app, MIDI export, sample loading, an AI music model integration, or social features. If one of these seems necessary, say why in one sentence and leave it out.