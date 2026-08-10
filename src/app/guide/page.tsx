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

export default function GuidePage() {
  return (
    /*
      A reading page. One measure of about seventy characters, leading loose
      enough to sit with for ten minutes, and no ornament that is not doing
      work. The contents used to be a bordered box, which was the last card in
      the build; it is a row of links now, separated by tone.
    */
    <main className="mx-auto w-full max-w-3xl flex-1 px-5 pb-24 pt-14">
      <h1 className="font-display text-title tracking-tight">Guide</h1>
      <p className="mt-5 max-w-[68ch] text-lg leading-[1.75] text-bone-dim">
        Nothing here assumes you have used music software before. Every entry answers what
        you will hear if you change something, not what it does technically. If a control is
        subtle, it says so — and one or two of them are subtle enough that the honest answer
        is that you will not hear much.
      </p>

      <nav aria-label="On this page" className="mt-10 border-y border-edge/60 py-4">
        <h2 className="sr-only">On this page</h2>
        <ul className="flex flex-wrap gap-x-6 gap-y-2 font-mono text-xs uppercase tracking-[0.14em]">
          <li><a href="#how-it-works" className="text-dim hover:text-lamp">How this works</a></li>
          {GLOSSARY_GROUPS.map((group) => (
            <li key={group.id}>
              <a href={`#${group.id}`} className="text-dim hover:text-lamp">{group.title}</a>
            </li>
          ))}
          <li><a href="#youtube" className="text-dim hover:text-lamp">On YouTube</a></li>
        </ul>
      </nav>

      {/* ---- how it works -------------------------------------------------- */}
      <section id="how-it-works" className="mt-16 scroll-mt-6">
        <h2 className="font-display text-3xl tracking-tight">How this works</h2>
        <p className="mt-4 max-w-[68ch] text-lg leading-[1.75] text-bone-dim">
          End to end, from one number to a file on your disk. Five minutes of reading should
          be enough to explain to someone else why two people with the same seed get the
          same song — and why nothing in the file exists anywhere else to be matched against.
        </p>

        <PipelineDiagram />

        <ol className="mt-10 flex flex-col gap-8">
          {PIPELINE_STEPS.map((step) => (
            <li key={step.title}>
              <h3 className="font-display text-xl text-bone">{step.title}</h3>
              <p className="mt-2 max-w-[68ch] leading-[1.75] text-bone-dim">{step.body}</p>
            </li>
          ))}
        </ol>
      </section>

      {/* ---- the glossary --------------------------------------------------- */}
      {GLOSSARY_GROUPS.map((group) => {
        const entries = GLOSSARY.filter((entry) => entry.group === group.id);
        if (entries.length === 0) return null;
        return (
          <section key={group.id} id={group.id} className="mt-20 scroll-mt-6">
            <h2 className="font-display text-3xl tracking-tight">{group.title}</h2>
            <p className="mt-4 max-w-[68ch] text-lg leading-[1.75] text-bone-dim">{group.blurb}</p>

            <dl className="mt-8 flex flex-col gap-9">
              {entries.map((entry) => (
                <div key={entry.id} id={`term-${entry.id}`} className="scroll-mt-6">
                  <dt className="font-display text-xl text-bone">
                    {entry.label}
                    <span className="ml-3 font-body text-base font-normal text-bone-faint">
                      {entry.short}
                    </span>
                  </dt>
                  <dd className="mt-2 max-w-[68ch] leading-[1.75] text-bone-dim">
                    <p>{entry.plain}</p>
                    {entry.range ? (
                      <p className="mt-3 text-sm text-bone-faint">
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

      {/* ---- licensing ------------------------------------------------------ */}
      <section id="youtube" className="mt-20 scroll-mt-6">
        <h2 className="font-display text-3xl tracking-tight">Can I put this on YouTube?</h2>

        <dl className="mt-8 flex flex-col gap-9">
          {LICENSING.map((item) => (
            <div key={item.question}>
              <dt className="font-display text-xl text-bone">{item.question}</dt>
              <dd className="mt-2 max-w-[68ch] leading-[1.75] text-bone-dim">{item.answer}</dd>
            </div>
          ))}
        </dl>

        <h3 className="mt-14 font-display text-2xl tracking-tight">
          Turning a WAV into something you can upload
        </h3>
        <p className="mt-3 max-w-[68ch] leading-[1.75] text-bone-dim">
          YouTube will not take a bare WAV. These use{" "}
          <a
            href="https://ffmpeg.org/"
            className="text-sage underline"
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
              <h4 className="font-display text-lg text-bone">{recipe.title}</h4>
              <p className="mt-2 max-w-[68ch] leading-[1.7] text-sm text-bone-dim">{recipe.note}</p>
              <CopyableCommand command={recipe.command} label={recipe.title} />
            </div>
          ))}
        </div>
      </section>

      <p className="mt-20 border-t border-edge/60 pt-8 max-w-[68ch] leading-[1.75] text-bone-dim">
        Ready to try it?{" "}
        <Link href="/studio" className="text-sage underline">
          Open the studio
        </Link>
        . Nothing you do there can break anything, and every control has this text behind
        the question mark next to it.
      </p>
    </main>
  );
}
