"use client";

import { useEffect, useRef } from "react";

import { SeedSigil, sigilTint } from "@/components/SeedSigil";
import { PixelThumb } from "@/pixel/PixelThumb";
import { PACKS } from "@/styles";

/**
 * Fourteen styles, as a shelf you push through rather than a list you read.
 *
 * The pack is the primary creative choice in the product. Fourteen is past the
 * length where a vertical radio column stays browsable: it becomes the tallest,
 * densest block on the page and outranks the loop strip.
 *
 * So the shelf is horizontal, and each plate carries the three things somebody
 * chooses on: the pack's own tinted sigil, its name, and one plain sentence.
 * The sentence is `pack.blurb`, the same copy the description block pastes
 * under a video, so a person reads the same words choosing it and shipping it.
 *
 * Real radios underneath. A radio group gives arrow-key navigation between
 * plates for free, and focus scrolls the shelf natively, so the keyboard path
 * through fourteen options needs no code of its own.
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
   * Chillhop is the default and sits thirteenth of fourteen, so without this
   * the studio opens on Bossa with the selection off-screen to the right.
   *
   * `scrollLeft` rather than `scrollIntoView`, because the latter walks up and
   * scrolls every ancestor that can move, including the page, which would pull
   * someone away from the loop strip on load to show them a control they have
   * not asked about yet.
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
      `min-w-0` on the fieldset is load-bearing.

      A `fieldset` carries `min-inline-size: min-content` in every browser's
      default stylesheet, so it refuses to shrink below the intrinsic width of
      its contents, and its contents here are a 3,485px row. Without `min-w-0`
      the scroll container inside it never gets the chance to scroll: the whole
      document widens to 3,589px against a 1,280px viewport, which puts the page
      into horizontal overflow and paints the studio as a black slab.
    */
    <fieldset className="min-w-0">
      <legend className="sr-only">Style pack</legend>
      {/*
        One scrolling surface with tonal separation between plates, rather than
        fourteen bordered cards at one elevation. The selected plate is lit (the
        lamp falls across it) and the rest sit on the room tone.
      */}
      <div ref={shelf} className="-mx-5 w-[calc(100%+2.5rem)] overflow-x-auto px-5 py-3">
        <div className="flex min-w-max snap-x snap-mandatory gap-2">
          {PACKS.map((pack) => {
            const selected = value === pack.id;
            const tint = sigilTint(pack.id, seed);
            return (
              <label
                key={pack.id}
                className={[
                  "group relative flex w-[15.5rem] shrink-0 cursor-pointer snap-start flex-col gap-3 rounded-2xl p-4",
                  "transition-colors duration-200",
                  selected ? "bg-card outline outline-[3px] -outline-offset-[3px] outline-pop" : "hover:bg-card",
                ].join(" ")}
                /*
                  Fourteen plates are 328 DOM nodes, and nine plates are off the
                  side of the shelf at any moment. Measured, drawing them all
                  costs the studio two Lighthouse points (96 to 94, largest paint
                  2.7 s to 2.9 s) on marks nobody has scrolled to yet.

                  `content-visibility` lets the browser skip layout and paint for
                  the plates outside the scroller, and `contain-intrinsic-size`
                  gives it the dimensions to reserve, so the shelf's scroll width
                  and the scroll-into-view effect stay correct. What is drawn
                  does not change; only when it is drawn.
                */
                style={{ contentVisibility: "auto", containIntrinsicSize: "248px 330px" }}
              >
                {/*
                  The cover: the world this style plays in, drawn small. It is
                  the same picture the page puts across its top when the plate
                  is chosen.
                */}
                <span aria-hidden className="relative block border-[3px] border-edge">
                  <PixelThumb worldId={pack.id} />
                </span>

                <span className="relative flex items-center gap-3">
                  <SeedSigil seed={seed} size={34} tint={tint} className="shrink-0" />
                  <span
                    className={[
                      "font-display text-[1.35rem] leading-none tracking-tight transition-colors",
                      selected ? "text-ink" : "text-ink-soft group-hover:text-ink",
                    ].join(" ")}
                  >
                    {pack.name}
                  </span>
                </span>

                <span className="relative text-sm leading-[1.55] text-ink-soft">
                  {pack.blurb}
                </span>

                <span className="relative mt-auto font-mono text-xs uppercase tracking-[0.14em] text-ink-soft">
                  {pack.tempo.default} bpm
                  {/*
                    Lighting, fill and text colour all change with selection,
                    but colour alone is never allowed to be the only signal, so
                    the word "selected" appears here as well.
                  */}
                  {selected ? <span className="ml-3 text-pop">selected</span> : null}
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
                  className="pointer-events-none absolute inset-0 rounded-2xl border-2 border-transparent peer-focus-visible:border-ink"
                />
              </label>
            );
          })}
        </div>
      </div>
    </fieldset>
  );
}
