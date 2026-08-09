import Link from "next/link";

import { MOODS, MOOD_IDS } from "@/engine/moods";

const FACTS = [
  {
    title: "Faster than realtime",
    body:
      "An hour-long track takes a few minutes, not an hour, and does not need the tab in front. The music is built segment by segment and written straight to disk.",
  },
  {
    title: "Nothing is sampled",
    body:
      "Every sound is computed from arithmetic in your browser — the piano, the drums, the room, the tape hiss. There is no recording anywhere in it, so there is nothing to match against.",
  },
  {
    title: "You own the output",
    body:
      "Upload it, monetize it, loop it for eight hours. No attribution, no license to read, and no account to make — there is no account to make.",
  },
  {
    title: "The same seed is the same song",
    body:
      "A track is a number and a handful of settings. Send someone the link and they hear exactly what you heard, note for note, without a file changing hands.",
  },
];

export default function LandingPage() {
  return (
    <main className="flex-1">
      <section className="mx-auto w-full max-w-4xl px-5 pb-14 pt-20">
        <p className="font-mono text-xs uppercase tracking-[0.2em] text-lamp">
          Generative lofi · renders to disk
        </p>
        <h1 className="mt-4 max-w-3xl font-display text-5xl leading-[1.05] tracking-tight sm:text-6xl">
          Lofi study music, made from scratch, that you get to keep.
        </h1>
        <p className="mt-5 max-w-prose text-lg leading-relaxed text-bone-dim">
          Pick a mood, move a few faders, and walk away with a sixty-minute track written to
          your own hard drive. No samples, no loops, no AI audio model — every note is
          synthesized in your browser from a seed you can share.
        </p>

        <div className="mt-8 flex flex-wrap gap-3">
          <Link
            href="/studio"
            className="flex min-h-[44px] items-center rounded-lg bg-lamp px-6 font-medium text-chassis transition-colors hover:bg-lamp/90"
          >
            Open the studio
          </Link>
          <Link
            href="/guide"
            className="flex min-h-[44px] items-center rounded-lg border border-edge-bright px-6 text-bone transition-colors hover:border-lamp"
          >
            Read the guide first
          </Link>
        </div>
        <p className="mt-3 text-sm text-bone-faint">
          Nothing is uploaded, and there is nothing to sign up for. It all runs on your
          machine.
        </p>
      </section>

      <section aria-labelledby="facts" className="border-y border-edge/60 bg-panel/30">
        <h2 id="facts" className="sr-only">What this is</h2>
        <ul className="mx-auto grid w-full max-w-4xl gap-8 px-5 py-12 sm:grid-cols-2">
          {FACTS.map((fact) => (
            <li key={fact.title}>
              <h3 className="font-display text-xl text-bone">{fact.title}</h3>
              <p className="mt-2 max-w-prose leading-relaxed text-bone-dim">{fact.body}</p>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="moods" className="mx-auto w-full max-w-4xl px-5 py-14">
        <h2 id="moods" className="font-display text-2xl">Eight moods</h2>
        <p className="mt-2 max-w-prose text-bone-dim">
          Each one is a different idea about how chords can move, chosen so that none of them
          is the progression every lofi generator reaches for. The guide explains what each
          sounds like without assuming you know what a chord is.
        </p>
        <ul className="mt-6 grid gap-x-8 gap-y-5 sm:grid-cols-2">
          {MOOD_IDS.map((id) => (
            <li key={id}>
              <h3 className="font-display text-lg text-bone">{MOODS[id].label}</h3>
              <p className="text-sm leading-relaxed text-bone-dim">{MOODS[id].blurb}</p>
            </li>
          ))}
        </ul>
      </section>

      <footer className="border-t border-edge/60">
        <div className="mx-auto flex w-full max-w-4xl flex-wrap items-center gap-x-6 gap-y-2 px-5 py-8 text-sm text-bone-faint">
          <span>Porchlight</span>
          <Link href="/studio" className="hover:text-bone">Studio</Link>
          <Link href="/render" className="hover:text-bone">Render</Link>
          <Link href="/library" className="hover:text-bone">Library</Link>
          <Link href="/guide" className="hover:text-bone">Guide</Link>
        </div>
      </footer>
    </main>
  );
}
