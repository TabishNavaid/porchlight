"use client";

/**
 * The fourteen stations.
 *
 * A style pack is the primary creative choice in the product — it owns the
 * kit, the rhythm grammar, the instruments, the chord layout and the room — so
 * choosing one is choosing what the radio is, not adjusting it. Each plate
 * carries the three things somebody decides on: the mark this style would make
 * of the track that is playing, its name, and one plain sentence.
 *
 * Real radio inputs underneath. A radio group gives arrow-key navigation
 * through fourteen options for nothing, and it is the honest role: exactly one
 * of these is on at a time.
 *
 * `PACK_INDEX` rather than the registry. The picker needs three strings per
 * pack and the registry would bring fourteen pack modules, and with them the
 * voices, kits and rooms, into the first chunk of a page that has not been
 * asked for any audio yet.
 */

import { SeedSigil, sigilTint } from "@/components/SeedSigil";
import { PACK_INDEX } from "@/content/pack-index";

export function StylePicker({
  value,
  seed,
  onChange,
}: {
  value: string;
  /** The current track, so each plate shows the mark this style would make. */
  seed: number;
  onChange: (packId: string) => void;
}) {
  return (
    <fieldset className="min-w-0">
      <legend className="sr-only">Style</legend>
      <ul className="grid gap-px sm:grid-cols-2 lg:grid-cols-3">
        {PACK_INDEX.map((pack) => {
          const selected = value === pack.id;
          return (
            <li key={pack.id}>
              <label
                className={[
                  "flex h-full cursor-pointer items-start gap-4 rounded-md px-5 py-5 transition-colors",
                  /*
                    The ring goes on the label because the label is the target.
                    The input itself is one pixel square, so the shared
                    `:focus-visible` outline would draw a ring around nothing.
                  */
                  "focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-clay",
                  selected ? "bg-card" : "hover:bg-card/60",
                ].join(" ")}
              >
                <input
                  type="radio"
                  name="radio-style"
                  value={pack.id}
                  checked={selected}
                  onChange={() => onChange(pack.id)}
                  /*
                    Visually hidden but still the thing that has focus, takes
                    the arrow keys and reports the group's state.
                  */
                  className="sr-only"
                />
                <SeedSigil
                  seed={seed}
                  size={34}
                  tint={sigilTint(pack.id, seed)}
                  className="mt-0.5 shrink-0"
                />
                <span className="min-w-0">
                  <span
                    className={[
                      "block font-display text-lg leading-tight",
                      selected ? "text-on-band-accent" : "text-on-band",
                    ].join(" ")}
                  >
                    {pack.name}
                    {/*
                      Colour is not the only carrier: the selected plate says so
                      in words as well as in tint and ground.
                    */}
                    {selected ? <span className="sr-only"> — playing</span> : null}
                  </span>
                  <span className="mt-1.5 block text-sm leading-snug text-on-band-soft">
                    {pack.blurb}
                  </span>
                </span>
              </label>
            </li>
          );
        })}
      </ul>
    </fieldset>
  );
}
