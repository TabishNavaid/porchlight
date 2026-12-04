import type { World } from "@/worlds";

/**
 * Where a world is, and when.
 *
 * The place is the same in both themes and the hour is not: the rooftop is
 * "dusk" at night and "cherry season" by day. Both hours are in the markup
 * and the stylesheet shows one, so the words cannot disagree with the sky in
 * the picture and the server does not have to know what time it is.
 */
export function Place({ world }: { world: World }) {
  return (
    <>
      {world.place}
      <span className="only-night">, {world.when.night}</span>
      <span className="only-day">, {world.when.day}</span>
    </>
  );
}
