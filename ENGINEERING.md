# Engineering notes

Findings that are not obvious from the code and cost real time to rediscover.
Each one is a measurement, not an opinion; the numbers are reproducible.

## The Node polyfill and Chrome do not agree at mixing-window boundaries

**Measured 2026-08-10.** Rendering the same passage with different mixer window
sizes gives slightly different audio under `node-web-audio-api`, and identical
audio in Chrome.

Live playback closes a mixing window every bar, because a buffer cannot be
handed to the graph after its start time has passed. The offline renderer lets
a window fill for eight seconds. Both produce the same notes at the same
absolute samples, and the preview is supposed to be a true prediction of the
file, so the two must agree.

Comparing bars 8–20 of the default spec, keys only:

| | Chrome 143 | node-web-audio-api 2.2 |
|---|---|---|
| per-bar vs per-bar | bit-identical | bit-identical |
| 8s window vs 8s window | bit-identical | bit-identical |
| per-bar vs 4s windows | −147.0 dBFS | −144.5 dBFS |
| per-bar vs 8s windows | **−147.0 dBFS** | **−49.2 dBFS**, 24 samples |
| per-bar vs 16s windows | — | −78.9 dBFS, 2 samples |

Chrome agrees to −147 dBFS everywhere, which is float summation order and
nothing else. The polyfill diverges by −49 dBFS, at samples sitting exactly on
window boundaries, and the divergence moves when the window size moves.

It is not our arithmetic. Capturing the buffers the mixer emits, along with the
absolute sample each is scheduled at, and summing them in double precision:

- the two tilings' buffers sum to the same signal, to −153 dBFS
- replaying the **per-bar** geometry through a bare gain matches that sum to −156.8 dBFS
- replaying the **8s** geometry through the same bare gain deviates from the sum
  of its own buffers by −36.3 dBFS

So the mixer is right and the polyfill mis-renders one particular node layout.
It survives stripping the graph down to a splitter, one gain and the
destination, so it is not the filter, the tape-wow delay lines or the convolver.
It did not reproduce in a two-node minimal case, so the trigger is narrower than
"overlapping nodes" or "a node ending mid-quantum" — both of those render
correctly in isolation.

**What this means in practice.**

- Determinism as a product guarantee is intact. The same spec rendered twice in
  the same environment is bit-identical, in both engines. That is what the
  README claims and it holds.
- Do not generate determinism fixture checksums in Node and verify them in
  Chrome, or the reverse. They will not match, and the mismatch is −49 dBFS in
  a handful of samples, which looks exactly like a real regression. Fixtures
  have to name the engine that produced them.
- Do not write tests that compare two mixer window sizes against each other and
  assert sample equality. Such a test fails in CI and passes in the browser.
  Compare a tiling against itself, or compare in Chrome.

If the polyfill is upgraded, re-run the check before assuming this note is
still true: a temporary page that calls `renderBars` twice with different
`windowSeconds` and diffs the output is about forty lines and answers it in a
minute.

## A check that can be satisfied by the wrong artifact is not a check

**A check must be able to distinguish the thing under test both from its own
failure and from anything that could stand in for it.** Ask what would still go
green if the subject were removed entirely.

The rule started narrower — *a verification path that cannot fail is not
verification* — from the landing hero's `catch`, which set the same status on
failure as on success, and from the accessibility suite whose dead `beforeAll`
reported its tests as *skipped* so a green run hid the gate for four milestones.
Those are about a check that cannot fail. The eight below all failed or passed
perfectly well; they were answering about something else. Every one was found by
a result that made no sense, not by a failing test.

| The check | The wrong artifact it measured |
|---|---|
| Browser suite reusing whatever answered on its ports | A **dev server** — unminified, dev overlay in the DOM, gating a build that does not ship |
| Readiness probe on the suite's own port | A **leaked server** from an interrupted run: the spawn failed to bind and the stranger's 200 was accepted |
| Reuse probe on a candidate port, asking *which build* | **A different product entirely.** An unrelated desktop app was listening on 3100; it answered 200, it was not a dev server, and the whole browser suite gated against it. Ten accessibility failures came back naming `.auth-switch` and `.eyebrow`, which do not exist in this codebase. Fixed by also asking *which app* — see `isPorchlight` |
| Screenshot script pointed at port 3000 | **Another app's 404 page**, written to `studio.png` as a design record. A different Next app took the port when the dev server died. `scripts/shots.ts` now checks the title before photographing anything |
| Voice level calibration against a reference constant | A **guessed constant**, low by an order of magnitude, so every gain hit the clamp floor while the printed table read as equalised |
| Gate build into a directory a server was reading | A **stale build**: the previous commit's markup, reported as a successful compile |
| `register`, threaded through spec, URL and composer | An **ignored parameter**: `spreadVoicing` takes a `center` and does nothing with it, so three registers returned identical notes |
| Loop wrap measured as a sample-to-sample step | A **bar line**, which is already the quietest point in the bar. Measured 2026-08-12: with the crossfade deliberately disabled the wrap read 4.2% of the local maximum against 1.8% with it on, and both pass any threshold that would flag a click. A naive loop cut does not click — it stops the reverb dead and restarts the track from its own opening, which a one-sample measurement cannot see. The case that separates them correlates the head of the file against the material after the loop point: **0.9993 with the fold-in, 0.3096 without** |

**A port is not an identity.** Three surfaces have now trusted one they did not
create — the browser suite, the Lighthouse script and the screenshot script.
Anything that talks to `localhost:<n>` it did not spawn has to ask what answered
before believing it, and the check costs one `fetch` and one regex.

The two habits that actually catch these: **make the check say what it measured**
— the browser suite printing its server and build is what made the two server
cases findable — and **prove a new gate red once, deliberately, before trusting it green.**

Where a check depends on an environment it did not create, verify the
environment is the one it meant: the port is free before binding it, the build
is fresh, the document has focus before concluding that `:focus` does not match,
and the tab is visible before concluding that nothing is animating —
`requestAnimationFrame` does not run in a hidden tab at all.

The last one is a test rather than a note, because it is the one about to recur
at scale: fourteen style packs will each set a dozen parameters. See
`tests/parameters.test.ts` — every parameter on the kit, voice and voicing specs
is rendered at two values and has to change the output by a stated amount on a
stated measure. A parameter that cannot be shown to change the audio fails.

## The tonal hat cost the kits their brightness separator, and that is correct

**Measured 2026-08-11.** Do not "fix" the metallic hat back to noise. It will
look like an improvement on one number and it is a regression.

The metallic hat path was six square waves behind a one-pole highpass. Six
squares are thirty-odd partials once the odd harmonics are counted, spread
inharmonically across the top of the spectrum, which is a definition of noise —
and it measured as noise: **0.727 spectral flatness through 6–14 kHz against the
noise path's 0.733**. Two paths, indistinguishable, one of them carrying the
complexity of a square bank for nothing. Rebuilt with three or four partials
through a resonant bandpass it measures **0.195–0.198 against 0.827–0.852**.

The side effect is the thing to know about. Boom bap is on the noise path, the
808 on the metallic one, and the new hat puts **+3.4 dB of presence** into the
808 — which is the kit with the darkest body, so the extra top cancels against
it. **The centroid distance between the two kits fell from 975 Hz to 34 Hz.**

That reads as the kits having lost their separation, and a later pass looking at
centroid alone will reach for the hat. It should not. The body separation is
untouched and large — vlow +30.5 dB, punch −7.8, lowmid −8.3 for the 808 — and
the old number was produced by a bug: a metallic path that was silently noise
made the 808 darker than it was ever meant to be. The separator that
disappeared was measuring the defect.

If the kits need more brightness distance, it belongs in `tone` and
`metalBase` per kit, or in the snare band, not in undoing the hat.

### And that last sentence is wrong — kit brightness is not mix brightness

**Measured 2026-08-12**, trying to separate Afro-lofi from Chillhop by giving its
kit a crisper hat. `tone` 6600 → 8400 with a shorter decay, which is
unambiguously a brighter hat, made the **mix darker**: high band (3–10 kHz)
80.4 → 79.6, centroid 2579 → 2411 Hz, and the pack moved *towards* the one it
was being separated from.

The mechanism is the level trim meeting the tape filter. Each kit voice is
trimmed to boom bap's energy for its role (`samples.ts`), and that happens before
anything downstream sees it. `warmth` then lowpasses the whole mix at about
4.2 kHz at the default. So pushing a hat's content above the filter's corner
spends its energy budget in a band the chain throws away, and the trim happily
certifies that the two hats have the same energy while one of them is inaudible.

What did work was `warmth` on the pack, which is the filter itself. **Kit
parameters decide what an instrument is; the pack's faders decide what survives
to the file.** Reach for the second when a *mix* measurement is the target.

## The pluck is only level-calibrated near the note it was calibrated at

**Measured 2026-08-12.** `PLUCK_MUTED` as a *bass* renders about 17 dB hotter
than the wavetable bass in 3–10 kHz and with 15 dB less relative energy under
120 Hz. It is not a dark, round bass with a bright top; it is mostly excitation
noise with a note somewhere in it.

`pluckBurst` sets a note's level by measuring the part of the burst that survives
a one-pole lowpass cornered at **twice the note frequency** — the right idea,
because only that part is still there after the loop filter has run. But the
divisor scales with the note. At MIDI 36 the corner is 130 Hz, so the burst is
divided by the energy under 130 Hz while the `brightness * (white - core)` half
of it, which is broadband, is left at whatever the division made it. Two octaves
down from where a pluck was auditioned is two octaves of drift in what its
velocity means.

This matters beyond the one voice: it is the shape of every level calibration in
the engine. Voices are trimmed at *a* calibration note (`voices.ts` §4), kits at
one hit, packs at one thirty-second render. A trim measured at one point on a
parameter is a trim that is only true at that point, and the failure is silent —
everything reports as equalised.

Nothing is broken for the voices as used today, because plucks are keys voices
and are played near where they were measured. Do not promote one to bass without
fixing the calibration first, and do not read a distance measurement that a
register change bought without asking which of these it came from.

## ffmpeg.wasm: three ways to get "failed to import ffmpeg-core.js"

**Measured 2026-08-12.** Self-hosting the encoder took three wrong turns, each
of which reports almost nothing. Written down because the next person will hit
them in the same order.

`next.config.ts` sets `Cross-Origin-Embedder-Policy: require-corp` so the tab can
measure its own memory, and under that policy a cross-origin script without CORP
headers does not load at all. So the core has to be served from this origin —
`scripts/copy-ffmpeg.mjs` puts it in `public/ffmpeg/` at build time. Then:

1. **A root-relative `classWorkerURL` resolves against `file://`.** `FFmpeg.load`
   builds the worker with `new Worker(new URL(classWorkerURL, import.meta.url))`,
   and after bundling `import.meta.url` is a `file://` URL. `/ffmpeg/worker.js`
   became `file:///ffmpeg/worker.js` and the browser refused it. Pass an absolute
   URL; it ignores the base.
2. **`worker.js` imports its siblings.** It is a module worker doing
   `import { CORE_URL } from "./const.js"`. Copying the one file leaves that
   pointing at a URL that does not exist, and the failure is *silent* — the
   request for `worker.js` sits pending forever, nothing reaches the console, and
   the page simply never finishes loading the encoder. Copy the whole ESM
   directory; it is 40 kB.
3. **The UMD core cannot be used at all.** `FFmpeg.load` always passes
   `{ type: "module" }`. A module worker has no `importScripts`, so `worker.js`
   falls through to `(await import(coreURL)).default` — and the UMD build has no
   default export. The error is `Error: failed to import ffmpeg-core.js` with
   nothing else in it. Use `@ffmpeg/core/dist/esm/`.

**And the file is mounted, not written.** `ffmpeg.writeFile` copies into the wasm
heap, which is a 32-bit address space; an hour of stereo WAV is 635 MB and would
not fit beside the encoder's own working set. `mount(WORKERFS)` exposes a `Blob`
and reads it lazily in blocks.

## Draw every random number, even the ones you throw away

**Found 2026-08-10, in the seed sigil.** Each of the mark's four rings decides
whether to appear and then draws its angle, sweep and weight from a shared
stream. Skipping the draws for a ring that is not kept means the next ring reads
the numbers that belonged to it, so adding or removing one ring silently changes
every ring after it — two seeds that differ only in whether their second ring
appears come out with completely different third and fourth rings, and no
parameter you can point at explains why.

Draw unconditionally, then filter. It costs nothing and it makes each decision
independent of the ones before it. The same reasoning is why a note's randomness
is keyed to its index rather than pulled from a running stream: a note the mixer
discards must not shift the noise every later note gets.
