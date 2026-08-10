import type { Metadata } from "next";
import { Fraunces, Karla, Space_Mono } from "next/font/google";

import { SiteNav } from "@/components/SiteNav";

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
      <body className="min-h-full flex flex-col bg-void text-bone">
        {/*
          The material layer: one lamp, one grain, both fixed to the viewport
          and inert. Every surface in the app sits under these, which is why no
          component needs its own texture or its own gradient.
        */}
        <div aria-hidden className="pointer-events-none fixed inset-0 z-0 lamp-falloff" />
        <div aria-hidden className="pointer-events-none fixed inset-0 z-0 grain" />

        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded focus:bg-panel-raised focus:px-4 focus:py-2 focus:text-bone"
        >
          Skip to content
        </a>
        <div className="relative z-10 flex min-h-full flex-1 flex-col">
          <SiteNav />
          <div id="main" className="flex flex-1 flex-col">
            {children}
          </div>
        </div>
      </body>
    </html>
  );
}
