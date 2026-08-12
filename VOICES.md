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
### 4.3 Modal resonator — struck bars and bells — BUILT
`ModalVoice` in `voices.ts`. A bank of two-pole resonators, all struck by one exciter, plus a separate mallet transient. Built with the ratios below; the per-partial decays are not in this table and were chosen against measurement.
| Instrument | Partial ratios | Per-partial decay to −60 dB | Mallet |
|---|---|---|---|
| Marimba | 1 : 3.9 : 9.2 | 0.62 / 0.16 / 0.06 s | 4.8 kHz, Q 2.0, 2.5 ms, level 0.14 |
| Vibraphone | 1 : 4 : 10, tremolo 4.5 Hz depth 0.3 | 2.6 / 0.9 / 0.3 s | 2.1 kHz, Q 1.8, 5.5 ms, level 0.06 |
| Kalimba | 1 : 5.4 : 13 | 0.85 / 0.2 / 0.07 s | 3.4 kHz, Q 2.2, 3.5 ms, level 0.11 |
| Bell | 1 : 2.76 : 5.40 : 8.93 | 3.4 / 1.7 / 0.7 / 0.28 s | 2.6 kHz, Q 1.8, 6.5 ms, level 0.07 |
| Tubular / gamelan | 1 : 2.0 : 3.01 : 4.15, detuned a few cents | not built | — |
**The mallet is not optional and it is not the modes.** Built with the resonator bank alone, marimba and bell separated from each other correctly — 946 vs 2123 ms T40, 38.8% vs 13.2% silence, 11 dB of mid — and had no attack at all. A struck bar has two sources and the bank is only one of them. The upper modes are deliberately steep, so they are gone before they can supply any top, and slowing them to recover the attack would make the bar wrong to fix the mallet. So the strike is its own short filtered noise burst, banded and levelled per instrument.

Evidence, on the rendered segment through the full graph:

| | before the mallet | after |
|---|---|---|
| marimba centroid | 511 Hz | **878 Hz** |
| marimba top band | −25.5 dB | **−5.4 dB** |
| attack time, marimba / bell / tine | — | **16.6 / 34.6 / 158.3 ms** |

Attack time is the number to trust here. It orders the three instruments correctly and needs no reference level, whereas a presence figure depends entirely on how it is taken: measured as mean power over the rendered segment the marimba sits about 15 dB below the FM tine through 3–8 kHz, and that is *correct* — a marimba is darker than a Rhodes in sustain, because its energy is in the attack and its modes die fast. Measured as total energy inside a single window at the onset it comes out near 0 dB, which is an artifact of the voice level trim equalising total energy and the window containing all of one voice and part of the other. State the basis or do not quote the number.
Modes above Nyquist are skipped rather than folded back — a bell's 8.93 ratio on a high note is past 20 kHz, and aliasing it puts a whistle exactly where the instrument should be silent.
### 4.4 Subtractive pad with real filter motion — BUILT
`PadVoice`. Three to seven detuned saws or triangles through a topology-preserving state-variable lowpass, cutoff and resonance each on their own slow cycle.
| Preset | Oscillators | Detune | Wave | Swell | Filter cycle | Resonance cycle |
|---|---|---|---|---|---|---|
| `pad-warm` | 5 | 20 ¢ | saw | 2 s | 19 s, 900 ± 550 Hz | 29 s, 2.2 ± 1.4 |
| `pad-glass` | 7 | 34 ¢ | triangle | 3 s | 23 s, 1800 ± 900 Hz | 37 s, 1.6 ± 0.9 |
**The envelopes must not agree, and that required a clock.** A cutoff that opens as the amplitude opens is heard as part of the note — one gesture per chord, a synth preset. The filter has to already be somewhere else in its own cycle when a chord arrives. That is impossible from inside a note, so `NoteRequest` gained `time`: absolute seconds from the start of the track, passed by the graph. The filter is a function of track time and knows nothing about note onsets. It also keeps a chunked render identical to a continuous one, for the same reason the graph's own LFOs take a phase rather than a start.
The two cycle lengths are deliberately unrelated to each other and to any bar length the engine can produce, so the pair never resolves into one repeating gesture.
#### Stereo width — named future work, not built
Measured stereo correlation across the sustain sheet is **0.956**: effectively mono. Pads are the one voice where width does half the work, so this is a real gap rather than a footnote.
**What it would take.** Three things widen together, and none of them is useful alone:
- **The `Voice` contract.** `render(out, offset, note, rng)` writes one mono buffer. It becomes a pair, or takes a channel index, or returns a position — and every existing voice has to answer for what it does with it.
- **The mixer.** `OneShotMixer` allocates one working buffer per bus and carries one overhang region. Stereo doubles both, and the carry logic has to keep the channels in step across window joins — the place seam bugs come from.
- **The bus layout.** `CH_MELODIC`, `CH_DRUMS` and `CH_TEXTURE` are mono channels into Tone nodes. The melodic bus at least becomes a stereo pair before the duck, the tone filter and the tape delays, all of which currently assume one channel.
**What it costs.** Roughly double the mixer's memory — peak is currently 260–310 MB and bounded, and that bound is a release requirement — and a re-run of the seam and determinism gates, because the carry is exactly what those protect.
**Why the interim is acceptable.** Detuning five to seven oscillators gives the beating that fills a pad out, which is most of the effect at the source; the shared space stage still opens the image downstream. What is missing is per-voice placement, so two pads cannot sit in different parts of the field. That matters for packs, not for one pad.
**Do it as its own piece of work, with the seam and memory gates re-run**, not inside a voice milestone.
### 4.5 Formant / vox pad — BUILT
`FormantVoice`. A saw-plus-breath source through three state-variable bands, drifting between two vowels.
| Preset | Vowels | Drift | Q |
|---|---|---|---|
| `vox-ah-oo` | ah 730/1090/2440 → oo 300/870/2240 | 42 s | 9 |
| `vox-oo-ee` | oo 300/870/2240 → ee 270/2290/3010 | 58 s | 11 |
Formants are absolute, not scaled by the note — a soprano and a bass singing "ah" put energy in the same places, and that is most of what makes this read as a voice instead of a filtered saw. The drift is the rest of it, and it runs off the same track clock as the pad.
**Attack times are engine-side numbers.** A rendered segment cannot give one for a pad: notes overlap, so the envelope never returns to the floor an onset detector needs, and the measurement comes back at six seconds. The swell is `ampAttack` — 2 s for `pad-warm`, 3 s for `pad-glass` — and what the render confirms instead is that these are sustain voices at all: silence 0.5% and 0.0% against a struck voice's tens of per cent.
**The drift is a parameter-efficacy case, not a claim.** `tests/parameters.test.ts` measures where F1 sits at two points in the cycle and requires it to have moved more than 150 Hz; ah→oo moves it about 430. Proven red by freezing the blend, which also caught `vowelB` and `driftSeconds` going inert at the same time.
### Window sizing for long tails
`overhangFor` was checked before rendering anything long, since a pad is the worst case it has faced. It is bar-at-slowest-tempo + longest tail + margin, so pad-glass takes it from 5.89 s to **10.79 s** — longer than the 8 s mixing window, meaning a tail now outlives more than one window and the carry has to survive two hops. It does: rendering 16 bars at 56 bpm, the largest sample-to-sample jump relative to RMS is **0.48 for pad-glass and 0.99 for pad-warm, against 2.28 for the existing keys voice**. A truncated tail would be a step far above RMS, not below it.

## 5. Drums — where most of the sameness lives — BUILT
`kits.ts` holds the parameters, `samples.ts` synthesises from them, `spec.kitId` selects one and it round-trips through the share URL. Four kits built: boom bap, 808 sub, house, brushed.
### Kick
Parameters: `baseFreq`, `pitchDropOctaves`, `pitchDropTime`, `bodyDecay`, `clickAmount`, `saturation`, plus a per-kit `subFloorHz`.
| Kit | base | drop | dropTime | decay | click | sat | measured to −40 dB |
|---|---|---|---|---|---|---|---|
| Boom bap | 60 Hz | 3 oct | 25 ms | 0.35 s | 0.55 | 0.7 | 0.49 s |
| 808 sub | 45 Hz | 2 oct | 60 ms | 1.2 s | 0.06 | 0.18 | 1.12 s |
| House | 55 Hz | 4 oct | 15 ms | 0.28 s | 0.4 | 0.45 | 0.42 s |
| Brushed | 70 Hz | 2 oct | 40 ms | 0.20 s | 0.04 | 0.08 | 0.34 s |
**`bodyDecay` is a time to −40 dB, not a time constant.** Read as a time constant the 808's 1.2 s is −8.7 dB at 1.2 s and needs 5.5 s to reach −40, so at 68 bpm that kick was still sounding when the next one arrived and its low band could not be measured between hits at all. Silence in the rendered pattern went from 5.9% to 22.7% when this was corrected.
**`subFloorHz` rolls off below 30–34 Hz at 24 dB/octave.** Inaudible on a laptop, a phone or most headphones, entirely real to a loudness meter, and therefore paid for by everything audible when the track is normalised to −14 LUFS. The 808 kick's energy below 30 Hz now sits 52.2 dB under its 30–200 Hz band.
### Snare
Parameters: `noiseCentre`, `noiseQ`, `bodyFreqs`, `noiseBodyMix`, `decay`, `brush`, `brushAttack`, `brushSwirlHz`, `brushSwirlDepth`.
`noiseQ` drives a biquad bandpass. It was two one-poles, which is not a Q — no resonance and no way to make the band narrow — so the parameter did not do what it claimed.
The brush flag is not a filter setting. A brush is amplitude-modulated noise with a slow attack (30–80 ms) and no transient — the swirl of wire on a head. Implemented as noise under a slow-attack envelope with a 6.5 Hz swirl, not as a quieter snare. Café Jazz depends on this entirely. Measured against the stick snares: **78.9 ms to peak against boom bap's 5.1, and 3.1% of peak at 2 ms against 66.7%.**
### Hats and percussion
Two synthesis paths, and they share nothing but a name:
- **Noise** — bandpassed white noise, short decay. Boom bap and brushed.
- **Metallic** — three or four squares at the inharmonic ratios 1 : 1.34 : 1.61 : 1.92 : 2.28 : 2.66, through a resonant bandpass. 808 sub and house.
Six squares behind a one-pole highpass — the first attempt — measured 0.727 spectral flatness against the noise path's 0.733, which is to say it was noise. Three or four through a resonant band measures 0.195–0.198 against 0.827–0.852. See ENGINEERING.md before changing this back; it cost the kits their centroid separator and that was correct.
**Not built:** shaker and log drum. Both need a composer that knows when to trigger them, which is milestone 6, and a voice nothing plays is dead code that looks like progress. Rim click exists and is not yet parameterised.
### Level parity
Every voice of every kit is trimmed to a reference energy for its role, boom bap being the reference, with peak winning if a trim would clip. Peak-normalising alone left the kits 4.5 dB apart in perceived level, so changing kit changed loudness for reasons unrelated to the music. Kick spread is now ≤2.4 dB, snare ≤1.4, hat ≤1.6. The same was done for melodic voices at `buildVoice` time, where the raw library spanned 12.6 dB.
---
## 6. Voicing strategy — BUILT
`voicings.ts`. Six strategies plus a named register, both on the spec and both in the share URL. `spread` is the original algorithm and is still the default, so nothing that existed before moves unless a pack asks it to. Measured over 64 bars of the default progression:
| Strategy | Notes | Span | Min gap | Mean gap | Pitch classes | Packs |
|---|---|---|---|---|---|---|
| Close | 5.0 | 10.0 st | 1 | 2.5 | 9 | City Pop, Soul |
| Spread | 4.0 | 17.7 st | 3 | 5.9 | 9 | Chillhop |
| Open | 5.0 | 34.0 st | 1 | 8.5 | 9 | Felt Piano, Drift |
| Arpeggiated | 4.0 | 17.7 st | 3 | 5.9 | 9 | Bossa, Haze |
| Quartal | 4.0 | 15.0 st | 5 | 5.0 | 12 | Afro-lofi, Drone |
| Cluster | 4.8 | 6.5 st | 1 | 1.7 | 10 | Haze, Drone |
**Arpeggiated is a decision about time, not pitch.** It returns the same notes as `spread` — the difference is `isSequential`, which the keys part reads to lay them across the bar. Onsets span 2.90 s of the bar against a block chord's 1.30 s, and one note lands in the first 50 ms against 3.2.
**Cluster had to be built from seconds, not from compression.** Folding a chord's own tones into one octave is close position, and when cluster did that the two measured almost identically — 9.3 st span against 10.0, mean gaps 2.3 against 2.5. Each anchor tone now brings the note a whole step above it.
### Register
Named ranges rather than four numbers, so a spec carries one in a URL: `low` 33–57, `mid` 50–74, `high` 65–89. Two octaves each, centres pulled apart, giving **30 semitones** between low and high.
The first attempt was 36–60 / 48–84 / 55–91 and gave only 20 — not enough for Felt Piano's wide-open low chords and City Pop's close mid ones to read as different instruments. The cause was `mid` spanning three octaves: a shape that already fits a range is never moved, so the middle register constrained nothing.
The register is applied in `voiceChord`, for every strategy, rather than trusted to each one. `spreadVoicing` takes a `center` and ignores it — asked for 48, 66 and 73 it returns the same four notes, because its own anchor and its hard-coded 48–84 clamp decide the octave between them. It is the original algorithm and other callers depend on its placement, so it was left alone and the register contract moved up a level.
### Shaker and log drum
Built here rather than in §5, because both needed a composer that knows when to trigger them. Kits carry an `extras` flag; the draws happen for every kit so the RNG stream cannot shift, and only the scheduling is gated. The log drum is tuned — hits carry a `variant` and the graph resamples the one buffer to a minor pentatonic, which is the difference between a tongue drum and a tom. Measured: brushed 6.3 shakers a bar, Afro-lofi 6.3 shakers and 2.0 log drums using all five degrees, the other three kits none.
`afroLofi` is a **fixture, not a shipping kit**. It exists so the log drum and the shaker have a caller; its kick and snare are boom bap's unedited. It is excluded from `SHIPPING_KIT_IDS`, which is what any picker or pack list reads, and kept in `DRUM_KIT_IDS` so tests and the timbre sheet can reach it. **Delete it when SPEC-V2's packs land — do not promote it.**
### Parameter efficacy
`tests/parameters.test.ts`, 52 cases. Every parameter on the kit, voice and voicing specs is rendered at two distinct values and has to change the output: 2% relative L2 after level equalisation for audio, a different pitch set for voicings, and more than 3 semitones of centre movement per register step. Proven red by reinstating the original register defect. It exists because fourteen packs will each set a dozen of these, and a parameter can be threaded through spec, URL and composer while doing nothing.
---
## 7. Space per pack — BUILT
`fx.ts`. Four profiles, selected by `spec.fxId`, round-tripping through the share URL like `kitId`. The mix faders stay the user's controls; a profile decides what those faders move through, so `space` at 45 means one thing in a booth and another in a hall.
| Profile | Reverb | Pre-delay | Saturation | Filter | Wow / flutter |
|---|---|---|---|---|---|
| `room` (default) | 2.9 s | 22 ms | 0 | ×1.0, −12 dB/oct | ×1.0 / ×1.0 |
| `hall` | 5.4 s | 55 ms | 0.12 | ×0.86, −24 | ×0.7 / ×0.6 |
| `close` | 0.9 s | 6 ms | 0.20 | ×1.15, −12 | ×1.3 / ×1.4 |
| `tape` | 2.2 s | 30 ms | 0.62 | ×0.72, −48 | ×2.2 / ×2.6 |
`room` reproduces what the engine always did, so nothing existing moves. Saturation is a `WaveShaper` whose curve is the identity at zero, placed after the tone filter and before the wobble — the physical order, since the tape is what saturates and the tape is what wows.
**Stereo width is not here.** It was listed in this section and belongs with the pad; see §4.4 for the scope.
**A profile has nothing to attach to yet.** There are no packs, so `fxId` is a spec field with a wired default, exactly as `kitId` was. What works today: choosing a profile by id, in a URL or a spec, and hearing it. What does not exist: any mapping from a style to a profile, because the style layer is SPEC-V2 §10. A wired default is not a working feature.
**Every parameter has an efficacy case**, rendered through the graph rather than measured in isolation — which caught `filterScale` doing nothing on the first run. It was applied when the filter was constructed and then recomputed without it by `toneCutoffFor`, which runs on every section and phrase change, so the cutoff was right for one bar and quietly wrong afterwards. The profile is now resolved once onto the graph and read from there.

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
## 10. The timbre sheet — BUILT, and now the standing instrument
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
9. `timbre-sheet.ts`. **Done — built early and grown since; five subjects (`keys`, `modal`, `kits`, `voicing`, `sustain`) and a drums mode. It has caught three real defects.**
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