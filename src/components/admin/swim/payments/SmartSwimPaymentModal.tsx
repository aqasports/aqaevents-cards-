"use client";

import React, { useState, useEffect, useMemo } from "react";
import { Button, Input } from "@/components/admin/ui";
import { useLocale, useTranslations } from "@/lib/i18n";
import {
  isStarterFormula,
  getStarterBillingCycles,
  getFormulaUpgradeOptions,
  getMemberTermLedger,
  getFormulaBadgeInfo,
  getEffectiveSubscriptionStart,
  computeSubscriptionEnd,
  parseSidePocketBalance,
  parseLinkedEventCard,
  formatMonthKey,
  formatMonthLabel,
  getNextMonthDate,
  type FormulaUpgradeTier,
} from "@/lib/swim-subscription";
import { getMemberPaymentSituation, renewablePriceDA } from "@/lib/swim-groups";
import { normalizeDurationCode, swimPriceFor } from "@/lib/swim-billing";
import { formatFormulaForDuration } from "@/lib/swim-pricing";
import { upgradeLevels } from "@/lib/swim-subscription";

export interface SmartSwimPaymentMember {
  id: string;
  swimId: string;
  fullName: string;
  phone?: string | null;
  category: string;
  level?: string | null;
  formula: string;
  duration?: string | null;
  priceDA: number;
  notes?: string | null;
  paymentStatus?: string;
  groupId?: string | null;
  group?: { id: string; name?: string | null; level?: string | null; active?: boolean } | null;
  effectiveGroup?: { id: string; name?: string | null; level?: string | null; active?: boolean } | null;
  effectivelyUnassigned?: boolean;
  groups?: Array<{ id: string; name?: string | null; level?: string | null; active?: boolean }>;
  effectiveGroups?: Array<{ id: string; name?: string | null; level?: string | null; active?: boolean }>;
  subscriptionStart?: Date | string | null;
  subscriptionEnd?: Date | string | null;
  dateOfStart?: Date | string | null;
  effectivePriceDA?: number;
  totalPaid?: number;
  debt?: number;
  payments?: Array<{
    id?: string;
    amount?: number;
    notes?: string | null;
    paidAt?: Date | string | null;
    method?: string;
  }>;
}

/** What a members app request asks for, filled in when the window opens. Staff can still change it. */
export interface SmartSwimPaymentPreset {
  amountDA: number;
  method: string;
  upgradeTo: string | null;
}

export type SmartAction =
  | "settle"
  | "cover_month"
  | "renew_subscription"
  | "upgrade_formula"
  | "side_pocket"
  | "use_side_pocket"
  | "link_event_card";

interface SmartSwimPaymentModalProps {
  isOpen: boolean;
  member: SmartSwimPaymentMember | null;
  preset?: SmartSwimPaymentPreset | null;
  initialAction?: SmartAction | null;
  onClose: () => void;
  onSuccess: () => void | Promise<void>;
}

function toIsoDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function formatDisplayDate(d: Date): string {
  return `${String(d.getUTCDate()).padStart(2, "0")}/${String(d.getUTCMonth() + 1).padStart(2, "0")}/${d.getUTCFullYear()}`;
}

export function SmartSwimPaymentModal({
  isOpen,
  member,
  preset,
  initialAction,
  onClose,
  onSuccess,
}: SmartSwimPaymentModalProps) {
  const { locale } = useLocale();
  const { t } = useTranslations("swimPaymentsDesk");

  const [selectedAction, setSelectedAction] = useState<SmartAction>("settle");
  const [paymentAmount, setPaymentAmount] = useState<string>("");
  const [paymentMethod, setPaymentMethod] = useState<string>("cash");
  const [paymentNotes, setPaymentNotes] = useState<string>("");
  const [targetMonth, setTargetMonth] = useState<string>("");
  const [selectedTier, setSelectedTier] = useState<"silver" | "gold" | "diamond">("silver");
  const [renewalDuration, setRenewalDuration] = useState<"1m" | "3m" | "6m" | "9m">("3m");
  const [renewalStartDate, setRenewalStartDate] = useState<string>("");
  const [renewalEndOverride, setRenewalEndOverride] = useState<string>("");
  const [useManualRenewalEnd, setUseManualRenewalEnd] = useState<boolean>(false);
  const [eventCardCode, setEventCardCode] = useState<string>("");
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const isStarter = useMemo(
    () => Boolean(member && isStarterFormula(member.duration, member.formula)),
    [member]
  );

  const isKids = useMemo(
    () => Boolean(member && (member.category || "").toLowerCase().trim() === "enfants"),
    [member]
  );

  const memberGroups = useMemo(() => {
    if (!member) return [];
    if (Array.isArray(member.effectiveGroups) && member.effectiveGroups.length > 0) {
      return member.effectiveGroups;
    }
    if (Array.isArray(member.groups) && member.groups.length > 0) {
      return member.groups;
    }
    if (member.effectiveGroup) return [member.effectiveGroup];
    if (member.group) return [member.group];
    return [];
  }, [member]);

  const memberLevels = useMemo(() => {
    if (!member) return ["G10"];
    return upgradeLevels({ formula: member.formula, groups: memberGroups });
  }, [member, memberGroups]);

  // Live payment situation from the shared ERP ledger rules (never relies on stale props)
  const liveSituation = useMemo(() => {
    if (!member) return null;
    const normalizedPayments = (member.payments ?? []).map((p) => ({
      ...p,
      amount: p.amount ?? 0,
    }));
    return getMemberPaymentSituation({
      ...member,
      groups: memberGroups,
      payments: normalizedPayments,
    });
  }, [member, memberGroups]);

  // Starter billing cycles
  const billingSituation = useMemo(() => {
    if (!member || !isStarter) return null;
    return getStarterBillingCycles(member, new Date(), locale);
  }, [member, isStarter, locale]);

  // High-formula term ledger (3m / 6m / 9m)
  const termLedger = useMemo(() => {
    if (!member || isStarter) return null;
    return getMemberTermLedger(member, new Date());
  }, [member, isStarter]);

  // Strictly higher formula upgrade tiers
  const upgradeTiers = useMemo<FormulaUpgradeTier[]>(() => {
    if (!member) return [];
    return getFormulaUpgradeOptions({ ...member, groups: memberGroups });
  }, [member, memberGroups]);

  const formulaBadge = useMemo(
    () => (member ? getFormulaBadgeInfo(member.duration, member.formula) : null),
    [member]
  );

  const sidePocketBalance = useMemo(() => {
    if (!member) return 0;
    return parseSidePocketBalance(member.notes);
  }, [member]);

  const linkedCard = useMemo(() => {
    if (!member) return null;
    return parseLinkedEventCard(member.notes);
  }, [member]);

  // Upcoming calendar months (Starter only)
  const upcomingMonths = useMemo(() => {
    const list: Array<{ key: string; label: string }> = [];
    const now = new Date();
    for (let i = 1; i <= 3; i++) {
      const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + i, 1));
      list.push({
        key: formatMonthKey(d),
        label: formatMonthLabel(d, locale),
      });
    }
    return list;
  }, [locale]);

  const activeCycle = useMemo(() => {
    if (!billingSituation) return null;
    return (
      billingSituation.cycles.find((c) => c.isCurrentDue) ||
      billingSituation.cycles[billingSituation.cycles.length - 1] ||
      null
    );
  }, [billingSituation]);

  const currentTariffDA = useMemo(() => {
    if (!member) return 0;
    if (liveSituation && liveSituation.effectivePriceDA > 0) return liveSituation.effectivePriceDA;
    if (member.priceDA > 0) return member.priceDA;
    if (member.effectivePriceDA && member.effectivePriceDA > 0) return member.effectivePriceDA;
    return 7800;
  }, [member, liveSituation]);

  const currentPaidDA = useMemo(() => {
    if (liveSituation) return liveSituation.totalPaid;
    return member?.totalPaid ?? 0;
  }, [liveSituation, member]);

  const currentDebtDA = useMemo(() => {
    if (isStarter && activeCycle) return activeCycle.debtDA;
    if (liveSituation) return liveSituation.debt;
    return member?.debt ?? Math.max(0, currentTariffDA - currentPaidDA);
  }, [isStarter, activeCycle, liveSituation, member, currentTariffDA, currentPaidDA]);

  const effectiveStatus = useMemo(() => {
    if (isStarter && activeCycle) return activeCycle.status;
    if (liveSituation) return liveSituation.effectivePaymentStatus;
    return (member?.paymentStatus || "unpaid") as "paid" | "partial" | "unpaid";
  }, [isStarter, activeCycle, liveSituation, member]);

  const isCurrentCyclePaid = effectiveStatus === "paid" && currentDebtDA === 0;
  const isCurrentTermExpired = Boolean(!isStarter && termLedger && termLedger.subStatus === "expired");
  const isCurrentTermExpiring = Boolean(!isStarter && termLedger && termLedger.subStatus === "expiring_soon");

  // Available renewal duration plans with exact official tariffs
  const renewalDurationOptions = useMemo(() => {
    if (!member) return [];
    const currentDur = normalizeDurationCode(member.duration, member.formula);
    const durations: Array<"1m" | "3m" | "6m" | "9m"> = isKids
      ? ["3m", "6m", "9m"]
      : ["1m", "3m", "6m", "9m"];

    return durations.map((dur) => {
      const formula = formatFormulaForDuration({
        category: member.category,
        levels: memberLevels,
        duration: dur,
        currentFormula: member.formula,
      });
      const officialPrice = swimPriceFor({
        category: member.category,
        levels: memberLevels,
        duration: dur,
        formula,
      });
      const effectivePrice =
        dur === currentDur && renewablePriceDA(member) > 0 ? renewablePriceDA(member) : officialPrice;
      const badge = getFormulaBadgeInfo(dur, formula);
      return {
        duration: dur,
        label: isKids
          ? dur === "3m"
            ? "Decouverte (3m)"
            : dur === "6m"
            ? "Recommande (6m)"
            : "Economique (9m)"
          : `${badge.label} (${dur})`,
        formula,
        priceDA: effectivePrice,
        officialPriceDA: officialPrice,
      };
    });
  }, [member, isKids, memberLevels]);

  const selectedRenewalOption = useMemo(
    () =>
      renewalDurationOptions.find((o) => o.duration === renewalDuration) ||
      renewalDurationOptions[0] ||
      null,
    [renewalDurationOptions, renewalDuration]
  );

  // Auto-calculated renewal end date (with Ramadan & Eid exclusions)
  const computedRenewalEnd = useMemo(() => {
    if (!renewalStartDate || !selectedRenewalOption) return null;
    const startDate = getEffectiveSubscriptionStart(new Date(`${renewalStartDate}T00:00:00.000Z`));
    return computeSubscriptionEnd(
      startDate,
      selectedRenewalOption.duration,
      undefined,
      selectedRenewalOption.formula
    );
  }, [renewalStartDate, selectedRenewalOption]);

  // Quick preset renewal start dates
  const renewalStartPresets = useMemo(() => {
    const now = new Date();
    const today = getEffectiveSubscriptionStart(now);
    const nextMonth = getEffectiveSubscriptionStart(getNextMonthDate(now));
    const continuous = termLedger
      ? getEffectiveSubscriptionStart(
          new Date(termLedger.currentTerm.end.getTime() + 24 * 60 * 60 * 1000)
        )
      : today;
    return {
      continuous: toIsoDate(continuous),
      today: toIsoDate(today),
      nextMonth: toIsoDate(nextMonth),
    };
  }, [termLedger]);

  // Initialize modal state on open / member change
  useEffect(() => {
    if (!isOpen || !member) return;

    setErrorMsg(null);
    setPaymentNotes("");
    setPaymentMethod("cash");
    setEventCardCode(linkedCard?.cardCode || "");
    setUseManualRenewalEnd(false);
    setRenewalEndOverride("");

    const defaultDur = normalizeDurationCode(member.duration, member.formula);
    const validDefaultDur = isKids && defaultDur === "1m" ? "3m" : defaultDur;
    setRenewalDuration(validDefaultDur);

    const suggestedStart = termLedger
      ? toIsoDate(termLedger.suggestedRenewalStart)
      : toIsoDate(getEffectiveSubscriptionStart(new Date()));
    setRenewalStartDate(suggestedStart);

    const defaultRenewalPrice =
      renewalDurationOptions.find((o) => o.duration === validDefaultDur)?.priceDA ?? currentTariffDA;

    const pickAction = (action: SmartAction) => {
      setSelectedAction(action);
      if (action === "settle") {
        setPaymentAmount(String(currentDebtDA > 0 ? currentDebtDA : currentTariffDA));
        if (activeCycle) setTargetMonth(activeCycle.monthKey);
      } else if (action === "cover_month") {
        const firstUpcoming = upcomingMonths[0];
        if (firstUpcoming) setTargetMonth(firstUpcoming.key);
        setPaymentAmount(String(currentTariffDA));
      } else if (action === "renew_subscription") {
        setPaymentAmount(String(defaultRenewalPrice));
      } else if (action === "upgrade_formula") {
        const firstTier = upgradeTiers[0];
        if (firstTier) {
          setSelectedTier(firstTier.targetTier);
          setPaymentAmount(String(firstTier.complementDA));
        }
      } else if (action === "side_pocket") {
        setPaymentAmount("5000");
      } else if (action === "use_side_pocket") {
        const usable = Math.min(sidePocketBalance, currentDebtDA > 0 ? currentDebtDA : currentTariffDA);
        setPaymentAmount(String(usable));
      } else if (action === "link_event_card") {
        setPaymentAmount("0");
      }
    };

    if (preset) {
      setPaymentMethod(preset.method);
      const tier = upgradeTiers.find((u) => u.targetDuration === preset.upgradeTo);
      if (tier) {
        setSelectedAction("upgrade_formula");
        setSelectedTier(tier.targetTier);
      } else {
        setSelectedAction("settle");
      }
      setPaymentAmount(String(preset.amountDA));
      return;
    }

    if (initialAction) {
      if (initialAction === "cover_month" && !isStarter) {
        pickAction("renew_subscription");
      } else {
        pickAction(initialAction);
      }
      return;
    }

    // Intelligent default action selection based on formula type & live state
    if (isStarter) {
      if (isCurrentCyclePaid) {
        pickAction("cover_month");
      } else {
        pickAction("settle");
      }
    } else {
      if (currentDebtDA > 0) {
        pickAction("settle");
      } else if (isCurrentTermExpired || isCurrentTermExpiring) {
        pickAction("renew_subscription");
      } else if (upgradeTiers.length > 0) {
        pickAction("upgrade_formula");
      } else {
        pickAction("renew_subscription");
      }
    }
  }, [
    isOpen,
    member,
    preset,
    initialAction,
    isStarter,
    isKids,
    isCurrentCyclePaid,
    isCurrentTermExpired,
    isCurrentTermExpiring,
    currentDebtDA,
    currentTariffDA,
    activeCycle,
    upcomingMonths,
    upgradeTiers,
    termLedger,
    renewalDurationOptions,
    sidePocketBalance,
    linkedCard,
  ]);

  function handleActionChange(action: SmartAction) {
    setSelectedAction(action);
    setErrorMsg(null);

    if (action === "settle") {
      setPaymentAmount(String(currentDebtDA > 0 ? currentDebtDA : currentTariffDA));
      if (activeCycle) setTargetMonth(activeCycle.monthKey);
    } else if (action === "cover_month") {
      const nextM = upcomingMonths[0];
      if (nextM) setTargetMonth(nextM.key);
      setPaymentAmount(String(currentTariffDA));
    } else if (action === "renew_subscription") {
      const opt = selectedRenewalOption || renewalDurationOptions[0];
      setPaymentAmount(String(opt ? opt.priceDA : currentTariffDA));
    } else if (action === "upgrade_formula") {
      const tier = upgradeTiers.find((u) => u.targetTier === selectedTier) || upgradeTiers[0];
      if (tier) {
        setSelectedTier(tier.targetTier);
        setPaymentAmount(String(tier.complementDA));
      }
    } else if (action === "side_pocket") {
      setPaymentAmount("5000");
    } else if (action === "use_side_pocket") {
      const usable = Math.min(sidePocketBalance, currentDebtDA > 0 ? currentDebtDA : currentTariffDA);
      setPaymentAmount(String(usable));
    } else if (action === "link_event_card") {
      setPaymentAmount("0");
    }
  }

  function handleSelectUpgradeTier(tier: FormulaUpgradeTier) {
    setSelectedTier(tier.targetTier);
    setPaymentAmount(String(tier.complementDA));
  }

  function handleSelectRenewalDuration(dur: "1m" | "3m" | "6m" | "9m") {
    setRenewalDuration(dur);
    const opt = renewalDurationOptions.find((o) => o.duration === dur);
    if (opt) {
      setPaymentAmount(String(opt.priceDA));
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!member) return;

    setSubmitting(true);
    setErrorMsg(null);

    try {
      const numAmount = paymentAmount.trim() === "" ? 0 : parseInt(paymentAmount, 10);
      if (selectedAction !== "link_event_card" && (isNaN(numAmount) || numAmount < 0)) {
        throw new Error(t("smartInvalidAmount"));
      }

      const tierObj = upgradeTiers.find((u) => u.targetTier === selectedTier);

      const payload: Record<string, unknown> = {
        memberId: member.id,
        amount: isNaN(numAmount) ? 0 : numAmount,
        method: paymentMethod,
        notes: paymentNotes || null,
        action: selectedAction,
      };

      if (selectedAction === "settle") {
        if (isStarter) {
          payload.targetMonth = targetMonth || activeCycle?.monthKey;
        }
        payload.isNextMonth = false;
        payload.extendSubscription = false;
      } else if (selectedAction === "cover_month") {
        payload.targetMonth = targetMonth;
        payload.isNextMonth = true;
        payload.extendSubscription = true;
      } else if (selectedAction === "renew_subscription") {
        payload.targetDuration = renewalDuration;
        if (renewalStartDate) {
          payload.renewalStartDate = renewalStartDate;
        }
        if (useManualRenewalEnd && renewalEndOverride) {
          payload.renewalEndDate = renewalEndOverride;
        }
      } else if (selectedAction === "upgrade_formula") {
        if (!tierObj) throw new Error(t("smartSelectUpgradeError"));
        payload.targetDuration = tierObj.targetDuration;
        payload.extendSubscription = true;
      } else if (selectedAction === "side_pocket") {
        payload.sidePocketAmount = numAmount;
      } else if (selectedAction === "use_side_pocket") {
        payload.sidePocketAmount = numAmount;
      } else if (selectedAction === "link_event_card") {
        if (!eventCardCode.trim()) {
          throw new Error(t("smartCardCodeRequired"));
        }
        payload.eventCardCode = eventCardCode.trim().toUpperCase();
      }

      const res = await fetch("/api/admin/swim/payments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || t("smartSubmitFailed"));
      }

      await onSuccess();
      onClose();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : t("smartUnexpectedError"));
    } finally {
      setSubmitting(false);
    }
  }

  if (!isOpen || !member) return null;

  const parsedAmountPreview = Math.max(0, parseInt(paymentAmount, 10) || 0);
  const renewalTariffPreview = selectedRenewalOption?.priceDA ?? currentTariffDA;
  const renewalRemainingPreview = Math.max(0, renewalTariffPreview - parsedAmountPreview);
  const hasPartialDebtBlockingRenewal = !isStarter && currentPaidDA > 0 && currentDebtDA > 0;
  const hasZeroPaidWarningOnRenewal = !isStarter && currentPaidDA === 0 && currentDebtDA > 0;

  return (
    <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
      <div className="max-w-xl w-full bg-slate-900 border border-white/10 rounded-2xl p-5 sm:p-6 shadow-2xl space-y-4 my-auto max-h-[94vh] overflow-y-auto">
        {/* Header */}
        <div className="flex items-start justify-between pb-3 border-b border-white/10">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold uppercase tracking-wider bg-sky-950 text-cyan-300 border border-sky-500/30">
                AQA Swim · Intelligence Desk
              </span>
              {formulaBadge && (
                <span
                  className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider border ${formulaBadge.pillClass}`}
                >
                  {formulaBadge.label} ({formulaBadge.duration})
                </span>
              )}
              <span className="text-[11px] font-mono text-slate-400">
                ID: {member.swimId}
              </span>
            </div>
            <h3 className="text-base font-bold text-white mt-1">
              {t("smartModalTitle")}
            </h3>
            <p className="text-xs text-slate-400">
              {member.fullName} · {member.formula || "G10"} ({member.duration || "1m"})
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("smartCancelBtn")}
            className="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-slate-800 transition-colors"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" className="w-5 h-5">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        {/* Current Situation Banner */}
        <div className="p-3.5 rounded-xl bg-slate-950/70 border border-white/8 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] uppercase tracking-wider font-bold text-slate-400">
              {t("smartCurrentSituation")}
            </span>
            <div className="flex items-center gap-1.5">
              {termLedger && (
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-mono font-bold uppercase ${
                    termLedger.subStatus === "expired"
                      ? "bg-rose-950/80 text-rose-300 border border-rose-500/40"
                      : termLedger.subStatus === "expiring_soon"
                      ? "bg-amber-950/80 text-amber-300 border border-amber-500/40"
                      : "bg-cyan-950/80 text-cyan-300 border border-cyan-500/30"
                  }`}
                >
                  {termLedger.subStatus === "expired"
                    ? t("smartTermExpired")
                    : t("smartTermDaysLeft", { days: Math.max(0, termLedger.daysLeft) })}
                </span>
              )}
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider ${
                  isCurrentCyclePaid
                    ? "bg-emerald-950/80 text-emerald-300 border border-emerald-500/40"
                    : effectiveStatus === "partial"
                    ? "bg-amber-950/80 text-amber-300 border border-amber-500/40"
                    : "bg-rose-950/80 text-rose-300 border border-rose-500/40"
                }`}
              >
                {isCurrentCyclePaid
                  ? t("smartStatusPaid")
                  : effectiveStatus === "partial"
                  ? t("smartStatusPartial")
                  : t("smartStatusUnpaid")}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="space-y-1">
              {isStarter && activeCycle ? (
                <div className="text-white font-medium">
                  {isCurrentCyclePaid ? (
                    <span className="text-emerald-400 font-semibold">
                      {t("smartCycleCovered", { month: activeCycle.monthLabel })}
                    </span>
                  ) : (
                    <span>
                      {t("smartDueMonthLabel", {
                        month: activeCycle.monthLabel,
                        amount: activeCycle.debtDA.toLocaleString("fr-DZ"),
                      })}
                    </span>
                  )}
                </div>
              ) : termLedger ? (
                <>
                  <div className="text-white font-medium font-mono text-[11px]">
                    <span className="text-slate-400 font-sans mr-1.5">{t("smartTermPeriodLabel")}:</span>
                    <span className="text-cyan-300 font-bold">
                      {formatDisplayDate(termLedger.currentTerm.start)} -&gt;{" "}
                      {formatDisplayDate(termLedger.currentTerm.end)}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono">
                    <span className="text-slate-300">
                      {t("smartTermTariffPaid", {
                        tariff: currentTariffDA.toLocaleString("fr-DZ"),
                        paid: currentPaidDA.toLocaleString("fr-DZ"),
                      })}
                    </span>
                    {currentDebtDA > 0 ? (
                      <span className="text-rose-400 font-bold">
                        · {t("smartTermRemaining", { debt: currentDebtDA.toLocaleString("fr-DZ") })}
                      </span>
                    ) : (
                      <span className="text-emerald-400 font-bold">· {t("smartTermSettled")}</span>
                    )}
                  </div>
                  {termLedger.terms.length > 1 && (
                    <div className="text-[10px] font-mono text-slate-400">
                      {t("smartTermHistoryCount", {
                        count: termLedger.terms.length,
                        prior: termLedger.priorTermsPaidDA.toLocaleString("fr-DZ"),
                      })}
                    </div>
                  )}
                </>
              ) : (
                <div className="text-white font-medium">
                  {t("smartTermTariffPaid", {
                    tariff: currentTariffDA.toLocaleString("fr-DZ"),
                    paid: currentPaidDA.toLocaleString("fr-DZ"),
                  })}
                </div>
              )}
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              {sidePocketBalance > 0 && (
                <span className="px-2 py-0.5 rounded-lg text-[10px] font-bold font-mono bg-cyan-950/80 text-cyan-300 border border-cyan-500/40">
                  {t("smartSidePocketBalance", {
                    amount: sidePocketBalance.toLocaleString("fr-DZ"),
                  })}
                </span>
              )}
              {linkedCard && (
                <span className="px-2 py-0.5 rounded-lg text-[10px] font-bold font-mono bg-indigo-950/80 text-indigo-300 border border-indigo-500/40">
                  {t("smartLinkedEventCard", { code: linkedCard.cardCode })}
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Smart Action Pills / Tabs */}
        <div className="space-y-1.5">
          <label className="block text-[11px] font-semibold text-slate-300 uppercase tracking-wider">
            {t("smartActionLabel")}
          </label>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
            {/* Settle */}
            <button
              type="button"
              onClick={() => handleActionChange("settle")}
              className={`p-2 rounded-xl text-left border transition-all text-xs font-semibold ${
                selectedAction === "settle"
                  ? "border-cyan-400 bg-cyan-950/70 text-cyan-200 shadow-[0_0_12px_rgba(0,242,255,0.15)]"
                  : "border-white/8 bg-slate-800/50 text-slate-300 hover:border-white/20"
              }`}
            >
              <div className="font-bold text-[11px]">
                {isStarter ? t("smartActionTabSettle") : t("smartActionTabSettleTerm")}
              </div>
              <div className="text-[10px] text-slate-400 truncate">
                {isStarter && activeCycle
                  ? activeCycle.monthLabel
                  : currentDebtDA > 0
                  ? `${currentDebtDA.toLocaleString("fr-DZ")} DA`
                  : t("smartActionTabSettleTermSub")}
              </div>
            </button>

            {/* Starter: Advance Month | High Formulas: Renew / Resubscribe */}
            {isStarter ? (
              <button
                type="button"
                onClick={() => handleActionChange("cover_month")}
                className={`p-2 rounded-xl text-left border transition-all text-xs font-semibold ${
                  selectedAction === "cover_month"
                    ? "border-cyan-400 bg-cyan-950/70 text-cyan-200 shadow-[0_0_12px_rgba(0,242,255,0.15)]"
                    : "border-white/8 bg-slate-800/50 text-slate-300 hover:border-white/20"
                }`}
              >
                <div className="font-bold text-[11px]">{t("smartActionTabCoverMonth")}</div>
                <div className="text-[10px] text-slate-400 truncate">
                  {t("smartActionTabCoverMonthSub")}
                </div>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => handleActionChange("renew_subscription")}
                className={`p-2 rounded-xl text-left border transition-all text-xs font-semibold ${
                  selectedAction === "renew_subscription"
                    ? "border-cyan-400 bg-cyan-950/70 text-cyan-200 shadow-[0_0_12px_rgba(0,242,255,0.15)]"
                    : "border-white/8 bg-slate-800/50 text-slate-300 hover:border-white/20"
                }`}
              >
                <div className="font-bold text-[11px]">{t("smartActionTabRenew")}</div>
                <div className="text-[10px] text-slate-400 truncate">
                  {t("smartActionTabRenewSub")}
                </div>
              </button>
            )}

            {/* Upgrade Formula (shown when higher tiers exist) */}
            {upgradeTiers.length > 0 && (
              <button
                type="button"
                onClick={() => handleActionChange("upgrade_formula")}
                className={`p-2 rounded-xl text-left border transition-all text-xs font-semibold ${
                  selectedAction === "upgrade_formula"
                    ? "border-cyan-400 bg-cyan-950/70 text-cyan-200 shadow-[0_0_12px_rgba(0,242,255,0.15)]"
                    : "border-white/8 bg-slate-800/50 text-slate-300 hover:border-white/20"
                }`}
              >
                <div className="font-bold text-[11px]">{t("smartActionTabUpgrade")}</div>
                <div className="text-[10px] text-slate-400 truncate">
                  {upgradeTiers.map((u) => u.targetDuration).join(" / ")}
                </div>
              </button>
            )}

            {/* Side Pocket */}
            <button
              type="button"
              onClick={() => handleActionChange("side_pocket")}
              className={`p-2 rounded-xl text-left border transition-all text-xs font-semibold ${
                selectedAction === "side_pocket" || selectedAction === "use_side_pocket"
                  ? "border-cyan-400 bg-cyan-950/70 text-cyan-200 shadow-[0_0_12px_rgba(0,242,255,0.15)]"
                  : "border-white/8 bg-slate-800/50 text-slate-300 hover:border-white/20"
              }`}
            >
              <div className="font-bold text-[11px]">{t("smartActionTabSidePocket")}</div>
              <div className="text-[10px] text-slate-400 truncate">
                {sidePocketBalance > 0
                  ? t("smartSidePocketAvail", { amount: sidePocketBalance.toLocaleString("fr-DZ") })
                  : t("smartActionTabSidePocketSub")}
              </div>
            </button>

            {/* Link Event Card */}
            <button
              type="button"
              onClick={() => handleActionChange("link_event_card")}
              className={`p-2 rounded-xl text-left border transition-all text-xs font-semibold ${
                upgradeTiers.length > 0 ? "col-span-2 sm:col-span-2" : "col-span-1 sm:col-span-2"
              } ${
                selectedAction === "link_event_card"
                  ? "border-cyan-400 bg-cyan-950/70 text-cyan-200 shadow-[0_0_12px_rgba(0,242,255,0.15)]"
                  : "border-white/8 bg-slate-800/50 text-slate-300 hover:border-white/20"
              }`}
            >
              <div className="font-bold text-[11px]">{t("smartActionTabLinkCard")}</div>
              <div className="text-[10px] text-slate-400 truncate">
                {linkedCard
                  ? t("smartLinkedToCard", { code: linkedCard.cardCode })
                  : t("smartActionTabLinkCardSub")}
              </div>
            </button>
          </div>
        </div>

        {/* Action Specific Sub-Form */}
        <form onSubmit={handleSubmit} className="space-y-4">
          {/* Action: SETTLE */}
          {selectedAction === "settle" && (
            <div className="p-3 rounded-xl bg-slate-800/50 border border-white/8 space-y-2 text-xs">
              {isStarter && activeCycle ? (
                <>
                  <p className="text-slate-300">
                    {t("smartSettleHelp", { month: activeCycle.monthLabel })}
                  </p>
                  <div className="flex items-center justify-between text-[11px] font-mono text-slate-400 pt-1 border-t border-white/5">
                    <span>{activeCycle.monthLabel}</span>
                    <span className="text-cyan-300 font-bold">
                      {activeCycle.tariffDA.toLocaleString("fr-DZ")} DA
                    </span>
                  </div>
                </>
              ) : termLedger ? (
                <>
                  <p className="text-slate-300">
                    {t("smartSettleTermHelp", {
                      duration: termLedger.currentTerm.duration || "3m",
                      start: formatDisplayDate(termLedger.currentTerm.start),
                      end: formatDisplayDate(termLedger.currentTerm.end),
                    })}
                  </p>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-slate-300 pt-1.5 border-t border-white/5">
                    <span>
                      {t("smartTermTariffPaid", {
                        tariff: currentTariffDA.toLocaleString("fr-DZ"),
                        paid: currentPaidDA.toLocaleString("fr-DZ"),
                      })}
                    </span>
                    <span className={currentDebtDA > 0 ? "text-rose-400 font-bold" : "text-emerald-400 font-bold"}>
                      {currentDebtDA > 0
                        ? t("smartTermRemaining", { debt: currentDebtDA.toLocaleString("fr-DZ") })
                        : t("smartTermSettled")}
                    </span>
                  </div>
                </>
              ) : null}
            </div>
          )}

          {/* Action: COVER UPCOMING MONTH (Starter 1m only) */}
          {selectedAction === "cover_month" && isStarter && (
            <div className="p-3.5 rounded-xl bg-slate-800/50 border border-white/8 space-y-3 text-xs">
              <p className="text-slate-300">{t("smartCoverMonthHelp")}</p>
              <div>
                <label className="block text-[11px] font-semibold text-slate-300 mb-1.5">
                  {t("smartCoverMonthSelect")}
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {upcomingMonths.map((m) => (
                    <button
                      key={m.key}
                      type="button"
                      onClick={() => setTargetMonth(m.key)}
                      className={`p-2 rounded-xl text-center border transition-all text-xs font-bold ${
                        targetMonth === m.key
                          ? "border-cyan-400 bg-cyan-950/80 text-cyan-300 shadow-[0_0_10px_rgba(0,242,255,0.15)]"
                          : "border-white/10 bg-slate-900 text-slate-300 hover:border-white/20"
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Action: RENEW / RESUBSCRIBE (3m / 6m / 9m first-class flow) */}
          {selectedAction === "renew_subscription" && (
            <div className="p-3.5 rounded-xl bg-slate-800/50 border border-cyan-500/25 space-y-3 text-xs">
              <p className="text-slate-300 leading-relaxed">{t("smartRenewHelp")}</p>

              {/* Guard when unpaid balance remains on current term */}
              {hasPartialDebtBlockingRenewal && (
                <div className="p-3 rounded-xl bg-rose-950/60 border border-rose-500/40 text-rose-200 space-y-2">
                  <p className="text-xs font-medium">
                    {t("smartRenewUnpaidWarning", {
                      debt: currentDebtDA.toLocaleString("fr-DZ"),
                    })}
                  </p>
                  <button
                    type="button"
                    onClick={() => handleActionChange("settle")}
                    className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-bold text-[11px] transition-colors"
                  >
                    {t("smartRenewSettleFirstBtn", {
                      debt: currentDebtDA.toLocaleString("fr-DZ"),
                    })}
                  </button>
                </div>
              )}

              {hasZeroPaidWarningOnRenewal && (
                <div className="p-2.5 rounded-xl bg-amber-950/50 border border-amber-500/35 text-amber-200 flex items-center justify-between gap-2">
                  <span className="text-[11px]">
                    {t("smartRenewZeroPaidWarning", {
                      debt: currentDebtDA.toLocaleString("fr-DZ"),
                    })}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleActionChange("settle")}
                    className="shrink-0 px-2.5 py-1 rounded-lg bg-amber-700 hover:bg-amber-600 text-white font-bold text-[10px]"
                  >
                    {t("smartRenewSettleFirstBtn", {
                      debt: currentDebtDA.toLocaleString("fr-DZ"),
                    })}
                  </button>
                </div>
              )}

              {/* Duration selector */}
              <div>
                <label className="block text-[11px] font-semibold text-slate-300 mb-1.5">
                  {t("smartRenewDurationLabel")}
                </label>
                <div className={`grid gap-2 ${renewalDurationOptions.length === 4 ? "grid-cols-2 sm:grid-cols-4" : "grid-cols-3"}`}>
                  {renewalDurationOptions.map((opt) => (
                    <button
                      key={opt.duration}
                      type="button"
                      onClick={() => handleSelectRenewalDuration(opt.duration)}
                      className={`p-2 rounded-xl border text-left transition-all ${
                        renewalDuration === opt.duration
                          ? "border-cyan-400 bg-cyan-950/75 text-cyan-200 shadow-[0_0_10px_rgba(0,242,255,0.15)]"
                          : "border-white/10 bg-slate-900 text-slate-300 hover:border-white/25"
                      }`}
                    >
                      <div className="font-bold text-[11px]">{opt.label}</div>
                      <div className="font-mono text-[11px] text-cyan-300 font-bold mt-0.5">
                        {opt.priceDA.toLocaleString("fr-DZ")} DA
                      </div>
                    </button>
                  ))}
                </div>
              </div>

              {/* Start date + quick presets */}
              <div className="space-y-2">
                <label className="block text-[11px] font-semibold text-slate-300">
                  {t("smartRenewStartLabel")}
                </label>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setRenewalStartDate(renewalStartPresets.continuous);
                      setUseManualRenewalEnd(false);
                    }}
                    className={`px-2 py-1 rounded-lg text-[10px] font-mono border transition-colors ${
                      renewalStartDate === renewalStartPresets.continuous
                        ? "bg-cyan-950 text-cyan-300 border-cyan-400/60 font-bold"
                        : "bg-slate-900 text-slate-400 border-white/10 hover:text-white"
                    }`}
                  >
                    {t("smartRenewPresetContinuous", { date: renewalStartPresets.continuous })}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setRenewalStartDate(renewalStartPresets.today);
                      setUseManualRenewalEnd(false);
                    }}
                    className={`px-2 py-1 rounded-lg text-[10px] font-mono border transition-colors ${
                      renewalStartDate === renewalStartPresets.today
                        ? "bg-cyan-950 text-cyan-300 border-cyan-400/60 font-bold"
                        : "bg-slate-900 text-slate-400 border-white/10 hover:text-white"
                    }`}
                  >
                    {t("smartRenewPresetToday", { date: renewalStartPresets.today })}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setRenewalStartDate(renewalStartPresets.nextMonth);
                      setUseManualRenewalEnd(false);
                    }}
                    className={`px-2 py-1 rounded-lg text-[10px] font-mono border transition-colors ${
                      renewalStartDate === renewalStartPresets.nextMonth
                        ? "bg-cyan-950 text-cyan-300 border-cyan-400/60 font-bold"
                        : "bg-slate-900 text-slate-400 border-white/10 hover:text-white"
                    }`}
                  >
                    {t("smartRenewPresetNextMonth", { date: renewalStartPresets.nextMonth })}
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <Input
                      type="date"
                      required
                      value={renewalStartDate}
                      onChange={(e) => {
                        setRenewalStartDate(e.target.value);
                        if (!useManualRenewalEnd) setRenewalEndOverride("");
                      }}
                      className="font-mono text-xs"
                    />
                  </div>
                  <div className="p-2 rounded-xl bg-slate-950/80 border border-cyan-500/30 flex flex-col justify-center">
                    <span className="text-[9px] uppercase tracking-wider text-slate-400 font-semibold">
                      {t("smartRenewComputedEndLabel")}
                    </span>
                    <div className="flex items-center justify-between gap-2 mt-0.5">
                      <span className="font-mono font-bold text-cyan-300 text-xs">
                        {useManualRenewalEnd && renewalEndOverride
                          ? renewalEndOverride
                          : computedRenewalEnd
                          ? formatDisplayDate(computedRenewalEnd)
                          : "-"}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          if (!useManualRenewalEnd && computedRenewalEnd) {
                            setRenewalEndOverride(toIsoDate(computedRenewalEnd));
                          }
                          setUseManualRenewalEnd((v) => !v);
                        }}
                        className="text-[10px] text-sky-400 hover:underline font-semibold"
                      >
                        {useManualRenewalEnd ? t("smartRenewAutoEndReset") : t("smartRenewManualEndToggle")}
                      </button>
                    </div>
                  </div>
                </div>

                {useManualRenewalEnd && (
                  <Input
                    type="date"
                    required
                    value={renewalEndOverride}
                    onChange={(e) => setRenewalEndOverride(e.target.value)}
                    className="font-mono text-xs"
                  />
                )}
              </div>

              {/* Renewal live financial status preview */}
              <div className="p-2.5 rounded-lg bg-slate-950/80 border border-white/8 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <span className="text-slate-400">
                  {t("smartRenewOfficialPriceLabel")}:{" "}
                  <strong className="font-mono text-white">
                    {renewalTariffPreview.toLocaleString("fr-DZ")} DA
                  </strong>
                </span>
                <span
                  className={`font-semibold ${
                    renewalRemainingPreview === 0
                      ? "text-emerald-400"
                      : parsedAmountPreview > 0
                      ? "text-amber-300"
                      : "text-slate-300"
                  }`}
                >
                  {renewalRemainingPreview === 0
                    ? t("smartRenewPreviewPaid")
                    : parsedAmountPreview > 0
                    ? t("smartRenewPreviewPartial", {
                        remaining: renewalRemainingPreview.toLocaleString("fr-DZ"),
                      })
                    : t("smartRenewPreviewUnpaid", {
                        remaining: renewalRemainingPreview.toLocaleString("fr-DZ"),
                      })}
                </span>
              </div>
            </div>
          )}

          {/* Action: UPGRADE FORMULA */}
          {selectedAction === "upgrade_formula" && (
            <div className="space-y-2.5">
              {isCurrentTermExpired ? (
                <div className="p-3.5 rounded-xl bg-amber-950/50 border border-amber-500/40 text-amber-200 space-y-2 text-xs">
                  <p>{t("smartUpgradeExpiredNotice")}</p>
                  <button
                    type="button"
                    onClick={() => handleActionChange("renew_subscription")}
                    className="px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white font-bold text-[11px]"
                  >
                    {t("smartUpgradeSwitchToRenew")}
                  </button>
                </div>
              ) : upgradeTiers.length === 0 ? (
                <div className="p-3 rounded-xl bg-slate-800/60 border border-white/10 text-xs text-slate-300">
                  {t("smartUpgradeTopTierNotice")}
                </div>
              ) : (
                <>
                  <p className="text-xs text-slate-300">
                    {isStarter
                      ? t("smartUpgradeHelp", {
                          paid: (upgradeTiers[0]?.currentPaidDA || 0).toLocaleString("fr-DZ"),
                        })
                      : t("smartUpgradeTermHelp", {
                          paid: (upgradeTiers[0]?.currentPaidDA || 0).toLocaleString("fr-DZ"),
                        })}
                  </p>

                  <div
                    className={`grid grid-cols-1 gap-2 ${
                      upgradeTiers.length === 3
                        ? "sm:grid-cols-3"
                        : upgradeTiers.length === 2
                        ? "sm:grid-cols-2"
                        : "sm:grid-cols-1"
                    }`}
                  >
                    {upgradeTiers.map((tier) => (
                      <div
                        key={tier.targetTier}
                        onClick={() => handleSelectUpgradeTier(tier)}
                        className={`p-3 rounded-xl border cursor-pointer transition-all space-y-1.5 ${
                          selectedTier === tier.targetTier
                            ? "border-cyan-400 bg-cyan-950/60 shadow-[0_0_15px_rgba(0,242,255,0.15)]"
                            : "border-white/10 bg-slate-800/50 hover:border-white/20"
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-bold text-xs text-white uppercase">
                            {tier.targetTier}
                          </span>
                          <span className="text-[10px] font-mono text-cyan-300 font-bold">
                            {tier.targetDuration}
                          </span>
                        </div>

                        <div className="text-[10px] text-slate-400">
                          {t("smartUpgradeNominal", {
                            amount: tier.totalPriceDA.toLocaleString("fr-DZ"),
                          })}
                        </div>

                        {tier.currentPaidDA > 0 && (
                          <div className="text-[10px] text-emerald-400 font-mono">
                            {isStarter
                              ? t("smartUpgradeCurrentPaid", {
                                  amount: tier.currentPaidDA.toLocaleString("fr-DZ"),
                                })
                              : t("smartUpgradeCurrentTermPaid", {
                                  amount: tier.currentPaidDA.toLocaleString("fr-DZ"),
                                })}
                          </div>
                        )}

                        <div className="text-[10px] font-mono text-sky-300">
                          {t("smartUpgradeNewEnd", {
                            date: formatDisplayDate(tier.newEndDate),
                          })}
                        </div>

                        <div className="pt-1 border-t border-white/5">
                          <div className="text-[11px] font-bold text-white font-mono">
                            {t("smartUpgradeToPay", {
                              amount: tier.complementDA.toLocaleString("fr-DZ"),
                            })}
                          </div>
                          {tier.savingsDA > 0 && (
                            <div className="text-[9px] text-cyan-300/80 font-mono">
                              {t("smartUpgradeSavings", {
                                amount: tier.savingsDA.toLocaleString("fr-DZ"),
                              })}
                            </div>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>
          )}

          {/* Action: SIDE POCKET */}
          {(selectedAction === "side_pocket" || selectedAction === "use_side_pocket") && (
            <div className="p-3.5 rounded-xl bg-slate-800/50 border border-white/8 space-y-3 text-xs">
              <p className="text-slate-300">{t("smartSidePocketHelp")}</p>

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => handleActionChange("side_pocket")}
                  className={`flex-1 p-2 rounded-xl text-center border font-semibold text-xs transition-colors ${
                    selectedAction === "side_pocket"
                      ? "border-cyan-400 bg-cyan-950 text-cyan-300"
                      : "border-white/10 bg-slate-900 text-slate-400"
                  }`}
                >
                  {t("smartSidePocketDepositAction")}
                </button>
                <button
                  type="button"
                  disabled={sidePocketBalance <= 0}
                  onClick={() => handleActionChange("use_side_pocket")}
                  className={`flex-1 p-2 rounded-xl text-center border font-semibold text-xs transition-colors ${
                    selectedAction === "use_side_pocket"
                      ? "border-cyan-400 bg-cyan-950 text-cyan-300"
                      : sidePocketBalance <= 0
                      ? "opacity-50 cursor-not-allowed border-white/5 bg-slate-900 text-slate-500"
                      : "border-white/10 bg-slate-900 text-slate-400"
                  }`}
                >
                  {t("smartSidePocketUseAction")}
                </button>
              </div>

              <div className="p-2.5 rounded-lg bg-slate-950/80 border border-white/5 flex items-center justify-between text-xs font-mono">
                <span className="text-slate-400">
                  {t("smartSidePocketCurrentBalance", {
                    amount: sidePocketBalance.toLocaleString("fr-DZ"),
                  })}
                </span>
              </div>
            </div>
          )}

          {/* Action: LINK EVENT CARD */}
          {selectedAction === "link_event_card" && (
            <div className="p-3.5 rounded-xl bg-slate-800/50 border border-white/8 space-y-3 text-xs">
              <p className="text-slate-300">{t("smartLinkCardHelp")}</p>
              <div>
                <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                  {t("smartLinkCardCodeLabel")} *
                </label>
                <Input
                  required
                  value={eventCardCode}
                  onChange={(e) => setEventCardCode(e.target.value.toUpperCase())}
                  placeholder="CRD-48921"
                />
              </div>
            </div>
          )}

          {/* Common Payment Fields (Amount, Method, Notes) */}
          {selectedAction !== "link_event_card" && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-white/10">
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  {selectedAction === "renew_subscription"
                    ? t("smartAmountOptionalLabel")
                    : t("smartAmountLabel")}
                </label>
                <Input
                  type="number"
                  min={0}
                  required={selectedAction !== "renew_subscription"}
                  value={paymentAmount}
                  onChange={(e) => setPaymentAmount(e.target.value)}
                  placeholder="21900"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  {t("smartPaymentMethod")}
                </label>
                <select
                  value={paymentMethod}
                  onChange={(e) => setPaymentMethod(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-slate-800 border border-white/10 text-white text-xs focus:outline-none focus:border-cyan-400"
                >
                  <option value="cash">{t("smartMethodCash")}</option>
                  <option value="baridi_mob">{t("smartMethodBaridi")}</option>
                  <option value="virement">{t("smartMethodVirement")}</option>
                  <option value="cheque">{t("smartMethodCheque")}</option>
                </select>
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  {t("smartPaymentNotes")}
                </label>
                <Input
                  value={paymentNotes}
                  onChange={(e) => setPaymentNotes(e.target.value)}
                  placeholder={t("smartNotesPlaceholder")}
                />
              </div>
            </div>
          )}

          {/* Error Message */}
          {errorMsg && (
            <div className="p-3 rounded-xl bg-rose-950/70 border border-rose-500/40 text-xs text-rose-300">
              {errorMsg}
            </div>
          )}

          {/* Footer Actions */}
          <div className="flex gap-2.5 pt-3 border-t border-white/10">
            <Button
              type="button"
              variant="secondary"
              onClick={onClose}
              disabled={submitting}
              className="flex-1"
            >
              {t("smartCancelBtn")}
            </Button>
            <Button
              type="submit"
              variant="primary"
              disabled={
                submitting ||
                (selectedAction === "renew_subscription" && hasPartialDebtBlockingRenewal) ||
                (selectedAction === "upgrade_formula" && (isCurrentTermExpired || upgradeTiers.length === 0))
              }
              className="flex-1 font-bold"
            >
              {submitting ? t("smartProcessing") : t("smartSubmitBtn")}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
