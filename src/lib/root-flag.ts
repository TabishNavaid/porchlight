"use client";

import { useSyncExternalStore } from "react";

/**
 * A display preference, kept as an attribute on the root element.
 *
 * Two of them exist: `data-motion="still"` stops everything that moves on its
 * own, and `data-font="plain"` swaps the pixel typeface for an ordinary one.
 * They live on the root element for the same reason the theme does. The
 * stylesheet can act on an attribute without any script, a small script in the
 * document head can restore it before the first paint, and anything painted
 * by script can watch the attribute to find out it changed.
 *
 * `localStorage` keeps the choice; the attribute is the choice in force.
 */

function subscribe(notify: () => void): () => void {
  const observer = new MutationObserver(notify);
  observer.observe(document.documentElement, { attributes: true });
  return () => observer.disconnect();
}

/** Whether the root element carries `data-<name>="<value>"`. False on the server. */
export function useRootFlag(name: string, value: string): boolean {
  return useSyncExternalStore(
    subscribe,
    () => document.documentElement.dataset[name] === value,
    () => false,
  );
}

/** Turn a preference on or off, and remember it. */
export function setRootFlag(name: string, value: string, on: boolean, storageKey: string): void {
  if (on) document.documentElement.dataset[name] = value;
  else delete document.documentElement.dataset[name];
  try {
    if (on) localStorage.setItem(storageKey, value);
    else localStorage.removeItem(storageKey);
  } catch {
    // Private browsing refuses storage. The choice still applies to this tab.
  }
}

export const MOTION_KEY = "porchlight-motion";
export const FONT_KEY = "porchlight-font";
