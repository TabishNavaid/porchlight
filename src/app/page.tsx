import Link from "next/link";

import { RadioRoom } from "@/components/radio/RadioRoom";
import { LANDING_CLAIMS } from "@/content/glossary";

/**
 * One screen, and a box of small print under it.
 *
 * The page is the radio: a name, a player, a picture and some meters, on a
 * field of grass. Nothing has to be scrolled to before it can be used. What
 * the thing is and what you are allowed to do with it is one more box at the
 * bottom, in plain sentences, for somebody who went looking.
 */
export default function LandingPage() {
  return (
    <main className="flex flex-1 flex-col">
      <RadioRoom />

      <footer className="mx-auto w-full max-w-[88rem] px-4 pb-10 sm:px-8">
        <div className="box p-5">
          <div className="grid gap-x-10 gap-y-6 md:grid-cols-3">
            {LANDING_CLAIMS.map((claim) => (
              <div key={claim.title}>
                <h2 className="font-display text-xl text-ink">{claim.title}</h2>
                <p className="mt-2 text-base leading-relaxed text-ink-soft">{claim.body}</p>
              </div>
            ))}
          </div>
          <p className="mt-6 border-t-[3px] border-line pt-4 text-base text-ink-soft">
            The music is written fresh and the instruments are public-domain recordings, so
            there is nothing to clear.{" "}
            <Link href="/guide#youtube" className="text-pop underline underline-offset-4 hover:text-ink">
              You own what comes out
            </Link>
            .
          </p>
        </div>
      </footer>
    </main>
  );
}
