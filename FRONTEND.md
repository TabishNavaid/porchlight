# Porchlight — frontend (self-contained handoff)

Save as `FRONTEND.md` in the repo root. Fresh session, `claude --model opus`, effort `xhigh`:

> Read FRONTEND.md and build it. Work through the milestones in order and stop at each checkpoint.

Assumes no prior conversation.

## 0. What Porchlight is

A website that generates lofi study music from scratch and renders it to audio files faster than realtime. Everything is synthesized in the browser from a seeded generative composer — no samples, no loops, no AI audio models. Users pick a vibe, press one button, and get a WAV they own outright, no attribution required. Nothing in it can be Content ID matched, and that licence position is the product's main advantage.

Static client-side Next.js app. No backend, no accounts.

Engine facts the UI depends on:

- Everything is a pure function of `(seed, bar)`. A track is fully described by a `TrackSpec` — seed, style, key, bpm, swing, faders — and the same spec always produces bit-identical audio in the same environment.
- Live playback runs through a Tone.js graph. There is no `<audio>` element and no media file during playback.
- Rendering is offline and chunked, roughly 19× realtime. A 60-minute track takes about three minutes.
- Existing pages: landing, studio, render queue, library, guide.
- `src/content/glossary.ts` is the single source of truth for all plain-language copy. Every control's tooltip and its guide entry read from it. Do not write UI copy that duplicates or contradicts it.

## 1. The problem

The current frontend reads as generic AI-generated app: rounded cards with 1px borders floating on a gradient, uniform spacing, controls as the primary surface. It looks like a settings panel for an audio engine, which is what it is, and that's the failure.

The product is a machine that makes tapes. It should look like an object, not a dashboard.

## 2. Direction

### The scene

A dark room at night with one warm light source. Not a black fashion editorial — the reference material for that look is cold, and this product is warm. Take from it: real material rather than flat fills, light that falls off across a surface, grain, type at a scale that commits, almost no chrome, one continuous surface instead of stacked boxes. Change the temperature: the light is a desk lamp, not a studio strobe.

### Palette

Near-black base with warmth in it, not neutral grey. Keep the existing accents and push them:

```
--void    #0D0A12   base, plum-black
--room    #171220   raised surface, barely distinguishable from void
--lamp    #F2CE7E   the light source. Warm yellow. Used sparingly and always as light, not fill
--sage    #8FBFA0   running / active state
--rose    #C79BC4   recording / kick lane
--bone    #EDE7DC   text
--dim     #8A7F9E   secondary text
```

The lamp colour should appear as a gradient falloff across surfaces, not as a solid button fill. That is the single biggest difference between this and the current look.

### Material

Every surface carries grain. A tiled SVG `feTurbulence` noise overlay at 3–6% opacity across the whole page, plus a large soft radial falloff from the top-right that never fully resolves to a hard edge. Flat `#171220` rectangles are what makes the current build look synthetic; the same rectangle with grain and a gradient reads as a physical panel.

Do this once, globally, as a fixed overlay with `pointer-events: none`. Not per component.

### Type

Fraunces for display, Space Mono for numerics and timecode, Karla for body — already loaded. What's missing is commitment to scale. The landing headline should be 90–140px with tight negative tracking. Numerics stay small and monospaced. Body text can be larger than a dashboard would use — 17–18px.

One display moment per page, maximum.

## 3. The seed sigil — build this

Every track has an eight-hex-digit seed. Nothing else in this category is deterministic, so nothing else can do the following: derive a visual mark from the same seed that generated the audio.

Same seed, same mark, forever. Two people who share a seed URL see the same sigil and hear the same music.

Implementation: a small SVG generator taking the seed and producing a mark from the same `mulberry32` used by the engine. Concentric arcs, node positions, and stroke weights driven by the seed's bytes; the style pack tints it. Deterministic, under 100 lines, renders anywhere.

Use it as the track's identity everywhere — library rows, the render queue, the share card, the file preview, the export description block. It gives the product a visual system that is genuinely its own rather than borrowed, and it costs almost nothing.

## 4. The 21st.dev player component

A vinyl-disc player component is available (`music-player-widget.tsx`) with a spinning disc, a spectrum visualiser called `ScalesMixer`, a RAF loop helper, and transport controls. Worth mining, but do not drop it in as-is. Three structural problems:

1. It uses `createMediaElementSource` on an `<audio>` element. Porchlight's live playback is a Tone graph with no media element. The analyser must tap `Tone.getDestination()` instead — connect a `Tone.Analyser` or a native `AnalyserNode` off the destination. If you wire the component's version and it silently produces no audio, this is why: `createMediaElementSource` reroutes the element through the graph and can only be called once per element.
2. It creates its own `AudioContext` for the transition blip. Porchlight already has one via Tone. Two contexts means two hardware streams, added latency, and on iOS the second one frequently fails to start. Reuse `Tone.getContext().rawContext`.
3. Its state model is a fixed playlist — next/prev/shuffle/loop over an array of track URLs. Porchlight generates infinitely and renders files. Shuffle and loop-mode are meaningless here; "next" means generate a new seed.

What to actually take: `useRafLoop`, the disc spin physics (velocity easing toward a target, momentum decay on pause, the directional burst on track change), and the `ScalesMixer` band-energy approach. Rewrite the rest around `TrackSpec`.

The disc itself is a good fit — it's a physical object, which is the direction — but replace the album-art image with the seed sigil so the spinning surface is the track's identity.

The user also has a video-player prompt to fold in. Ask for it before starting milestone 4 if it hasn't arrived.

## 5. Anti-patterns

Do not ship any of these. They are what "vibe coded" means and they are what the current build does.

- Cards with 1px borders floating on a gradient background
- The same border radius on every element
- `backdrop-blur` glass panels
- Gradient text
- Purple-to-blue or blue-to-cyan gradients anywhere
- Emoji in headings or buttons
- Sections built as centred heading + subhead + three-column feature grid
- Uniform vertical rhythm where every section has identical padding
- Icon-plus-label sidebar navigation
- Toast notifications in the corner
- Untouched shadcn defaults
- A hero that is text over a static image or a canned CSS animation

If a layout could be reused unchanged for a project-management SaaS, it is wrong for this.

## 6. Pages

### Landing

Opens with the engine running — audio-reactive visuals driven by a live `AnalyserNode` off the Tone destination, generating an actual track while the visitor reads. Not a video, not a canned loop. Muted until interaction, with an obvious unmute affordance.

The whole first viewport is that. No headline-subhead-two-buttons stack above it. The headline sits inside or below the visual, at display scale.

Below it, in order: what it is in one sentence; the licence position stated plainly (nothing sampled, nothing to Content ID, you own the output, no attribution); one button into the studio.

### Studio

Keep the loop strip — chord progression laid out flat, playhead sliding across, generated drum pattern for the current bar underneath. It's the strongest thing in the build. Give it more room and more contrast against everything else.

Everything else recedes. Faders become quiet monospaced rows, not cards. The seed sits with its sigil.

The playhead must be driven by `requestAnimationFrame` writing directly to a ref's style. Never through React state — 60fps re-renders will fight the audio thread.

### Render queue

Someone waits three minutes here. Make it worth watching: the waveform accumulating left to right across the full width, sections resolving as they complete, the loudness meter settling toward target, the sigil drawing itself in. Not a progress bar.

### Library

Rows, not a grid of cards. Each row: sigil, name, style, length, seed, waveform thumbnail, and the actions. One continuous surface with tonal separation between rows rather than borders.

### Guide

Quiet and readable. Long-form measure (65–75 characters), generous leading, minimal ornament. This page's job is comprehension, not personality. Content comes from `glossary.ts`.

## 7. Motion

One orchestrated page-load sequence, one hover behaviour, one render-progress treatment. Scattered independent animations are a tell.

Everything audio-reactive needs a static fallback under `prefers-reduced-motion` — a still frame, not a frozen animation mid-state.

## 8. Accessibility

Hard gate, not a nice-to-have. The existing suite runs in a separate browser test config; keep it green.

- WCAG 2.2 AA. Every control keyboard-operable with a visible focus indicator meeting contrast.
- All sliders remain real `<input type="range">` with associated `<label>`. No div-based sliders.
- Text contrast checked against the grained background, not the flat colour. Grain overlays reduce effective contrast and axe will not catch it.
- 24×24px minimum targets.
- Colour never the sole carrier of meaning — the drum lane needs shape or position differences alongside colour.
- Chord and section changes announced via a throttled polite live region.
- Render progress available as text, not only as a visual.

## 9. Performance

Do not ship the audio engine on first paint; it lazy-loads on interaction today and must stay that way. Lighthouse above 95 across all four categories, which the current build meets at 97–98.

The landing page's live audio is the risk here. Load the engine after first paint, start silent, and begin generating on idle.

## 10. Milestones

Stop after each and report in two or three sentences.

1. Global material layer — grain overlay, lamp falloff, palette tokens, type scale. Applied to existing pages with no layout changes. This alone should visibly change the character.
2. Seed sigil generator, plus its use in library and studio.
3. Landing rebuild with the live audio-reactive hero.
4. Studio: loop strip promoted, controls receded, disc component adapted per §4.
5. Render queue as a watchable process.
6. Library and guide.
7. Accessibility and performance pass. Four parts:
   - Text contrast re-measured against the composited grain and lamp, not the flat token, on every rebuilt page.
   - Lighthouse re-run against a production build with the landing page's idle render actually running.
   - Idle states that read as faults — em-dashes and dashed-out gauges — replaced with what has not happened yet.
   - A keyboard pass by hand: skip link, focus order, visible ring on every control, no traps.

## 11. How to work

Deliver what this document asks, at the scope it intends. Make routine judgment calls yourself and check in only where different readings would produce materially different work. If something here is wrong or a better approach exists, say so in a sentence and continue rather than quietly substituting your own plan.

Do not add verification passes or separate review steps beyond the tests each milestone calls for.

Delegate to a subagent only for large, genuinely independent tracks of work. Do not delegate anything finishable in a handful of tool calls, and do not spawn subagents to check your own work. Keep counts low.

Before the first tool call, say in one sentence what you're about to do. Brief updates only on important findings or changes of direction. Lead each milestone report with the outcome.

Take a screenshot of each page after each milestone and attach it.

Commit per milestone with short conventional-commit messages.

## 12. Scope

Out of scope here: the audio engine, the voice architecture, style packs, export formats. Visual and interaction work only. If a UI requirement needs an engine change, say so and leave it.

Permanently out of scope: accounts, backend, database, payments, mobile app, social features.
