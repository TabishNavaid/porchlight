import type { Metadata } from "next";
import { Pixelify_Sans } from "next/font/google";

import { SiteNav } from "@/components/SiteNav";
import { THEME_BOOT } from "@/components/ThemeToggle";

import "./globals.css";

/**
 * One typeface, made of squares.
 *
 * Pixelify Sans is a variable font, and asked for without weights `next/font`
 * ships the whole range in one file, which is what is wanted here: the same
 * face carries headings, labels, long copy and numbers, at three weights, and
 * three static files would cost more than the one variable one.
 */
const pixel = Pixelify_Sans({
  variable: "--font-pixel",
  subsets: ["latin"],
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
  title: "Porchlight | lofi you can keep",
  description:
    "Lofi study music, written from scratch in your browser and played on real public-domain instruments. Render hour-long tracks to disk faster than they play. No AI audio, and you own what comes out.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${pixel.variable} h-full`}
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
          who chose night sees one daylight frame on every navigation, which is the
          one flash a theme toggle exists to avoid.
        */}
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOT }} />
      </head>
      <body className="min-h-full flex flex-col text-ink">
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
