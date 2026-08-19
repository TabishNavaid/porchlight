import Link from "next/link";

import { HeroStage } from "@/components/hero/HeroStage";
import { LANDING_CLAIMS, LANDING_DOORS, LICENSING } from "@/content/glossary";

/**
 * Four bands, each with its own ground: paper, clay, plum, paper.
 *
 * The sectioning is the point. One continuous surface with panels floating on
 * it is what makes a page read as an app's chrome, and this is a page about a
 * thing you can hold rather than a dashboard. Each band changes the ground
 * under the reader and rewrites its own text tokens, so nothing inside a band
 * has to know which colour it landed on.
 *
 * The order answers, in turn: can I hear it, what is it, what am I allowed to
 * do with it, and where do I go next. Rendering — the part that took the most
 * engineering — is the third answer rather than the first, because somebody who
 * has not heard it yet has no reason to care how fast it writes a file.
 */
export default function LandingPage() {
  return (
    <main className="flex-1">
      <HeroStage />

      {/* ------------------------------------------------------------ clay */}

      <section aria-labelledby="what" className="band-clay">
        <div className="mx-auto w-full max-w-6xl px-5 py-24 sm:py-28">
          <h2 id="what" className="max-w-[16ch] font-display text-title text-on-band">
            A machine that writes lofi from arithmetic.
          </h2>
          <div className="mt-16 grid gap-x-14 gap-y-12 md:grid-cols-3">
            {LANDING_CLAIMS.map((claim) => (
              <div key={claim.title}>
                <h3 className="font-display text-2xl leading-tight text-on-band-accent">
                  {claim.title}
                </h3>
                <p className="mt-4 max-w-[42ch] text-on-band-soft">{claim.body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ------------------------------------------------------------ plum */}

      {/*
        The licence position is the product's strongest claim, so it gets the
        deepest ground and is stated at length in the same words the guide uses,
        rather than compressed into a badge nobody reads.
      */}
      <section aria-labelledby="licence" className="band-plum">
        <div className="mx-auto w-full max-w-6xl px-5 py-24 sm:py-28">
          <p className="font-mono text-xs uppercase tracking-[0.22em] text-on-band-accent">
            Nothing sampled · nothing to clear
          </p>
          <h2 id="licence" className="mt-5 max-w-[14ch] font-display text-title text-on-band">
            You own what comes out.
          </h2>
          {/*
            Columns rather than a grid. Five answers of very different lengths
            in a two-column grid leave a hole under every short one, because a
            grid row is as tall as its tallest cell; a column flow balances the
            two sides and lets each answer take the height it needs.
          */}
          <dl className="mt-16 sm:columns-2 sm:gap-x-16">
            {LICENSING.map((item) => (
              <div key={item.question} className="mb-11 break-inside-avoid">
                <dt className="font-mono text-xs uppercase tracking-[0.14em] text-on-band-accent">
                  {item.question}
                </dt>
                <dd className="mt-3 max-w-[52ch] text-on-band-soft">{item.answer}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      {/* ----------------------------------------------------------- paper */}

      <section aria-labelledby="doors" className="band-paper">
        <div className="mx-auto w-full max-w-6xl px-5 py-24 sm:py-28">
          <h2 id="doors" className="font-display text-title text-on-band">Where next.</h2>
          <ul className="mt-14 grid gap-8 md:grid-cols-3">
            {LANDING_DOORS.map((door) => (
              <li key={door.href}>
                <Link
                  href={door.href}
                  className="group flex h-full flex-col rounded-lg border border-line bg-card px-7 py-8 transition-colors hover:border-clay"
                >
                  <span className="font-display text-2xl text-on-band group-hover:text-on-band-accent">
                    {door.title}
                  </span>
                  <span className="mt-3 text-on-band-soft">{door.body}</span>
                </Link>
              </li>
            ))}
          </ul>
        </div>

        <footer className="border-t border-line">
          <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center gap-x-6 gap-y-2 px-5 py-10 text-sm text-on-band-soft">
            <span className="text-on-band">Porchlight</span>
            {/*
              A row of navigation links is not a sentence, so the inline
              exception to the target-size rule does not cover it. Each one is
              its own 24-pixel target.
            */}
            {[["/studio", "Studio"], ["/render", "Render"], ["/library", "Library"], ["/guide", "Guide"]]
              .map(([href, label]) => (
                <Link
                  key={href}
                  href={href}
                  className="inline-flex min-h-[24px] items-center hover:text-on-band"
                >
                  {label}
                </Link>
              ))}
          </div>
        </footer>
      </section>
    </main>
  );
}
