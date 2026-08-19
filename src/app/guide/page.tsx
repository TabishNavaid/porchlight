import type { Metadata } from "next";
import Link from "next/link";

import { CopyableCommand } from "@/components/CopyableCommand";
import { PipelineDiagram } from "@/components/PipelineDiagram";
import {
  FFMPEG_RECIPES, GLOSSARY, GLOSSARY_GROUPS, LICENSING, PIPELINE_STEPS,
} from "@/content/glossary";

export const metadata: Metadata = {
  title: "Guide — Porchlight",
  description:
    "What every control does, in plain language, for someone who has never used music software. Plus how the whole thing works, and what you are allowed to do with the output.",
};

/** One measure, about seventy characters, inside whichever ground it landed on. */
const COLUMN = "mx-auto w-full max-w-3xl px-5";

/**
 * A contents entry is a navigation target rather than a word in a sentence, so
 * it does not get the inline exception to the 24-pixel minimum and has to carry
 * its own height.
 */
const NAV_LINK = "inline-flex min-h-[24px] items-center text-on-band-soft hover:text-on-band-accent";

export default function GuidePage() {
  return (
    /*
      A reading page, in chapters.
      
      One measure of about seventy characters, leading loose enough to sit with
      for ten minutes, and no ornament that is not doing work. What changed is
      the ground: the walkthrough, the reference and the licence answers each
      get their own, so scrolling past a boundary tells you that you have
      finished something. The licence chapter takes plum, the same ground the
      claim has on the landing page, because it is the same claim.
    */
    <main className="flex-1">
      <section className="band-paper">
      <div className={`${COLUMN} pb-14 pt-14`}>
      <h1 className="font-display text-title tracking-tight text-on-band">Guide</h1>
      <p className="mt-5 max-w-[68ch] text-lg leading-[1.75] text-on-band-soft">
        Nothing here assumes you have used music software before. Every entry answers what
        you will hear if you change something, not what it does technically. If a control is
        subtle, it says so — and one or two of them are subtle enough that the honest answer
        is that you will not hear much.
      </p>

      <nav aria-label="On this page" className="mt-10 border-y border-line/60 py-4">
        <h2 className="sr-only">On this page</h2>
        <ul className="flex flex-wrap gap-x-6 gap-y-2 font-mono text-xs uppercase tracking-[0.14em]">
          <li><a href="#how-it-works" className={NAV_LINK}>How this works</a></li>
          {GLOSSARY_GROUPS.map((group) => (
            <li key={group.id}>
              <a href={`#${group.id}`} className={NAV_LINK}>{group.title}</a>
            </li>
          ))}
          <li><a href="#youtube" className={NAV_LINK}>On YouTube</a></li>
        </ul>
      </nav>
      </div>
      </section>

      {/* ---- how it works -------------------------------------------------- */}
      <section id="how-it-works" className="band-card scroll-mt-6">
        <div className={`${COLUMN} py-16`}>
        <h2 className="font-display text-3xl tracking-tight text-on-band">How this works</h2>
        <p className="mt-4 max-w-[68ch] text-lg leading-[1.75] text-on-band-soft">
          End to end, from one number to a file on your disk. Five minutes of reading should
          be enough to explain to someone else why two people with the same seed get the
          same song — and why nothing in the file exists anywhere else to be matched against.
        </p>

        <PipelineDiagram />

        <ol className="mt-10 flex flex-col gap-8">
          {PIPELINE_STEPS.map((step) => (
            <li key={step.title}>
              <h3 className="font-display text-xl text-on-band">{step.title}</h3>
              <p className="mt-2 max-w-[68ch] leading-[1.75] text-on-band-soft">{step.body}</p>
            </li>
          ))}
        </ol>
        </div>
      </section>

      {/* ---- the glossary --------------------------------------------------- */}
      <div className="band-paper">
      {GLOSSARY_GROUPS.map((group) => {
        const entries = GLOSSARY.filter((entry) => entry.group === group.id);
        if (entries.length === 0) return null;
        return (
          <section key={group.id} id={group.id} className={`${COLUMN} scroll-mt-6 pt-16`}>
            <h2 className="font-display text-3xl tracking-tight text-on-band">{group.title}</h2>
            <p className="mt-4 max-w-[68ch] text-lg leading-[1.75] text-on-band-soft">{group.blurb}</p>

            <dl className="mt-8 flex flex-col gap-9">
              {entries.map((entry) => (
                <div key={entry.id} id={`term-${entry.id}`} className="scroll-mt-6">
                  <dt className="font-display text-xl text-on-band">
                    {entry.label}
                    <span className="ml-3 font-body text-base font-normal text-on-band-soft">
                      {entry.short}
                    </span>
                  </dt>
                  <dd className="mt-2 max-w-[68ch] leading-[1.75] text-on-band-soft">
                    <p>{entry.plain}</p>
                    {entry.range ? (
                      <p className="mt-3 text-sm text-on-band-soft">
                        <span className="font-mono uppercase tracking-wider">Range </span>
                        {entry.range}
                      </p>
                    ) : null}
                    {entry.hear ? (
                      <p className="mt-3 text-sm text-sage">
                        <span className="font-mono uppercase tracking-wider">Hear it </span>
                        {entry.hear}
                      </p>
                    ) : null}
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        );
      })}
      <div className={`${COLUMN} pb-16`} />
      </div>

      {/* ---- licensing ------------------------------------------------------ */}
      <section id="youtube" className="band-plum scroll-mt-6">
        <div className={`${COLUMN} py-16`}>
        {/*
          The chapter takes the claim as its title rather than repeating the
          first question underneath it, and it is the same sentence on the same
          ground as the landing page and every track page.
        */}
        <h2 className="font-display text-3xl tracking-tight text-on-band">
          You own what comes out.
        </h2>

        <dl className="mt-8 flex flex-col gap-9">
          {LICENSING.map((item) => (
            <div key={item.question}>
              <dt className="font-display text-xl text-on-band">{item.question}</dt>
              <dd className="mt-2 max-w-[68ch] leading-[1.75] text-on-band-soft">{item.answer}</dd>
            </div>
          ))}
        </dl>

        </div>
      </section>

      {/*
        The recipes leave the plum chapter for a paper one.

        Partly because shell commands are a practical appendix rather than part
        of the claim, and partly because a block that paints its own ground
        inside a coloured band is a measurement problem as well as a design one:
        the command runs wider than the block that clips it, so the contrast
        checker samples the band behind the overflow and reads 1.33:1 for text
        that is in fact always on paper.
      */}
      <section className="band-paper">
        <div className={`${COLUMN} py-16`}>
        <h3 className="font-display text-2xl tracking-tight text-on-band">
          Turning a WAV into something you can upload
        </h3>
        <p className="mt-3 max-w-[68ch] leading-[1.75] text-on-band-soft">
          YouTube will not take a bare WAV. These use{" "}
          <a
            href="https://ffmpeg.org/"
            className="text-on-band-accent underline"
            rel="noreferrer noopener"
            target="_blank"
          >
            ffmpeg
          </a>
          , a free command-line tool. Install it, put your files in one folder, open a
          terminal there, and paste.
        </p>

        <div className="mt-8 flex flex-col gap-8">
          {FFMPEG_RECIPES.map((recipe) => (
            <div key={recipe.title}>
              <h4 className="font-display text-lg text-on-band">{recipe.title}</h4>
              <p className="mt-2 max-w-[68ch] leading-[1.7] text-sm text-on-band-soft">{recipe.note}</p>
              <CopyableCommand command={recipe.command} label={recipe.title} />
            </div>
          ))}
        </div>
        </div>
      </section>

      <section className="band-paper">
        <div className={`${COLUMN} py-16`}>
          <p className="max-w-[68ch] leading-[1.75] text-on-band-soft">
            Ready to try it?{" "}
            <Link href="/studio" className="text-on-band-accent underline">
              Open the studio
            </Link>
            . Nothing you do there can break anything, and every control has this text
            behind the question mark next to it.
          </p>
        </div>
      </section>
    </main>
  );
}
