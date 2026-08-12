# Porchlight — engine state

What the audio engine can do, with the numbers, and what it cannot. Written at
the end of `VOICES.md` (milestones 1–9 complete) and before SPEC-V2 §10's
fourteen style packs.

If you are about to build packs: §2 is the list of things a pack can reach,
§5 is the list of things it cannot, and §6 is the one pack that exists.

---

## 1. Shape

Everything is a pure function of `(seed, bar)`. `composeBar` returns one bar as
plain data — notes, drum hits, textures — and both the live studio and the
offline renderer schedule from it, which is what makes the preview a true
prediction of the file. Voices are per-sample arithmetic written into a mixer
buffer, not Web Audio nodes; Tone owns the buses and the FX only.

`ENGINE_VERSION` is **1.2.0**. The voice architecture changed the audio for
every spec, so tracks rendered by 1.0.0 cannot be reproduced. The library
surfaces this per row rather than leaving it in a sidecar nobody reads.

## 2. What a pack can reach

Each of these is on `TrackSpec`, round-trips through the share URL, and has an
efficacy case in `tests/parameters.test.ts`.

| Field | Values | Where |
|---|---|---|
| `kitId` | `boomBap`, `sub808`, `house`, `brushed` (+ `afroLofi` fixture) | `kits.ts` |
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

### Kits

Parameterised, not fixed. Kick `bodyDecay` is **seconds to −40 dB**, not a time
constant — measured 0.49 / 1.12 / 0.42 / 0.34 s for the four kits. Brush is
amplitude-modulated noise with no transient: 78.9 ms to peak against a stick
snare's 5.1, and 3.1% of peak at 2 ms against 66.7%. The metallic hat measures
0.195–0.198 spectral flatness against the noise path's 0.827–0.852.

## 3. The clock

`NoteRequest.time` is absolute seconds from the start of the track, passed by
the graph. Anything that must not restart per note reads it: the pad's filter
and resonance cycles, the formant vowel drift. It is also why a chunked render
matches a continuous one, for the same reason the graph's LFOs take a phase
rather than a start.

Anything added that drifts, sweeps or cycles should use this, not note time.

## 4. Level calibration

Two layers, both at build time, both against a measured reference.

- **Voices.** Each is trimmed to the energy of the default keys voice at a
  calibration note. Raw, the library spanned **12.6 dB**; it is now 0.02 dB.
- **Kits.** Each voice is trimmed to boom bap's energy for its role, with peak
  winning if a trim would clip. Kick spread ≤2.4 dB, snare ≤1.4, hat ≤1.6.

Both references are measured numbers written down, not guesses. If you change
the default keys voice or the boom-bap parameters, re-measure them — there is a
`REFERENCE_VOICE_ENERGY = 0` escape hatch for exactly that.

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
- **Tempo.** `BPM_RANGE` is 56–92. Measured against SPEC-V2 §3's table: four
  styles fit (Chillhop, Felt Piano, Soul, Haze), four are clipped (Café Jazz,
  Drift, City Pop, Chiptune) and **five are entirely unreachable** — Lo-fi House
  110–122, Bossa 120–140, Halftime 130–150, Afro-lofi 108–115, Atmospheric DnB
  165–175. `normalizeSpec` clamps silently, so a pack declaring 140 would render
  at 92 and say nothing; `tests/packs.test.ts` now asserts a pack gets the tempo
  it asked for, which turns that into a failure. Widening the range moves the
  studio slider, the glossary text and the clamping of every existing spec, so
  it is its own change.
- **`arcBehaviour`** — reachable but not definable. A pack picks one of four
  arc presets; it cannot describe its own.

Also open, both named in `VOICES.md`:

- **Stereo width.** Measured correlation across the sustain sheet is 0.956 —
  effectively mono. Widening means the `Voice` contract, `OneShotMixer`'s buffer
  and carry, and the mono bus layout through duck/filter/tape delays, all
  together; roughly double the mixer's memory against a bounded 260–310 MB
  release requirement, plus a re-run of the seam and determinism gates. Pads are
  where this costs most. Do it as its own piece of work.
- **The `afroLofi` fixture.** Exists so the log drum and shaker have a caller.
  Excluded from `SHIPPING_KIT_IDS`. Delete it when the packs land; do not
  promote it.

## 6. The pack layer

`src/styles/` — `pack.ts` (type + `packToSpec`), `packs/chillhop.ts`,
`index.ts` (registry). One pack, built end to end first to find out what the
interface got wrong before thirteen more depend on it.

It found one thing, and it was load-bearing: **`renderTrack` could not take a
pack's instruments.** The real render path built its graph with only a time
offset and a window size, so a pack could choose its voices and be rendered
with the default piano — every other field would have worked, and the pack
would simply have been the wrong instrument. Fixed by threading `graphOptions`
through `renderTrack` and `renderChunk`.

Chillhop, 3 minutes, seed `3f2a91c`: 17.7× realtime, **−14.18 LUFS**, true peak
**−1.15 dBTP**, both inside the release targets.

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
| `tests/seams.test.ts` | **does not currently run — see below** | — |
| `tests/a11y.test.ts` | WCAG, keyboard, target size | `npm run test:browser` |
| `scripts/timbre-sheet.ts` | listening, five subjects | `npx tsx scripts/timbre-sheet.ts --subject <s>` |
| `scripts/render-pack.ts` | a whole pack at listening length | `npx tsx scripts/render-pack.ts --pack chillhop` |

### The seam gate does not run

`tests/seams.test.ts` completes 1 of its 6 tests. The worker exits before any
async test body executes (`tests 0ms`), so **the seam property is currently
unverified by the suite**. The run exits 1, so it is not hiding.

What has been ruled out, so the next attempt does not repeat it:

- **Not this session's work.** It reproduces identically at `e621c11`, before
  any of the voice architecture landed.
- **Not the machine, and not memory.** It fails in isolation with nothing else
  running, with `--max-old-space-size=4096`, and with a single fork.
- **Not a leak in the render path.** Eight `renderChunk` calls plus a
  `renderBars` in one plain `tsx` process complete fine, with RSS oscillating
  148–277 MB and returning — consistent with the documented bound.
- **Not the threads pool either.** `--pool=threads` segfaults (exit 139),
  because the native audio library is not thread-safe. Forks is correct.

Each test passes individually under `-t`; only the whole file crashes. That
points at repeated `OfflineAudioContext` construction inside a forked worker
rather than at anything in the engine. Worth attacking from the vitest side —
splitting the file, or an isolated project config — rather than the audio side.

**Keep `parameters.test.ts` permanent.** It is not a milestone artifact. It has
caught two parameters that did nothing (`register`, and `filterScale` — which
was correct for one bar and wrong for the rest of the track, and is unfindable
by ear), and fourteen packs each setting a dozen parameters is precisely the
scale at which that failure mode stops being noticeable one at a time.

Add a case whenever a parameter is added. `ENGINEERING.md` documents the failure
mode six times over; the test is the only thing that turns that from a lesson
into a guarantee.
