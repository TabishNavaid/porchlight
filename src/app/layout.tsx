import type { Metadata } from "next";
import { Fraunces, Karla, Space_Mono } from "next/font/google";

import { SiteNav } from "@/components/SiteNav";
import { THEME_BOOT } from "@/components/ThemeToggle";

import "./globals.css";

const fraunces = Fraunces({
  variable: "--font-fraunces",
  subsets: ["latin"],
  display: "swap",
});

const karla = Karla({
  variable: "--font-karla",
  subsets: ["latin"],
  display: "swap",
});

const spaceMono = Space_Mono({
  variable: "--font-space-mono",
  subsets: ["latin"],
  weight: ["400", "700"],
  display: "swap",
});

export const metadata: Metadata = {
  title: "Porchlight — lofi you can keep",
  description:
    "Generate lofi study music from scratch in your browser and render hour-long tracks to disk faster than realtime. No samples, no loops, no AI audio. You own what comes out.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${fraunces.variable} ${karla.variable} ${spaceMono.variable} h-full antialiased`}
    >
      <head>
        {/*
          Applies a stored theme before the first paint. Without it a visitor
          who chose dark sees one cream frame on every navigation, which is the
          one flash a theme toggle exists to avoid.
        */}
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOT }} />
      </head>
      <body className="min-h-full flex flex-col bg-void text-bone">
        {/*
          The material layer: one lamp, one grain, both fixed to the viewport
          and inert. Every surface in the app sits under these, which is why no
          component needs its own texture or its own gradient.
        */}
        <div aria-hidden className="pointer-events-none fixed inset-0 z-0 lamp-falloff" />
        <div aria-hidden className="pointer-events-none fixed inset-0 z-0 grain" />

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
