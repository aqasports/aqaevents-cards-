"use client";

import Link from "next/link";
import { PageHeader, StatCard, Card } from "@/components/admin/ui";
import { useTranslations } from "@/lib/i18n";
import { MENU_LABELS } from "@/components/admin/menu/menu-labels";
import { SWIM_SECTIONS } from "@/components/admin/menu/swim-sections";

type AcademyClientProps = {
  swimmersCount: number;
  pendingLeadsCount: number;
  activeGroupsCount: number;
  swimRevenueTotal: number;
};

export default function AcademyClient({
  swimmersCount,
  pendingLeadsCount,
  activeGroupsCount,
  swimRevenueTotal,
}: AcademyClientProps) {
  const { t, dir, locale } = useTranslations("academyHub");
  const labels = MENU_LABELS[locale];

  const fmtDA = (amount: number) => `${amount.toLocaleString("fr-DZ")} DA`;

  return (
    <div className="space-y-6 animate-fade-in" dir={dir}>
      <PageHeader
        title={t("title")}
        description={t("subtitle")}
        action={
          <Link
            href="/admin/swim"
            className="inline-flex items-center gap-2 rounded-xl bg-[var(--primary)] px-4 py-2.5 text-sm font-bold text-white shadow-sm hover:bg-[var(--primary-hover)] transition-colors"
          >
            <span>{t("openFullSwimWorkspace")}</span>
            <span>→</span>
          </Link>
        }
      />

      {/* Academy / Swim KPIs */}
      <div className="grid gap-3 grid-cols-2 lg:grid-cols-4">
        <StatCard
          label={t("kpiSwimmers")}
          value={swimmersCount}
          animated={true}
          icon={
            <svg className="h-5 w-5 text-sky-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z" />
            </svg>
          }
        />
        <StatCard
          label={t("kpiLeads")}
          value={pendingLeadsCount}
          animated={true}
          icon={
            <svg className="h-5 w-5 text-amber-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M18 9v3m0 0v3m0-3h3m-3 0h-3m-2-5a4 4 0 11-8 0 4 4 0 018 0zM3 20a6 6 0 0112 0v1H3v-1z" />
            </svg>
          }
        />
        <StatCard
          label={t("kpiGroups")}
          value={activeGroupsCount}
          animated={true}
          icon={
            <svg className="h-5 w-5 text-cyan-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M19 11H5m14 0a2 2 0 012 2v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6a2 2 0 012-2m14 0V9a2 2 0 00-2-2M5 11V9a2 2 0 012-2m0 0V5a2 2 0 012-2h6a2 2 0 012 2v2M7 7h10" />
            </svg>
          }
        />
        <StatCard
          label={t("kpiRevenue")}
          value={fmtDA(swimRevenueTotal)}
          icon={
            <svg className="h-5 w-5 text-emerald-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
          }
        />
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {SWIM_SECTIONS.map((section) => (
          <Card key={section.key} className="space-y-2">
            <h2 className="text-base font-bold text-[var(--foreground)]">{labels[`section_${section.key}`]}</h2>
            <ul>
              {section.screens.map((screen) => (
                <li key={screen.key}>
                  <Link
                    href={screen.href}
                    className="flex min-h-[40px] items-center rounded-lg px-2 text-sm font-medium text-[var(--muted)] transition-colors hover:bg-[var(--surface-2)] hover:text-[var(--foreground)]"
                  >
                    {labels[`screen_${screen.key}`]}
                  </Link>
                </li>
              ))}
            </ul>
          </Card>
        ))}
      </div>
    </div>
  );
}
