# Porchlight — engine state

What the audio engine can do, with the numbers, and what it cannot. Written at
the end of `VOICES.md` (milestones 1–9 complete), extended as the fourteen style
packs landed. SPEC-V2 §10 steps 1–3 are done; the next work is export, starting
with loop-safe render (§10 step 4), which is the first thing in this document's
territory rather than the frontend's.

If you are about to build packs: §2 is the list of things a pack can reach,
§5 is the list of things it cannot, and §6 is the one pack that exists.

---

## 1. Shape

Everything is a pure function of `(seed, bar)`. `composeBar` returns one bar as
plain data — notes, drum hits, textures — and both the live studio and the
offline renderer schedule from it, which is what makes the preview a true
prediction of the file. Voices are per-sample arithmetic written into a mixer
buffer, not Web Audio nodes; Tone owns the buses and the FX only.

`ENGINE_VERSION` is **1.3.0**. The voice architecture changed the audio for every
spec at 1.2.0; 1.3.0 changes it for two subsets — any spec on the `afroLofi` kit
(its own kick now, and a log drum playing a line rather than an accent) and any
spec on the `breakbeat` grammar (three times the ghost budget, near-continuous
hats). The library surfaces this per row rather than leaving it in a sidecar
nobody reads.

## 2. What a pack can reach

Each of these is on `TrackSpec`, round-trips through the share URL, and has an
efficacy case in `tests/parameters.test.ts`.

| Field | Values | Where |
|---|---|---|
| `kitId` | `boomBap`, `sub808`, `house`, `brushed`, `afroLofi`, `breaks` | `kits.ts` |
| `voicing` | `close`, `spread`, `open`, `arpeggiated`, `quartal`, `cluster` | `voicings.ts` |
| `register` | `low` 33–57, `mid` 50–74, `high` 65–89 | `voicings.ts` |
| `fxId` | `room`, `hall`, `close`, `tape` | `fx.ts` |
| `moodId` | six chord banks | `moods.ts` |
| `feel` | `straight`, `swung16`, `halftime`, `shuffle`, `bossa`, `breakbeat` | `feels.ts` |
| `arc` | `flat`, `gentle`, `wandering`, `restless` | `sections.ts` |
| `bpm`, `swing`, `key`, `minutes` | ranges in `spec.ts` | — |

Instruments are **not** on the spec. They reach a render through
`buildGraph`'s `instruments` option, threaded via `renderTrack`'s
`graphOptions`. Consequence worth knowing: a shared URL carries a pack's kit,
voicing, register, FX and mood but not its voices, so a link to a pack track
currently reopens with the default instruments.

### Voices

Fourteen, all level-matched (§4). `VOICE_LIBRARY` in `voices.ts`.

| Kind | Presets | Notes |
|---|---|---|
| Wavetable | `ep-wavetable`, `lead-wavetable`, `bass-wavetable` | additive, fixed partials |
| FM | `ep-fm-tine`, `fm-hollow`, `fm-woody`, `fm-bell`, `fm-glass` | `harmonicity` is the instrument |
| Pluck | `pluck-harp`, `pluck-muted` | Karplus-Strong, tuned with an allpass |
| Modal | `modal-marimba`, `modal-vibraphone`, `modal-kalimba`, `modal-bell` | resonator bank + separate mallet |
| Pad | `pad-warm`, `pad-glass` | filter on its own clock |
| Formant | `vox-ah-oo`, `vox-oo-ee` | vowel drift on the same clock |

### Feel

Six rhythm grammars, one function each — not a modifier on a shared pattern.
`swung16` is the original generator moved into `feels.ts` unchanged and verified
bit-identical: 96 bars, 1,470 drum hits, byte-for-byte the same as before the
refactor. Placement is the grammar's; velocity shaping, ghosts, fills and the
extras stay in `composeDrums`, because that craft is the same whatever the
rhythm.

Every pair of feels is asserted to differ in *placement* — Jaccard overlap of
(kind, step) sets below 0.5 over sixteen bars. Level is deliberately not the
measure: a grammar producing the same onsets more quietly would pass a loudness
test and still be the same rhythm.

**Ghosts are per grammar too**, since 2026-08-12. `GHOST_PROFILE` in `feels.ts`
scales the drawn budget and replaces the fixed 0.3 / 0.1 chances at odd and even
sixteenths. Every grammar keeps the old numbers except `breakbeat`, which gets
three times the budget and three times the willingness to spend it — the chopped
sixteenths between the kick and the snare are what a break *is*, and one shared
budget made a 172 bpm break and a 140 bpm halftime bar the same density of
event. Measured over 64 bars from seed `3f2a91c`: Atmospheric DnB **15.5 hits/s**
against Halftime's **7.7**, ghosts 3.6 a bar against 1.3.

Changing a probability costs no draws, so a grammar's profile cannot shift the
stream another grammar reads. `swung16` is still bit-identical.

### Arrangement dynamics, and why per-bar RMS is the wrong meter for it

The phrase density wave now reaches the drums: hats thin and fill with it, and
the ghost budget is scaled by it, per grammar (`DENSITY_RESPONSE` in
`feels.ts` — swung16 answers fully, halftime barely, since it is already sparse
and measured 1.90 dB without help).

**It works at the pattern level and barely moves the mix.** Over 72 bars of
Chillhop the wave runs 0.42–1.35 and hats go 0 to 16 a bar, sd 4.33; hits per
bar sd 5.12. Full-mix per-bar RMS went 0.63 → **0.71 dB**. The target was 1.5.

The reason is energy share, measured by muting one part at a time over 16 bars:

| Part | Share of total energy |
|---|---|
| bass | **62.7%** |
| keys | 18.4% |
| drums (all of them) | 17.9% |
| melody | 0.5% |

Hats and ghosts are perhaps a third of the drum bus — about 6% of the mix.
Removing *every* hat in a bar moves its RMS by a few tenths of a decibel. Bass
soloed varies only 1.11 dB across the same 72 bars, so even the dominant part is
not moving enough on its own.

So per-bar full-mix RMS cannot reach 1.5 dB from drum density. Reaching it means
the wave has to touch the bass, which is a musical decision about thinning the
low end in quiet phrases rather than a tuning exercise — and it is not made
here. If the intent is to verify drum movement, measure the drum bus or the
event counts, where the change is unmistakable.

### The level swing is bar-relative, and should be phrase-relative

Known, not fixed. The swing moves with `phrase.density`, which is sampled per
bar — so a 140 bpm style gets its movement on a bar that lasts 1.7 s and a
75 bpm one on a bar that lasts 3.2 s. Measured on Halftime at 140: per-bar sd
2.74 dB, but grouped into two-bar units — the ~70 bpm the style is actually
*perceived* at — it flattens to 0.75. Both numbers are true and they mean
different things: real bar-to-bar movement that averages out across a phrase.

At halftime a listener tracks the slow grid, so the honest reading is that
Halftime has the same long-horizon flatness as Chillhop, hidden by a faster bar
count. When the swing's period is next touched, make it phrase-relative rather
than bar-relative so a fast style gets the same *felt* movement as a slow one.

### Kits

Parameterised, not fixed. Kick `bodyDecay` is **seconds to −40 dB**, not a time
constant — measured 0.49 / 1.12 / 0.42 / 0.34 s for the four kits. Brush is
amplitude-modulated noise with no transient: 78.9 ms to peak against a stick
snare's 5.1, and 3.1% of peak at 2 ms against 66.7%. The metallic hat measures
0.195–0.198 spectral flatness against the noise path's 0.827–0.852.

### Loop-safe renders

`spec.loopSafe`. The file is bars `[0, N)`; the render of bars `[N, N+F)` is
crossfaded over its head, equal-power, `F` whole bars. At the first sample the
tail is at full and the head is silent, so `out[0]` is exactly `render[N]` and
the sample before it on repeat is `render[N-1]` — the wrap is two samples that
were adjacent in one continuous render, and the reverb that would have been cut
off arrives with them. `src/render/loop.ts` has the derivation.

Three things fall out of it that are not obvious:

- **The crossfade is bars, not seconds.** Four seconds of fade across a bar line
  puts one bar's downbeat over another bar's beat 3. Four bars, or two.
- **A loop-safe track holds one tempo.** `buildArrangement` drops the
  per-section bpm nudge when `loopSafe` is set, because the overlap plays the
  two ends *simultaneously* and one bpm of difference is 0.17 s of drift across
  four bars at 75 — a sixteenth note. The same seed with the flag on and off is
  therefore two different tracks, which is why it is a spec field.
- **The loop is shorter than the length asked for**, by up to twenty bars.
  `planLoop` searches backwards for a placement with no fill, no drop-out and no
  section change at either end, and reports what it could not avoid rather than
  failing.

The render-time fades are off for a loop: a four-second fade in and out is a
hole at the join, applied to both sides of it.

## 3. The clock

`NoteRequest.time` is absolute seconds from the start of the track, passed by
the graph. Anything that must not restart per note reads it: the pad's filter
and resonance cycles, the formant vowel drift. It is also why a chunked render
matches a continuous one, for the same reason the graph's LFOs take a phase
rather than a start.

Anything added that drifts, sweeps or cycles should use this, not note time.

## 4. Level calibration

Three layers now, all against a measured reference.

- **Voices.** Each is trimmed to the energy of the default keys voice at a
  calibration note. Raw, the library spanned **12.6 dB**; it is now 0.02 dB.
- **Kits.** Each voice is trimmed to boom bap's energy for its role, with peak
  winning if a trim would clip. Kick spread ≤2.4 dB, snare ≤1.4, hat ≤1.6.
- **Packs.** `StylePack.trimDb`, added 2026-08-12. The fourteen packs rendered
  **13.04 dB apart** — Haze −12.92 and Chiptune −13.03 against Chillhop −25.96 —
  which is not a mixing preference but the same music arriving at the loudness
  pass with two different jobs. Each pack is measured and trimmed onto −22 dB
  RMS; the spread across thirteen is now **0.31 dB**, with Felt Piano left 9.9 dB
  below on purpose.

The pack trim scales the source faders rather than a master gain, because
`MixSpec` has no master and adding one would be a control with no fader for it.
`faderGain` is `(v / 100) ^ 1.5`, so a fader is not a decibel scale: the trim
multiplies by `10 ^ (dB / 30)`. Space, warmth, wobble and duck are untouched —
they are character, not level. `tests/packs.test.ts` asserts no trimmed fader
runs off the end of its range, because `normalizeSpec` clamps to 0–100 silently.

All three references are measured numbers written down, not guesses. If you
change the default keys voice or the boom-bap parameters, re-measure them — there
is a `REFERENCE_VOICE_ENERGY = 0` escape hatch for exactly that. If you change a
pack's kit, voices or faders, re-run `scripts/pack-distance.ts` and update its
`trimDb`: a stale trim is worse than no trim, because it reads as measured.

**A trim measured at one point is only true at that point.** See ENGINEERING.md
on the pluck, which is calibrated by what survives a filter cornered at twice the
note and is therefore two octaves out of calibration two octaves down.

## 5. What a pack cannot reach

Three gaps between SPEC-V2 §3's `StylePack` and what exists. `src/styles/pack.ts`
omits the fields rather than declaring them, because a pack field with no
implementation is a knob that turns and does nothing.

- **`density: { drums, melody, texture }`** — melody density exists as
  `mood.density`, read once in `composeBar`, and belongs to the mood rather
  than the pack. Drum density is not a parameter: the extra-kick count, the
  ghost budget and the hat stride are fixed weights in `composeDrums`. Texture
  density does not exist. Implementing it means a density term threaded into
  those draws, which changes every existing pattern.
- **`arcBehaviour`** — reachable but not definable. A pack picks one of four
  arc presets; it cannot describe its own.

Tempo is no longer on this list: `BPM_RANGE` is 50–180, and every one of the
fourteen declared ranges is reachable. `tests/packs.test.ts` asserts a pack gets
the tempo it asked for, so a future narrowing fails instead of clamping silently.

Also open, both named in `VOICES.md`:

- **Stereo width.** Measured correlation across the sustain sheet is 0.956 —
  effectively mono. Widening means the `Voice` contract, `OneShotMixer`'s buffer
  and carry, and the mono bus layout through duck/filter/tape delays, all
  together; roughly double the mixer's memory against a bounded 260–310 MB
  release requirement, plus a re-run of the seam and determinism gates. Pads are
  where this costs most. Do it as its own piece of work.
- **The `afroLofi` fixture is no longer a fixture.** It has a pack behind it, its
  own kick (76 Hz, 0.17 s to −40 dB, floor at 46) rather than boom bap's with a
  log drum bolted on, and a log drum that plays a line. It is in
  `SHIPPING_KIT_IDS` with the other five.

## 6. The pack layer

`src/styles/` — `pack.ts` (type + `packToSpec`), `packs/*.ts`, `index.ts`
(registry). **Fourteen packs.** Chillhop was built end to end alone first, to
find out what the interface got wrong before thirteen more depended on it; the
remaining twelve went in one batch, hardest first — Bossa, Lo-fi House,
Atmospheric DnB, Felt Piano and Drone are the structural stress tests.

`StylePack` gained a `mix` override in that batch, because several styles are
defined by what they leave out: Felt Piano is piano and room tone only, Drone
has no pulse. Without it they would have been Chillhop with a quiet kit.

`tests/packs.test.ts` asserts every pack differs from Chillhop on at least three
of feel, kit, keys voice, voicing, register and FX. Chord bank is deliberately
not one of the six — changing it is a mood, not a style, and a pack that only
changes chords is the failure this whole track exists to prevent.

It found one thing, and it was load-bearing: **`renderTrack` could not take a
pack's instruments.** The real render path built its graph with only a time
offset and a window size, so a pack could choose its voices and be rendered
with the default piano — every other field would have worked, and the pack
would simply have been the wrong instrument. Fixed by threading `graphOptions`
through `renderTrack` and `renderChunk`.

Chillhop, 3 minutes, seed `3f2a91c`: 17.7× realtime, **−14.18 LUFS**, true peak
**−1.15 dBTP**, both inside the release targets.

### Are they fourteen styles? Measured, and two were not

`scripts/pack-distance.ts` renders the same thirty seconds the sheet does and
measures twelve features — four band levels, four spectral shapes, four dynamic
— z-scored across the set, then plain Euclidean between every pair. For twelve
uncorrelated features two random packs sit sqrt(2 × 12) = 4.90 apart, so a pair
under 2.5 is not "similar", it is one point with noise on it.

Two pairs were, and both are fixed at the layer that caused them:

| Pair | Was | Now | What it was |
|---|---|---|---|
| Atmospheric DnB / Halftime | **1.32** (worst of 91) | **4.83** (rank 52, above the median) | Same kit, same register, same room, both dark and both empty |
| Afro-lofi / Chillhop | **2.84** | **2.53** (rank 13, above p10) | Boom bap's kick with a log drum bolted on, and a log drum that accented rather than played |

(Distances are on this script's feature set, which is not bit-for-bit the one the
previous measurement used — it ranked the same pairs as close but in the other
order. Read a distance against the p10 and median printed with it, never against
a remembered number.)

DnB moved because it stopped being Halftime: its own `breaks` kit making nothing
below 58 Hz, `FM_HOLLOW` as a bass instead of the shared near-sine, the pad out
of the `low` register where it was adding a sustained tone to the one band the
style is trying to give away, and a grammar with triple the ghost budget. vlow
121.8 → 93.9 dB, flux 0.27 → 0.30, centroid 1995 → 2354.

Afro-lofi moved less, and the reason is worth knowing before someone spends a
day on it. Eight of the twelve features measure gross level and band balance, and
two full-band mid-tempo packs at the same loudness are close there whatever they
are playing. The levers that remain are **stereo placement**, which does not
exist yet (§5), and a pluck bass, which measures far away for a reason that is a
defect rather than a sound (ENGINEERING.md). What did change is everything the
ear uses: its own kick, a log drum carrying a two-bar line at four to six notes a
bar, high register, a marimba lead, its own chord bank and a percussion-led mix.

Two pairs sit below it now — Café Jazz / Soul at 1.39 and Bossa / Afro-lofi at
1.89 — and both got closer when the pack trims landed, because level was doing
work in the metric that loudness normalisation erases anyway. That is the trims
being right and the metric having been flattering.

`tests/packs.test.ts` runs SPEC-V2 §3's per-pack test — sixteen bars, no
silence, no clipping, tempo default inside the declared range — plus one case
asserting a pack's instruments actually reach the render, which is the one that
was failing.

## 7. The gates

| Suite | What it covers | Command |
|---|---|---|
| `tests/parameters.test.ts` | 80 cases: every kit, voice, voicing and FX parameter changes the output | `npm run test:unit` |
| `tests/packs.test.ts` | each pack renders, and uses its own voices | `npm run test:unit` |
| `determinism.test.ts`, `loudness.test.ts` | release properties | `npm run test:unit` |
| `tests/seams/*` | chunk-boundary audibility, one file at a time | `npm run test:seams` |
| `tests/loop.test.ts` | where a loop wraps, and that the wrap holds | `npm run test:unit` |
| `tests/a11y.test.ts` | WCAG, keyboard, target size | `npm run test:browser` |
| `tests/video.browser.test.ts` | the MP4 export loads, mounts and encodes | `npm run test:browser` |
| `scripts/timbre-sheet.ts` | listening, five subjects | `npx tsx scripts/timbre-sheet.ts --subject <s>` |
| `scripts/render-pack.ts` | a whole pack at listening length | `npx tsx scripts/render-pack.ts --pack chillhop` |
| `scripts/pack-sheet.ts` | thirty seconds of each pack, with its RMS | `npx tsx scripts/pack-sheet.ts` |
| `scripts/pack-distance.ts` | are the packs distinct; per-pack level | `npx tsx scripts/pack-distance.ts` |
| `/bench?mode=video&minutes=60` | does an hour-long MP4 encode finish | open it and press run |

### What is verified end to end, and what stops at the button

Two paths in this product begin with a **native file picker**, and a native
dialog has no automation surface at all — no selector, no synthetic event, no
headless equivalent. So for those two, everything below the dialog is exercised
and the click itself is not. That is a real limit and it is not going to be
fixed; what matters is that nobody later reads a green suite as covering more
than it does.

| Path | Covered | Not covered |
|---|---|---|
| Batch render → WAV + sidecar + description | **End to end.** `tests/queue.test.ts` runs the real queue against a real `FileSystemDirectoryHandle` and then reads the folder back — three WAVs, three sidecars, three `.txt` files, headers and loudness checked in the files themselves | — |
| Choosing the output folder | The handle, and everything downstream of it: `showDirectoryPicker()` returns exactly the interface the origin private file system hands the suite | `showDirectoryPicker()` itself, and the permission prompt |
| MP4 export | The encode: `tests/video.browser.test.ts` loads the real encoder in a real browser, mounts a WAV, and checks the container that comes out. The hour-long case is `/bench?mode=video&minutes=60`, run by hand | The **"Make an MP4" button in the library**, because it reads from a folder handle that only the picker can produce. The wiring between the click and `encodeStillMp4` is typed, not tested |
| Loop-safe render | **End to end**, in `tests/loop.test.ts` — rendered through `renderTrack` into a real target and measured from the delivered bytes | — |
| Description and chapters | **End to end** for the batch path above; `tests/metadata.test.ts` pins the formatting | The clipboard button in the library |

The pattern to notice: the gap is always a browser-mediated *user gesture*, never
a piece of logic. Where a gesture blocks a path, the fix is to make the code
below it reachable from a handle the suite can create — which is what the origin
private file system is doing in three of the five rows.

### `npm run test:unit` has the seam suite's memory problem too

Measured 2026-08-12, on unmodified `main`: three consecutive runs gave one clean
pass and **two worker deaths** — the same `Worker exited unexpectedly` with no
heap error, from the same cause. `packs.test.ts` now renders forty-odd times in
one fork, and an `OfflineAudioContext` holds its audio outside the JS heap.

It is flaky, not failing: the run exits non-zero when it happens, and a re-run
passes. Do not read a single red unit run as a regression without repeating it,
and keep new render-based cases short — two bars where two bars will do.

### The seam gate: a machine ceiling, not a defect

`npm run test:seams`, one file at a time. Do not fold it back into the unit run.

**The mechanism.** A rendered `OfflineAudioContext` holds its audio outside the
JavaScript heap. A vitest fork dies near 250 MB of *native* allocation, with no
heap error to show for it — which is why `--max-old-space-size` made no
difference, and why for a whole session this reported "1 passed (6)" with an
unhandled error rather than a failure. The run exits 1, so it never hid.

**What did not work**, so nobody repeats it: disposal is already explicit in
`renderOffline`; `singleFork` and `isolate: false` change nothing;
`fileParallelism: false` reuses one fork across files and recreates the problem;
`--pool=threads` segfaults, because the native audio library is not thread-safe.

**What does.** One test per file, eight-second chunks rather than thirty, and
one vitest invocation per file — `npm run test:seams` loops rather than passing
the directory. Five of six pass individually. The loop is still flaky under
accumulated memory pressure: a file that passes alone can fail when others have
run before it.

**Do not shrink the spec further to make it green.** The remaining gap is a
machine ceiling, and buying a pass by rendering less would make the gate cover
less than the thing it is guarding. Run it per-file on a quiet machine before a
release and read the exit code.

**Keep `parameters.test.ts` permanent.** It is not a milestone artifact. It has
caught two parameters that did nothing (`register`, and `filterScale` — which
was correct for one bar and wrong for the rest of the track, and is unfindable
by ear), and fourteen packs each setting a dozen parameters is precisely the
scale at which that failure mode stops being noticeable one at a time.

Add a case whenever a parameter is added. `ENGINEERING.md` documents the failure
mode six times over; the test is the only thing that turns that from a lesson
into a guarantee.
