import { calculateSwimPrice, formatFormulaForDuration, resolveMultiGroupFormula } from "./swim-pricing";
import { parseDebtFromNotes } from "./swim-groups";
import {
  currentTerm,
  mapTermMarkers,
  paidMonthKey,
  swimPriceFor,
  tariffCredit,
  termPaid,
} from "./swim-billing";
import {
  computeSubscriptionEnd,
  encodeLinkedEventCard,
  encodeNextMonthPaidTag,
  encodeSidePocketBalance,
  getEffectiveSubscriptionStart,
  getLastDayOfSameMonth,
  getStarterBillingCycles,
  isStarterFormula,
  parseSidePocketBalance,
  type EffectivePaymentStatus,
} from "./swim-subscription";

export type PaymentCycleMode = "keep" | "none" | "month" | "next_month";

export interface ParsedPaymentTags {
  monthTag: { type: "MONTH" | "NEXT_MONTH"; monthKey: string } | null;
  upgradeDuration: "3m" | "6m" | "9m" | null;
  renewalDuration: "1m" | "3m" | "6m" | "9m" | null;
  sidePocketDeposit: number | null;
  usedSidePocket: number | null;
  eventCardCode: string | null;
  cleanNotes: string;
}

const MONTH_TAG_RE = /\[(NEXT_MONTH|MONTH):([0-9]{4}-[0-9]{2})\]/;
const UPGRADE_TAG_RE = /\[UPGRADE:(3m|6m|9m)\]/i;
const RENEWAL_TAG_RE = /\[RENEWAL:(1m|3m|6m|9m)\]/i;
const SIDE_POCKET_DEPOSIT_RE = /\[SIDE_POCKET_DEPOSIT:([0-9]+)\]/;
const USED_SIDE_POCKET_RE = /\[USED_SIDE_POCKET:([0-9]+)\]/;
const EVENT_CARD_RE = /\[AQA_EVENT_CARD:([A-Za-z0-9_-]+)\]/;

/**
 * Extracts structured system tags and clean human-readable notes from a SwimPayment.notes string.
 */
export function parsePaymentTags(notes?: string | null): ParsedPaymentTags {
  const raw = notes || "";

  const monthMatch = raw.match(MONTH_TAG_RE);
  const monthTag: { type: "MONTH" | "NEXT_MONTH"; monthKey: string } | null =
    monthMatch && (monthMatch[1] === "MONTH" || monthMatch[1] === "NEXT_MONTH") && monthMatch[2]
      ? { type: monthMatch[1], monthKey: monthMatch[2] }
      : null;

  const upgMatch = raw.match(UPGRADE_TAG_RE);
  const upgRaw = upgMatch?.[1]?.toLowerCase();
  const upgradeDuration =
    upgRaw === "3m" || upgRaw === "6m" || upgRaw === "9m" ? upgRaw : null;

  const renMatch = raw.match(RENEWAL_TAG_RE);
  const renRaw = renMatch?.[1]?.toLowerCase();
  const renewalDuration =
    renRaw === "1m" || renRaw === "3m" || renRaw === "6m" || renRaw === "9m" ? renRaw : null;

  const depMatch = raw.match(SIDE_POCKET_DEPOSIT_RE);
  const sidePocketDeposit = depMatch?.[1] ? parseInt(depMatch[1], 10) : null;

  const usedMatch = raw.match(USED_SIDE_POCKET_RE);
  const usedSidePocket = usedMatch?.[1] ? parseInt(usedMatch[1], 10) : null;

  const cardMatch = raw.match(EVENT_CARD_RE);
  const eventCardCode = cardMatch?.[1] ? cardMatch[1].trim() : null;

  const cleanNotes = stripPaymentSystemTags(raw);

  return {
    monthTag,
    upgradeDuration,
    renewalDuration,
    sidePocketDeposit: sidePocketDeposit !== null && !isNaN(sidePocketDeposit) ? sidePocketDeposit : null,
    usedSidePocket: usedSidePocket !== null && !isNaN(usedSidePocket) ? usedSidePocket : null,
    eventCardCode,
    cleanNotes,
  };
}

/**
 * Removes all bracketed system metadata tags from a SwimPayment.notes string for clean UI display/editing.
 */
export function stripPaymentSystemTags(notes?: string | null): string {
  if (!notes) return "";
  return notes
    .replace(/\[(?:NEXT_MONTH|MONTH):[0-9]{4}-[0-9]{2}\]\s*/g, "")
    .replace(/\[UPGRADE:(?:3m|6m|9m)\]\s*/gi, "")
    .replace(/\[RENEWAL:(?:1m|3m|6m|9m)\]\s*/gi, "")
    .replace(/\[SIDE_POCKET_DEPOSIT:[0-9]+\]\s*/g, "")
    .replace(/\[USED_SIDE_POCKET:[0-9]+\]\s*/g, "")
    .replace(/\[AQA_EVENT_CARD:[A-Za-z0-9_-]+\]\s*/g, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

export interface RebuildPaymentNotesParams {
  oldNotes: string | null | undefined;
  oldAmount: number;
  newAmount: number;
  newCleanNotes?: string | null;
  cycleMode?: PaymentCycleMode;
  cycleMonth?: string | null;
  /** New pocket amount, for a payment made from the side pocket. */
  newUsedSidePocket?: number;
}

/**
 * Rebuilds SwimPayment.notes when a payment is edited, preserving or updating structured tags.
 */
export function rebuildPaymentNotesOnEdit(params: RebuildPaymentNotesParams): string | null {
  const {
    oldNotes,
    oldAmount,
    newAmount,
    newCleanNotes,
    cycleMode = "keep",
    cycleMonth,
    newUsedSidePocket,
  } = params;

  const oldTags = parsePaymentTags(oldNotes);
  const tags: string[] = [];

  if (oldTags.upgradeDuration) {
    tags.push(`[UPGRADE:${oldTags.upgradeDuration}]`);
  }

  if (oldTags.renewalDuration) {
    tags.push(`[RENEWAL:${oldTags.renewalDuration}]`);
  }

  if (oldTags.sidePocketDeposit !== null) {
    const updatedDeposit =
      oldTags.sidePocketDeposit === oldAmount ? Math.max(0, newAmount) : oldTags.sidePocketDeposit;
    tags.push(`[SIDE_POCKET_DEPOSIT:${updatedDeposit}]`);
  }

  if (oldTags.eventCardCode) {
    tags.push(`[AQA_EVENT_CARD:${oldTags.eventCardCode}]`);
  }

  const validMonth =
    cycleMonth && /^[0-9]{4}-[0-9]{2}$/.test(cycleMonth.trim()) ? cycleMonth.trim() : null;

  if (cycleMode === "month" && validMonth) {
    tags.push(`[MONTH:${validMonth}]`);
  } else if (cycleMode === "next_month" && validMonth) {
    tags.push(`[NEXT_MONTH:${validMonth}]`);
  } else if (cycleMode === "keep") {
    if (validMonth && oldTags.monthTag) {
      tags.push(`[${oldTags.monthTag.type}:${validMonth}]`);
    } else if (validMonth) {
      tags.push(`[MONTH:${validMonth}]`);
    } else if (oldTags.monthTag) {
      tags.push(`[${oldTags.monthTag.type}:${oldTags.monthTag.monthKey}]`);
    }
  }
  // cycleMode === "none" intentionally drops [MONTH:...] / [NEXT_MONTH:...]

  if (oldTags.usedSidePocket !== null) {
    tags.push(`[USED_SIDE_POCKET:${newUsedSidePocket ?? oldTags.usedSidePocket}]`);
  }

  const cleanText =
    newCleanNotes !== undefined
      ? stripPaymentSystemTags(newCleanNotes)
      : oldTags.cleanNotes;

  const combined = [...tags, cleanText].filter(Boolean).join(" ").trim();
  return combined.length > 0 ? combined : null;
}

function stripMemberTag(notes: string, pattern: RegExp): string {
  return notes
    .replace(pattern, "")
    .replace(/\|\s*\|/g, "|")
    .replace(/^\s*\|\s*/, "")
    .replace(/\s*\|\s*$/, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

export interface ReconcilePaymentRecord {
  id: string;
  amount: number;
  method: string;
  notes: string | null;
  paidAt: Date | string;
  createdAt?: Date | string;
}

export interface ReconcileMemberInput {
  category: string;
  duration: string | null;
  formula: string;
  priceDA: number;
  paymentStatus: string;
  notes: string | null;
  dateOfStart: Date | string;
  subscriptionStart?: Date | string | null;
  subscriptionEnd?: Date | string | null;
}

export interface ReconcileMemberParams {
  member: ReconcileMemberInput;
  assignedGroupLevels?: string[];
  oldPayment: ReconcilePaymentRecord;
  /** Pass updated payment on PATCH, or null on DELETE */
  updatedPayment: ReconcilePaymentRecord | null;
  /** All other payments belonging to this member (excluding oldPayment) */
  otherPayments: ReconcilePaymentRecord[];
  /** On DELETE of an [UPGRADE:...] payment, revert formula/duration back to Starter 1m (default true) */
  revertUpgrade?: boolean;
  referenceDate?: Date;
}

export interface ReconciledMemberPatch {
  paymentStatus: EffectivePaymentStatus;
  notes: string | null;
  duration: string | null;
  formula: string;
  priceDA: number;
  subscriptionEnd: Date | null;
  /** Set only when the start date has to move back. */
  subscriptionStart?: Date;
  upgradeReverted: boolean;
  renewalReverted: boolean;
}

/**
 * Reconciles all SwimMember fields & note tags when a SwimPayment is edited or erased.
 */
export function reconcileMemberAfterPaymentChange(
  params: ReconcileMemberParams
): ReconciledMemberPatch {
  const {
    member,
    assignedGroupLevels = [],
    oldPayment,
    updatedPayment,
    otherPayments,
    revertUpgrade = true,
    referenceDate = new Date(),
  } = params;

  const remainingPayments: ReconcilePaymentRecord[] = updatedPayment
    ? [...otherPayments, updatedPayment]
    : [...otherPayments];

  const oldTags = parsePaymentTags(oldPayment.notes);
  const newTags = updatedPayment ? parsePaymentTags(updatedPayment.notes) : null;

  let notes = (member.notes || "").trim();
  let duration = member.duration;
  let formula = member.formula;
  let priceDA = member.priceDA;
  let upgradeReverted = false;
  let renewalReverted = false;
  let restoredEnd: Date | null = null;

  // 0. Terms. Deleting the upgrade or renewal payment that opened the current term closes it again.
  const createdAt = oldPayment.createdAt ? new Date(oldPayment.createdAt).getTime() : null;
  let subscriptionStart: Date | undefined;
  const term = currentTerm(notes);
  const matchedCurrentTerm = Boolean(term && createdAt !== null && term.recordedAt === createdAt);

  const restoreFromTerm = (targetDuration: string, targetPriceDA?: number, targetEnd?: string) => {
    duration = targetDuration;
    const strippedFormula =
      (formula || "G10")
        .replace(/\s+(?:Silver|Gold|Diamond)\s*\((?:3m|6m|9m)\)$/i, "")
        .replace(/\s*\((?:1m|3m|6m|9m)\)$/i, "")
        .trim() || "G10";

    if (assignedGroupLevels.length > 0) {
      formula = formatFormulaForDuration({
        category: member.category || "homme",
        levels: assignedGroupLevels,
        duration: targetDuration,
        currentFormula: strippedFormula,
      });
      priceDA =
        targetPriceDA !== undefined
          ? targetPriceDA
          : swimPriceFor({
              category: member.category || "homme",
              levels: assignedGroupLevels,
              duration: targetDuration,
              formula,
            });
    } else {
      formula =
        targetDuration === "1m"
          ? strippedFormula
          : formatFormulaForDuration({
              category: member.category || "homme",
              levels: [strippedFormula],
              duration: targetDuration,
              currentFormula: strippedFormula,
            });
      priceDA =
        targetPriceDA !== undefined
          ? targetPriceDA
          : calculateSwimPrice({
              category: member.category || "homme",
              groupType: strippedFormula,
              duration: targetDuration,
            });
    }

    if (targetEnd && /^\d{4}-\d{2}-\d{2}$/.test(targetEnd)) {
      restoredEnd = new Date(`${targetEnd}T00:00:00.000Z`);
    }
  };

  if (!updatedPayment && revertUpgrade && matchedCurrentTerm && term) {
    if (oldTags.renewalDuration && term.kind === "renewal") {
      notes = mapTermMarkers(notes, (m) => (m.recordedAt === term.recordedAt ? null : m));
      subscriptionStart = new Date(`${term.previousStart}T00:00:00.000Z`);
      restoreFromTerm(
        term.previousDuration ?? member.duration ?? "3m",
        term.previousPriceDA,
        term.previousEnd
      );
      renewalReverted = true;
    } else if (oldTags.upgradeDuration) {
      notes = mapTermMarkers(notes, (m) => (m.recordedAt === term.recordedAt ? null : m));
      subscriptionStart = new Date(`${term.previousStart}T00:00:00.000Z`);
      restoreFromTerm(
        term.previousDuration ?? "1m",
        term.previousPriceDA,
        term.previousEnd
      );
      upgradeReverted = true;
    }
  }

  // A payment made before a term opened belongs to the earlier one.
  const creditChange = (updatedPayment ? tariffCredit(updatedPayment) : 0) - tariffCredit(oldPayment);
  if (creditChange !== 0 && createdAt !== null) {
    const month = paidMonthKey(oldPayment.notes);
    notes = mapTermMarkers(notes, (m) =>
      createdAt < m.recordedAt && !(month && month >= m.start.slice(0, 7))
        ? { ...m, priorDA: Math.max(0, m.priorDA + creditChange) }
        : m
    );
  }

  // 1. Reconcile Side Pocket (Avoir Club) balance
  const oldDeposit = oldTags.sidePocketDeposit ?? 0;
  const newDeposit = newTags?.sidePocketDeposit ?? 0;
  const oldUsed = oldTags.usedSidePocket ?? 0;
  const newUsed = newTags?.usedSidePocket ?? 0;

  if (oldDeposit !== newDeposit || oldUsed !== newUsed) {
    const currentPocket = parseSidePocketBalance(notes);
    const depositDelta = newDeposit - oldDeposit;
    const usedRefundDelta = oldUsed - newUsed;
    const nextPocket = Math.max(0, currentPocket + depositDelta + usedRefundDelta);
    notes = encodeSidePocketBalance(notes, nextPocket);
  }

  // 2. Reconcile Linked AQA Event Card tag
  if (oldTags.eventCardCode) {
    if (updatedPayment && newTags?.eventCardCode) {
      notes = encodeLinkedEventCard(notes, newTags.eventCardCode, updatedPayment.amount);
    } else {
      const fallbackCardPayment = remainingPayments.find(
        (p) => parsePaymentTags(p.notes).eventCardCode !== null
      );
      if (fallbackCardPayment) {
        const fbCode = parsePaymentTags(fallbackCardPayment.notes).eventCardCode!;
        notes = encodeLinkedEventCard(notes, fbCode, fallbackCardPayment.amount);
      } else {
        notes = stripMemberTag(notes, /\[AQA_EVENT_CARD:[^\]]+\]/g);
      }
    }
  }

  // 3. Legacy fallback: revert upgrade back to Starter 1m when no matching [TERM] marker existed
  if (!updatedPayment && oldTags.upgradeDuration && revertUpgrade && !upgradeReverted) {
    const hasAnotherUpgrade = remainingPayments.some(
      (p) => parsePaymentTags(p.notes).upgradeDuration !== null
    );
    if (!hasAnotherUpgrade) {
      duration = "1m";
      const strippedFormula =
        (formula || "G10")
          .replace(/\s+(?:Silver|Gold|Diamond)\s*\((?:3m|6m|9m)\)$/i, "")
          .replace(/\s*\((?:3m|6m|9m)\)$/i, "")
          .trim() || "G10";

      if (assignedGroupLevels.length > 0) {
        const resolved = resolveMultiGroupFormula(assignedGroupLevels);
        formula = resolved.formula;
        priceDA = calculateSwimPrice({
          category: member.category || "homme",
          groupTypes: assignedGroupLevels,
          duration: "1m",
        });
      } else {
        formula = strippedFormula;
        priceDA = calculateSwimPrice({
          category: member.category || "homme",
          groupType: strippedFormula,
          duration: "1m",
        });
      }
      upgradeReverted = true;
    }
  }

  // 4. Reconcile [NEXT_MONTH_PAID:YYYY-MM] tag in member.notes
  const activeNextMonthKeys: string[] = [];
  for (const p of remainingPayments) {
    if (tariffCredit(p) <= 0) continue;
    const pt = parsePaymentTags(p.notes);
    if (pt.monthTag?.type === "NEXT_MONTH") {
      activeNextMonthKeys.push(pt.monthTag.monthKey);
    }
  }
  activeNextMonthKeys.sort();
  const latestNextMonthKey =
    activeNextMonthKeys.length > 0
      ? activeNextMonthKeys[activeNextMonthKeys.length - 1]
      : null;

  const isStarter = isStarterFormula(duration, formula);
  notes = stripMemberTag(notes, /\[NEXT_MONTH_PAID:[0-9]{4}-[0-9]{2}\]/g);
  if (isStarter && latestNextMonthKey) {
    notes = encodeNextMonthPaidTag(notes, latestNextMonthKey);
  }

  // 5. Reconcile subscriptionEnd & paymentStatus
  const subStart = getEffectiveSubscriptionStart(
    subscriptionStart ?? member.subscriptionStart ?? member.dateOfStart
  );
  let subscriptionEnd: Date | null = member.subscriptionEnd
    ? new Date(member.subscriptionEnd)
    : null;

  const debtInfo = parseDebtFromNotes(notes);
  const ancientDebt = debtInfo.hasDebt ? debtInfo.amount : 0;
  const totalPaid = termPaid(remainingPayments, notes);

  let paymentStatus: EffectivePaymentStatus = "unpaid";

  if (isStarter && (priceDA > 0 || assignedGroupLevels.length > 0)) {
    // Pass paymentStatus: "unpaid" so Pass 0 in getStarterBillingCycles never synthesizes
    // phantom coverage when remainingPayments is empty.
    const billing = getStarterBillingCycles(
      {
        duration,
        formula,
        priceDA,
        paymentStatus: "unpaid",
        notes,
        dateOfStart: member.dateOfStart,
        subscriptionStart: subscriptionStart ?? member.subscriptionStart,
        subscriptionEnd,
        payments: remainingPayments,
      },
      referenceDate
    );

    // Recompute Starter subscriptionEnd if upgrade reverted or cycle/Starter state applies
    let computedStarterEnd = getLastDayOfSameMonth(subStart);
    for (const cycle of billing.cycles) {
      if (cycle.status === "paid" && cycle.lastDay.getTime() > computedStarterEnd.getTime()) {
        computedStarterEnd = cycle.lastDay;
      }
    }
    for (const key of activeNextMonthKeys) {
      const d = new Date(`${key}-01T00:00:00.000Z`);
      if (!isNaN(d.getTime())) {
        const monthEnd = getLastDayOfSameMonth(d);
        if (monthEnd.getTime() > computedStarterEnd.getTime()) {
          computedStarterEnd = monthEnd;
        }
      }
    }
    subscriptionEnd = computedStarterEnd;

    if (totalPaid <= 0) {
      paymentStatus = "unpaid";
    } else if (billing.totalDebtDA + ancientDebt === 0) {
      paymentStatus = "paid";
    } else {
      const dueCycle = billing.cycles.find(
        (c) => c.monthKey === billing.currentDueMonthKey
      );
      if (billing.isAfterCutoff && dueCycle && dueCycle.paidAmount <= 0) {
        paymentStatus = "unpaid";
      } else {
        paymentStatus = "partial";
      }
    }
  } else {
    if (restoredEnd) {
      subscriptionEnd = restoredEnd;
    } else if (upgradeReverted || renewalReverted) {
      subscriptionEnd = computeSubscriptionEnd(subStart, duration, undefined, formula);
    }

    const targetDue = priceDA > 0 ? priceDA : ancientDebt;
    if (totalPaid <= 0) {
      paymentStatus = "unpaid";
    } else if (targetDue > 0 && totalPaid >= targetDue) {
      paymentStatus = "paid";
    } else if (targetDue > 0) {
      paymentStatus = "partial";
    } else {
      paymentStatus = "paid";
    }
  }

  return {
    paymentStatus,
    notes: notes.length > 0 ? notes : null,
    duration,
    formula,
    priceDA,
    subscriptionEnd,
    ...(subscriptionStart ? { subscriptionStart } : {}),
    upgradeReverted,
    renewalReverted,
  };
}
