"use client";

import { FONT_KEY, MOTION_KEY, setRootFlag, useRootFlag } from "@/lib/root-flag";
import { PixelIcon } from "@/pixel/PixelIcon";

/**
 * Two switches for how the page behaves, next to the one for day and night.
 *
 * Pause movement stops everything that moves on its own: the clouds, the
 * weather, the record, the cat. The picture carries on moving for as long as
 * the page is open, and anything that does that needs a way to be stopped
 * from the page itself.
 *
 * Easy-read text swaps the pixel typeface for the system's ordinary one. A
 * face made of squares is the look, and it is also harder to read than a
 * plain one, most of all at length and most of all for somebody with low
 * vision or dyslexia. Nobody should have to choose between using this and
 * being able to read it.
 *
 * Both are toggle buttons with a fixed name and a pressed state, which is the
 * pattern a screen reader announces as "Pause movement, pressed". Both are
 * remembered, and both are restored before the first paint by the same small
 * script that restores the theme.
 */
export function DisplayToggles() {
  const still = useRootFlag("motion", "still");
  const plain = useRootFlag("font", "plain");

  return (
    <>
      <li>
        <button
          type="button"
          aria-pressed={still}
          onClick={() => setRootFlag("motion", "still", !still, MOTION_KEY)}
          title={still ? "Movement is paused" : "Pause movement"}
          className="btn-round"
        >
          <PixelIcon name="still" />
          <span className="max-xl:sr-only">Pause movement</span>
        </button>
      </li>
      <li>
        <button
          type="button"
          aria-pressed={plain}
          onClick={() => setRootFlag("font", "plain", !plain, FONT_KEY)}
          title={plain ? "Easy-read text is on" : "Easy-read text"}
          className="btn-round"
        >
          <PixelIcon name="text" />
          <span className="max-xl:sr-only">Easy-read text</span>
        </button>
      </li>
    </>
  );
}
