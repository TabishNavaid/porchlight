"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { ThemeToggle } from "@/components/ThemeToggle";

const LINKS = [
  { href: "/studio", label: "Studio" },
  { href: "/render", label: "Render" },
  { href: "/library", label: "Library" },
  { href: "/guide", label: "Guide" },
];

export function SiteNav() {
  const pathname = usePathname();

  return (
    <header className="border-b border-edge/70 bg-room/50">
      <nav aria-label="Main" className="mx-auto flex max-w-6xl items-center gap-6 px-5 py-3">
        <Link
          href="/"
          className="font-display text-lg tracking-tight text-bone hover:text-lamp"
        >
          Porchlight
        </Link>
        <ul className="flex items-center gap-1">
          {LINKS.map((link) => {
            const active = pathname === link.href || pathname.startsWith(`${link.href}/`);
            return (
              <li key={link.href}>
                <Link
                  href={link.href}
                  aria-current={active ? "page" : undefined}
                  className={[
                    "flex min-h-[24px] items-center rounded px-3 py-1.5 text-sm",
                    active
                      ? "bg-panel-raised text-bone"
                      : "text-bone-dim hover:bg-panel-raised/60 hover:text-bone",
                  ].join(" ")}
                >
                  {link.label}
                </Link>
              </li>
            );
          })}
        </ul>
        <div className="ml-auto">
          <ThemeToggle />
        </div>
      </nav>
    </header>
  );
}
