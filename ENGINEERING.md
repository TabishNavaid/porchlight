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
