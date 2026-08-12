# Porchlight — frontend state

Where the visual rebuild landed, what it measures, and what is knowingly left.
Written at the end of `FRONTEND.md` milestone 7. Read `FRONTEND.md` for the
intent; this is the record of what happened to it.

---

## 1. Built

All seven milestones are in. One commit each, except the sigil which took three.

| # | Milestone | Commits |
|---|---|---|
| 1 | Global material layer — grain, lamp falloff, palette tokens, type scale | `95118e3` |
| 2 | Seed sigil, plus its use in library and studio | `3905bb1`, `34fba98`, `f43523e` |
| 3 | Landing rebuild with the live audio-reactive hero | `42bf026` |
| 4 | Studio in three tiers, disc adapted per §4 | `2c28dc2`, `943339f` |
| 5 | Render queue as a watchable process | `1656405` |
| 6 | Library rows and the reading guide | `2904b32` |
| 7 | Accessibility and performance pass | `1d694a1` |
| 8 | Catch-up pass: style shelf, composition, export surface, pack tints | this one |

## 1a. What milestone 8 changed

Everything after milestone 6 was engine work with UI bolted onto it, and it
showed: a toggle placed "next to Length", a button "following the existing
pattern". Four things were designed rather than fitted.

**The style pack is the studio's primary choice.** Fourteen packs had no
representation at all — the studio still offered eight chord banks as though a
bank were a style. `PackShelf` is a horizontal shelf of plates, each with the
pack's own tinted sigil, its name and `pack.blurb` — the same sentence the
description block pastes under a video, so the words a person chooses on are the
words they ship. Real radios underneath, so arrow-key navigation and
focus-scrolling come free. The chord bank is now secondary and offers only the
banks the selected pack owns.

**The composition is visible.** `kitId`, `feel`, `voicing`, `register` and
`fxId` were spec fields with URL parameters and no control anywhere, which is
the "knob that turns and does nothing" failure inverted — five knobs that do
everything and cannot be turned. They are five rows under *How it is built*,
downstream of the pack by construction: picking a pack sets all five, changing
one says "Changed from Chillhop" and offers the way back.

**Export is one surface.** Length, format, how many, loop-safe, and — the part
that kept being left to the library — *what lands in the folder*, listed before
the button rather than discovered after it.

**The sigil is tinted by pack**, clearing the TODO that had been waiting on the
pack layer. Fourteen tints chosen by farthest-point search inside the measured
band of the original eight, **8.2 ΔE00 apart at the closest against their 6.5**,
with Chillhop keeping the lamp. `tests/sigil.test.ts` holds that floor.

### The shelf cost two Lighthouse points, and got them back

Fourteen plates is **328 DOM elements**, 646 to 974, and nine of them are off the
side of the shelf at any moment. Measured against the same build without them:
studio performance **96 → 94**, largest paint 2.7 s → 2.9 s. That is the page's
own budget spent on marks nobody has scrolled to.

`content-visibility: auto` with `contain-intrinsic-size` on each plate lets the
browser skip layout and paint for the ones outside the scroller. Studio is back
to **95–96** with largest paint at 2.7 s and the DOM unchanged at 974. Nothing
about what is drawn changed; only when.

### Two more strangers on two more ports

`scripts/shots.ts` screenshotted an unrelated Next app that took port 3000 after
the dev server died, and wrote a full page of somebody else's 404 to
`studio.png` without complaint. `npm run lighthouse` failed outright because
its port, 3100, was held by a desktop app's helper process.

That is the same fault as the browser suite gating against a stranger, in two
more places, and the same fix: `shots.ts` now checks the page title says
Porchlight before photographing anything, and refuses with the port in the
message. The Lighthouse script takes `LIGHTHOUSE_URL`, which is how it was run
here. Three surfaces have now trusted a port they did not create.

## 2. Measured

Production build, `next start`, 1280×900, on the machine this was developed on.
Re-measure before trusting any of it on other hardware.

| What | Result | How |
|---|---|---|
| Lighthouse, five pages | performance 95–97, accessibility / best-practices / SEO 100 | `npm run lighthouse` |
| Text contrast against composited grain | **585 runs**, worst **5.73:1** against a 4.5 threshold | `npm run contrast` |
| axe-core, WCAG 2.2 AA + best-practice | 0 violations across five pages | `npm run test:browser` |
| Focus indicators | 106 focusable controls, all with a ≥2px visible ring | hand pass, §6 below |

Studio performance sits at **95**, which is the threshold rather than comfortably
above it, and it moves by a point between runs on the same build. Re-measure
before adding anything else to that page.

Landing-page Total Blocking Time is **50 ms**, down from 1,910 ms before this
milestone. That is the single number worth watching if the hero changes.

## 3. What milestone 7 changed

### The gate was measuring the wrong thing

`tests/app-server.ts` reused any server already listening on 3000 or 3100. When
that was a `next dev` server — the usual case while working — the accessibility
suite silently gated against a dev build: unminified, different CSS delivery,
Next's dev overlay in the DOM. It reported green either way.

It now probes for a dev server, steps past it, and builds its own production
server into `.next-test` (`PORCHLIGHT_DIST_DIR`, wired through `next.config.ts`),
so a build here cannot land under a running dev server. It logs which artifact it
measured. `ALLOW_DEV_ENV=1` still allows gating against dev, but has to be said
out loud.

Verified by injecting an unlabelled input: `1 failed | 8 passed`, naming the rule
and the node. A gate that has never been seen to fail is not known to work.

Two more of the same fault turned up while working, both found because the suite
started failing against code that no longer existed:

- **A leaked server squatting on the suite's own port.** `next start` is forked
  by `npx`, and `stopServer` was signalling only the parent, so an interrupted
  run left a server on 3457. The next run's spawn failed to bind, `waitFor` saw
  the *stranger* answer 200, and the suite gated against a two-commit-old build
  while reporting nothing unusual. The port is now checked before spawning and
  refused if taken, and the server is started detached so teardown can signal
  the whole group.
- **A poisoned Turbopack cache.** A build into a directory a server was reading
  produced the previous markup and reported success. The dist directory is now
  removed before every gate build.

Neither was caught by a test. Both were caught by the failure not making sense —
which is the argument for gates that say what they measured.

### Contrast is measured, not computed

`scripts/contrast-check.ts` is new. axe derives a background by walking the style
chain, which cannot see the grain tile at 0.045 opacity or the two lamp radials —
neither is in any element's own background. So this makes every glyph transparent,
photographs each page a screenful at a time, and samples the pixels actually
painted behind each run of text, keeping the worst sample rather than the mean.

Three things had to be fixed before its numbers meant anything, and all three
first showed up as false failures:

- SVG `<text>` paints through `fill`, not `color`. Reading `color` reported the
  pipeline diagram's seven labels at 1.00:1.
- A `fullPage` capture paints the viewport-fixed grain once across the whole
  document. It has to be a screenful at a time.
- Sampling the element's box counts the element's own border and any decorative
  child — a button's `aria-hidden` status dot, filled with the label's own
  colour — as background. It samples text-node ranges now.

### The skip link did not skip

Two defects, neither visible to axe, both found by hand:

- `focus:not-sr-only` never won. Tailwind's utility and the hand-written
  `.sr-only` in `globals.css` are both single-class selectors, and `.sr-only` is
  later in the sheet. The link stayed 1×1 while focused, so a keyboard visitor
  tabbed onto a target they could not see. Fixed with `.skip-link:focus`, which
  outranks both on specificity rather than order.
- `#main` was a `<div>` with no `tabindex`, so activating the link scrolled but
  left focus where it was, and the next Tab went back into the nav. Now
  `tabIndex={-1}`.

Covered by a regression test in `tests/a11y.test.ts`.

### Idle states read as faults

The render stage showed `−−.−` for loudness and an em-dash for written audio.
Underneath that was a dead ternary — `done ? null : null` — so a *finished*
track showed the placeholder next to the caption "measured in the finished
file". The queue never put the measured loudness on the job at all; it only
reached `LibraryTrack`.

`RenderJob.integratedLufs` is now set on completion, the finished state shows the
real number, and the two idle readouts say `not measured yet` and `0 of 30 min`.
The caption follows the number rather than the status, so a job rendered before
this change reads "not recorded for this render" instead of contradicting itself.

### The landing hero was costing 1.9 seconds of blocking

The hero rendered a passage offline to drive its visuals. Web Audio has no
Worker, so that work can only happen on the thread that handles input — the cost
is not removable, only movable. Starting it on the first idle callback put all of
it inside the window that decides whether the page feels responsive.

The first fix moved it: fewer bars, chunked with yields, delayed past the
measurement window by a `PREVIEW_DELAY_MS` constant. That bought the score at the
price of a hero that sat still for the first four seconds — a trade, not a fix.

The second fix removed the trade. The visuals consume a few hundred numbers, and
the engine is a pure function of the seed, so the opening passage is the same on
every machine and every visit. `scripts/hero-timeline.ts` renders it once, ahead
of time, measures the band energies with the same `bands.ts` the browser uses,
and writes them to `src/content/hero-timeline.ts` as a byte per band per frame —
484 frames, 16 seconds, 3.8 kB of base64. The hero unpacks that on its first
render and animates from frame one at no cost. `PREVIEW_DELAY_MS` is gone.

The engine now runs in the tab only when someone presses "A different one",
which is a gesture and a reasonable moment to spend a thread. That render is
still chunked a bar at a time — and so is the generator, deliberately, so the
small energy dip at each bar join is present in both and the visuals do not
change character when the seed does.

## 4. Stated decision: the precomputed hero timeline against §6

`FRONTEND.md` §6 asks the landing hero for the engine running, "not a video, not
a canned loop". Shipping a precomputed band-energy timeline is close enough to
that line to write down rather than leave implicit.

What is shipped is not a recording and not a designed loop. It is 484 frames of
band energy measured from a real render of a real seed, by the same code path
that measures the live one — `bands.ts` is shared between the browser and the
generator for the same reason `graph.ts` is shared between the studio and the
renderer. Nothing about the visual is authored. Regenerating it is one command
and the engine's own output decides the result.

What it does give up is that the first passage a visitor sees was not computed
on their machine. The moment they interact — "A different one", or play — the
engine runs in the tab and everything after that is live. The judgement is that
a hero which moves immediately and costs nothing is worth more than the purity of
having computed a known answer locally, and that the alternative on offer was not
"live from frame one" but "still for four seconds, then live".

If that reads as the wrong call: delete the `HERO_SEED` early return in
`useHeroAudio.ts` and the engine renders the opening passage in the tab again.
Expect TBT back around 1.9 s, or a delay constant to hide it.

## 5. Known trade-offs

These are choices, not oversights. Each is a named constant or a one-line change
if you disagree.

- **Four bars, not eight.** The visual loop repeats about twice as often.
- **A seam every bar in the band energies.** Chunking gives each bar no
  pre-roll, so the reverb tail from the previous bar is missing at each join —
  a small energy dip four times per loop, in the shipped timeline and the live
  one alike. Fixing it properly means pre-roll in `renderBars`, which is engine
  work and out of `FRONTEND.md` scope (§12).
- **The shipped timeline was measured under `node-web-audio-api`.** Per
  `ENGINEERING.md`, that polyfill and Chrome disagree by about −49 dBFS at a
  handful of window-boundary samples. Inaudible, and far below what a band
  average at thirty frames a second can show, but it is why the shipped numbers
  and a live re-render of the same seed are not bit-identical.
- **Contrast is checked for text only.** Non-text contrast — the 3:1 rule for
  control boundaries and meaningful graphics — is not covered by
  `contrast-check.ts`. The slider track was reasoned about by hand in
  `globals.css`; nothing verifies it.
- **`tsconfig.json` carries `.next-test` include globs.** `next build` writes
  them on every test build; committing them keeps the tree clean afterwards.

## 6. How to re-run any of it

```bash
npm run test:browser   # axe + keyboard gates, builds its own production server
npm run contrast       # composited-pixel contrast, exits nonzero on a miss
npm run start:test     # build and serve a production copy on 3200
npm run hero:timeline  # regenerate the landing hero's shipped band energies
npm run lighthouse     # needs a server; LIGHTHOUSE_URL=http://localhost:3200
```

The keyboard pass was run by hand and is not fully automated. What was checked,
per page: Tab from the document start reaches the skip link; the link is visible
and moves focus into `#main`; every focusable control shows a ≥2px ring under
`:focus-visible`; no traps. If you repeat it in a browser pane, check
`document.hasFocus()` first — a pane without OS focus makes `:focus` fail to
match and every result meaningless.

## 7. Not done here

Out of scope for `FRONTEND.md` and still open: the audio engine and voice
architecture (`VOICES.md`, milestone 4 onward) and everything from `SPEC-V2.md`
§10 step 4 onward — the export expansion (loop-safe, MP4, chapters, description
block, stems), the video loop generator, and the vibes layer. The style packs are
done; the vibes layer now comes after export rather than before it.

The video-player prompt that was mentioned but never arrived is answered by §10
step 9: the thing to play is a loop of the seed's own sigil.
