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

## A verification path that cannot fail is not verification

**Found 2026-08-10, on the landing hero.** The hero renders a passage offline to
drive its visual. The `catch` around that render set the same status as the
success path, so a dead engine and a working one produced identical UI, and the
canvas sat still while the status text said everything was fine. It took a
detour through the wrong hypothesis — that the animation loop was broken — to
notice that the two outcomes were indistinguishable by construction.

The rule: if a fallback renders the same thing as success, it is not a fallback,
it is a way to lose information. Either surface the failure or log it. The same
mistake shows up as a test that passes whether or not the code under it works —
the fill-window test that read identically at one beat and sixteen, and the
first seam test written for the mixer overhang, which passed with the bug
deliberately reinstated.

A related trap, from measuring the sigils: a measurement taken in a hidden
browser tab reports no animation, because `requestAnimationFrame` does not run
there at all. Check `document.visibilityState` before concluding that something
static is broken.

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
