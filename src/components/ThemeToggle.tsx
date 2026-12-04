"use client";

import { useEffect, useState } from "react";

import { PixelIcon } from "@/pixel/PixelIcon";

/**
 * Day and night, as an explicit choice that outlives the tab.
 *
 * The theme is the time of day in every world: night puts the stars out and
 * the windows on, day brings the sun up. Underneath it is still a light theme
 * and a dark one, and it is stored and announced as such.
 *
 * Three states exist and only two of them are reachable from here. With nothing
 * stored, the operating system decides through `prefers-color-scheme`; pressing
 * this writes a choice that wins from then on. There is no control for going
 * back to following the system, because a third position on a two-position
 * switch is a thing nobody finds and everybody mispresses. Clearing site data
 * restores it.
 *
 * The class on the root element is the whole mechanism, so no library is
 * involved and the value is readable from CSS alone.
 */
export const THEME_KEY = "porchlight-theme";

/**
 * Run before first paint, from `layout.tsx`, so a stored dark choice never
 * shows a frame of light. It is inlined into the document head as a string
 * because anything module-shaped arrives after the first paint it exists to
 * prevent.
 *
 * It restores the two display preferences as well — paused movement and
 * easy-read text — for the same reason: a page that starts moving and then
 * stops, or draws in one typeface and then another, has already done the
 * thing the reader asked it not to.
 *
 * `?theme=dark` applies for that load without being stored. It exists so a tool
 * driving a fresh browser profile can measure a theme it has no way to click
 * into, and it makes a link to a particular theme work.
 */
export const THEME_BOOT = `(function(){try{var d=document.documentElement,q=new URLSearchParams(location.search).get("theme");var t=q==="light"||q==="dark"?q:localStorage.getItem(${JSON.stringify(THEME_KEY)});if(t==="light"||t==="dark"){d.dataset.theme=t}if(localStorage.getItem("porchlight-motion")==="still"){d.dataset.motion="still"}if(localStorage.getItem("porchlight-font")==="plain"){d.dataset.font="plain"}}catch(e){}})()`;

type Theme = "light" | "dark";

function current(): Theme {
  const set = document.documentElement.dataset.theme;
  if (set === "light" || set === "dark") return set;
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

export function ThemeToggle() {
  // Starts undefined rather than guessing. The server has no theme to render
  // and a guess would be wrong half the time, which is a hydration mismatch on
  // the first control in the page.
  const [theme, setTheme] = useState<Theme | null>(null);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setTheme(current());
  }, []);

  const swap = () => {
    const next: Theme = current() === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    try {
      localStorage.setItem(THEME_KEY, next);
    } catch {
      // Private browsing refuses storage. The choice still applies to this tab.
    }
    setTheme(next);
  };

  const label = theme === null
    ? "Switch theme"
    : theme === "dark" ? "Switch to the light theme" : "Switch to the dark theme";

  return (
    <>
      <button type="button" onClick={swap} title={label} className="btn-round">
        {/*
          The theme is the time of day, so the button shows which it is: a sun
          or a moon. The picture is decorative and the words behind it are not;
          a moon alone would leave a screen reader with an unlabelled button.
        */}
        <PixelIcon name={theme === "dark" ? "moon" : "sun"} />
        <span className="max-xl:sr-only">
          {theme === null ? "Theme" : theme === "dark" ? "Night" : "Day"}
        </span>
        <span className="sr-only">. {label}</span>
      </button>
      {/*
        Announced separately from the button's own label, because the label
        changes as a consequence of the press and a changed label is not
        reliably read back.
      */}
      <span aria-live="polite" className="sr-only">
        {theme === null ? "" : `${theme === "dark" ? "Night: dark" : "Day: light"} theme`}
      </span>
    </>
  );
}
