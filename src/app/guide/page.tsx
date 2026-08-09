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
    <main className="mx-auto w-full max-w-3xl flex-1 px-5 py-10">
      <h1 className="font-display text-4xl tracking-tight">Guide</h1>
      <p className="mt-3 max-w-prose text-bone-dim">
        Nothing here assumes you have used music software before. Every entry answers what
        you will hear if you change something, not what it does technically. If a control is
        subtle, it says so.
      </p>

      <nav aria-label="On this page" className="mt-6 rounded-xl border border-edge bg-panel p-4">
        <h2 className="mb-2 font-display text-sm uppercase tracking-wider text-bone-faint">
          On this page
        </h2>
        <ul className="flex flex-wrap gap-x-5 gap-y-1 text-sm">
          <li><a href="#how-it-works" className="text-sage underline">How this works</a></li>
          {GLOSSARY_GROUPS.map((group) => (
            <li key={group.id}>
              <a href={`#${group.id}`} className="text-sage underline">{group.title}</a>
            </li>
          ))}
          <li><a href="#youtube" className="text-sage underline">Can I put this on YouTube?</a></li>
        </ul>
      </nav>

      {/* ---- how it works -------------------------------------------------- */}
      <section id="how-it-works" className="mt-12 scroll-mt-6">
        <h2 className="font-display text-2xl">How this works</h2>
        <p className="mt-2 max-w-prose text-bone-dim">
          End to end, from one number to a file on your disk. Five minutes of reading should
          be enough to explain to someone else why two people with the same seed get the
          same song.
        </p>

        <PipelineDiagram />

        <ol className="mt-8 flex flex-col gap-6">
          {PIPELINE_STEPS.map((step) => (
            <li key={step.title}>
              <h3 className="font-display text-lg text-bone">{step.title}</h3>
              <p className="mt-1 max-w-prose leading-relaxed text-bone-dim">{step.body}</p>
            </li>
          ))}
        </ol>
      </section>

      {/* ---- the glossary --------------------------------------------------- */}
      {GLOSSARY_GROUPS.map((group) => {
        const entries = GLOSSARY.filter((entry) => entry.group === group.id);
        if (entries.length === 0) return null;
        return (
          <section key={group.id} id={group.id} className="mt-14 scroll-mt-6">
            <h2 className="font-display text-2xl">{group.title}</h2>
            <p className="mt-2 max-w-prose text-bone-dim">{group.blurb}</p>

            <dl className="mt-6 flex flex-col gap-6">
              {entries.map((entry) => (
                <div key={entry.id} id={`term-${entry.id}`} className="scroll-mt-6 border-l-2 border-edge pl-4">
                  <dt className="font-display text-lg text-bone">
                    {entry.label}
                    <span className="ml-2 font-body text-sm font-normal text-bone-faint">
                      {entry.short}
                    </span>
                  </dt>
                  <dd className="mt-1 max-w-prose leading-relaxed text-bone-dim">
                    <p>{entry.plain}</p>
                    {entry.range ? (
                      <p className="mt-2 text-sm text-bone-faint">
                        <span className="font-mono uppercase tracking-wider">Range </span>
                        {entry.range}
                      </p>
                    ) : null}
                    {entry.hear ? (
                      <p className="mt-2 text-sm text-sage">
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
      <section id="youtube" className="mt-14 scroll-mt-6">
        <h2 className="font-display text-2xl">Can I put this on YouTube?</h2>

        <dl className="mt-6 flex flex-col gap-6">
          {LICENSING.map((item) => (
            <div key={item.question} className="border-l-2 border-sage-dim pl-4">
              <dt className="font-display text-lg text-bone">{item.question}</dt>
              <dd className="mt-1 max-w-prose leading-relaxed text-bone-dim">{item.answer}</dd>
            </div>
          ))}
        </dl>

        <h3 className="mt-10 font-display text-xl">Turning a WAV into something you can upload</h3>
        <p className="mt-2 max-w-prose text-bone-dim">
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

        <div className="mt-6 flex flex-col gap-6">
          {FFMPEG_RECIPES.map((recipe) => (
            <div key={recipe.title}>
              <h4 className="font-display text-lg text-bone">{recipe.title}</h4>
              <p className="mt-1 max-w-prose text-sm text-bone-dim">{recipe.note}</p>
              <CopyableCommand command={recipe.command} label={recipe.title} />
            </div>
          ))}
        </div>
      </section>

      <p className="mt-14 border-t border-edge pt-6 text-sm text-bone-dim">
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
