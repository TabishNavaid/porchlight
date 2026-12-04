"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { DisplayToggles } from "@/components/DisplayToggles";
import { ThemeToggle } from "@/components/ThemeToggle";
import { PixelIcon, type IconName } from "@/pixel/PixelIcon";

/**
 * The way around: a row of square buttons in the corner, like a game's menu.
 *
 * Each button is a small pixel picture with its name: beside it on a wide
 * screen, and behind it, for a screen reader and on hover, where there is no
 * room. The one for the page you are on is lit red. After the pages come the
 * three switches for how the page looks and behaves.
 */
const LINKS: { href: string; label: string; icon: IconName }[] = [
  { href: "/", label: "Radio", icon: "radio" },
  { href: "/studio", label: "Studio", icon: "studio" },
  { href: "/render", label: "Render", icon: "render" },
  { href: "/library", label: "Library", icon: "library" },
  { href: "/guide", label: "Guide", icon: "guide" },
];

export function SiteNav() {
  const pathname = usePathname();
  const home = pathname === "/";

  return (
    <header className="mx-auto flex w-full max-w-[88rem] items-start gap-3 px-4 pt-4 sm:px-8 sm:pt-6">
      {/* The name, everywhere but the page whose own box already says it. */}
      {home ? null : (
        <Link href="/" className="btn-soft inline-flex min-h-[44px] items-center px-3 font-display text-xl leading-none">
          Porchlight
        </Link>
      )}
      <nav aria-label="Main" className="ml-auto">
        <ul className="flex flex-wrap items-center justify-end gap-2">
          {LINKS.map((link) => {
            const active = link.href === "/"
              ? home
              : pathname === link.href || pathname.startsWith(`${link.href}/`);
            return (
              <li key={link.href}>
                <Link
                  href={link.href}
                  aria-current={active ? "page" : undefined}
                  title={link.label}
                  className="btn-round"
                >
                  <PixelIcon name={link.icon} />
                  {/* The name beside the picture wherever there is room for it. */}
                  <span className="max-xl:sr-only">{link.label}</span>
                </Link>
              </li>
            );
          })}
          <li>
            <ThemeToggle />
          </li>
          <DisplayToggles />
        </ul>
      </nav>
    </header>
  );
}
