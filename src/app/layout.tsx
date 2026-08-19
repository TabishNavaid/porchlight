import type { Metadata } from "next";
import { Fraunces, Karla, Space_Mono } from "next/font/google";

import { SiteNav } from "@/components/SiteNav";
import { THEME_BOOT } from "@/components/ThemeToggle";

import "./globals.css";

/**
 * The weights the app actually sets, and no others.
 *
 * Both of these are variable fonts, and asked for without weights `next/font`
 * fetches the whole variable range. Nothing here sets a display weight other
 * than regular, and the only heavier text is the medium on the primary buttons,
 * which is the body face. Naming the weights ships static instances instead:
 * 36 kB of Fraunces and 32 kB of Karla become a fraction of that, on the
 * critical path of every page, in front of the largest text on the screen.
 */
const fraunces = Fraunces({
  variable: "--font-fraunces",
  subsets: ["latin"],
  weight: ["400"],
  display: "swap",
});

const karla = Karla({
  variable: "--font-karla",
  subsets: ["latin"],
  weight: ["400", "500"],
  display: "swap",
});

/**
 * One weight. Nothing in the app sets a bold monospace — the mono voice is for
 * seeds, times and levels, which are read rather than emphasised — and the
 * second weight was a fourth font file on the critical path of every page for
 * text that does not exist.
 */
const spaceMono = Space_Mono({
  variable: "--font-space-mono",
  subsets: ["latin"],
  weight: ["400"],
  display: "swap",
});

export const metadata: Metadata = {
  /**
   * Where this copy of Porchlight is served from.
   *
   * Track pages carry Open Graph and Twitter card images, and those tags have
   * to be absolute URLs: a crawler fetching a card has no page context to
   * resolve `/t/…/card` against. The app is self-hosted and cannot know its own
   * host, so it is configuration, with the dev server as the default.
   */
  metadataBase: new URL(process.env.PORCHLIGHT_SITE_URL ?? "http://localhost:3000"),
  title: "Porchlight — lofi you can keep",
  description:
    "Generate lofi study music from scratch in your browser and render hour-long tracks to disk faster than realtime. No samples, no loops, no AI audio. You own what comes out.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${fraunces.variable} ${karla.variable} ${spaceMono.variable} h-full antialiased`}
      /*
        The boot script below writes `data-theme` on this element before React
        arrives, which is the whole point of it and is also, to React, an
        attribute that changed between the server's HTML and the client's. Left
        alone it logs a hydration mismatch on every visit by anyone who has
        chosen a theme. Suppression is scoped to this element's attributes and
        does not reach the tree under it.
      */
      suppressHydrationWarning
    >
      <head>
        {/*
          Applies a stored theme before the first paint. Without it a visitor
          who chose dark sees one cream frame on every navigation, which is the
          one flash a theme toggle exists to avoid.
        */}
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOT }} />
      </head>
      <body className="min-h-full flex flex-col bg-paper text-ink">
        {/*
          The material layer: one lamp, one grain, both fixed to the viewport
          and inert. Every surface in the app sits under these, which is why no
          component needs its own texture or its own gradient.

          They sit above the content rather than behind it. Behind, they only
          showed through where a surface was semi-transparent, and the landing
          page's bands are opaque grounds — clay and plum would have come out as
          two flat rectangles with the texture stopping at their edges. In front,
          the grain multiplies over whatever is under it and the lamp adds to it,
          which is what a tile of dust on the screen and a light in the room
          actually do. Both are inert to the pointer, and `contrast-check`
          photographs the composited result, so nothing here can quietly cost
          text its contrast.
        */}
        <div aria-hidden className="pointer-events-none fixed inset-0 z-20 lamp-falloff" />
        <div aria-hidden className="pointer-events-none fixed inset-0 z-20 grain" />

        <a href="#main" className="sr-only skip-link">
          Skip to content
        </a>
        <div className="relative z-10 flex min-h-full flex-1 flex-col">
          <SiteNav />
          {/*
            `tabindex="-1"` is what makes the skip link skip. Without it the
            browser scrolls to this div and leaves focus on the link, so the
            next Tab goes straight back into the nav the visitor just asked to
            step over.
          */}
          <div id="main" tabIndex={-1} className="flex flex-1 flex-col outline-none">
            {children}
          </div>
        </div>
      </body>
    </html>
  );
}
