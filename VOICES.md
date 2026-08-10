# Porchlight — voice architecture (self-contained handoff)
Save as `VOICES.md` in the repo root. Start a fresh session with `claude --model opus`, effort `xhigh`, and send:
> Read VOICES.md and build it. Work through the milestones in order and stop at each checkpoint.
This document assumes no prior conversation. Everything needed is here.
---
## 0. What Porchlight is
A website that generates lofi study music from scratch and renders it to audio files faster than realtime. Everything is synthesized in the browser from a seeded generative composer — no samples, no loops, no AI audio models. Users pick a vibe, press one button, and get a WAV they own outright with no attribution required. The licence position (nothing sampled, nothing Content ID can match) is the product's main advantage and must stay intact.
It ships as a static client-side Next.js app. No backend, no database, no accounts.
---
## 1. Current state of the repo
Built and passing. Read the code to confirm details — the summary below is from build reports and may drift from what's on disk.
**Stack.** Next.js App Router, TypeScript strict, Tailwind, Zustand, `idb`, Tone.js, Vitest, Playwright + axe-core.
**Layout.**
```
src/engine/     rng, theory, moods, sections, phrases, compose, graph, voices, spec
src/render/     offline (chunked), wav (streaming writer), loudness (LUFS), queue
src/content/    glossary.ts — 41 entries, single source of truth for all plain-language copy
src/app/        landing, studio, render, library, guide
scripts/        render-bars, analyse, lighthouse-check, memory checks
```
**Measured, and holding.**
| | |
|---|---|
| Render speed | 19.6× realtime in Chrome; a 60-min track in ~3.1 min |
| Loudness | -14.15 to -14.21 LUFS, true peak ≤ -1.21 dBTP |
| Seams | Chunked and continuous renders agree; worst join 4% of local max sample jump |
| Determinism | Bit-identical across cold starts, verified sample-by-sample |
| Memory | ~260–310 MB peak, bounded — arrives in the first fifth of a render, then flat |
| Accessibility | axe-core clean on all five pages |
| Lighthouse | 97–98 performance, 100 elsewhere |
| Tests | 79 passing |
**Architectural facts that constrain everything below.**
- Rendering is chunked: ~2-minute segments with ~9 seconds of pre-roll that is rendered then discarded, so reverb and delay tails exist at every seam.
- Notes and drum hits are synthesized in JS and mixed into one buffer per window. Tone.js owns the FX chain and buses only. This exists because Chrome keeps charging for source nodes after they finish, which made per-note nodes cost quadratically in segment length.
- All noise sources, drum voices and the reverb impulse are generated from the track seed, because Tone seeds its own with `Math.random()` and cross-session determinism would fail otherwise.
- Everything is a pure function of `(seed, bar)`. Bar N is identical whether reached by playing for 45 minutes or rendering cold. Never carry mutable RNG state between bars.
- `graph.ts` and `compose.ts` are shared verbatim between the live studio and the offline renderer. If those paths diverge the preview stops predicting the file. Do not add a code path that bypasses them.
**Two keys voices exist.** A JS wavetable and an FM voice. Both cost the same (26× realtime either way). FM carries 14 dB more at 1.7 kHz and 13 dB more at 3.5 kHz — the presence band where an electric piano's tine bark lives.
**A phrase layer exists** in `src/engine/phrases.ts`, sitting between bar and section: 4–8 bar phrases, each with a fill on its last bar, a possible whole-phrase drum dropout, and a filter brightness that walks. Melody density drifts across two slow seed-derived waves of period 32–64 bars.
**Known deviations from earlier specs, all accepted.** The memory target of 100 MB was withdrawn — bounded is the requirement, not a specific number, and an AudioWorklet rewrite is explicitly out of scope. No `prototype/porchlight.jsx` was ever added; the engine was written to spec rather than ported.
---
## 2. Open items — fix these first
These came out of spectral analysis of a 46-bar reference render at 67.01 bpm (bar = 3.5817 s). Bar numbers are zero-indexed.
### 2.1 Big fills are holes, not fills
Per-beat low-band energy (30–120 Hz, the kick) across small and large fill bars:
```
bar  3 (small)   -29.0  -30.3  -41.1  -66.4    high band rises to -47.6 on beat 4   correct
bar  7 (small)   -30.3  -31.8  -38.9  -65.3    high band rises to -46.1 on beat 4   correct
bar 13 (big)     -40.6  -46.8  -49.0  -66.0    high band flat at -60 throughout     wrong
bar 25 (big)     -40.6  -51.8  -32.4  -52.5                                          wrong
bar 37 (big)     -40.8  -52.9  -59.6  -68.5    nothing after beat 1                  wrong
```
Small fills behave correctly — added high-frequency content at the end of the bar. Large fills lose the kick on beat *one*, 10 dB below the -30 dB every other downbeat hits, then decay to nothing. Combined with the rule that suppresses melody on large-fill bars, those bars have no kick, no hats and no melody. Three empty bars, evenly spaced every twelve.
The clear window is wrong: it clears the whole bar rather than the last beat, on the large-fill branch only.
The existing test enforces the bug. "No kicks or hats survive in a big fill's window" passes identically whether the window is one beat or sixteen. Rewrite it to assert that hits survive *before* the fill window and that the window itself is one beat long.
### 2.2 Dropout re-entry has no preparation
High-band energy per beat across the return from a drum dropout:
```
bar 29   -76.1  -75.5  -75.9  -76.5
bar 30   -60.0  -56.9  -56.5  -54.2
```
Twenty-two decibels with nothing announcing it. Put a fill in the last bar of every dropout. Entry into a dropout is the same size step in reverse and needs no treatment — drops are far more forgiving than entries.
### 2.3 Bar 28 anomaly
Mid-band energy -33.1 dB against -42 to -44 for its neighbours, and spectral centroid 1187 Hz, the lowest in the file. Something sits loud and dark there for one bar. Not the kick-triggered ducking, since that would affect all four dropout bars equally. Find it.
### 2.4 Three smaller corrections
- **Melody on large-fill bars** is currently zeroed. Reduce density instead. A drummer doing a fill doesn't stop the pianist, and zeroing reads as the arrangement obeying a rule.
- **Fill magnitude distribution** should weight hard toward small. Five fills in 44 bars is busy for this genre, and a lofi fill is usually a hat opening or one extra kick, not a rebuild. Large fills should land every 16–32 bars.
- **Brightness and density** are drawn from independent seeds and can contradict each other — the filter opening while the melody thins reads as the arrangement pulling two ways. Derive brightness partly from the density wave.
### 2.5 Pin the bar indexing convention
Build reports have used zero-indexed internally and one-indexed in the UI, inconsistently, in the same report. Pick one for each surface, state it in `glossary.ts`, and make the studio readout and all docs agree. Fourteen style packs and a guide are about to be written against whichever convention wins.
---
## 3. The actual task: voice architecture
### 3.1 Why
The engine has three melodic voices (keys, bass, lead) and three drum voices (membrane kick, noise snare, noise hat). Every mood routes through all six. Chord banks change which notes play; they cannot change what those notes sound like. Switching modes currently changes the frequency of the same pattern, which is exactly what users report hearing.
Style packs need voices, not just harmony. Build this before the packs — packs built on the current voice set would all need rewriting.
### 3.2 Constraint
Every new voice is a DSP function writing into the shared mix buffer, not a Tone node. Tone keeps the FX chain. This is why the node-churn quadratic doesn't return, and it means twenty voices cost almost nothing at render time — per-sample arithmetic is linear and cheap.
```ts
interface Voice {
  id: string;
  render(buf: Float32Array, offset: number, note: NoteEvent, params: VoiceParams, rng: Rng): void;
  tail: number;   // ring-out seconds past noteOff, so the mixer sizes windows correctly
}
```
`tail` matters: the mixer already has a lead-in region for notes that anticipate their bar, and voices with long ring-out need windows sized accordingly or they will be truncated differently either side of a seam.
---
## 4. Melodic voices — build these five
Ordered by timbral return per line of code.
### 4.1 FM — exists, needs its ratio exposed
`harmonicity` is pinned near 3.01. Exposing it per pack is a one-line change yielding radically different instruments:
| harmonicity | modIndex | Character |
|---|---|---|
| 1.0 | 2–4 | Hollow, organ-like |
| 2.0 | 3–6 | Woody, clarinet |
| 3.01 | 5–7 | Rhodes tine — the current sound |
| 7.0 | 4–8 | Bell, metallic |
| 1.41 (√2) | 6–10 | Inharmonic, glassy |
Add a per-pack modulation-index decay envelope: fast decay gives a percussive attack settling to a sine, slow decay keeps the bite.
### 4.2 Karplus-Strong pluck — the biggest single jump
About forty lines, and it sounds like a physical string because it approximately is one. Unlocks nylon guitar, harp, kalimba, koto, muted electric.
```
N = round(sr / freq)
buf[0..N) = seeded noise burst, lowpassed by (1 - brightness)
loop:
  out = buf[i]
  buf[i] = damping * 0.5 * (buf[i] + buf[(i-1+N) % N])
  i = (i+1) % N
```
Three parameters carry the instrument: `brightness` (high content in the initial burst), `damping` (0.99 sustaining harp, 0.90 muted thumb pluck), `pickPosition` (comb-filter the burst at `N * position` — 0.5 hollow, 0.1 nasal and bright).
Use a fractional-delay allpass for tuning, or low notes will be measurably sharp.
### 4.3 Modal resonator — struck bars and bells
A bank of resonant bandpass filters excited by a short impulse. The frequency ratios are the material:
| Instrument | Partial ratios |
|---|---|
| Marimba | 1 : 3.9 : 9.2 |
| Vibraphone | 1 : 4 : 10, slow tremolo on output |
| Kalimba | 1 : 5.4 : 13 |
| Bell / glockenspiel | 1 : 2.76 : 5.40 : 8.93 |
| Tubular / gamelan | 1 : 2.0 : 3.01 : 4.15, detuned a few cents |
Per-partial decay times matter as much as ratios — higher partials must die faster or it sounds synthetic. Three to five partials is enough.
### 4.4 Subtractive pad with real filter motion
1–3 second attack, filter cutoff and resonance moving slowly and independently of amplitude, three to seven detuned saw or triangle oscillators spread across the stereo field. This is Drift, Drone and Haze.
### 4.5 Formant / vox pad
A saw or pulse through three fixed resonant peaks. First three formant centres in Hz:
- "ah" 730 / 1090 / 2440
- "oo" 300 / 870 / 2240
- "ee" 270 / 2290 / 3010
Drifting between two vowels over 8–16 bars gives a choir-ish texture with no samples. Immediately reads as not-a-synth-pad.
---
## 5. Drums — where most of the sameness lives
Rhythm identity is what people hear first. Replace the three fixed drum voices with parameterised synthesis.
### Kick
Parameters: `baseFreq`, `pitchDropOctaves`, `pitchDropTime`, `bodyDecay`, `clickAmount`, `saturation`.
| Kit | base | drop | dropTime | decay | Notes |
|---|---|---|---|---|---|
| Boom bap | 60 Hz | 3 oct | 25 ms | 0.35 s | High click, hard saturation |
| 808 sub | 45 Hz | 2 oct | 60 ms | 1.2 s | Almost no click, long sine tail |
| House | 55 Hz | 4 oct | 15 ms | 0.28 s | Tight, minimal tail |
| Brushed | 70 Hz | 2 oct | 40 ms | 0.20 s | Very soft, nearly absent |
### Snare
Parameters: `noiseBand` (centre + Q), `bodyFreqs` (two detuned sines, typically ~180 and ~330 Hz), `noiseBodyMix`, `decay`, `brush`.
The brush flag is not a filter setting. A brush is amplitude-modulated noise with a slow attack (30–80 ms) and no transient — the swirl of wire on a head. Implement as noise multiplied by a low-frequency shaped envelope, not as a quieter snare. Café Jazz depends on this entirely.
### Hats and percussion
Two synthesis paths:
- **Noise** — bandpassed white noise, short decay. What exists now.
- **Metallic** — six square oscillators at inharmonic ratios (roughly 1 : 1.34 : 1.61 : 1.92 : 2.28 : 2.66), summed and highpassed. This is how the 808 hat works and sounds nothing like filtered noise. About ten lines.
Also needed as distinct voices: rim click (very short bandpassed noise plus a pitched tick near 800 Hz), shaker (noise, fast attack-decay, emphasis 6–8 kHz, subtle double-hit), log drum (pitched sine with a fast downward pitch envelope, tuned to scale degrees — this is what makes Afro-lofi recognisable).
---
## 6. Voicing strategy
There is one voicing algorithm: ascending spread with the root omitted. Even with fourteen new synth voices, one algorithm gives every pack the same harmonic fingerprint. Make it a per-pack property:
- **Close** — within an octave, mid register. City Pop, Soul.
- **Spread** — the current algorithm. Chillhop.
- **Open** — root and fifth low, extensions two octaves up. Felt Piano, Drift.
- **Arpeggiated** — sequential across the bar rather than struck together. Bossa, Haze.
- **Quartal** — stacked fourths. Modal and ambiguous. Afro-lofi, Drone.
- **Cluster** — adjacent tones, deliberately dense. Haze, Drone.
Register range is part of this. Chords between MIDI 55–79 and chords between 36–60 sound like different music before timbre enters.
---
## 7. Space per pack
Reverb size and pre-delay, saturation, stereo width, wow/flutter depth, filter cutoff and slope. Every pack currently shares one FX profile. A felt piano in a large room and a Rhodes in a small dead room are different worlds playing the same notes.
---
## 8. Recorded decisions
- Both keys voices stay. Timbre becomes a per-pack property in `InstrumentSpec`.
- FM defaults for Chillhop, City Pop, Soul, Café Jazz. Wavetable for Drift, Felt Piano, Haze, Drone. The rest chosen per pack as they're built.
- Section length becomes a per-pack `ArcSpec` value when style packs land.
- Determinism fixture checksums are set only after the arc and phrase layers are final. Setting them earlier means fighting your own CI.
---
## 9. Honest ceiling
None of this will sound like a recording of an upright bass or a real brushed kit. It will sound like a set of distinct *synthesized* instruments, which is the achievable goal and what keeps the licence position intact.
If real instrument recordings are wanted later, the clean route is optional CC0 sample packs loaded at runtime, kept separate from the synthesis path. Do not build that now.
---
## 10. How to judge the result
Build `scripts/timbre-sheet.ts`: the same eight bars, same seed, same chord progression, rendered through every voice configuration and concatenated into one WAV with two seconds of silence between each.
That file is the evaluation instrument. Two configurations that are indistinguishable back to back need a different voice or a different voicing strategy, not a different chord bank.
Regenerate it after each milestone. It cannot be judged programmatically — attach it and hand it over for listening.
---
## 11. Milestones
Stop after each and report in two or three sentences.
1. The five open items in §2.
2. `Voice` interface and the mixer contract. FM harmonicity exposed per pack.
3. Karplus-Strong pluck.
4. Parameterised drum kits, brush flag included.
5. Modal resonator.
6. Voicing strategies.
7. Pad and formant voices.
8. Per-pack FX profiles.
9. `timbre-sheet.ts`.
---
## 12. How to work
Deliver what this document asks, at the scope it intends. Make routine judgment calls yourself and check in only where different readings would produce materially different work. If something here is wrong or a better approach exists, say so in a sentence and continue rather than quietly substituting your own plan.
Do not add verification passes, re-checks, or separate review steps beyond the tests each milestone calls for.
Delegate to a subagent only for large, genuinely independent tracks of work. The melodic voices and the drum kits could reasonably run in parallel. Do not delegate anything finishable in a handful of tool calls, and do not spawn subagents to check your own work. Keep counts low.
Before the first tool call, say in one sentence what you're about to do. Give brief updates only on important findings or changes of direction. Lead each milestone report with the outcome.
Match document length to what the task needs. No filler sections, no redundant summaries, no boilerplate.
Commit per milestone with short conventional-commit messages.
---
## 13. Scope
**In scope:** everything in §2 through §10.
**Out of scope for this document, coming in a later one:** the fourteen style packs, the vibes layer, the frontend rebuild, stems and loop-safe export, GitHub release polish. Do not start them.
**Permanently out of scope:** accounts, backend, database, payments, mobile app, AI music model, social features, AudioWorklet rewrite. If one seems necessary, say why in a sentence and leave it out.