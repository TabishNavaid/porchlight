# Porchlight v2 — public release spec
Continuation of `SPEC.md`. The engine works; this turns it into something a stranger can open, understand in thirty seconds, and get a usable track out of — and something a contributor can extend without touching the audio code.
Before starting: connect the 21st.dev MCP server so you can pull real components rather than approximating them. Use it for motion primitives, shaders, gradients, and interaction patterns only. Do not adopt the shadcn/Radix base layer as the design system — see §5.
---
## 1. Correction to v1
The peak-memory target of 100 MB was wrong and I'm withdrawing it. A finished `OfflineAudioContext` retains every node it created, that memory sits outside the JS heap so it applies no collection pressure, and there is no way to release it short of an AudioWorklet rewrite. The property that actually matters is the one already proven: peak arrives in the first fifth of a render and stays flat whether the track is 20 minutes or 40.
New target: **peak memory is bounded and does not grow with track length.** Measure it, state the number in the README, move on. Do not build the AudioWorklet.
Also from v1, still open and blocking release:
- Nobody has clicked the real folder picker. Do that first.
- Nobody has listened to a full track. Do that second, before writing any new code. Specifically listen at section boundaries, and A/B the JS wavetable keys voice against an FM voice on the same seed and same eight bars. If the wavetable sounds thin, keep both and make timbre selectable rather than treating the optimisation as settled.
---
## 2. The shape of the release
Three audiences, one product:
- **Someone who wants music now.** Picks a card, presses one button, gets a file. Never sees a fader. Never learns what a filter is.
- **A YouTuber or streamer.** Needs specific lengths, stems, loop-safe exports, and an unambiguous licence they can paste into a video description.
- **Someone who wants to tinker.** Full studio, seeds, chord banks, and the ability to write a new style pack and open a PR.
The failure mode to design against is a product that serves the third audience and makes the first two feel unqualified.
---
## 3. Styles — the big structural change
Right now "mood" means a chord bank, and every track sounds like the same genre with different chords. That is the single biggest limit on the product. Introduce a **style pack** layer above moods.
A style pack owns everything that makes a genre recognisable:
```ts
interface StylePack {
  id: string;
  name: string;
  blurb: string;                    // one plain sentence, no jargon
  tempo: { min: number; max: number; default: number };
  feel: "swung16" | "straight" | "halftime" | "shuffle" | "bossa" | "free";
  swingDefault: number;
  kit: KitSpec;                     // which drum voices, their character, their pattern grammar
  instruments: InstrumentSpec[];    // which voices play chords, bass, melody, texture
  moods: MoodBank[];                // chord banks valid for this style
  density: { drums: number; melody: number; texture: number };
  fx: FxProfile;                    // filter curve, reverb size, saturation, wow depth
  arcBehaviour: ArcSpec;            // how sections evolve in this style
}
```
Ship at least fourteen. Every one keeps the lofi core — tape character, rolled-off highs, timing imperfection, surface noise — but the rhythm, instrumentation and harmony change genuinely. These are not presets over one engine; the drum grammar and voice set differ.
| Style | Tempo | Feel | Character |
|---|---|---|---|
| Chillhop | 70–85 | swung 16ths | The default. Rhodes, upright bass, dusty boom bap. |
| Café Jazz | 90–110 | swung, halftime feel | Brushed kit, walking bass, piano comping, more chord movement. |
| Lo-fi House | 110–122 | straight | Four-on-the-floor, filtered stabs, shuffling closed hats, no melody. |
| Drift | 50–65 | free | No drums or a single soft pulse. Long pads, no melody, for sleep. |
| Bossa | 120–140 | bossa clave | Nylon guitar, rim clicks, shaker, maj7/m7 vocabulary. |
| Halftime | 130–150 | halftime | 808 sub, rolling hats, sparse keys, wide space. |
| City Pop | 85–100 | straight 16ths | Chorused electric piano, major 7ths, the most melodic style. |
| Felt Piano | 60–75 | free | Piano and room tone only. No drums, no bass. Neoclassical. |
| Chiptune | 80–95 | straight | Square and triangle voices, noise snare, run through the same tape chain. |
| Drone | none | free | No pulse. Evolving pads and granular texture. |
| Afro-lofi | 108–115 | syncopated | Log drum, shaker, off-grid percussion, modal harmony. |
| Atmospheric DnB | 165–175 | breakbeat | Chopped break, sub bass, jazz pads. Halftime perception at double tempo. |
| Soul | 70–85 | swung | Organ, gospel voicings, richer extensions, more voice movement. |
| Haze | 70–80 | swung | Detuned guitar-like pads, heavy reverb, tape saturation. Shoegaze-adjacent. |
**Style packs are data, not code.** A contributor adds `src/styles/packs/whatever.ts` conforming to `StylePack`, registers it in the index, and it appears in the UI with no engine changes. This is the whole open-source extension story — say so in `CONTRIBUTING.md` and include a fully-commented template pack.
Each pack needs a test asserting it renders 16 bars without silence, without clipping, and within its declared tempo range.
---
## 4. Vibes — the zero-knowledge entry point
Above styles, a layer of **vibes**: named use cases that resolve to a complete `TrackSpec`. This is what most people will use and it should be the first thing on the page.
Ship at least twelve, each a card with a name, a one-line description in ordinary language, and a live 15-second preview on hover or tap:
Deep focus · Sleep · Morning routine · Coding · Rainy study · Reading · Late night drive · Café ambience · Gaming background · Vlog b-roll · Winding down · Long stream
A vibe card resolves to style + mood + tempo + arc + ambience + length. Picking one and pressing the button must produce a finished file with zero further decisions. Every vibe also has a "adjust this" affordance that opens the studio pre-loaded with its settings, so the simple path is a door into the deep path rather than a dead end.
---
## 5. Frontend direction
The brief is: does not look like a B2B SaaS dashboard.
**What that rules out.** Card grids with 1px borders and 8px radii. A left sidebar with icon-plus-label nav. Muted grey-on-white with a single blue accent. Inter at 14px everywhere. Toast notifications in the corner. Any layout where the primary surface is a settings panel. This is the default shadcn shape and it is what you will produce if you pull components from the registry uncritically.
**What to build instead.** The product is a machine that makes tapes. Lead with the object, not the controls. Concretely:
- The landing page opens with the thing running. Audio-reactive, on load, before any explanation — a visual driven by the actual analyser output, not a canned animation. This is the whole hero. No headline-plus-subhead-plus-two-buttons above it.
- Type carries the personality. Keep Fraunces for display and Space Mono for numerics from v1; both are unusual enough to not read as a template. Set a real scale — the display face should appear at a size that would be uncomfortable in a dashboard.
- Vibe cards are not cards. They are objects with weight: large, tactile, with the preview audible on hover and a visible state change when playing. Consider a horizontal shelf you scrub through rather than a responsive grid.
- Motion is orchestrated, not scattered. One page-load sequence, one hover behaviour, one render-progress treatment. Pull these from 21st's motion primitives and shader collections, then restyle them into the palette — the value there is the interaction physics, not the visual defaults.
- Render progress is the second most important visual moment after the hero. Someone is waiting three minutes. Give them something worth watching: the waveform accumulating, sections resolving as they complete, the loudness meter settling. Not a progress bar.
Keep the v1 palette direction — dusk plum-indigo, sage for running, lamp yellow for the playhead, bone for text — but push it further than v1 did. Spend the boldness on the hero and the loop strip; keep the queue, library and guide quiet.
Everything must survive the accessibility gate in §8. Audio-reactive visuals need a static fallback under `prefers-reduced-motion`.
---
## 6. Export — what creators actually need
- **Formats.** WAV (primary), MP3 320kbps, and MP4 with a still image, via ffmpeg.wasm. FLAC if it's cheap.
- **Lengths.** 3, 10, 20, 30, 45, 60, 90 minutes and 3 hours. The 3-minute option exists for previewing a seed before committing to an hour.
- **Loop-safe export.** A mode that renders a track whose end joins its start with no discontinuity — crossfade the tail into the head, fold in the reverb tail that would otherwise be cut off, and verify the wrap with the same seam comparison used at chunk joins. Essential for background video that repeats, and the first thing to build (§10).
- **A video loop.** A short seamless MP4 of the seed's own sigil, tinted by its pack, to run under the audio. Same seed, same mark, same music. Nothing sample-based can offer this, which is why it is in the build order rather than in a wishlist (§10 step 9).
- **Stems.** Separate WAVs for drums, keys, bass, and ambience. This is the single feature that makes video editors adopt a tool, because it lets them duck one layer under a voiceover.
- **Chapter markers.** A `.txt` of timestamps at section boundaries, formatted for a YouTube description.
- **A description block.** Auto-generated text the creator can paste: track name, seed, style, length, and one licence sentence. Include a "copy" button.
- **Batch metadata.** Twenty rendered tracks means twenty description blocks and twenty chapter files written into the output folder next to the WAVs, not twenty visits to the library to copy them by hand (§10 step 8).
- **Provenance JSON** alongside every file, as in v1, plus the engine version and style pack version so an old track can be reproduced after the engine changes.
**Licence.** Code MIT. Generated audio released with no rights reserved — the user owns the output, no attribution required, commercial use fine, including monetised video. State this in the guide, the README, and the description block, in the same words each time. It is the product's main advantage over every sample-based alternative and it should be impossible to miss.
---
## 7. Writing
Every string in the product is design material. The bar is that a person who has never opened music software understands every word without looking anything up.
- No jargon without an immediate plain definition in the same sentence.
- Describe what someone will hear, not what a control does technically.
- Second person, present tense, short sentences. No marketing voice, no exclamation marks.
- If something is subtle, say it's subtle. If a control barely matters, say that too.
- Errors say what happened and what to do. Empty states invite an action.
- One name per thing, everywhere. The button that says "Make the track" produces a status that says "Making the track" and a result that says "Track made."
The v1 glossary (41 entries) extends to cover every style, every vibe, stems, loop-safe, LUFS, and the licence. It remains the single source of truth feeding both tooltips and `/guide`.
Add to `/guide` a short section per style explaining, without jargon, what makes it different and when you'd pick it.
---
## 8. Quality gates
- axe-core clean on every page, WCAG 2.2 AA, keyboard-operable throughout, visible focus, reduced-motion respected, 24×24 minimum targets, colour never the sole carrier of meaning.
- Lighthouse above 95 on all four categories. Do not ship the audio engine on first paint; lazy-load it on interaction as v1 does.
- Every style pack passes its render test.
- Determinism holds across engine versions for a pinned set of reference seeds — add a fixture test with checksums so a refactor that silently changes the music fails CI.
- Loop-safe exports pass the seam test at the wrap point.
---
## 9. GitHub readiness
- `README.md`: what it is in two sentences, an animated GIF of the studio running, a 60-second quickstart, the licence position stated plainly, and the measured numbers (render speed, LUFS accuracy, memory ceiling). About a page.
- `CONTRIBUTING.md`: how to add a style pack, with the commented template. Make this the headline contribution path.
- Issue templates, a demo link, and screenshots of the studio and the render queue.
- A short `ENGINEERING.md` covering the three v1 findings — the throttled `Tone.Offline` yield, Chrome's per-quantum cost for finished source nodes with the measured quadratic, and `Tone.LFO`'s inverted phase convention. Each with the numbers that proved it. This is the file that makes the repo interesting to other developers rather than just usable.
---
## 10. Build order
Stop after each and report in two or three sentences.
**Steps 1–3 are done.** The folder picker was clicked by hand and a full track listened to; the style pack layer landed with Chillhop as the reference pack; the remaining thirteen shipped and were then measured pairwise, so "fourteen styles" is a claim with a number behind it rather than fourteen entries in a registry. `docs/ENGINE-STATE.md` carries the numbers.
**Export moved ahead of vibes.** Export is what stands between this and publishing: a track that cannot be looped, cannot be turned into an upload and cannot be captioned is not a finished product however many styles it has. A vibe card is a better front door onto something that already ships than onto something that does not, so it comes after.
4. ~~**Loop-safe export.**~~ **Done.** `spec.loopSafe` renders a file whose end joins its start: the material after the loop point is folded back over the head across a whole number of bars, so the wrap is two samples that were adjacent in one continuous render and the reverb of the ending carries over the beginning. The join is placed by `planLoop`, which searches backwards from the requested length for a spot with no fill, no drop-out and no section change at either end. `tests/loop.test.ts` verifies it. Two things worth carrying forward: a loop-safe track holds one tempo, because two ends at different tempos cannot be run over each other; and a sample-step measurement at the wrap **is not on its own a gate** — see the test's header.
5. ~~**MP4 with a still image, via ffmpeg.wasm.**~~ **Done.** "Make an MP4" in the library writes the video next to the WAV. The encoder is 31 MB and is loaded on that click, never with the page; it is served from this origin because `require-corp` will not load it from a CDN. The audio is *mounted* rather than copied, which is what makes long tracks possible — measured on the bench, **an hour encodes in 284.9 s, 12.6× realtime, 635 MB of WAV into 87.7 MB of MP4** with `moov` at the front. The still defaults to the track's own seed sigil at 1920×1080 on the dusk ground, which is the generator step 9 animates; a supplied image replaces it.
6. ~~**Chapter markers.**~~ **Done.** One per section, `0:00` first, in `src/render/metadata.ts`. The three rules YouTube enforces silently — first at zero, at least three, at least ten seconds apart — are checked and *reported* rather than written out to be ignored. Labels are part numbers, not chord banks: a `gentle` arc never changes bank, so an hour first came out as seven chapters all reading "Late Library".
7. ~~**A description block.**~~ **Done.** Name, style, key, tempo, length, the seed and what it means, and the licence. The licence sentence is not written there at all — it is `GLOSSARY_BY_ID.licence.short`, because §6 asks for the same words in three places and the only way three copies stay identical is for there to be one. Copy button in the library. `spec.packId` was added for it: the block should say "Chillhop", and until then the only way to recover that was to guess the pack back from a kit and a feel.
8. ~~**Batch metadata.**~~ **Done.** Every job now writes three files: the WAV, the `.json` for the machine, and a `.txt` for the person, holding the description and the chapters ready to paste. Twenty tracks means twenty descriptions with no visits to the library. `tests/queue.test.ts` reads the folder back and checks all three.
9. **Video loop generator.** The piece nothing else in this space can do: the seed sigil rotating slowly, tinted by its pack, over the dusk palette, exported as a short seamless MP4 that loops under the audio. Same seed produces the same mark and the same music, which is a real hook and not a feature list item. `src/components/SeedSigil.tsx` is the visual system; the encode is step 5's. The clip's own loop has to be seamless on the same terms as step 4 — a whole number of turns, no frame at the wrap that is not also a frame in the middle — and the file has to stay small enough that downloading it is obviously worth it.
10. **Stems.** Separate WAVs for drums, keys, bass and ambience. Genuinely useful to video editors, who use them to duck one layer under a voiceover — and not needed to publish a channel, which is why it sits after the video loop rather than inside the export run.
11. Vibes layer and the one-button path.
12. Frontend rebuild against §5, including the audio-reactive hero.
13. Guide and glossary extension.
14. Accessibility, performance, determinism fixtures.
15. GitHub polish: README, CONTRIBUTING, ENGINEERING, demo deploy.
---
## 11. How to work
Deliver what this spec asks, at the scope it intends. Make routine judgment calls yourself; check in only where different readings would produce materially different work. If something here is wrong or a better approach exists, say so in a sentence and continue rather than quietly substituting your own plan.
Delegate to a subagent only for large, genuinely independent tracks — the thirteen style packs and the guide content both qualify. Do not delegate anything finishable in a handful of tool calls, and do not spawn subagents to check your own work. Keep counts low.
Before your first tool call, say in one sentence what you're about to do. Give brief updates only on important findings or changes of direction. Lead each milestone report with the outcome.
Match document length to what the task needs. No filler, no redundant summaries, no boilerplate.
Commit per milestone with short conventional-commit messages.
---
## 12. Out of scope
No accounts, no backend, no database, no payments, no mobile app, no AI music model, no social features, no AudioWorklet rewrite. If one seems necessary, say why in a sentence and leave it out.