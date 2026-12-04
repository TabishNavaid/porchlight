"use client";

import { useSyncExternalStore } from "react";

/**
 * Whether it is night: the dark theme, by choice or by the system's setting.
 *
 * The stylesheet knows this without help, but a canvas does not. A pixel
 * landscape is painted by script in the palette of the hour, so the script
 * has to be told when the hour changes. This watches the two things that
 * decide it: the `data-theme` attribute the toggle writes, and the system
 * preference underneath it.
 *
 * The server says day. It cannot know, and a wrong guess is corrected before
 * the first frame is painted, because nothing is painted until the browser
 * has the canvas.
 */
function subscribe(notify: () => void): () => void {
  const system = window.matchMedia("(prefers-color-scheme: dark)");
  const observer = new MutationObserver(notify);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  system.addEventListener("change", notify);
  return () => {
    observer.disconnect();
    system.removeEventListener("change", notify);
  };
}

function isNight(): boolean {
  const chosen = document.documentElement.dataset.theme;
  if (chosen === "dark") return true;
  if (chosen === "light") return false;
  return window.matchMedia("(prefers-color-scheme: dark)").matches;
}

export function useNight(): boolean {
  return useSyncExternalStore(subscribe, isNight, () => false);
}
