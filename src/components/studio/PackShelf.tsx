"use client";

import { useEffect, useRef } from "react";

import { SeedSigil, sigilTint } from "@/components/SeedSigil";
import { PACKS } from "@/styles";

/**
 * Fourteen styles, as a shelf you push through rather than a list you read.
 *
 * The pack is the primary creative choice in the product and it had no
 * representation at all — the studio still offered eight chord banks as though
 * a bank were a style. Fourteen is past the length where a radio column is
 * browsable: it becomes the tallest, densest thing on the page and outranks the
 * loop strip, which is exactly the failure §4 of the studio rebuild was fixing.
 *
 * So it is horizontal, and each plate carries the three things somebody chooses
 * on: the pack's own tinted sigil, its name, and one plain sentence. The sentence
 * is `pack.blurb` — the same copy the description block pastes under a video, so
 * a person reads the same words choosing it and shipping it.
 *
 * Real radios underneath. That is not a compromise: a radio group gives arrow-key
 * navigation between plates for nothing, and focus scrolls the shelf natively, so
 * the keyboard path through fourteen options needs no code of its own.
 */
export function PackShelf({
  value,
  seed,
  onChange,
}: {
  /** The selected pack's id, or undefined for a spec that belongs to none. */
  value: string | undefined;
  /** The current seed, so each plate shows the mark this style would make. */
  seed: number;
  onChange: (packId: string) => void;
}) {
  const shelf = useRef<HTMLDivElement | null>(null);

  /**
   * Bring the selected plate into view, on the shelf only.
   *
   * Chillhop is the default and the thirteenth of fourteen, so the studio
   * opened showing Bossa with the selection off-screen to the right: the one
   * thing the surface exists to communicate was the one thing not visible.
   *
   * `scrollLeft` rather than `scrollIntoView`, because the latter walks up and
   * scrolls every ancestor that can move — including the page, which would
   * yank someone away from the loop strip on load to show them a control they
   * had not asked about yet.
   */
  useEffect(() => {
    const container = shelf.current;
    if (!container) return;
    const selected = container.querySelector<HTMLElement>("input:checked")?.closest("label");
    if (!selected) return;
    const middle = selected.offsetLeft - (container.clientWidth - selected.offsetWidth) / 2;
    container.scrollTo({ left: Math.max(0, middle), behavior: "auto" });
  }, [value]);

  return (
    /*
      `min-w-0` on the fieldset is load-bearing, not tidying.

      A `fieldset` carries `min-inline-size: min-content` in every browser's
      default stylesheet, so it refuses to shrink below the intrinsic width of
      its contents — and its contents here are a 3,485px row. The scroll
      container inside it never got the chance to scroll: the whole document
      widened to 3,589px against a 1,280px viewport instead, which put the page
      into horizontal overflow and painted the studio as a black slab.
    */
    <fieldset className="min-w-0">
      <legend className="sr-only">Style pack</legend>
      {/*
        One scrolling surface with tonal separation between plates, rather than
        fourteen bordered cards at one elevation. The selected plate is lit —
        the lamp falls across it — and the rest sit on the room tone.
      */}
      <div ref={shelf} className="-mx-5 w-[calc(100%+2.5rem)] overflow-x-auto px-5 pb-2">
        <div className="flex min-w-max snap-x snap-mandatory gap-px">
          {PACKS.map((pack) => {
            const selected = value === pack.id;
            const tint = sigilTint(pack.id, seed);
            return (
              <label
                key={pack.id}
                className={[
                  "group relative flex w-[15.5rem] shrink-0 cursor-pointer snap-start flex-col gap-3 p-5",
                  "transition-colors duration-200",
                  selected ? "bg-room" : "bg-room/25 hover:bg-room/50",
                ].join(" ")}
                /*
                  Fourteen plates is 328 DOM nodes, and nine of them are off the
                  side of the shelf at any moment. Measured, that cost the studio
                  two Lighthouse points — 96 to 94, largest paint 2.7 s to 2.9 s —
                  which is the page's own budget spent on marks nobody has
                  scrolled to yet.

                  `content-visibility` lets the browser skip layout and paint for
                  the ones outside the scroller, and `contain-intrinsic-size`
                  gives it the dimensions to reserve so the shelf's scroll width
                  and the scroll-into-view below are still right. Nothing about
                  what is drawn changes; only when.
                */
                style={{ contentVisibility: "auto", containIntrinsicSize: "248px 175px" }}
              >
                {selected ? (
                  <span
                    aria-hidden
                    className="pointer-events-none absolute inset-0"
                    style={{
                      background:
                        "radial-gradient(120% 90% at 22% 0%, rgba(242,206,126,0.14), transparent 68%)",
                    }}
                  />
                ) : null}

                <span className="relative flex items-center gap-3">
                  <SeedSigil seed={seed} size={34} tint={tint} className="shrink-0" />
                  <span
                    className={[
                      "font-display text-[1.35rem] leading-none tracking-tight transition-colors",
                      selected ? "text-bone" : "text-bone-dim group-hover:text-bone",
                    ].join(" ")}
                  >
                    {pack.name}
                  </span>
                </span>

                <span className="relative text-[0.8125rem] leading-[1.55] text-bone-faint">
                  {pack.blurb}
                </span>

                <span className="relative mt-auto font-mono text-[0.6875rem] uppercase tracking-[0.14em] text-dim">
                  {pack.tempo.default} bpm
                  {/*
                    The check mark is not the only carrier of state — the
                    lighting, the fill and the text colour all move — but colour
                    alone is never allowed to be the signal, so the word is here
                    too.
                  */}
                  {selected ? <span className="ml-3 text-lamp">selected</span> : null}
                </span>

                <input
                  type="radio"
                  name="pack"
                  value={pack.id}
                  checked={selected}
                  onChange={() => onChange(pack.id)}
                  /*
                    Off-screen rather than `hidden`: a hidden radio is not
                    focusable and the arrow-key navigation goes with it. The
                    focus ring is drawn on the plate instead.
                  */
                  className="peer sr-only"
                />
                <span
                  aria-hidden
                  className="pointer-events-none absolute inset-0 border-2 border-transparent peer-focus-visible:border-lamp"
                />
              </label>
            );
          })}
        </div>
      </div>
    </fieldset>
  );
}
