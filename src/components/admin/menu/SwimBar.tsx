"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Button, Input } from "@/components/admin/ui";
import { useLocale } from "@/lib/i18n";
import { MENU_LABELS } from "./menu-labels";
import { navCounts, swimmerSearch } from "./admin-shared";
import { SWIM_SECTIONS, swimScreenAt, swimScreenCount, swimSectionOf } from "./swim-sections";

const tabStyle = (active: boolean) =>
  `inline-flex min-h-[40px] items-center gap-2 whitespace-nowrap rounded-xl border px-3.5 text-sm font-semibold transition-colors ${
    active
      ? "border-[var(--primary)] bg-[var(--primary)] text-[var(--background)]"
      : "border-[var(--border)] bg-[var(--surface)] text-[var(--muted)] hover:border-[var(--border-strong)] hover:text-[var(--foreground)]"
  }`;

/** On top of every AQA Swim page: the swimmer search, then the tabs of the open section. */
export function SwimBar() {
  const router = useRouter();
  const pathname = usePathname();
  const tab = useSearchParams()?.get("tab");
  const { locale, dir } = useLocale();
  const labels = MENU_LABELS[locale];
  const counts = navCounts.use();
  const term = swimmerSearch.use();

  const screen = swimScreenAt(pathname, tab);
  const section = swimSectionOf(screen);
  // The list filters while typing; every other page needs the button or Enter to go there.
  const onList = pathname === "/admin/swim" && screen?.key === "confirmed";

  return (
    <div className="space-y-3 print:hidden" dir={dir}>
      <form
        role="search"
        className="flex gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          if (!onList) router.push("/admin/swim");
        }}
      >
        <div className="min-w-0 flex-1">
          <Input
            type="search"
            value={term}
            onChange={(event) => swimmerSearch.set(event.target.value)}
            placeholder={labels.searchSwimmer}
            aria-label={labels.searchSwimmer}
            autoComplete="off"
          />
        </div>
        {!onList && (
          <Button type="submit" variant="secondary">
            {labels.searchGo}
          </Button>
        )}
      </form>

      {/* The side menu shows the sections on large screens. The wrapper carries lg:hidden: .mobile-scroll-tabs sets display. */}
      <div className="lg:hidden">
        <nav className="mobile-scroll-tabs" aria-label={labels.sections}>
          {SWIM_SECTIONS.map((item) => {
            const waiting = item.screens.reduce((sum, { key }) => sum + swimScreenCount(key, counts), 0);
            const active = item.key === section?.key;
            return (
              <Link
                key={item.key}
                prefetch={false}
                href={item.screens[0].href}
                aria-current={active ? "true" : undefined}
                className={`inline-flex min-h-[40px] items-center gap-1.5 border-b-2 px-2.5 text-sm font-semibold ${
                  active ? "border-[var(--primary)] text-[var(--foreground)]" : "border-transparent text-[var(--muted)]"
                }`}
              >
                {labels[`section_${item.key}`]}
                {waiting > 0 && <span className="text-xs text-[var(--accent)]">{waiting}</span>}
              </Link>
            );
          })}
        </nav>
      </div>

      <nav className="mobile-scroll-tabs md:flex-wrap" aria-label={section ? labels[`section_${section.key}`] : labels.sections}>
        {section?.screens.map(({ key, href }) => {
          const waiting = swimScreenCount(key, counts);
          const active = key === screen?.key;
          return (
            <Link key={key} prefetch={false} href={href} aria-current={active ? "page" : undefined} className={tabStyle(active)}>
              {labels[`screen_${key}`]}
              {waiting > 0 && (
                <span className="rounded-full bg-[var(--surface-2)] px-1.5 py-0.5 text-[11px] font-bold leading-none text-[var(--foreground)]">
                  {waiting}
                </span>
              )}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
