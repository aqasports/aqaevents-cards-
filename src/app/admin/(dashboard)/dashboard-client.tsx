"use client";

import { useState, useEffect, Suspense } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { PageHeader, StatCard, Card, Badge, Alert } from "@/components/admin/ui";
import { QuickBalanceCharger } from "@/components/admin/QuickBalanceCharger";
import { useTranslations, formatDate } from "@/lib/i18n";
import { MENU_LABELS } from "@/components/admin/menu/menu-labels";

type ClientCard = {
  cardCode: string;
};

type LowBalanceClient = {
  id: string;
  fullName: string;
  balance: number;
  cards: ClientCard[];
};

type RecentRedemption = {
  id: string;
  creditsUsed: number;
  redeemedAt: string | Date;
  sessionDate?: string | null;
  checkInAt?: string | null;
  client: {
    fullName: string;
    id: string;
  };
  activity: {
    name: string;
  };
};

type DashboardClientProps = {
  clientCount: number;
  activeCards: number;
  todayRedemptions: number;
  creditsRemaining: number;
  creditsSold: number;
  creditsUsed: number;
  lowBalance: LowBalanceClient[];
  recentRedemptions: RecentRedemption[];

  revenueToday: number;
  revenueThisMonth: number;
  revenueThisYear: number;
  popularActivityName: string;
  attendanceRate: number;
  utilizationRate: number;
  inactiveCardsCount: number;
  newClientsThisMonth: number;
  returningClientsCount: number;
  soldCreditRevenue: number;
  creditRate: number;

  // Filiere 1: AQA Sports Academy (AQA Swim)
  swimMembersCount: number;
  swimPendingLeadsCount: number;
  swimActiveGroupsCount: number;
  swimRevenueTotal: number;

  // Filiere 3: AQA Store
  storeProductsCount: number;
  swimGearArticlesCount: number;
  swimGearUnitsSold: number;
  swimGearRevenue: number;
};

const ICONS = {
  clipboardCheck: "M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2H9m2-2a2 2 0 00-2 2v1c0 .55.45 1 1 1h2c.55 0 1-.45 1-1V5a2 2 0 00-2-2h-2m-4 9l2 2 4-4",
  userPlus: "M18 9v3m0 0v3m0-3h3m-3 0h-3m-2-5a4 4 0 11-8 0 4 4 0 018 0zM3 20a6 6 0 0112 0v1H3v-1z",
  bag: "M16 11V7a4 4 0 00-8 0v4M5 9h14l1 12H4L5 9z",
  coach: "M12 4.354a4 4 0 100 5.292M15 21H3v-1a6 6 0 0112 0v1zm0 0h6v-1a6 6 0 00-9-5.197M13 7a4 4 0 11-8 0 4 4 0 018 0z",
  bolt: "M13 10V3L4 14h7v7l9-11h-7z",
  globe: "M3.055 11H5a2 2 0 012 2v1a2 2 0 002 2 2 2 0 012 2v2.945M8 3.935V5.5A2.5 2.5 0 0010.5 8h.5a2 2 0 012 2 2 2 0 104 0 2 2 0 012-2h1.064M15 20.488V18a2 2 0 012-2h3.064M21 12a9 9 0 11-18 0 9 9 0 0118 0z",
};

function Icon({ d, className }: { d: string; className: string }) {
  return (
    <svg aria-hidden="true" className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
      <path strokeLinecap="round" strokeLinejoin="round" d={d} />
    </svg>
  );
}

const PILLAR_ACTION =
  "flex min-h-[44px] items-center justify-center rounded-xl border border-[var(--border-strong)] bg-[var(--surface-2)] px-4 text-sm font-semibold text-[var(--foreground)] transition-colors hover:border-[var(--primary)]";

type MetricRow = [label: string, value: string | number, hint?: string];

function MetricList({ rows }: { rows: MetricRow[] }) {
  return (
    <dl className="divide-y divide-[var(--border)]">
      {rows.map(([label, value, hint]) => (
        <div key={label} className="flex items-baseline justify-between gap-3 py-2">
          <dt className="text-sm text-[var(--muted)]">
            {label}
            {hint ? <span className="block text-xs">{hint}</span> : null}
          </dt>
          <dd className="text-end text-base font-semibold tabular-nums text-[var(--foreground)]">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function MetricPanel({ title, rows }: { title: string; rows: MetricRow[] }) {
  return (
    <Card>
      <h3 className="mb-1 text-sm font-semibold text-[var(--foreground)]">{title}</h3>
      <MetricList rows={rows} />
    </Card>
  );
}

function PillarCard({
  visibility,
  tone,
  icon,
  title,
  stats,
  links,
  action,
}: {
  visibility: string;
  tone: string;
  icon: string;
  title: string;
  stats: MetricRow[];
  links: [href: string, label: string][];
  action: React.ReactNode;
}) {
  return (
    <Card className={`flex-col gap-4 ${visibility}`}>
      <div className="flex items-center gap-3">
        <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${tone}`}>
          <Icon d={icon} className="h-5 w-5" />
        </div>
        <h3 className="text-base font-semibold leading-tight text-[var(--foreground)]">{title}</h3>
      </div>
      <MetricList rows={stats} />
      <div className="flex flex-wrap gap-1.5">
        {links.map(([href, label]) => (
          <Link
            key={href}
            href={href}
            className="inline-flex min-h-[32px] items-center rounded-lg border border-[var(--border)] px-2.5 text-xs font-medium text-[var(--muted)] transition-colors hover:border-[var(--primary)]/50 hover:text-[var(--foreground)]"
          >
            {label}
          </Link>
        ))}
      </div>
      <div className="mt-auto">{action}</div>
    </Card>
  );
}

function DashboardClientInner({
  clientCount,
  activeCards,
  todayRedemptions,
  creditsRemaining,
  creditsSold,
  creditsUsed,
  lowBalance,
  recentRedemptions,

  revenueToday,
  revenueThisMonth,
  revenueThisYear,
  popularActivityName,
  attendanceRate,
  utilizationRate,
  inactiveCardsCount,
  newClientsThisMonth,
  returningClientsCount,
  soldCreditRevenue,
  creditRate,

  swimMembersCount,
  swimPendingLeadsCount,
  swimActiveGroupsCount,
  swimRevenueTotal,

  storeProductsCount,
  swimGearArticlesCount,
  swimGearUnitsSold,
  swimGearRevenue,
}: DashboardClientProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { t, dir, locale } = useTranslations("dashboard");
  const { t: tNav } = useTranslations("nav");
  const menu = MENU_LABELS[locale];

  const [viewMode, setViewMode] = useState<"erp" | "events">("erp");
  const [mobileFiliereFilter, setMobileFiliereFilter] = useState<"all" | "academy" | "events" | "store">("all");

  useEffect(() => {
    const v = searchParams?.get("view");
    if (v === "events") {
      setViewMode("events");
    } else {
      setViewMode("erp");
    }
  }, [searchParams]);

  function handleSwitchView(next: "erp" | "events") {
    setViewMode(next);
    if (next === "events") {
      router.replace("/admin?view=events", { scroll: false });
    } else {
      router.replace("/admin", { scroll: false });
    }
  }

  const lowBalanceNames = lowBalance.map((c) => c.fullName).join(", ");
  const alertText = t("lowBalanceAlert", { names: lowBalanceNames });

  const fmtCurrency = (n: number) => {
    return n.toLocaleString("fr-DZ") + " DA"; // non-breaking: amount and unit stay on one line
  };

  // Ordered by how often the desk uses them; the first one is the highlighted action.
  const quickActionsList = [
    { href: "/admin/redeem", label: t("actionRedeem"), desc: t("redeemDesc"), icon: ICONS.clipboardCheck },
    { href: "/admin/clients/new", label: t("actionNewClient"), desc: t("newClientDesc"), icon: ICONS.userPlus },
    { href: "/admin/store", label: t("actionAddProduct"), desc: t("addProductDesc"), icon: ICONS.bag },
    { href: "/admin/users?tab=coaches", label: t("actionLinkCoach"), desc: t("linkCoachDesc"), icon: ICONS.coach },
    { href: "/admin/activities", label: t("actionAddActivity"), desc: t("addActivityDesc"), icon: ICONS.bolt },
  ];

  const viewTab = (active: boolean) =>
    `min-h-[40px] rounded-lg px-3.5 text-sm font-semibold transition-colors cursor-pointer ${
      active
        ? "bg-[var(--surface-2)] text-[var(--foreground)]"
        : "text-[var(--muted)] hover:text-[var(--foreground)]"
    }`;

  const filiereTabs = [
    ["all", menu.allLines],
    ["academy", tNav("filiereAcademy")],
    ["events", tNav("filiereEvents")],
    ["store", tNav("filiereStore")],
  ] as const;

  const pillarVisibility = (key: "academy" | "events" | "store") =>
    mobileFiliereFilter === "all" || mobileFiliereFilter === key ? "flex" : "hidden lg:flex";

  // The overview mixes three business lines, so Events-only figures must say so.
  const eventsHeading =
    viewMode === "erp" ? (
      <h2 className="mb-3 text-base font-semibold text-[var(--foreground)]">{t("pillar2Title")}</h2>
    ) : null;

  return (
    <div className="animate-fade-in space-y-6" dir={dir}>
      <PageHeader
        title={viewMode === "erp" ? t("title") : t("pillar2Title")}
        description={viewMode === "erp" ? t("description") : t("pillar2Desc")}
        action={
          <div className="inline-flex shrink-0 gap-1 self-start rounded-xl border border-[var(--border)] bg-[var(--surface)] p-1">
            <button type="button" aria-pressed={viewMode === "erp"} onClick={() => handleSwitchView("erp")} className={viewTab(viewMode === "erp")}>
              {t("erpViewAll")}
            </button>
            <button type="button" aria-pressed={viewMode === "events"} onClick={() => handleSwitchView("events")} className={viewTab(viewMode === "events")}>
              {t("erpViewEvents")}
            </button>
          </div>
        }
      />

      {/* Daily actions */}
      <nav aria-label={t("quickActions")} className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 xl:grid-cols-5">
        {quickActionsList.map((item, index) => (
          <Link
            key={item.href}
            href={item.href}
            title={item.desc}
            className={`flex min-h-[52px] items-center gap-2.5 rounded-xl border px-3.5 py-2.5 text-sm font-semibold transition-colors ${
              index === 0
                ? "col-span-2 border-[var(--primary)] bg-[var(--primary)] text-[var(--background)] hover:bg-[var(--primary-hover)] sm:col-span-1"
                : "border-[var(--border)] bg-[var(--surface)] text-[var(--foreground)] hover:border-[var(--primary)]/50 hover:bg-[var(--surface-2)]"
            }`}
          >
            <Icon d={item.icon} className={`h-5 w-5 shrink-0 ${index === 0 ? "" : "text-[var(--primary)]"}`} />
            <span className="min-w-0">{item.label}</span>
          </Link>
        ))}
      </nav>

      {/* Key numbers: AQA Events only (paid invoices and credits; no Swim payments or Store sales) */}
      {eventsHeading}
      {/* Money gets wide cells: amounts cannot wrap and StatCard clips overflow */}
      <div className="grid grid-cols-2 gap-3 2xl:grid-cols-4">
        <div className="col-span-2 sm:col-span-1">
          <StatCard label={t("revenueToday")} value={fmtCurrency(revenueToday)} />
        </div>
        <div className="col-span-2 sm:col-span-1">
          <StatCard label={t("revenueThisMonth")} value={fmtCurrency(revenueThisMonth)} />
        </div>
        <StatCard label={t("redemptionsToday")} value={todayRedemptions} animated />
        <StatCard
          label={t("creditsRemaining")}
          value={creditsRemaining}
          animated
          hint={`${creditsSold} ${t("sold")} · ${creditsUsed} ${t("used")}`}
        />
      </div>

      {lowBalance.length > 0 ? (
        <Alert tone="warning">
          {alertText}{" "}
          <Link href="/admin/clients" className="font-semibold underline">
            {t("addCredits")}
          </Link>
        </Alert>
      ) : null}

      <QuickBalanceCharger onBalanceUpdated={() => router.refresh()} />

      {/* Recent redemptions */}
      <Card>
        <div className="mb-2 flex items-center justify-between gap-3">
          <h3 className="text-base font-semibold">{t("recentRedemptions")}</h3>
          <Link href="/admin/reports" className="text-sm text-[var(--primary)] hover:underline">
            {t("viewAll")}
          </Link>
        </div>
        {recentRedemptions.length === 0 ? (
          <p className="py-6 text-center text-sm text-[var(--muted)]">{t("noRedemptions")}</p>
        ) : (
          <ul className="divide-y divide-[var(--border)]">
            {recentRedemptions.map((item) => (
              <li key={item.id} className="flex items-center justify-between gap-3 py-3 text-sm">
                <div className="min-w-0 text-start">
                  <Link href={`/admin/clients/${item.client.id}`} className="font-medium hover:text-[var(--primary)]">
                    {item.client.fullName}
                  </Link>
                  <p className="text-xs text-[var(--muted)]">
                    {item.activity.name}
                    {" · "}
                    {menu.eventOn.replace("{date}", formatDate(item.sessionDate || item.redeemedAt, locale, true))}
                    {item.checkInAt && ` · ${menu.checkedIn.replace("{date}", formatDate(item.checkInAt, locale, true))}`}
                  </p>
                </div>
                <Badge tone="warning">−{item.creditsUsed}</Badge>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {/* The 3 business lines (ERP overview only) */}
      {viewMode === "erp" && (
        <section className="space-y-3">
          <div className="flex flex-col gap-1 sm:flex-row sm:items-baseline sm:justify-between">
            <h2 className="text-base font-semibold text-[var(--foreground)]">{t("erpPillarsTitle")}</h2>
            <p className="text-xs text-[var(--muted)]">{t("erpPillarsSubtitle")}</p>
          </div>

          {/* Wrapper carries lg:hidden: .mobile-scroll-tabs sets display:flex and would override it */}
          <div className="lg:hidden">
            <div className="mobile-scroll-tabs">
              {filiereTabs.map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  aria-pressed={mobileFiliereFilter === key}
                  onClick={() => setMobileFiliereFilter(key)}
                  className={viewTab(mobileFiliereFilter === key)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid gap-4 lg:grid-cols-3">
            <PillarCard
              visibility={pillarVisibility("academy")}
              tone="bg-sky-500/15 text-sky-400"
              icon={ICONS.globe}
              title={t("pillar1Title")}
              stats={[
                [t("activeSwimmers"), swimMembersCount],
                [t("pendingSwimLeads"), swimPendingLeadsCount],
                [t("activeSwimGroups"), swimActiveGroupsCount],
                [t("swimRevenueCollected"), fmtCurrency(swimRevenueTotal)],
              ]}
              links={[
                ["/admin/swim", menu.screen_confirmed],
                ["/admin/swim/leads", `${menu.screen_leads} (${swimPendingLeadsCount})`],
                ["/admin/swim/groups", menu.screen_groups],
                ["/admin/swim/pool", menu.screen_pool],
                ["/admin/swim/coaching", menu.screen_coaching],
                ["/admin/swim/calls", menu.screen_calls],
                ["/admin/academy", t("openAcademyHub")],
              ]}
              action={
                <Link href="/admin/swim" className={PILLAR_ACTION}>
                  {t("openSwimManager")}
                </Link>
              }
            />
            <PillarCard
              visibility={pillarVisibility("events")}
              tone="bg-emerald-500/15 text-emerald-400"
              icon={ICONS.bolt}
              title={t("pillar2Title")}
              stats={[
                [t("totalClients"), clientCount],
                [t("activeCards"), activeCards],
                [t("creditsRemaining"), creditsRemaining],
                [t("revenueThisMonth"), fmtCurrency(revenueThisMonth)],
              ]}
              links={[
                ["/admin/redeem", tNav("redeem")],
                ["/admin/clients", tNav("clients")],
                ["/admin/activities", tNav("activities")],
                ["/admin/invoices", tNav("invoices")],
                ["/admin/organizations", tNav("organizations")],
                ["/admin/equipment", tNav("equipment")],
              ]}
              action={
                <button type="button" onClick={() => handleSwitchView("events")} className={`${PILLAR_ACTION} w-full cursor-pointer`}>
                  {t("openEventsConsole")}
                </button>
              }
            />
            <PillarCard
              visibility={pillarVisibility("store")}
              tone="bg-purple-500/15 text-purple-400"
              icon={ICONS.bag}
              title={t("pillar3Title")}
              stats={[
                [t("storeActiveProducts"), storeProductsCount],
                [t("swimGearArticles"), swimGearArticlesCount],
                [t("swimGearSoldUnits"), swimGearUnitsSold],
                [t("swimGearRevenue"), fmtCurrency(swimGearRevenue)],
              ]}
              links={[
                ["/admin/products", tNav("storePosCatalog")],
                ["/admin/store?tab=swim-gear", tNav("storeSwimGear")],
              ]}
              action={
                <Link href="/admin/store" className={PILLAR_ACTION}>
                  {t("openStoreHub")}
                </Link>
              }
            />
          </div>
        </section>
      )}

      {/* Detailed AQA Events metrics */}
      {eventsHeading}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <MetricPanel
          title={t("revenueSection")}
          rows={[
            [t("revenueThisYear"), fmtCurrency(revenueThisYear)],
            [t("soldCreditRevenue"), fmtCurrency(soldCreditRevenue), `${creditsSold} ${t("sold")} × ${creditRate} DA`],
          ]}
        />
        <MetricPanel
          title={t("activitiesSection")}
          rows={[
            [t("mostPopularActivity"), popularActivityName],
            [t("attendanceRate"), `${attendanceRate}%`],
            [t("utilizationRate"), `${utilizationRate}%`],
          ]}
        />
        <MetricPanel
          title={t("cardsSection")}
          rows={[
            [t("activeCardsMetric"), activeCards],
            [t("inactiveCardsMetric"), inactiveCardsCount],
          ]}
        />
        <MetricPanel
          title={t("clientsSection")}
          rows={[
            [t("totalClients"), clientCount],
            [t("newClientsThisMonth"), newClientsThisMonth],
            [t("returningClients"), returningClientsCount],
          ]}
        />
      </div>
    </div>
  );
}

export default function DashboardClient(props: DashboardClientProps) {
  return (
    <Suspense
      fallback={
        <div className="flex items-center justify-center min-h-[60vh]">
          <div className="text-sm text-[var(--muted)] animate-pulse">
            Loading AQA ERP Executive Hub...
          </div>
        </div>
      }
    >
      <DashboardClientInner {...props} />
    </Suspense>
  );
}
