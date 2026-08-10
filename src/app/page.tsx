import Link from "next/link";

import { HeroStage } from "@/components/hero/HeroStage";
import { LICENSING } from "@/content/glossary";

/**
 * Four things, in this order: the engine running, what it is in one sentence,
 * what you are allowed to do with the output, and the door into the studio.
 *
 * The feature grid and the mood list that used to sit here are gone. The moods
 * are described where you choose one and in the guide; a grid of them on the
 * front page was three columns of the same rhythm as everything else, which is
 * the shape this rebuild is trying to get out of.
 */
export default function LandingPage() {
  return (
    <main className="flex-1">
      <HeroStage />

      <section aria-labelledby="what" className="mx-auto w-full max-w-6xl px-5 pb-24 pt-16">
        <h2 id="what" className="sr-only">What this is</h2>
        <p className="max-w-[38ch] font-display text-title text-bone">
          A machine that writes lofi from arithmetic and hands you the file.
        </p>
        <p className="mt-6 max-w-[62ch] text-lg text-bone-dim">
          Pick a mood, move a few faders, and walk away with a sixty-minute track written to
          your own hard drive — in about three minutes, because it renders far faster than it
          plays. Nothing is uploaded and there is no account to make.
        </p>
      </section>

      {/*
        The licence position is the product's advantage, so it is stated at
        length and in the same words the guide uses rather than compressed into
        a badge. One continuous surface, separated from the page by tone.
      */}
      <section aria-labelledby="licence" className="border-y border-edge/70 bg-room/40">
        <div className="mx-auto w-full max-w-6xl px-5 py-20">
          <h2 id="licence" className="max-w-[20ch] font-display text-title text-bone">
            You own what comes out.
          </h2>
          <dl className="mt-12 grid gap-x-16 gap-y-10 sm:grid-cols-2">
            {LICENSING.map((item) => (
              <div key={item.question}>
                <dt className="font-mono text-xs uppercase tracking-[0.14em] text-lamp">
                  {item.question}
                </dt>
                <dd className="mt-3 max-w-[52ch] text-bone-dim">{item.answer}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      <section className="mx-auto w-full max-w-6xl px-5 py-24">
        <Link
          href="/studio"
          className="btn-lamp inline-flex min-h-[52px] items-center rounded-md px-8 text-lg font-medium"
        >
          Open the studio
        </Link>
        <p className="mt-4 max-w-[46ch] text-sm text-dim">
          It starts silent. Press play and it begins working out a track from a seed you can
          change, share, or type a sentence into.
        </p>
      </section>

      <footer className="border-t border-edge/70">
        <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center gap-x-6 gap-y-2 px-5 py-10 text-sm text-dim">
          <span className="text-bone">Porchlight</span>
          <Link href="/studio" className="hover:text-bone">Studio</Link>
          <Link href="/render" className="hover:text-bone">Render</Link>
          <Link href="/library" className="hover:text-bone">Library</Link>
          <Link href="/guide" className="hover:text-bone">Guide</Link>
        </div>
      </footer>
    </main>
  );
}
