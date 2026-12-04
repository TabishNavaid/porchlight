"use client";

import { useSyncExternalStore } from "react";

/**
 * Whether the reader has asked for less movement.
 *
 * Two ways to ask, and either one counts. The operating system's setting,
 * through `prefers-reduced-motion`; and the page's own pause button, which
 * writes `data-motion="still"` on the root element. The button exists because
 * the setting is not enough: the picture on the landing page moves by itself
 * for as long as the page is open, and somebody who finds that distracting
 * should be able to stop it from the page, without knowing their system has a
 * setting for it or going to find it.
 *
 * This lives on its own rather than beside the studio's engine hook because the
 * landing page needs it and nothing else from that module. Imported from there,
 * the landing page's first chunk pulls in `composeBar`, the arrangement planner
 * and the studio store: the whole generator, on a page whose promise is that it
 * ships no audio engine until somebody presses something.
 *
 * False on the server. It has no media queries and no stored choice, and the
 * value is corrected before anything is painted by script.
 */
function subscribe(notify: () => void): () => void {
  const query = window.matchMedia("(prefers-reduced-motion: reduce)");
  const observer = new MutationObserver(notify);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-motion"] });
  query.addEventListener("change", notify);
  return () => {
    observer.disconnect();
    query.removeEventListener("change", notify);
  };
}

function wantsStillness(): boolean {
  return document.documentElement.dataset.motion === "still"
    || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function usePrefersReducedMotion(): boolean {
  return useSyncExternalStore(subscribe, wantsStillness, () => false);
}
