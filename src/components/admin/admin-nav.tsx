"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { signOut } from "next-auth/react";
import { useState, useEffect, useRef, useCallback, Suspense } from "react";
import { useTranslations } from "@/lib/i18n";
import { CommandPalette } from "@/components/admin/command-palette";
import { invalidateCache } from "@/lib/use-data-cache";
import { navCounts } from "@/components/admin/menu/admin-shared";
import { ICONS, NAV_GROUPS, navLabel, type FiliereId, type NavGroup, type NavItem } from "@/components/admin/menu/nav-items";
import { swimScreenAt, swimSectionOf } from "@/components/admin/menu/swim-sections";

function detectFiliereFromLocation(pathname: string, searchParams: URLSearchParams | null): FiliereId {
  const view = searchParams?.get("view");

  if (pathname.startsWith("/admin/store") || pathname.startsWith("/admin/products")) {
    return "store";
  }
  if (pathname.startsWith("/admin/academy") || pathname.startsWith("/admin/swim")) {
    return "academy";
  }
  if (pathname === "/admin" && view === "events") {
    return "events";
  }
  if (
    pathname.startsWith("/admin/clients") ||
    pathname.startsWith("/admin/organizations") ||
    pathname.startsWith("/admin/contracts") ||
    pathname.startsWith("/admin/equipment") ||
    pathname.startsWith("/admin/packages") ||
    pathname.startsWith("/admin/activities") ||
    pathname.startsWith("/admin/clubs") ||
    pathname.startsWith("/admin/events") ||
    pathname.startsWith("/admin/terminal") ||
    pathname.startsWith("/admin/redeem") ||
    pathname.startsWith("/admin/invoices") ||
    pathname.startsWith("/admin/demands") ||
    pathname.startsWith("/admin/proposals") ||
    pathname.startsWith("/admin/campaigns") ||
    pathname.startsWith("/admin/print")
  ) {
    return "events";
  }
  return "all";
}

function AdminNavInner() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);
  const { t, locale, setLocale, dir } = useTranslations("nav");

  const [selectedFiliere, setSelectedFiliere] = useState<FiliereId>(() =>
    detectFiliereFromLocation(pathname, searchParams)
  );

  // Sync active filiere when route or query changes
  useEffect(() => {
    setSelectedFiliere(detectFiliereFromLocation(pathname, searchParams));
  }, [pathname, searchParams]);

  const counts = navCounts.use();
  const openSection = swimSectionOf(swimScreenAt(pathname, searchParams?.get("tab")))?.key;

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setCommandOpen((prev) => !prev);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  useEffect(() => {
    let lastFetchTime = 0;

    async function fetchNavCounts() {
      if (typeof document !== "undefined" && document.visibilityState !== "visible") {
        return;
      }
      lastFetchTime = Date.now();
      try {
        let since = localStorage.getItem("aqa_last_viewed_clubs_time");
        if (!since) {
          since = new Date().toISOString();
          localStorage.setItem("aqa_last_viewed_clubs_time", since);
        }
        const res = await fetch(
          `/api/admin/nav-counts?since=${encodeURIComponent(since)}`
        );
        if (res.ok) {
          const data = await res.json();
          navCounts.set({
            invoices: data.invoices ?? 0,
            demands: data.demands ?? 0,
            proposals: data.proposals ?? 0,
            checkIns: data.checkIns ?? 0,
            swim: data.swim ?? 0,
            swimFormations: data.swimFormations ?? 0,
            appRequests: data.appRequests ?? 0,
            store: data.store ?? 0,
          });
        }
      } catch (err) {
        console.error("Failed to fetch navigation badge counts:", err);
      }
    }

    fetchNavCounts();

    const handleVisibilityChange = () => {
      if (
        document.visibilityState === "visible" &&
        Date.now() - lastFetchTime >= 120000
      ) {
        fetchNavCounts();
      }
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, []);

  // --- Swipe-to-close gesture state ---
  const drawerRef = useRef<HTMLDivElement>(null);
  const touchStartX = useRef(0);
  const touchCurrentX = useRef(0);
  const isSwiping = useRef(false);
  const SWIPE_THRESHOLD = 50;

  const handleTouchStart = useCallback((e: React.TouchEvent) => {
    touchStartX.current = e.touches[0].clientX;
    touchCurrentX.current = e.touches[0].clientX;
    isSwiping.current = true;
  }, []);

  const handleTouchMove = useCallback((e: React.TouchEvent) => {
    if (!isSwiping.current || !drawerRef.current) return;
    touchCurrentX.current = e.touches[0].clientX;
    const deltaX = touchCurrentX.current - touchStartX.current;

    const isClosingDirection = dir === "rtl" ? deltaX > 0 : deltaX < 0;
    if (isClosingDirection) {
      const absDelta = Math.abs(deltaX);
      drawerRef.current.style.transform = dir === "rtl"
        ? `translateX(${absDelta}px)`
        : `translateX(-${absDelta}px)`;
      drawerRef.current.style.transition = "none";
    }
  }, [dir]);

  const handleTouchEnd = useCallback(() => {
    if (!isSwiping.current || !drawerRef.current) return;
    const deltaX = touchCurrentX.current - touchStartX.current;
    const isClosingDirection = dir === "rtl" ? deltaX > 0 : deltaX < 0;
    const absDelta = Math.abs(deltaX);

    if (isClosingDirection && absDelta >= SWIPE_THRESHOLD) {
      drawerRef.current.style.transition = "transform 200ms ease-out";
      drawerRef.current.style.transform = dir === "rtl"
        ? "translateX(100%)"
        : "translateX(-100%)";
      setTimeout(() => setMobileOpen(false), 200);
    } else {
      drawerRef.current.style.transition = "transform 200ms ease-out";
      drawerRef.current.style.transform = "translateX(0)";
    }
    isSwiping.current = false;
  }, [dir]);

  function isActive(href: string) {
    const [targetPath, targetQuery] = href.split("?");
    const currentTab = searchParams?.get("tab");
    const currentView = searchParams?.get("view");

    if (targetQuery) {
      const qParams = new URLSearchParams(targetQuery);
      if (qParams.get("tab")) {
        return pathname === targetPath && currentTab === qParams.get("tab");
      }
      if (qParams.get("view")) {
        return pathname === targetPath && currentView === qParams.get("view");
      }
    }

    if (targetPath === "/admin") {
      return pathname === "/admin" && !currentView;
    }
    if (targetPath === "/admin/store") {
      return pathname === "/admin/store" && !currentTab;
    }
    return pathname === targetPath || pathname.startsWith(`${targetPath}/`);
  }

  const eventsTotalBadges = counts.invoices + counts.demands + counts.proposals + counts.checkIns;
  const swimRequestsCount = counts.swim + counts.appRequests;

  const filiereTabs: { id: FiliereId; label: string; badge: number; accent: string }[] = [
    { id: "all", label: t("filiereAll"), badge: 0, accent: "cyan" },
    { id: "academy", label: t("filiereAcademy"), badge: swimRequestsCount, accent: "sky" },
    { id: "events", label: t("filiereEvents"), badge: eventsTotalBadges, accent: "emerald" },
    { id: "store", label: t("filiereStore"), badge: counts.store, accent: "purple" },
  ];

  // The hub shows a short menu of the three business lines; each line shows its own pages.
  const visibleGroups: NavGroup[] =
    selectedFiliere === "all"
      ? [
          ...NAV_GROUPS.filter((g) => g.filiere === "academy"),
          {
            groupKey: "eventsFull",
            filiere: "events",
            items: NAV_GROUPS.filter((g) => g.filiere === "events").flatMap((g) => g.items.filter((item) => item.daily)),
          },
          ...NAV_GROUPS.filter((g) => g.filiere === "store"),
          ...NAV_GROUPS.filter((g) => g.filiere === "all"),
        ]
      : [
          ...NAV_GROUPS.filter((g) => g.filiere === selectedFiliere),
          ...NAV_GROUPS.filter((g) => g.filiere === "all"),
        ];

  const BADGES: Record<NonNullable<NavItem["badgeType"]>, [count: number, color: string]> = {
    invoices: [counts.invoices, "bg-red-500 text-white"],
    demands: [counts.demands, "bg-amber-500 text-white"],
    proposals: [counts.proposals, "bg-cyan-500 text-white"],
    clubs: [counts.checkIns, "bg-orange-500 text-white"],
    store: [counts.store, "bg-purple-500 text-white"],
    requests: [swimRequestsCount, "bg-cyan-400 text-slate-950"],
  };

  function renderBadge(badgeType?: NavItem["badgeType"]) {
    const [count, color] = badgeType ? BADGES[badgeType] : [0, ""];
    if (count <= 0) return null;
    return (
      <span className={`inline-flex h-5 min-w-[20px] items-center justify-center rounded-full px-1 text-[10px] font-black leading-none ${color}`}>
        {count}
      </span>
    );
  }

  const FiliereSwitcher = () => (
    <div className="space-y-1.5">
      <div className="grid grid-cols-2 gap-1.5 bg-[var(--surface-2)]/50 p-1.5 rounded-xl border border-[var(--border)]">
        {filiereTabs.map((tab) => {
          const isSelected = selectedFiliere === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSelectedFiliere(tab.id)}
              className={`relative flex items-center justify-between gap-1 rounded-lg px-2.5 py-2 text-[11px] font-bold transition-all cursor-pointer text-start ${
                isSelected
                  ? "bg-[var(--primary)]/15 text-[var(--accent)] border border-[var(--accent)]/30 shadow-[0_0_12px_rgba(0,242,255,0.12)]"
                  : "text-[var(--muted)] hover:text-[var(--foreground)] hover:bg-[var(--surface)]/60 border border-transparent"
              }`}
            >
              <span className="truncate">{tab.label}</span>
              {tab.badge > 0 && (
                <span className="inline-flex h-4 min-w-[16px] shrink-0 items-center justify-center rounded-full bg-cyan-400 px-1 text-[9px] font-black text-slate-950 leading-none">
                  {tab.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Contextual Filiere Banner */}
      {selectedFiliere === "academy" && (
        <div className="rounded-xl bg-sky-500/10 border border-sky-500/25 px-3 py-2 flex items-center justify-between">
          <div>
            <p className="text-[10px] font-black uppercase tracking-wider text-sky-400">
              {t("academyFull")}
            </p>
            <p className="text-[11px] font-semibold text-slate-300 mt-0.5">
              {t("swimDerivedBadge")}
            </p>
          </div>
          <span className="h-2 w-2 rounded-full bg-cyan-400 shadow-[0_0_8px_rgba(0,242,255,0.8)]" />
        </div>
      )}
      {selectedFiliere === "events" && (
        <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/25 px-3 py-2 flex items-center justify-between">
          <div>
            <p className="text-[10px] font-black uppercase tracking-wider text-emerald-400">
              {t("eventsFull")}
            </p>
            <p className="text-[11px] font-semibold text-slate-300 mt-0.5">
              Events, Cards & B2B
            </p>
          </div>
          <span className="h-2 w-2 rounded-full bg-emerald-400 shadow-[0_0_8px_rgba(16,185,129,0.8)]" />
        </div>
      )}
      {selectedFiliere === "store" && (
        <div className="rounded-xl bg-purple-500/10 border border-purple-500/25 px-3 py-2 flex items-center justify-between">
          <div>
            <p className="text-[10px] font-black uppercase tracking-wider text-purple-400">
              {t("storeFull")}
            </p>
            <p className="text-[11px] font-semibold text-slate-300 mt-0.5">
              POS & Swim Gear Boutique
            </p>
          </div>
          <span className="h-2 w-2 rounded-full bg-purple-400 shadow-[0_0_8px_rgba(168,85,247,0.8)]" />
        </div>
      )}
    </div>
  );

  const NavLinksList = ({ isMobile = false }) => (
    <nav className="flex flex-col gap-4 w-full">
      {visibleGroups.map((group, idx) => (
        <div key={`${group.groupKey}-${idx}`} className="space-y-1">
          <p className="px-3 text-[10px] font-extrabold uppercase tracking-wider text-[var(--muted-light)] select-none">
            {t(group.groupKey)}
          </p>
          <div className="flex flex-col gap-0.5">
            {/* prefetch={false} on every nav link: prefetching ~20 dynamic admin pages at once
                started a burst of server instances on each page load and slowed the real requests. */}
            {group.items.map((link) => {
              const active = link.section ? link.section === openSection : isActive(link.href);
              return (
                <Link
                  prefetch={false}
                  key={`${group.groupKey}-${link.key}-${link.href}`}
                  href={link.href}
                  onClick={() => isMobile && setMobileOpen(false)}
                  className={`flex items-center justify-between rounded-xl px-3.5 ${
                    isMobile ? "py-3" : "py-2.5"
                  } text-xs font-semibold transition-all duration-200 border ${
                    active
                      ? "bg-[var(--primary-light)] text-[var(--primary)] border-[var(--primary)]/20 shadow-[var(--shadow-glow)]"
                      : "text-[var(--muted)] hover:bg-[var(--surface-2)] hover:text-[var(--foreground)] border-transparent"
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    {link.icon}
                    <span className="truncate">{navLabel(link, locale, t)}</span>
                  </div>
                  {renderBadge(link.badgeType)}
                </Link>
              );
            })}
          </div>
        </div>
      ))}
    </nav>
  );

  return (
    <>
      {/* 1. DESKTOP SIDEBAR PANEL */}
      <aside className="hidden lg:flex print:hidden flex-col w-72 h-screen sticky top-0 shrink-0 border-e border-[var(--border)] bg-[var(--surface)]/60 backdrop-blur-lg shadow-xl z-20 justify-between select-none">
        {/* Top Header, Brand & Filiere Switcher */}
        <div className="p-4 border-b border-[var(--border)] space-y-3">
          <div className="flex items-center justify-between gap-2">
            <Link prefetch={false} href="/admin" className="flex items-center gap-3 hover:opacity-90 transition-opacity">
              <img src="/image/aqa-logo.png" alt="AQA ERP Logo" className="h-9 w-9 rounded-xl object-cover shrink-0 border border-cyan-500/25 shadow-[0_0_12px_rgba(0,242,255,0.15)]" />
              <div>
                <p className="text-[11px] font-black uppercase tracking-widest text-[var(--accent)] leading-none">
                  AQA ERP
                </p>
                <p className="text-[11px] font-semibold text-[var(--muted)] leading-tight mt-0.5">
                  {t("erpSubtitle")}
                </p>
              </div>
            </Link>
          </div>

          {/* Quick Search / Command Palette trigger */}
          <button
            type="button"
            onClick={() => setCommandOpen(true)}
            className="flex items-center justify-between w-full rounded-xl px-3 py-2 text-xs font-semibold text-[var(--muted)] bg-[var(--surface-2)]/60 hover:bg-[var(--surface-2)] hover:text-[var(--foreground)] border border-[var(--border)] hover:border-cyan-500/40 transition-all cursor-pointer group shadow-sm"
          >
            <div className="flex items-center gap-2">
              <svg className="h-3.5 w-3.5 text-cyan-400 group-hover:scale-110 transition-transform" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
              </svg>
              <span>{t("quickSearch")}</span>
            </div>
            <kbd className="hidden sm:inline-flex items-center px-1.5 py-0.5 rounded text-[9px] font-mono bg-[var(--surface)] text-[var(--muted)] border border-[var(--border)] group-hover:border-cyan-500/30">
              Ctrl K
            </kbd>
          </button>

          {/* Filiere Switcher */}
          <FiliereSwitcher />
        </div>

        {/* Scrollable Middle links */}
        <div className="flex-1 overflow-y-auto px-3 py-4 space-y-2 scrollbar-thin">
          <NavLinksList />
        </div>

        {/* Bottom controls */}
        <div className="p-3.5 border-t border-[var(--border)] bg-[var(--surface-2)]/20 space-y-2.5">
          {/* Language Selector */}
          <div className="flex items-center justify-between gap-2 bg-[var(--surface-2)]/60 border border-[var(--border)] rounded-xl px-3 py-1.5">
            <span className="text-xs font-bold text-[var(--muted)]">{locale.toUpperCase()}</span>
            <select
              value={locale}
              onChange={(e) => setLocale(e.target.value as "en" | "fr" | "ar")}
              className="bg-transparent text-xs font-extrabold text-[var(--foreground)] outline-none cursor-pointer hover:text-[var(--primary)] transition-colors border-none"
            >
              <option value="en">English</option>
              <option value="fr">Français</option>
              <option value="ar">العربية</option>
            </select>
          </div>

          {/* Sign Out Button */}
          <button
            type="button"
            onClick={() => {
              invalidateCache();
              signOut({ callbackUrl: "/admin/login" });
            }}
            className="flex items-center justify-center gap-2 w-full rounded-xl py-2 text-xs font-bold text-[var(--muted)] hover:bg-[var(--danger-bg)] hover:text-[var(--danger-text)] border border-transparent hover:border-[var(--danger)]/10 transition-all active:scale-[0.98]"
          >
            <svg className="h-4 w-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1" />
            </svg>
            <span>{t("signOut")}</span>
          </button>
        </div>
      </aside>

      {/* 2. MOBILE TOP STICKY BAR (AQA ERP 2.2) */}
      <header
        className="lg:hidden print:hidden w-full sticky top-0 z-40 border-b border-[var(--border)] bg-[var(--surface)]/90 backdrop-blur-md shadow-sm flex items-center justify-between px-3.5 py-2.5"
        style={{ paddingTop: "max(0.6rem, env(safe-area-inset-top))" }}
      >
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            aria-label="Open Navigation Menu"
            className="flex h-10 w-10 items-center justify-center rounded-xl border border-[var(--border)] text-[var(--muted)] hover:text-white hover:bg-[var(--surface-2)] active:scale-95 transition-all touch-manipulation cursor-pointer"
          >
            <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M4 6h16M4 12h16M4 18h16" />
            </svg>
          </button>

          <Link prefetch={false} href="/admin" className="flex items-center gap-2">
            <img src="/image/aqa-logo.png" alt="AQA ERP Logo" className="h-7 w-7 rounded-lg object-cover shrink-0 border border-cyan-500/25" />
            <div className="flex items-center gap-1.5">
              <span className="font-extrabold text-sm text-[var(--foreground)] tracking-tight">AQA ERP</span>
              <span className="inline-flex items-center rounded-md bg-cyan-500/15 border border-cyan-500/30 px-1.5 py-0.2 text-[9px] font-black text-cyan-300 font-mono">
                2.2
              </span>
            </div>
          </Link>
        </div>

        {/* Search trigger & Notification pill badges in header */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setCommandOpen(true)}
            aria-label="Quick Search"
            className="flex h-10 w-10 items-center justify-center rounded-xl border border-[var(--border)] text-cyan-400 hover:text-cyan-300 hover:bg-[var(--surface-2)] active:scale-95 transition-all touch-manipulation cursor-pointer shadow-sm"
          >
            <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
            </svg>
          </button>

          {/* Swim and Events have their number in the dock below; the shop has no place there. */}
          {counts.store > 0 && (
            <div className="flex items-center gap-1 bg-[var(--surface-2)]/80 border border-[var(--border)] rounded-xl px-2 py-1">
                <Link prefetch={false} href="/admin/store/orders" aria-label={t("storeOrders")} className="inline-flex h-5 min-w-[18px] items-center justify-center rounded-full bg-purple-500 px-1 text-[9px] font-black text-white animate-pulse leading-none">
                  {counts.store}
                </Link>
            </div>
          )}
        </div>
      </header>

      {/* 3. MOBILE BOTTOM DOCK (Thumb-Zone Navigation) */}
      <nav className="mobile-bottom-dock lg:hidden print:hidden select-none" aria-label="Mobile Bottom Navigation">
        <div className="grid grid-cols-5 items-center justify-around px-1 pt-1.5">
          {/* 1. Hub */}
          <Link
            prefetch={false}
            href="/admin"
            className={`flex flex-col items-center justify-center py-1 rounded-xl transition-all touch-manipulation cursor-pointer active:scale-90 ${
              pathname === "/admin" && !searchParams?.get("view")
                ? "text-[var(--accent)] font-bold"
                : "text-[var(--muted)] hover:text-[var(--foreground)]"
            }`}
          >
            <div className={`flex h-7 w-7 items-center justify-center rounded-lg transition-all ${
              pathname === "/admin" && !searchParams?.get("view") ? "bg-cyan-500/20 text-cyan-300 shadow-[0_0_10px_rgba(0,242,255,0.3)]" : ""
            }`}>
              {ICONS.hub}
            </div>
            <span className="text-[10px] tracking-tight mt-0.5 truncate max-w-[56px] text-center">
              {t("mobileDockHub")}
            </span>
          </Link>

          {/* 2. Academy */}
          <Link
            prefetch={false}
            href="/admin/swim"
            className={`relative flex flex-col items-center justify-center py-1 rounded-xl transition-all touch-manipulation cursor-pointer active:scale-90 ${
              pathname.startsWith("/admin/swim") || pathname.startsWith("/admin/academy")
                ? "text-sky-400 font-bold"
                : "text-[var(--muted)] hover:text-[var(--foreground)]"
            }`}
          >
            <div className={`flex h-7 w-7 items-center justify-center rounded-lg transition-all ${
              pathname.startsWith("/admin/swim") || pathname.startsWith("/admin/academy") ? "bg-sky-500/20 text-sky-300 shadow-[0_0_10px_rgba(14,165,233,0.3)]" : ""
            }`}>
              {ICONS.academy}
            </div>
            {swimRequestsCount > 0 && (
              <span className="absolute top-0 end-3.5 inline-flex h-4 min-w-[14px] items-center justify-center rounded-full bg-cyan-400 px-1 text-[8px] font-black text-slate-950 animate-pulse leading-none">
                {swimRequestsCount}
              </span>
            )}
            <span className="text-[10px] tracking-tight mt-0.5 truncate max-w-[56px] text-center">
              {t("mobileDockAcademy")}
            </span>
          </Link>

          {/* 3. Redeem Center Action (Primary POS Action Button) */}
          <Link
            prefetch={false}
            href="/admin/redeem"
            aria-label="Redeem & Scanner"
            className="flex flex-col items-center justify-center -mt-4 touch-manipulation cursor-pointer active:scale-95 group"
          >
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-tr from-cyan-500 to-sky-400 text-slate-950 shadow-[0_0_18px_rgba(0,242,255,0.45)] border-2 border-[var(--surface)] group-hover:scale-105 transition-transform">
              <svg className="h-6 w-6 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v1m6 11h2m-6 0h-2v4m0-11v3m0 0h.01M12 12h4.01M16 20h4M4 12h4m12 0h.01M5 8h2a1 1 0 001-1V5a1 1 0 00-1-1H5a1 1 0 00-1 1v2a1 1 0 001 1zm12 0h2a1 1 0 001-1V5a1 1 0 00-1-1h-2a1 1 0 00-1 1v2a1 1 0 001 1zM5 20h2a1 1 0 001-1v-2a1 1 0 00-1-1H5a1 1 0 00-1 1v2a1 1 0 001 1z" />
              </svg>
            </div>
            <span className="text-[10px] font-extrabold text-[var(--accent)] tracking-tight mt-0.5">
              {t("mobileDockRedeem")}
            </span>
          </Link>

          {/* 4. Events & Clients */}
          <Link
            prefetch={false}
            href="/admin/clients"
            className={`relative flex flex-col items-center justify-center py-1 rounded-xl transition-all touch-manipulation cursor-pointer active:scale-90 ${
              pathname.startsWith("/admin/clients") || pathname.startsWith("/admin/events") || searchParams?.get("view") === "events"
                ? "text-emerald-400 font-bold"
                : "text-[var(--muted)] hover:text-[var(--foreground)]"
            }`}
          >
            <div className={`flex h-7 w-7 items-center justify-center rounded-lg transition-all ${
              pathname.startsWith("/admin/clients") || pathname.startsWith("/admin/events") || searchParams?.get("view") === "events" ? "bg-emerald-500/20 text-emerald-300 shadow-[0_0_10px_rgba(16,185,129,0.3)]" : ""
            }`}>
              {ICONS.users}
            </div>
            {eventsTotalBadges > 0 && (
              <span className="absolute top-0 end-3.5 inline-flex h-4 min-w-[14px] items-center justify-center rounded-full bg-amber-500 px-1 text-[8px] font-black text-white animate-pulse leading-none">
                {eventsTotalBadges}
              </span>
            )}
            <span className="text-[10px] tracking-tight mt-0.5 truncate max-w-[56px] text-center">
              {t("mobileDockEvents")}
            </span>
          </Link>

          {/* 5. Menu Drawer */}
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            aria-label="All Modules Menu"
            className="flex flex-col items-center justify-center py-1 rounded-xl text-[var(--muted)] hover:text-[var(--foreground)] transition-all touch-manipulation cursor-pointer active:scale-90"
          >
            <div className="flex h-7 w-7 items-center justify-center rounded-lg">
              <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M4 6h16M4 12h16M4 18h7" />
              </svg>
            </div>
            <span className="text-[10px] tracking-tight mt-0.5 truncate max-w-[56px] text-center">
              {t("mobileDockMenu")}
            </span>
          </button>
        </div>
      </nav>

      {/* 4. MOBILE SIDE DRAWER (Overlay) */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/60 backdrop-blur-sm transition-opacity duration-300 animate-fade-in"
            onClick={() => setMobileOpen(false)}
          />

          <div
            ref={drawerRef}
            onTouchStart={handleTouchStart}
            onTouchMove={handleTouchMove}
            onTouchEnd={handleTouchEnd}
            className={`fixed top-0 bottom-0 z-50 w-80 max-w-[85vw] bg-[var(--surface)]/95 backdrop-blur-xl border-[var(--border)] shadow-2xl flex flex-col justify-between transition-transform duration-300 ${
              dir === "rtl"
                ? "right-0 border-l animate-slide-in-right"
                : "left-0 border-r animate-slide-in-left"
            }`}
          >
            {/* Drawer Header */}
            <div className="p-4 border-b border-[var(--border)] space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <img src="/image/aqa-logo.png" alt="AQA ERP" className="h-8 w-8 rounded-lg object-cover shrink-0 border border-cyan-500/25 shadow-[0_0_10px_rgba(0,242,255,0.15)]" />
                  <div>
                    <div className="flex items-center gap-1.5">
                      <p className="font-black text-xs text-[var(--accent)] uppercase tracking-wider leading-none">AQA ERP</p>
                      <span className="rounded bg-cyan-500/20 text-cyan-300 text-[8px] font-mono px-1 font-bold">2.2</span>
                    </div>
                    <p className="text-[10px] text-[var(--muted)] mt-0.5">{t("erpSubtitle")}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setMobileOpen(false)}
                  aria-label="Close menu"
                  className="flex h-9 w-9 items-center justify-center rounded-xl text-[var(--muted)] hover:text-white hover:bg-[var(--surface-2)] active:scale-95 transition-all touch-manipulation cursor-pointer"
                >
                  <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                  </svg>
                </button>
              </div>

              {/* Quick Search trigger inside drawer */}
              <button
                type="button"
                onClick={() => {
                  setMobileOpen(false);
                  setCommandOpen(true);
                }}
                className="flex items-center justify-between w-full rounded-xl px-3 py-2.5 text-xs font-semibold text-[var(--muted)] bg-[var(--surface-2)] hover:bg-[var(--surface-2)]/90 hover:text-[var(--foreground)] border border-[var(--border)] transition-all cursor-pointer shadow-sm active:scale-[0.98]"
              >
                <div className="flex items-center gap-2">
                  <svg className="h-4 w-4 text-cyan-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
                  </svg>
                  <span>{t("quickSearch")}</span>
                </div>
                <kbd className="inline-flex items-center px-1.5 py-0.5 rounded text-[9px] font-mono bg-[var(--surface)] text-[var(--muted)] border border-[var(--border)]">
                  Ctrl K
                </kbd>
              </button>

              <FiliereSwitcher />
            </div>

            {/* Scrollable list with touch-first row sizes */}
            <div className="flex-1 overflow-y-auto px-3 py-4 space-y-2 scrollbar-thin">
              <NavLinksList isMobile />
            </div>

            {/* Bottom Controls */}
            <div className="p-4 border-t border-[var(--border)] bg-[var(--surface-2)]/30 space-y-2.5" style={{ paddingBottom: "max(1rem, env(safe-area-inset-bottom))" }}>
              <div className="flex items-center justify-between gap-2 bg-[var(--surface-2)] border border-[var(--border)] rounded-xl px-3 py-2">
                <span className="text-xs font-bold text-[var(--muted)]">{locale.toUpperCase()}</span>
                <select
                  value={locale}
                  onChange={(e) => setLocale(e.target.value as "en" | "fr" | "ar")}
                  className="bg-transparent text-xs font-extrabold text-[var(--foreground)] outline-none cursor-pointer border-none"
                >
                  <option value="en">English</option>
                  <option value="fr">Français</option>
                  <option value="ar">العربية</option>
                </select>
              </div>

              <button
                type="button"
                onClick={() => {
                  setMobileOpen(false);
                  invalidateCache();
                  signOut({ callbackUrl: "/admin/login" });
                }}
                className="flex items-center justify-center gap-2 w-full rounded-xl py-3 text-xs font-bold text-[var(--muted)] hover:bg-[var(--danger-bg)] hover:text-[var(--danger-text)] border border-transparent transition-all active:scale-95 cursor-pointer"
              >
                <svg className="h-4 w-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1" />
                </svg>
                <span>{t("signOut")}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Command Palette Modal */}
      <CommandPalette isOpen={commandOpen} onClose={() => setCommandOpen(false)} />
    </>
  );
}

export function AdminNav() {
  return (
    <Suspense fallback={<aside className="hidden lg:flex w-72 h-screen border-e border-[var(--border)] bg-[var(--surface)]/60" />}>
      <AdminNavInner />
    </Suspense>
  );
}
