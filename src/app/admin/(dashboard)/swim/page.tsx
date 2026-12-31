"use client";

import { useEffect, useState, useMemo, Suspense } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Card, Badge, Input } from "@/components/admin/ui";
import dynamic from "next/dynamic";
import { swimScreenAt } from "@/components/admin/menu/swim-sections";
import { SwimmersDesk } from "@/components/admin/swim/members/SwimmersDesk";
import { SWIMMERS_LABELS } from "@/components/admin/swim/members/swimmers-labels";
import { FRENCH_DAYS, SWIM_TIME_SLOTS, parseScheduleSlots, getMemberPaymentSituation, resolveMemberGroups } from "@/lib/swim-groups";
import { parseSwimLeadNotes, isFormationLead, SwimLeadDetails } from "@/lib/swim-lead-details";
import {
  getEffectiveSubscriptionStart,
  getEffectiveSubscriptionEnd,
  computeSubscriptionEnd,
  subscriptionDaysLeft,
  getSubscriptionStatus,
  isSubscriptionExpiringSoon,
  DEFAULT_EXCLUDED_PERIODS,
  type ExcludedPeriod,
  durationToDays,
  isStarterFormula,
  getStarterNominalDays,
} from "@/lib/swim-subscription";
import { getSwimRenewalWhatsAppUrl } from "@/lib/swim-whatsapp";
import type { PaymentRequestMemberRow } from "@/components/admin/swim/payments/SwimPaymentRequestsDesk";
import type { SmartAction } from "@/components/admin/swim/payments/SmartSwimPaymentModal";
import { isPremiumFormula } from "@/lib/swim-perks";
import { useLocale, useTranslations } from "@/lib/i18n";
import { GroupRequestsDesk } from "@/components/admin/swim/members-app/GroupRequestsDesk";
import { MemberRequestsDesk } from "@/components/admin/swim/members-app/MemberRequestsDesk";
import { NewsDesk } from "@/components/admin/swim/members-app/NewsDesk";
import { ChatModerationDesk } from "@/components/admin/swim/members-app/ChatModerationDesk";

const SwimBackupDesk = dynamic(
  () => import("@/components/admin/swim/backup/SwimBackupDesk").then((mod) => mod.SwimBackupDesk),
  { ssr: false }
);
const SwimEquipmentDesk = dynamic(
  () => import("@/components/admin/swim/equipment/SwimEquipmentDesk").then((mod) => mod.SwimEquipmentDesk),
  { ssr: false }
);
const SwimApneaDesk = dynamic(
  () => import("@/components/admin/swim/apnea/SwimApneaDesk").then((mod) => mod.SwimApneaDesk),
  { ssr: false }
);
const SwimKidsPhysicalDesk = dynamic(
  () => import("@/components/admin/swim/kids/SwimKidsPhysicalDesk").then((mod) => mod.SwimKidsPhysicalDesk),
  { ssr: false }
);
const SwimStarterDesk = dynamic(
  () => import("@/components/admin/swim/payments/SwimStarterDesk").then((mod) => mod.SwimStarterDesk),
  { ssr: false }
);
const SwimPremiumDesk = dynamic(
  () => import("@/components/admin/swim/payments/SwimPremiumDesk").then((mod) => mod.SwimPremiumDesk),
  { ssr: false }
);
const SmartSwimPaymentModal = dynamic(
  () => import("@/components/admin/swim/payments/SmartSwimPaymentModal").then((mod) => mod.SmartSwimPaymentModal),
  { ssr: false }
);
const SwimPaymentRequestsDesk = dynamic(
  () => import("@/components/admin/swim/payments/SwimPaymentRequestsDesk").then((mod) => mod.SwimPaymentRequestsDesk),
  { ssr: false }
);
const SwimFormationsLeadsDesk = dynamic(
  () => import("@/components/admin/swim/formations/SwimFormationsLeadsDesk").then((mod) => mod.SwimFormationsLeadsDesk),
  { ssr: false }
);

interface SwimPaymentItem {
  id: string;
  amount: number;
  method: string;
  notes: string | null;
  paidAt: string;
}

interface SwimMember {
  id: string;
  swimId: string;
  fullName: string;
  phone: string;
  email: string | null;
  photoUrl: string | null;
  dateOfStart: string;
  category: string;
  level: string;
  formula: string;
  duration: string | null;
  priceDA: number;
  coachMessage: string | null;
  paymentStatus: "unpaid" | "paid" | "partial";
  groupStatus: "proposed" | "accepted" | "rejected";
  rejectionReason: string | null;
  notes: string | null;
  createdAt: string;
  groupId: string | null;
  group: {
    id: string;
    name: string;
    coachName: string | null;
    schedule: string;
    level?: string;
    category?: string;
    active?: boolean;
  } | null;
  effectiveGroup?: {
    id: string;
    name: string;
    coachName: string | null;
    schedule: string;
    level?: string;
    category?: string;
    active?: boolean;
  } | null;
  effectivelyUnassigned?: boolean;
  groupNames?: string | null;
  card: {
    id: string;
    cardCode: string;
    publicToken: string;
    status: string;
  } | null;
  payments: SwimPaymentItem[];
  subscriptionStart?: string | null;
  subscriptionEnd?: string | null;
}

interface SwimLead {
  id: string;
  fullName: string;
  phone: string;
  email: string | null;
  category: string;
  level: string;
  frequency: string;
  formula: string;
  duration: string;
  preferredDays: string | null;
  notes: string | null;
  status: "pending" | "called" | "confirmed" | "rejected";
  createdAt: string;
  details?: SwimLeadDetails;
}

interface SwimGroup {
  id: string;
  name: string;
  category: string;
  level: string;
  coachName: string | null;
  schedule: string;
  capacity: number;
  active: boolean;
  notes: string | null;
  isSolid?: boolean;
  cleanNotes?: string;
  _count?: {
    swimmers: number;
  };
}

interface SwimCardItem {
  id: string;
  cardCode: string;
  publicToken: string;
  status: string;
  memberId: string | null;
  member?: {
    fullName: string;
    swimId: string;
  } | null;
}

function SwimOverviewPageInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { t: tPaymentsDesk } = useTranslations("swimPaymentsDesk");
  const { t: tFormations } = useTranslations("swimFormationsLeads");
  const labels = SWIMMERS_LABELS[useLocale().locale];
  const activeTab = swimScreenAt("/admin/swim", searchParams?.get("tab"))?.key;
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const subParam = searchParams?.get("sub");
    if (
      subParam === "starter" ||
      subParam === "premium" ||
      subParam === "all" ||
      subParam === "requests"
    ) {
      setPaymentSubTab(subParam);
    }
  }, [searchParams]);

  // Data States
  const [members, setMembers] = useState<SwimMember[]>([]);
  const [leads, setLeads] = useState<SwimLead[]>([]);
  const [groups, setGroups] = useState<SwimGroup[]>([]);
  const [cards, setCards] = useState<SwimCardItem[]>([]);

  // Coach Calendar Filters
  const [calendarCoachFilter, setCalendarCoachFilter] = useState("all");
  const [calendarCategoryFilter, setCalendarCategoryFilter] = useState("all");

  // Quick Payment Modal
  const [payingMember, setPayingMember] = useState<SwimMember | null>(null);
  const [payingInitialAction, setPayingInitialAction] = useState<SmartAction | null>(null);
  const [paymentAmount, setPaymentAmount] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("cash");
  const [paymentNotes, setPaymentNotes] = useState("");
  const [submittingPayment, setSubmittingPayment] = useState(false);

  // Payments Tab State
  const [paymentSubTab, setPaymentSubTab] = useState<"all" | "starter" | "premium" | "requests">("all");
  const [initialPromptRequestMember, setInitialPromptRequestMember] = useState<PaymentRequestMemberRow | null>(null);
  const [paymentsFilter, setPaymentsFilter] = useState<"all" | "paid" | "partial" | "unpaid" | "debt_only" | "expiring" | "unassigned">("all");
  const [paymentsSearch, setPaymentsSearch] = useState("");
  const [savingSubStart, setSavingSubStart] = useState<string | null>(null); // memberId being saved
  const [editingSubStart, setEditingSubStart] = useState<Record<string, string>>({}); // memberId -> date string
  const [excludedPeriods, setExcludedPeriods] = useState<ExcludedPeriod[]>(DEFAULT_EXCLUDED_PERIODS);
  const [showExclusionEditor, setShowExclusionEditor] = useState(false);

  async function loadAllData(options?: { silent?: boolean }) {
    if (!options?.silent) {
      setLoading(true);
    }
    try {
      const res = await fetch("/api/admin/swim/overview");
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.members)) {
          setMembers(data.members);
        }
        if (Array.isArray(data.leads)) {
          const augmented: SwimLead[] = data.leads.map((l: SwimLead) => ({
            ...l,
            details: l.details || parseSwimLeadNotes(l.notes),
          }));
          setLeads(augmented);
        }
        if (Array.isArray(data.groups)) {
          setGroups(data.groups);
        }
        if (Array.isArray(data.cards)) {
          setCards(data.cards);
        }
      }
    } catch (err) {
      console.error("Failed to load swim manager data:", err);
    } finally {
      if (!options?.silent) {
        setLoading(false);
      }
    }
  }

  useEffect(() => {
    loadAllData();
  }, []);

  // Split regular swim leads vs formation leads cleanly
  const swimOnlyLeads = useMemo(() => {
    if (!Array.isArray(leads)) return [];
    return leads.filter((l) => l && !isFormationLead(l));
  }, [leads]);

  const formationLeads = useMemo(() => {
    if (!Array.isArray(leads)) return [];
    return leads.filter((l) => l && isFormationLead(l));
  }, [leads]);

  // Financial calculations (current-term totals across payment-linked swimmers)
  const totalRevenueExpected = Array.isArray(members)
    ? members.reduce((sum, m) => sum + getMemberPaymentSituation(m).effectivePriceDA, 0)
    : 0;
  const totalRevenueCollected = Array.isArray(members)
    ? members.reduce((sum, m) => {
        const sit = getMemberPaymentSituation(m);
        return sum + (sit.isLinkedToPayment ? sit.totalPaid : 0);
      }, 0)
    : 0;
  const pendingLeadsCount = swimOnlyLeads.filter((l) => l?.status === "pending").length;
  const pendingFormationLeadsCount = formationLeads.filter((l) => l?.status === "pending").length;
  const equipmentDemandsCount = swimOnlyLeads.filter(
    (l) =>
      Boolean(l?.details?.equipment?.hasPack) ||
      (Array.isArray(l?.details?.equipment?.articles) &&
        l.details.equipment.articles.length > 0)
  ).length;

  // Payments tab: enrich each member with subscription dates and totals
  const enrichedPaymentsMembers = useMemo(() => {
    if (!Array.isArray(members)) return [];
    return members.map((m) => {
      const subStart = m.subscriptionStart
        ? getEffectiveSubscriptionStart(m.subscriptionStart)
        : getEffectiveSubscriptionStart(m.dateOfStart);
      const subEnd = getEffectiveSubscriptionEnd(m, excludedPeriods);
      const situation = getMemberPaymentSituation({
        ...m,
        subscriptionEnd: subEnd,
      });
      const totalPaid = situation.totalPaid;
      const debt = situation.debt;
      const daysLeft = subscriptionDaysLeft(subEnd);
      const subStatus = getSubscriptionStatus(subEnd);
      const expiringSoon = isSubscriptionExpiringSoon(subEnd, 14);
      const isAssigned = situation.isAssigned;
      // Rule: Never give a formula or tier for non assigned client (to a group)
      const isStarter = isAssigned && isStarterFormula(m.duration, m.formula);
      const isPremium = isAssigned && isPremiumFormula(m.duration, m.formula, m);
      const nominalDays = isStarter
        ? getStarterNominalDays(subStart, subEnd)
        : durationToDays(m.duration);
      const effectivePaymentStatus = isAssigned
        ? situation.effectivePaymentStatus
        : m.paymentStatus;
      return {
        ...m,
        paymentStatus: effectivePaymentStatus,
        originalPaymentStatus: m.paymentStatus,
        effectivePaymentStatus: situation.effectivePaymentStatus,
        isAfterCutoff: situation.isAfterCutoff,
        isNextMonthPaid: situation.isNextMonthPaid,
        isStarter,
        isPremium,
        nominalDays,
        totalPaid,
        debt,
        effectivePriceDA: situation.effectivePriceDA,
        isAssigned,
        isLinkedToPayment: situation.isLinkedToPayment,
        isDebtOnly: situation.isDebtOnly,
        debtDetails: situation.debtDetails,
        subStart,
        subEnd,
        daysLeft,
        subStatus,
        expiringSoon,
      };
    });
  }, [members, excludedPeriods]);

  const filteredPaymentsMembers = useMemo(() => {
    return enrichedPaymentsMembers.filter((m) => {
      const q = paymentsSearch.toLowerCase().trim();
      const matchSearch =
        !q ||
        m.fullName.toLowerCase().includes(q) ||
        m.phone.includes(q) ||
        m.swimId.toLowerCase().includes(q);

      if (!matchSearch) return false;

      // Filter: Unassigned without debt
      if (paymentsFilter === "unassigned") {
        return !m.isAssigned && !m.isDebtOnly;
      }

      // Rule: In AQA Swim, we wait payment only from assigned clients to a group.
      // Non-assigned clients are not automatically linked to payment situation
      // unless we set add debt (ancien unsettled payment).
      if (!m.isLinkedToPayment) {
        return false;
      }

      if (paymentsFilter === "all") return true;
      if (paymentsFilter === "debt_only") return m.isDebtOnly;
      if (paymentsFilter === "expiring") return m.expiringSoon;
      return m.paymentStatus === paymentsFilter;
    });
  }, [enrichedPaymentsMembers, paymentsSearch, paymentsFilter]);

  const totalOutstanding = enrichedPaymentsMembers
    .filter((m) => m.isLinkedToPayment)
    .reduce((s, m) => s + m.debt, 0);
  const expiringCount = enrichedPaymentsMembers
    .filter((m) => m.isLinkedToPayment && m.expiringSoon)
    .length;
  const debtOnlyCount = enrichedPaymentsMembers
    .filter((m) => m.isDebtOnly)
    .length;

  // Save a manually overridden subscription start for a member
  async function handleSaveSubStart(memberId: string) {
    const rawDate = editingSubStart[memberId];
    if (!rawDate) return;
    setSavingSubStart(memberId);
    try {
      const res = await fetch("/api/admin/swim/subscriptions", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ memberId, subscriptionStart: rawDate }),
      });
      if (res.ok) {
        await loadAllData({ silent: true });
        setEditingSubStart((prev) => {
          const next = { ...prev };
          delete next[memberId];
          return next;
        });
      }
    } catch (err) {
      console.error("Failed to save subscription start:", err);
    } finally {
      setSavingSubStart(null);
    }
  }

  // Active coaches for calendar
  const activeCoaches = useMemo(() => {
    const names = new Set<string>();
    groups.forEach((g) => {
      if (g.coachName) names.add(g.coachName);
    });
    return Array.from(names).sort();
  }, [groups]);

  // Calendar filtered groups
  const calendarGroups = useMemo(() => {
    return groups.filter((g) => {
      if (!g.active) return false;
      if (calendarCoachFilter !== "all" && g.coachName !== calendarCoachFilter) return false;
      if (calendarCategoryFilter !== "all" && g.category !== calendarCategoryFilter) return false;
      return true;
    });
  }, [groups, calendarCoachFilter, calendarCategoryFilter]);

  // Total weekly scheduled sessions across calendar groups (kids groups count as 2 sessions)
  const totalWeeklyCalendarSessions = useMemo(() => {
    return calendarGroups.reduce((acc, g) => {
      const slots = parseScheduleSlots(g.schedule);
      return acc + (slots.length > 0 ? slots.length : 1);
    }, 0);
  }, [calendarGroups]);

  // Helper to parse day and time from group schedule string (backward compatible wrapper)
  const parseSchedule = (schedule: string) => {
    const slots = parseScheduleSlots(schedule);
    return slots[0] || { day: "", time: "", location: "" };
  };

  // Handle Add Payment
  async function handlePaymentSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!payingMember) return;
    setSubmittingPayment(true);
    try {
      const res = await fetch("/api/admin/swim/payments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          memberId: payingMember.id,
          amount: paymentAmount,
          method: paymentMethod,
          notes: paymentNotes,
        }),
      });

      if (res.ok) {
        setPayingMember(null);
        setPaymentAmount("");
        setPaymentNotes("");
        await loadAllData({ silent: true });
      }
    } catch (err) {
      console.error(err);
    } finally {
      setSubmittingPayment(false);
    }
  }

  // Operational Sectors Hub definitions
  const sectors = [
    {
      title: "1. New Clients Lead (Wait List)",
      desc: "Process wait list demands from aqasports.com. Call, assign groups, and confirm new swimmers.",
      href: "/admin/swim/leads",
      badge: pendingLeadsCount > 0 ? `${pendingLeadsCount} Pending` : "Up to date",
      badgeTone: pendingLeadsCount > 0 ? ("warning" as const) : ("success" as const),
      actionText: "Manage Leads",
    },
    {
      title: "2. Swimmer Profiles & Ledger",
      desc: "Manage confirmed profiles, solid group proposals, personal coach notes, and payment records.",
      href: "/admin/swim/members",
      badge: `${members.length} Swimmers`,
      badgeTone: "info" as const,
      actionText: "Manage Profiles",
    },
    {
      title: "3. Training Groups Manager",
      desc: "Configure weekly training time slots, coach rosters, capacity caps, and view enrolled swimmers.",
      href: "/admin/swim/groups",
      badge: `${groups.length} Groups`,
      badgeTone: "info" as const,
      actionText: "Manage Groups",
    },
    {
      title: "4. PVC Pass QR Generator & Sticker Studio",
      desc: "Customize PVC card tickets in the Sticker Studio, search & select swimmers, wrap stickers on A4 sheets, and generate blank card batches.",
      href: "/admin/swim/cards",
      badge: `${cards.length} PVC Cards`,
      badgeTone: "info" as const,
      actionText: "Open Sticker Studio & Print",
    },
    {
      title: "5. Reinscription & Call Manager",
      desc: "Lead swimmers into renewal, log client call observations, schedule follow-ups, and convert reinscriptions.",
      href: "/admin/swim/calls",
      badge: "Call Desk",
      badgeTone: "info" as const,
      actionText: "Manage Calls",
    },
    {
      title: "6. Equipment Demands & Sales",
      desc: "Process swim equipment pack demands, record article sales, and monitor net profit margins.",
      href: "/admin/swim?tab=equipment",
      badge: `${equipmentDemandsCount} Demands`,
      badgeTone: equipmentDemandsCount > 0 ? ("warning" as const) : ("info" as const),
      actionText: "Manage Equipment",
    },
    {
      title: "7. Coaches & Attendance (App Mobile)",
      desc: "Gérer l'équipe des entraîneurs, l'assiduité des groupes, le suivi technique et les remplacements.",
      href: "/admin/swim/coaching",
      badge: "Coaches & App",
      badgeTone: "info" as const,
      actionText: "Ouvrir Coaching Desk",
    },
    {
      title: "8. Comptabilité & Rentabilité (Finance & Profits)",
      desc: "Calculer le bénéfice net (clients assignés payés + reste à payer moins poolpaid, salaires coaches et autres charges), comparer les périodes, visualiser les graphiques et simuler vos objectifs.",
      href: "/admin/swim?tab=finance",
      badge: "P&L & Bilan",
      badgeTone: "success" as const,
      actionText: "Ouvrir Finance Desk",
    },
    {
      title: tFormations("sectorTitle"),
      desc: tFormations("sectorDesc"),
      href: "/admin/swim?tab=formations",
      badge:
        pendingFormationLeadsCount > 0
          ? tFormations("sectorBadgePending").replace("{n}", String(pendingFormationLeadsCount))
          : tFormations("sectorBadgeUpToDate"),
      badgeTone: pendingFormationLeadsCount > 0 ? ("warning" as const) : ("success" as const),
      actionText: tFormations("sectorAction"),
    },
  ];

  return (
    <div className="space-y-6">
      {activeTab === "confirmed" && (
        <SwimmersDesk
          members={members}
          groups={groups}
          loading={loading}
          onPay={(m) => {
            setPayingInitialAction(null);
            setPayingMember(m);
            setPaymentAmount(String(m.priceDA));
          }}
          onReload={() => loadAllData({ silent: true })}
        />
      )}

      {/* TAB 4: COACH CALENDAR */}
      {activeTab === "calendar" && (
        <div className="space-y-4">
          {/* Calendar Controls */}
          <div className="flex flex-wrap items-center justify-between gap-3 p-4 rounded-2xl bg-[var(--surface)] border border-[var(--border)]">
            <div className="flex flex-wrap items-center gap-3">
              <div>
                <label className="block text-[10px] text-slate-400 uppercase font-semibold mb-1">
                  Filter by Coach
                </label>
                <select
                  value={calendarCoachFilter}
                  onChange={(e) => setCalendarCoachFilter(e.target.value)}
                  className="px-3 py-1.5 rounded-xl bg-slate-800 border border-white/10 text-xs text-white focus:outline-none focus:border-cyan-400"
                >
                  <option value="all">All Coaches ({activeCoaches.length})</option>
                  {activeCoaches.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[10px] text-slate-400 uppercase font-semibold mb-1">
                  Filter by Category
                </label>
                <select
                  value={calendarCategoryFilter}
                  onChange={(e) => setCalendarCategoryFilter(e.target.value)}
                  className="px-3 py-1.5 rounded-xl bg-slate-800 border border-white/10 text-xs text-white focus:outline-none focus:border-cyan-400"
                >
                  <option value="all">All Categories</option>
                  <option value="homme">Homme</option>
                  <option value="femme">Femme</option>
                  <option value="enfants">Enfants</option>
                  <option value="apnea">Apnee</option>
                </select>
              </div>
            </div>

            <div className="text-xs text-[var(--muted)] font-mono">
              {totalWeeklyCalendarSessions} sessions scheduled ({calendarGroups.length} groups)
            </div>
          </div>

          {/* Weekly Calendar Grid */}
          <Card>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse min-w-[900px]">
                <thead>
                  <tr className="border-b border-[var(--border)] bg-slate-900/60">
                    <th className="py-3 px-3 w-20 text-[11px] font-semibold text-[var(--muted)] text-center uppercase tracking-wider">
                      Time
                    </th>
                    {FRENCH_DAYS.map((day) => (
                      <th
                        key={day}
                        className="py-3 px-3 text-xs font-bold text-white text-center border-l border-white/5"
                      >
                        {day}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5 text-xs">
                  {SWIM_TIME_SLOTS.map((timeSlot) => {
                    return (
                      <tr key={timeSlot} className="hover:bg-white/[0.01]">
                        <td className="py-2.5 px-3 font-mono text-[11px] text-[var(--muted)] text-center bg-slate-900/30">
                          {timeSlot}
                        </td>
                        {FRENCH_DAYS.map((day) => {
                          // Find groups matching this day and time slot
                          const matchingGroups = calendarGroups.filter((g) => {
                            const slots = parseScheduleSlots(g.schedule);
                            return slots.some(
                              (slot) => slot.day.toLowerCase() === day.toLowerCase() && slot.time === timeSlot
                            );
                          });

                          return (
                            <td
                              key={`${day}-${timeSlot}`}
                              className="py-2 px-2 border-l border-white/5 align-top min-w-[120px]"
                            >
                              {matchingGroups.length > 0 ? (
                                <div className="space-y-1.5">
                                  {matchingGroups.map((grp) => {
                                    const slots = parseScheduleSlots(grp.schedule);
                                    const activeSlot = slots.find(
                                      (s) => s.day.toLowerCase() === day.toLowerCase() && s.time === timeSlot
                                    );
                                    const isKids = grp.category === "enfants";
                                    const enrolled = members.filter((m) => {
                                      return resolveMemberGroups({ groupId: m.groupId ?? null, notes: m.notes ?? null, group: m.group }, groups).some(
                                        (g) => g.id === grp.id
                                      );
                                    }).length;

                                    return (
                                      <div
                                        key={`${grp.id}-${day}-${timeSlot}`}
                                        onClick={() => router.push("/admin/swim/groups")}
                                        className={`p-2 rounded-xl border cursor-pointer transition-all hover:scale-[1.02] shadow-sm ${
                                          grp.level === "G10"
                                            ? "bg-sky-950/60 border-sky-600/40 text-sky-200"
                                            : grp.level === "MAX5"
                                            ? "bg-indigo-950/60 border-indigo-600/40 text-indigo-200"
                                            : "bg-teal-950/60 border-teal-600/40 text-teal-200"
                                        }`}
                                      >
                                        <div className="flex items-start justify-between gap-1">
                                          <div className="font-bold text-[11px] leading-tight text-white">
                                            {grp.name}
                                          </div>
                                          {isKids && (
                                            <span className="text-[9px] px-1 py-0.2 rounded bg-amber-400/20 text-amber-300 font-mono font-bold shrink-0">
                                              1h
                                            </span>
                                          )}
                                        </div>
                                        <div className="text-[10px] text-cyan-300 font-semibold mt-0.5">
                                          Coach: {grp.coachName || "Unassigned"}
                                        </div>
                                        {activeSlot?.location && (
                                          <div className="text-[9px] text-slate-300 truncate">
                                            {activeSlot.location}
                                          </div>
                                        )}
                                        <div className="flex items-center justify-between gap-1 mt-1 pt-1 border-t border-white/10 text-[9px]">
                                          <span className="uppercase font-semibold">{grp.category}</span>
                                          <span className="font-mono font-bold text-white">
                                            {enrolled}/{grp.capacity}
                                          </span>
                                        </div>
                                      </div>
                                    );
                                  })}
                                </div>
                              ) : null}
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}

      {/* TAB 6: SECTORS OVERVIEW */}
      {activeTab === "sectors" && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {sectors.map((sec) => (
            <div
              key={sec.title}
              className="group relative overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)]/80 backdrop-blur-md p-6 shadow-sm hover:shadow-[var(--shadow-glow)] hover:border-[var(--primary)]/40 transition-all duration-300 flex flex-col justify-between"
            >
              <div>
                <div className="flex items-start justify-between gap-3 mb-3">
                  <h2 className="text-base font-bold text-white">{sec.title}</h2>
                  <Badge tone={sec.badgeTone}>{sec.badge}</Badge>
                </div>
                <p className="text-xs text-[var(--muted)] leading-relaxed mb-6">{sec.desc}</p>
              </div>

              <Link
                href={sec.href}
                className="inline-flex items-center justify-center gap-2 w-full py-2.5 px-4 rounded-xl bg-slate-800/80 hover:bg-[var(--primary)] hover:text-white text-cyan-400 font-semibold text-xs border border-white/5 transition-all duration-200"
              >
                <span>{sec.actionText}</span>
                <span>→</span>
              </Link>
            </div>
          ))}
        </div>
      )}

      {/* ─── TAB: PAYMENTS & SUBSCRIPTIONS ───────────────────────────── */}
      {activeTab === "payments" && (
        <div className="space-y-4">

          {/* Payments Sub-Navigation Tabs */}
          <div className="flex flex-wrap items-center justify-between gap-2 p-1.5 rounded-2xl bg-slate-900/90 border border-white/8 backdrop-blur-md">
            <div className="flex items-center gap-1.5 flex-wrap">
              <button
                type="button"
                onClick={() => setPaymentSubTab("all")}
                className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold transition-all ${
                  paymentSubTab === "all"
                    ? "bg-[var(--primary)] text-white shadow-lg shadow-sky-500/20"
                    : "text-slate-400 hover:text-white hover:bg-slate-800/60"
                }`}
              >
                <span>Tous les Abonnements & Paiements</span>
                <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-mono ${
                  paymentSubTab === "all" ? "bg-white/20 text-white" : "bg-slate-800 text-slate-400"
                }`}>
                  {enrichedPaymentsMembers.length}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setPaymentSubTab("starter")}
                className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold transition-all ${
                  paymentSubTab === "starter"
                    ? "bg-sky-600 text-white shadow-lg shadow-sky-500/20"
                    : "text-slate-400 hover:text-white hover:bg-slate-800/60"
                }`}
              >
                <span>{tPaymentsDesk("subTabStarter")}</span>
                <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-mono ${
                  paymentSubTab === "starter" ? "bg-white/20 text-white" : "bg-sky-950 text-sky-300 border border-sky-500/30"
                }`}>
                  {enrichedPaymentsMembers.filter((m) => m.isStarter).length}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setPaymentSubTab("premium")}
                className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold transition-all ${
                  paymentSubTab === "premium"
                    ? "bg-purple-700 text-white shadow-lg shadow-purple-500/20"
                    : "text-slate-400 hover:text-white hover:bg-slate-800/60"
                }`}
              >
                <span>{tPaymentsDesk("subTabPremium")}</span>
                <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-mono ${
                  paymentSubTab === "premium" ? "bg-white/20 text-white" : "bg-purple-950 text-purple-300 border border-purple-500/30"
                }`}>
                  {enrichedPaymentsMembers.filter((m) => m.isPremium).length}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setPaymentSubTab("requests")}
                className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold transition-all ${
                  paymentSubTab === "requests"
                    ? "bg-emerald-600 text-white shadow-lg shadow-emerald-500/20"
                    : "text-slate-400 hover:text-white hover:bg-slate-800/60"
                }`}
              >
                <span>{tPaymentsDesk("subTabRequests")}</span>
                <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-mono ${
                  paymentSubTab === "requests" ? "bg-white/20 text-white" : "bg-emerald-950 text-emerald-300 border border-emerald-500/30"
                }`}>
                  {enrichedPaymentsMembers.filter((m) => m.isLinkedToPayment && (m.isStarter || m.daysLeft <= 10)).length}
                </span>
              </button>
            </div>

            <div className="hidden lg:flex items-center gap-2 pr-2 text-[11px] text-slate-400 font-medium">
              <span>{tPaymentsDesk("season2026")}</span>
            </div>
          </div>

          {paymentSubTab === "starter" && (
            <SwimStarterDesk
              members={enrichedPaymentsMembers}
              onRecordPayment={(m) => {
                const enriched = enrichedPaymentsMembers.find((row) => row.id === m.id);
                const rawMember = members.find((raw) => raw.id === m.id);
                if (enriched || rawMember) {
                  setPayingInitialAction(null);
                  setPayingMember((enriched ?? rawMember) as unknown as SwimMember);
                  setPaymentAmount(String(m.debt > 0 ? m.debt : m.effectivePriceDA));
                }
              }}
              onRequestMissingPhone={(m) => {
                setInitialPromptRequestMember(m);
                setPaymentSubTab("requests");
              }}
            />
          )}

          {paymentSubTab === "premium" && (
            <SwimPremiumDesk
              members={enrichedPaymentsMembers}
              onReload={loadAllData}
            />
          )}

          {paymentSubTab === "requests" && (
            <SwimPaymentRequestsDesk
              members={enrichedPaymentsMembers}
              groups={groups}
              onReload={loadAllData}
              initialPromptMember={initialPromptRequestMember}
              onClearInitialPromptMember={() => setInitialPromptRequestMember(null)}
              onRecordPayment={(m) => {
                const enriched = enrichedPaymentsMembers.find((row) => row.id === m.id);
                const rawMember = members.find((raw) => raw.id === m.id);
                if (enriched || rawMember) {
                  setPayingInitialAction(!m.isStarter && (m.subStatus === "expired" || m.expiringSoon) && m.debt === 0 ? "renew_subscription" : null);
                  setPayingMember((enriched ?? rawMember) as unknown as SwimMember);
                  setPaymentAmount(String(m.debt > 0 ? m.debt : m.effectivePriceDA));
                }
              }}
            />
          )}

          {paymentSubTab === "all" && (
            <>
              {/* Summary Stats Row */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="p-3.5 rounded-2xl bg-slate-900/80 border border-white/8 space-y-0.5">
              <p className="text-xs text-slate-400">{labels.moneyExpected}</p>
              <p className="text-base font-bold font-mono text-white">{totalRevenueExpected.toLocaleString("fr-DZ")} DA</p>
            </div>
            <div className="p-3.5 rounded-2xl bg-slate-900/80 border border-white/8 space-y-0.5">
              <p className="text-xs text-slate-400">{labels.moneyReceived}</p>
              <p className="text-base font-bold font-mono text-emerald-400">{totalRevenueCollected.toLocaleString("fr-DZ")} DA</p>
            </div>
            <div className="p-3.5 rounded-2xl bg-slate-900/80 border border-white/8 space-y-0.5">
              <p className="text-xs text-slate-400">{labels.moneyLeft}</p>
              <p className="text-base font-bold font-mono text-rose-400">{totalOutstanding.toLocaleString("fr-DZ")} DA</p>
            </div>
            <div className="p-3.5 rounded-2xl bg-slate-900/80 border border-white/8 space-y-0.5">
              <p className="text-xs text-slate-400">{labels.moneyExpiring}</p>
              <p className={`text-base font-bold font-mono ${expiringCount > 0 ? "text-amber-400" : "text-slate-400"}`}>
                {expiringCount}
              </p>
            </div>
          </div>

          {/* Exclusion Period Editor Toggle */}
          <div className="rounded-2xl bg-slate-900/80 border border-white/8 overflow-hidden">
            <button
              onClick={() => setShowExclusionEditor((v) => !v)}
              className="w-full flex items-center justify-between px-4 py-3 text-xs font-semibold text-slate-300 hover:text-white hover:bg-slate-800/60 transition-colors"
            >
              <span>Exclusion Periods (Ramadan + Eid) — click to edit</span>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className={`w-4 h-4 transition-transform ${showExclusionEditor ? "rotate-180" : ""}`}>
                <polyline points="6 9 12 15 18 9" />
              </svg>
            </button>
            {showExclusionEditor && (
              <div className="px-4 pb-4 space-y-3 border-t border-white/8">
                <p className="text-[11px] text-slate-400 pt-3">
                  These periods are excluded from all subscription end-date calculations. Changes apply immediately to the view below (not persisted to DB — contact dev to make permanent).
                </p>
                {excludedPeriods.map((period, idx) => (
                  <div key={idx} className="grid grid-cols-[1fr_auto_auto_auto] gap-2 items-center">
                    <input
                      className="w-full px-2 py-1.5 rounded-lg bg-slate-800 border border-white/10 text-white text-xs font-medium focus:outline-none focus:border-cyan-400"
                      value={period.label}
                      onChange={(e) => {
                        const updated = [...excludedPeriods];
                        updated[idx] = { ...updated[idx], label: e.target.value };
                        setExcludedPeriods(updated);
                      }}
                    />
                    <input
                      type="date"
                      className="px-2 py-1.5 rounded-lg bg-slate-800 border border-white/10 text-white text-xs focus:outline-none focus:border-cyan-400"
                      value={period.start.toISOString().slice(0, 10)}
                      onChange={(e) => {
                        const updated = [...excludedPeriods];
                        updated[idx] = { ...updated[idx], start: new Date(e.target.value + "T00:00:00.000Z") };
                        setExcludedPeriods(updated);
                      }}
                    />
                    <input
                      type="date"
                      className="px-2 py-1.5 rounded-lg bg-slate-800 border border-white/10 text-white text-xs focus:outline-none focus:border-cyan-400"
                      value={period.end.toISOString().slice(0, 10)}
                      onChange={(e) => {
                        const updated = [...excludedPeriods];
                        updated[idx] = { ...updated[idx], end: new Date(e.target.value + "T00:00:00.000Z") };
                        setExcludedPeriods(updated);
                      }}
                    />
                    <button
                      onClick={() => setExcludedPeriods((prev) => prev.filter((_, i) => i !== idx))}
                      className="px-2 py-1.5 rounded-lg bg-rose-950/60 border border-rose-500/30 text-rose-400 hover:bg-rose-900/60 text-xs font-semibold"
                    >
                      Remove
                    </button>
                  </div>
                ))}
                <button
                  onClick={() =>
                    setExcludedPeriods((prev) => [
                      ...prev,
                      { label: "New Period", start: new Date(), end: new Date() },
                    ])
                  }
                  className="px-3 py-1.5 rounded-lg bg-slate-800 border border-white/10 text-slate-300 hover:text-white text-xs font-semibold"
                >
                  + Add Period
                </button>
              </div>
            )}
          </div>

          {/* Search + Filter Bar */}
          <div className="flex flex-wrap gap-2 items-center">
            <Input
              placeholder="Search name, phone, Swimmer ID..."
              value={paymentsSearch}
              onChange={(e) => setPaymentsSearch(e.target.value)}
              className="w-full sm:w-64"
            />
            <div className="flex gap-1.5 flex-wrap">
              {([
                { key: "all", label: "All" },
                { key: "paid", label: "Paid" },
                { key: "partial", label: "Partial" },
                { key: "unpaid", label: "Unpaid" },
                { key: "debt_only", label: `Dette / Ancien (${debtOnlyCount})` },
                { key: "expiring", label: `Expiring (${expiringCount})` },
                { key: "unassigned", label: "Non Assignés" },
              ] as const).map(({ key: f, label }) => (
                <button
                  key={f}
                  onClick={() => setPaymentsFilter(f)}
                  className={`px-3 py-1 rounded-lg text-[11px] font-semibold uppercase tracking-wide transition-colors ${
                    paymentsFilter === f
                      ? f === "paid"
                        ? "bg-emerald-700 text-white"
                        : f === "partial"
                        ? "bg-amber-700 text-white"
                        : f === "unpaid"
                        ? "bg-rose-800 text-white"
                        : f === "debt_only"
                        ? "bg-rose-900 text-rose-200 border border-rose-500/50"
                        : f === "expiring"
                        ? "bg-amber-900 text-amber-200"
                        : "bg-[var(--primary)] text-white"
                      : "bg-slate-800 text-slate-400 hover:text-white border border-white/8"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <span className="text-[11px] text-slate-500 ml-auto">
              {filteredPaymentsMembers.length} member{filteredPaymentsMembers.length !== 1 ? "s" : ""}
            </span>
          </div>

          {/* Payments Table */}
          <div className="rounded-2xl bg-slate-900/80 border border-white/8 overflow-x-auto">
            <table className="w-full text-xs text-left min-w-[900px]">
              <thead>
                <tr className="border-b border-white/8 text-[10px] text-slate-400 uppercase tracking-wider">
                  <th className="px-3 py-2.5 font-semibold">Swimmer</th>
                  <th className="px-3 py-2.5 font-semibold">Formula / Duration</th>
                  <th className="px-3 py-2.5 font-semibold">Sub Start</th>
                  <th className="px-3 py-2.5 font-semibold">Sub End</th>
                  <th className="px-3 py-2.5 font-semibold">Days Left</th>
                  <th className="px-3 py-2.5 font-semibold">Price</th>
                  <th className="px-3 py-2.5 font-semibold">Paid</th>
                  <th className="px-3 py-2.5 font-semibold">Balance</th>
                  <th className="px-3 py-2.5 font-semibold">Status</th>
                  <th className="px-3 py-2.5 font-semibold">Notify</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {filteredPaymentsMembers.length === 0 && (
                  <tr>
                    <td colSpan={10} className="px-4 py-8 text-center text-slate-500 text-xs">
                      No members match the current filter.
                    </td>
                  </tr>
                )}
                {filteredPaymentsMembers.map((m) => {
                  const subStartStr = m.subStart.toISOString().slice(0, 10);
                  const subEndDisplay = `${String(m.subEnd.getUTCDate()).padStart(2, "0")}/${String(m.subEnd.getUTCMonth() + 1).padStart(2, "0")}/${m.subEnd.getUTCFullYear()}`;
                  const subStartDisplay = `${String(m.subStart.getUTCDate()).padStart(2, "0")}/${String(m.subStart.getUTCMonth() + 1).padStart(2, "0")}/${m.subStart.getUTCFullYear()}`;
                  const isEditingStart = editingSubStart[m.id] !== undefined;
                  const renewalUrl = getSwimRenewalWhatsAppUrl({
                    fullName: m.fullName,
                    phone: m.phone,
                    notes: m.notes,
                    swimId: m.swimId,
                    formula: m.formula,
                    duration: m.duration,
                    isStarter: m.isStarter,
                    amount: m.debt > 0 ? m.debt : m.effectivePriceDA,
                    subscriptionEnd: m.subEnd,
                  });
                  const rowBg =
                    m.expiringSoon && m.paymentStatus === "paid"
                      ? "bg-amber-950/20"
                      : m.paymentStatus === "unpaid"
                      ? "bg-rose-950/15"
                      : m.paymentStatus === "partial"
                      ? "bg-amber-950/15"
                      : "";
                  return (
                    <tr key={m.id} className={`hover:bg-slate-800/40 transition-colors ${rowBg}`}>
                      {/* Swimmer */}
                      <td className="px-3 py-2.5">
                        <Link
                          href={`/admin/swim/members/${encodeURIComponent(m.swimId)}`}
                          className="font-semibold text-white hover:text-cyan-300 hover:underline leading-tight block"
                        >
                          {m.fullName}
                        </Link>
                        <div className="text-[10px] text-slate-400 font-mono">{m.swimId}</div>
                        <div className="text-[10px] text-slate-500">{m.phone}</div>
                        {m.isDebtOnly && (
                          <span className="inline-block mt-0.5 px-1.5 py-0.5 rounded text-[9px] font-bold bg-rose-950/80 text-rose-300 border border-rose-500/30">
                            Dette Antérieure
                          </span>
                        )}
                        {!m.isAssigned && !m.isDebtOnly && (
                          <span className="inline-block mt-0.5 px-1.5 py-0.5 rounded text-[9px] font-bold bg-slate-800 text-slate-400 border border-white/10">
                            Non Assigné (Pas de dette)
                          </span>
                        )}
                      </td>
                      {/* Formula / Duration */}
                      <td className="px-3 py-2.5">
                        {m.isDebtOnly ? (
                          <div>
                            <span className="font-semibold text-rose-300">Dette Antérieure</span>
                            {m.debtDetails?.reason && (
                              <div className="text-[10px] text-slate-400 truncate max-w-[140px]" title={m.debtDetails.reason}>
                                {m.debtDetails.reason}
                              </div>
                            )}
                          </div>
                        ) : !m.isAssigned ? (
                          <div>
                            <span className="text-slate-400 italic">En attente groupe</span>
                          </div>
                        ) : (
                          <>
                            <span className="font-semibold text-slate-200">{m.formula}</span>
                            <span className="ml-1 text-slate-400">{m.duration}</span>
                          </>
                        )}
                      </td>
                      {/* Sub Start — editable */}
                      <td className="px-3 py-2.5">
                        {isEditingStart ? (
                          <div className="flex items-center gap-1">
                            <input
                              type="date"
                              value={editingSubStart[m.id]}
                              onChange={(e) =>
                                setEditingSubStart((prev) => ({ ...prev, [m.id]: e.target.value }))
                              }
                              className="px-1.5 py-1 rounded-md bg-slate-800 border border-cyan-500/50 text-white text-[11px] focus:outline-none w-28"
                            />
                            <button
                              onClick={() => handleSaveSubStart(m.id)}
                              disabled={savingSubStart === m.id}
                              className="px-2 py-1 rounded-md bg-cyan-700 text-white text-[10px] font-bold hover:bg-cyan-600 disabled:opacity-50"
                            >
                              {savingSubStart === m.id ? "..." : "Save"}
                            </button>
                            <button
                              onClick={() =>
                                setEditingSubStart((prev) => {
                                  const next = { ...prev };
                                  delete next[m.id];
                                  return next;
                                })
                              }
                              className="px-1.5 py-1 rounded-md text-slate-400 hover:text-white text-[10px]"
                            >
                              X
                            </button>
                          </div>
                        ) : (
                          <button
                            onClick={() =>
                              setEditingSubStart((prev) => ({ ...prev, [m.id]: subStartStr }))
                            }
                            className="font-mono text-slate-300 hover:text-cyan-300 text-[11px] underline decoration-dashed decoration-slate-600 hover:decoration-cyan-400"
                            title="Click to edit subscription start"
                          >
                            {subStartDisplay}
                          </button>
                        )}
                      </td>
                      {/* Sub End */}
                      <td className="px-3 py-2.5 font-mono text-[11px]">
                        <span className={
                          m.subStatus === "expired"
                            ? "text-rose-400"
                            : m.subStatus === "expiring_soon"
                            ? "text-amber-300"
                            : "text-cyan-300"
                        }>
                          {subEndDisplay}
                        </span>
                      </td>
                      {/* Days Left */}
                      <td className="px-3 py-2.5 text-center">
                        {m.subStatus === "expired" ? (
                          <span className="px-1.5 py-0.5 rounded-full text-[10px] bg-rose-950/80 text-rose-300 border border-rose-500/30 font-bold">Expired</span>
                        ) : (
                          <div className="flex flex-col items-center gap-1">
                            <span className={`font-mono font-bold text-sm ${m.subStatus === "expiring_soon" ? "text-amber-300" : "text-white"}`}>
                              {m.daysLeft}d
                            </span>
                            <div className="h-1.5 w-16 rounded-full bg-slate-800 overflow-hidden">
                              <div
                                className={`h-full rounded-full transition-all duration-500 ${
                                  m.subStatus === "expiring_soon"
                                    ? "bg-gradient-to-r from-amber-500 to-orange-400"
                                    : "bg-gradient-to-r from-cyan-500 to-sky-400"
                                }`}
                                style={{ width: `${Math.min(100, Math.max(2, (m.daysLeft / (m.nominalDays || 90)) * 100))}%` }}
                              />
                            </div>
                          </div>
                        )}
                      </td>
                      {/* Price */}
                      <td className="px-3 py-2.5 font-mono text-slate-200 font-semibold">
                        {m.effectivePriceDA.toLocaleString("fr-DZ")} DA
                      </td>
                      {/* Paid */}
                      <td className="px-3 py-2.5 font-mono text-emerald-400 font-semibold">
                        {m.totalPaid.toLocaleString("fr-DZ")} DA
                      </td>
                      {/* Balance */}
                      <td className="px-3 py-2.5 font-mono font-semibold">
                        {m.debt > 0 ? (
                          <span className="text-rose-400">{m.debt.toLocaleString("fr-DZ")} DA</span>
                        ) : (
                          <span className="text-emerald-400">Settled</span>
                        )}
                      </td>
                      {/* Payment Status */}
                      <td className="px-3 py-2.5">
                        {m.isDebtOnly ? (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-rose-950/80 text-rose-300 border border-rose-500/30">
                            Dette ({m.debt.toLocaleString("fr-DZ")} DA)
                          </span>
                        ) : !m.isAssigned ? (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-slate-800 text-slate-400 border border-white/10">
                            En Attente
                          </span>
                        ) : (
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider ${
                            m.paymentStatus === "paid"
                              ? "bg-emerald-950/80 text-emerald-300 border border-emerald-500/30"
                              : m.paymentStatus === "partial"
                              ? "bg-amber-950/80 text-amber-300 border border-amber-500/30"
                              : "bg-rose-950/80 text-rose-300 border border-rose-500/30"
                          }`}>
                            {m.paymentStatus}
                          </span>
                        )}
                        {m.expiringSoon && m.paymentStatus === "paid" && (
                          <span className="ml-1 px-1.5 py-0.5 rounded-full text-[9px] bg-amber-900/60 text-amber-300 border border-amber-500/20 font-semibold">
                            Renew
                          </span>
                        )}
                      </td>
                      {/* Notify / Quick Pay */}
                      <td className="px-3 py-2.5">
                        <div className="flex items-center gap-1.5">
                          {renewalUrl ? (
                            <a
                              href={renewalUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="px-2 py-1 rounded-lg bg-emerald-950/60 border border-emerald-500/30 text-emerald-300 hover:bg-emerald-900/60 text-[10px] font-bold transition-colors flex items-center gap-1"
                              title="Send payment request via WhatsApp"
                            >
                              <svg viewBox="0 0 24 24" fill="currentColor" className="w-3 h-3">
                                <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347z"/>
                                <path d="M12 0C5.373 0 0 5.373 0 12c0 2.119.554 4.107 1.527 5.832L0 24l6.335-1.509A11.954 11.954 0 0 0 12 24c6.627 0 12-5.373 12-12S18.627 0 12 0zm0 21.818c-1.98 0-3.831-.545-5.415-1.49l-.388-.233-3.763.897.934-3.676-.253-.398A9.786 9.786 0 0 1 2.182 12C2.182 6.57 6.57 2.182 12 2.182c5.43 0 9.818 4.388 9.818 9.818 0 5.43-4.388 9.818-9.818 9.818z"/>
                              </svg>
                              Notify
                            </a>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                setInitialPromptRequestMember(m);
                                setPaymentSubTab("requests");
                              }}
                              className="px-2 py-1 rounded-lg bg-emerald-950/60 border border-emerald-500/30 text-emerald-300 hover:bg-emerald-900/60 text-[10px] font-bold transition-colors flex items-center gap-1"
                              title="Link phone number & send payment request"
                            >
                              <svg viewBox="0 0 24 24" fill="currentColor" className="w-3 h-3">
                                <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347z"/>
                                <path d="M12 0C5.373 0 0 5.373 0 12c0 2.119.554 4.107 1.527 5.832L0 24l6.335-1.509A11.954 11.954 0 0 0 12 24c6.627 0 12-5.373 12-12S18.627 0 12 0zm0 21.818c-1.98 0-3.831-.545-5.415-1.49l-.388-.233-3.763.897.934-3.676-.253-.398A9.786 9.786 0 0 1 2.182 12C2.182 6.57 6.57 2.182 12 2.182c5.43 0 9.818 4.388 9.818 9.818 0 5.43-4.388 9.818-9.818 9.818z"/>
                              </svg>
                              Notify
                            </button>
                          )}
                          {!m.isStarter && m.isAssigned && (m.subStatus === "expired" || m.expiringSoon) && (
                            <button
                              type="button"
                              onClick={() => {
                                setPayingInitialAction("renew_subscription");
                                setPayingMember(m as unknown as SwimMember);
                              }}
                              className="px-2 py-1 rounded-lg bg-cyan-950/70 border border-cyan-500/40 text-cyan-300 hover:bg-cyan-900/70 text-[10px] font-bold transition-colors"
                            >
                              Renew
                            </button>
                          )}
                          <button
                            onClick={() => {
                              setPayingInitialAction(null);
                              setPayingMember(m as unknown as SwimMember);
                            }}
                            className="px-2 py-1 rounded-lg bg-sky-950/60 border border-sky-500/30 text-sky-300 hover:bg-sky-900/60 text-[10px] font-bold transition-colors"
                          >
                            + Pay
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
            </>
          )}
        </div>
      )}

      {/* ─── TAB: BACKUPS & DISASTER RECOVERY ───────────────────────── */}
      {activeTab === "backups" && (
        <SwimBackupDesk />
      )}

      {/* ─── TAB: EQUIPMENT DEMANDS, SALES & PROFITS ───────────────── */}
      {activeTab === "equipment" && (
        <SwimEquipmentDesk leads={swimOnlyLeads} members={members} />
      )}

      {/* ─── TAB: FORMATIONS LEADS (CHASSE SOUS-MARINE & COURSES) ─── */}
      {activeTab === "formations" && (
        <SwimFormationsLeadsDesk
          leads={formationLeads}
          loading={loading}
          onRefresh={() => loadAllData({ silent: true })}
        />
      )}

      {/* TAB: AQA APNEA (packs, presence, records, coach terminals) */}
      {activeTab === "apnea" && (
        <SwimApneaDesk />
      )}

      {/* TAB: AQA KIDS SUIVI PHYSIQUE & BILAN KINESITHERAPIQUE */}
      {activeTab === "kids" && (
        <SwimKidsPhysicalDesk />
      )}

      {/* TAB: MEMBERS APP REQUESTS, payments and plans then groups (loads when opened) */}
      {activeTab === "appRequests" && (
        <div className="space-y-8">
          <MemberRequestsDesk />
          <GroupRequestsDesk />
        </div>
      )}

      {/* TAB: MEMBERS APP NEWS (loads when opened) */}
      {activeTab === "appNews" && <NewsDesk />}

      {/* TAB: MEMBERS APP CHAT MODERATION (loads when opened) */}
      {activeTab === "appChat" && <ChatModerationDesk />}

      {/* ─── SMART DYNAMIC PAYMENT MODAL ─────────────────────────────── */}
      <SmartSwimPaymentModal
        isOpen={Boolean(payingMember)}
        member={payingMember}
        initialAction={payingInitialAction}
        onClose={() => {
          setPayingMember(null);
          setPayingInitialAction(null);
        }}
        onSuccess={async () => {
          setPayingMember(null);
          setPayingInitialAction(null);
          await loadAllData({ silent: true });
        }}
      />

    </div>
  );
}

/** Screens that have their own page open there, so every old ?tab= address still works. */
function SwimTabs() {
  const router = useRouter();
  const screen = swimScreenAt("/admin/swim", useSearchParams()?.get("tab"));
  const ownPage = screen && screen.href.startsWith("/admin/swim/") ? screen.href : null;

  useEffect(() => {
    if (ownPage) router.replace(ownPage);
  }, [ownPage, router]);

  return ownPage ? null : <SwimOverviewPageInner />;
}

export default function SwimOverviewPage() {
  return (
    <Suspense
      fallback={
        <div className="flex items-center justify-center min-h-[60vh]">
          <div className="text-sm text-[var(--muted)] animate-pulse">
            Loading AQA Swim Workspace...
          </div>
        </div>
      }
    >
      <SwimTabs />
    </Suspense>
  );
}
