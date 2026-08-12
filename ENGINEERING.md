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
Those are about a check that cannot fail. The five below all failed or passed
perfectly well; they were answering about something else. Every one was found by
a result that made no sense, not by a failing test.

| The check | The wrong artifact it measured |
|---|---|
| Browser suite reusing whatever answered on its ports | A **dev server** — unminified, dev overlay in the DOM, gating a build that does not ship |
| Readiness probe on the suite's own port | A **leaked server** from an interrupted run: the spawn failed to bind and the stranger's 200 was accepted |
| Voice level calibration against a reference constant | A **guessed constant**, low by an order of magnitude, so every gain hit the clamp floor while the printed table read as equalised |
| Gate build into a directory a server was reading | A **stale build**: the previous commit's markup, reported as a successful compile |
| `register`, threaded through spec, URL and composer | An **ignored parameter**: `spreadVoicing` takes a `center` and does nothing with it, so three registers returned identical notes |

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
