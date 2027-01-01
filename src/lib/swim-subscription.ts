import { formatFormulaForDuration, KIDS_PRICES } from "./swim-pricing";
import {
  appendTermMarker,
  currentTerm,
  formulaToLevels,
  normalizeDurationCode,
  paidMonthKey,
  parseTermMarkers,
  resolveDurationMonths,
  swimPriceFor,
  tariffCredit,
  termPaid,
  totalCredit,
  type TermTransitionKind,
} from "./swim-billing";
import { removeDebtFromNotes } from "./swim-groups";

/**
 * AQA Swim Subscription Date Calculator
 *
 * Computes subscription end dates by counting forward the nominal duration
 * (in swimming days), skipping all excluded periods (Ramadan + Eid).
 *
 * Rules:
 * - Minimum subscription start: 1 October 2026
 * - Ramadan periods are fully excluded (no sessions during Ramadan)
 * - 3 days of Eid al-Fitr are excluded each year
 * - 3 days of Eid al-Adha are excluded each year
 * - Duration codes: "1m"=30 days, "3m"=90 days, "6m"=180 days, "9m"=270 days
 *
 * No emojis. Western Arabic numerals only.
 */

// ─── Minimum Subscription Start ──────────────────────────────────────────────

/** The earliest allowed subscription start date: 1 October 2026 */
export const SUBSCRIPTION_FLOOR = new Date("2026-10-01T00:00:00.000Z");

// ─── Excluded Periods ─────────────────────────────────────────────────────────

export interface ExcludedPeriod {
  label: string;
  /** First excluded day (inclusive) */
  start: Date;
  /** Last excluded day (inclusive) */
  end: Date;
}

/**
 * Official excluded periods for the AQA Swim subscription calendar.
 * These are editable by admins via the dedicated exclusion manager UI.
 * Dates are stored as UTC midnight.
 *
 * Algerian calendar estimates (2026-2027):
 * - Ramadan 2026:     17 Feb 2026 – 17 Mar 2026  (29 days)
 * - Eid al-Fitr 2026: 18 Mar 2026 – 20 Mar 2026  (3 days)
 * - Eid al-Adha 2026: 26 May 2026 – 28 May 2026  (3 days)
 * - Ramadan 2027:      8 Feb 2027 –  9 Mar 2027  (29 days)
 * - Eid al-Fitr 2027: 10 Mar 2027 – 12 Mar 2027  (3 days)
 * - Eid al-Adha 2027: 16 Jun 2027 – 18 Jun 2027  (3 days)
 */
export const DEFAULT_EXCLUDED_PERIODS: ExcludedPeriod[] = [
  {
    label: "Ramadan 2026",
    start: new Date("2026-02-17T00:00:00.000Z"),
    end:   new Date("2026-03-17T00:00:00.000Z"),
  },
  {
    label: "Eid al-Fitr 2026",
    start: new Date("2026-03-18T00:00:00.000Z"),
    end:   new Date("2026-03-20T00:00:00.000Z"),
  },
  {
    label: "Eid al-Adha 2026",
    start: new Date("2026-05-26T00:00:00.000Z"),
    end:   new Date("2026-05-28T00:00:00.000Z"),
  },
  {
    label: "Ramadan 2027",
    start: new Date("2027-02-08T00:00:00.000Z"),
    end:   new Date("2027-03-09T00:00:00.000Z"),
  },
  {
    label: "Eid al-Fitr 2027",
    start: new Date("2027-03-10T00:00:00.000Z"),
    end:   new Date("2027-03-12T00:00:00.000Z"),
  },
  {
    label: "Eid al-Adha 2027",
    start: new Date("2027-06-16T00:00:00.000Z"),
    end:   new Date("2027-06-18T00:00:00.000Z"),
  },
];

// ─── Duration Code → Calendar Day Count ──────────────────────────────────────

const DURATION_DAYS: Record<string, number> = {
  "1m": 30,
  "3m": 90,
  "6m": 180,
  "9m": 270,
};

/**
 * Returns the nominal number of active swimming days for a duration code.
 * Falls back to 90 (3m) for unknown codes.
 */
export function durationToDays(durationCode: string | null | undefined): number {
  const code = (durationCode || "3m").toLowerCase().trim();
  return DURATION_DAYS[code] ?? 90;
}

// ─── Core Date Utilities ──────────────────────────────────────────────────────

/** Returns a new Date set to UTC midnight of the given date */
function toUTCMidnight(d: Date): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}

/** Adds `n` calendar days to `d` (UTC midnight) */
function addDays(d: Date, n: number): Date {
  const result = new Date(d.getTime());
  result.setUTCDate(result.getUTCDate() + n);
  return result;
}

/**
 * Returns true if `day` falls within the excluded period [start, end] inclusive.
 * All comparisons are done at UTC midnight.
 */
function isExcluded(day: Date, periods: ExcludedPeriod[]): boolean {
  const t = day.getTime();
  for (const p of periods) {
    const s = toUTCMidnight(p.start).getTime();
    const e = toUTCMidnight(p.end).getTime();
    if (t >= s && t <= e) return true;
  }
  return false;
}

// ─── Main Exported Functions ──────────────────────────────────────────────────

/**
 * Returns true if the given duration code or formula corresponds to the Starter formula.
 * Starter is 1 month ("1m" / "starter").
 */
export function isStarterFormula(
  durationCode: string | null | undefined,
  formula?: string | null | undefined
): boolean {
  const d = (durationCode || "").toLowerCase().trim();
  const f = (formula || "").toLowerCase().trim();
  return d === "1m" || d.includes("starter") || f.includes("starter");
}

/**
 * Returns the last calendar day of the same month as `date` (at UTC midnight).
 * Business rule: Starter formulas must end on the last day of the starting month
 * and never exceed into another month.
 */
export function getLastDayOfSameMonth(date: Date): Date {
  const d = toUTCMidnight(date);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0));
}

/**
 * Returns the effective subscription start date.
 * If `rawDate` is before SUBSCRIPTION_FLOOR (1 Oct 2026), returns the floor instead.
 */
export function getEffectiveSubscriptionStart(rawDate: Date | string | null | undefined): Date {
  if (!rawDate) return toUTCMidnight(SUBSCRIPTION_FLOOR);
  const d = typeof rawDate === "string" ? new Date(rawDate) : rawDate;
  if (isNaN(d.getTime())) return toUTCMidnight(SUBSCRIPTION_FLOOR);
  const clamped = toUTCMidnight(d);
  return clamped >= toUTCMidnight(SUBSCRIPTION_FLOOR) ? clamped : toUTCMidnight(SUBSCRIPTION_FLOOR);
}

/**
 * Computes the subscription end date.
 *
 * Rules:
 * 1. Starter formula ("1m" / "starter"):
 *    Always ends on the last day of the starting month (never exceeds to another month).
 * 2. Other 3 formulas ("3m" Silver, "6m" Gold, "9m" Diamond):
 *    Walks forward active swimming days, skipping excluded periods (Ramadan & Eid),
 *    exceeding month boundaries as needed to complete the full period.
 *
 * @param startDate     Effective subscription start (already clamped)
 * @param durationCode  "1m" | "3m" | "6m" | "9m"
 * @param periods       Excluded periods to skip (defaults to DEFAULT_EXCLUDED_PERIODS)
 * @param formula       Optional formula name (e.g. "Starter", "G10")
 * @returns             The last day of the subscription (inclusive)
 */
export function computeSubscriptionEnd(
  startDate: Date | string,
  durationCode: string | null | undefined,
  periods: ExcludedPeriod[] = DEFAULT_EXCLUDED_PERIODS,
  formula?: string | null | undefined
): Date {
  const start = toUTCMidnight(
    typeof startDate === "string" ? new Date(startDate) : startDate
  );

  // Business Rule: Starter formula always ends on the last day of the same month
  if (isStarterFormula(durationCode, formula)) {
    return getLastDayOfSameMonth(start);
  }

  // The other 3 formulas (Silver, Gold, Diamond) work normally with exclusions
  const nominalDays = durationToDays(durationCode);

  let activeDaysCount = 0;
  let cursor = new Date(start.getTime());

  // Walk forward one day at a time. Count a day only when it is NOT excluded.
  // The end date is the cursor when we have accumulated `nominalDays` active days.
  while (activeDaysCount < nominalDays) {
    if (!isExcluded(cursor, periods)) {
      activeDaysCount++;
      if (activeDaysCount === nominalDays) break;
    }
    cursor = addDays(cursor, 1);
  }

  return cursor;
}

/**
 * Returns true when the subscription end date is within `thresholdDays` calendar
 * days from now (or already passed).
 */
export function isSubscriptionExpiringSoon(
  endDate: Date | string | null | undefined,
  thresholdDays = 14
): boolean {
  if (!endDate) return false;
  const end = typeof endDate === "string" ? new Date(endDate) : endDate;
  if (isNaN(end.getTime())) return false;
  const now = new Date();
  const msThreshold = thresholdDays * 24 * 60 * 60 * 1000;
  return end.getTime() - now.getTime() <= msThreshold;
}

/**
 * Returns the number of calendar days remaining in the subscription.
 * Negative values mean expired.
 */
export function subscriptionDaysLeft(endDate: Date | string | null | undefined): number {
  if (!endDate) return 0;
  const end = typeof endDate === "string" ? new Date(endDate) : endDate;
  if (isNaN(end.getTime())) return 0;
  const now = toUTCMidnight(new Date());
  const diff = end.getTime() - now.getTime();
  return Math.ceil(diff / (24 * 60 * 60 * 1000));
}

/**
 * Returns "active" | "expiring_soon" | "expired" based on the end date.
 */
export function getSubscriptionStatus(
  endDate: Date | string | null | undefined
): "active" | "expiring_soon" | "expired" {
  const days = subscriptionDaysLeft(endDate);
  if (days < 0) return "expired";
  if (days <= 14) return "expiring_soon";
  return "active";
}

/**
 * Payment Request eligibility rule:
 * - Starter formula (1m): Eligible on its monthly billing cycle.
 * - Other formulas (Silver 3m, Gold 6m, Diamond 9m):
 *   Never show clients that still have more than 10 days to expiration (must have daysLeft <= 10).
 */
export function isEligibleForPaymentRequest(
  isStarter: boolean,
  daysLeft: number
): boolean {
  if (isStarter) return true;
  return daysLeft <= 10;
}

/**
 * Given a member's dateOfStart, duration, and optional formula, computes and returns
 * both the effective subscription start and end dates.
 */
export function computeMemberSubscriptionDates(
  dateOfStart: Date | string | null | undefined,
  duration: string | null | undefined,
  periods: ExcludedPeriod[] = DEFAULT_EXCLUDED_PERIODS,
  formula?: string | null | undefined
): { subscriptionStart: Date; subscriptionEnd: Date } {
  const subscriptionStart = getEffectiveSubscriptionStart(dateOfStart);
  const subscriptionEnd = computeSubscriptionEnd(subscriptionStart, duration, periods, formula);
  return { subscriptionStart, subscriptionEnd };
}

// ─── Next Month Subscription Utilities (Starter Formula) ─────────────────────

export const NEXT_MONTH_TAG_PREFIX = "[NEXT_MONTH:";

/**
 * Returns a new Date set to the 1st of the next calendar month (at UTC midnight)
 * relative to the given reference date (or current date if omitted/invalid).
 */
export function getNextMonthDate(referenceDate?: Date | string | null): Date {
  let base: Date;
  if (!referenceDate) {
    base = new Date();
  } else {
    base = typeof referenceDate === "string" ? new Date(referenceDate) : referenceDate;
    if (isNaN(base.getTime())) base = new Date();
  }
  const utc = toUTCMidnight(base);
  return new Date(Date.UTC(utc.getUTCFullYear(), utc.getUTCMonth() + 1, 1));
}

/**
 * Returns the last day of the next month (at UTC midnight) relative to referenceDate.
 */
export function getNextMonthEnd(referenceDate?: Date | string | null): Date {
  const nextMonthStart = getNextMonthDate(referenceDate);
  return getLastDayOfSameMonth(nextMonthStart);
}

/**
 * Returns a YYYY-MM formatted key for a given date (e.g. "2026-11").
 */
export function formatMonthKey(date: Date | string): string {
  const d = typeof date === "string" ? new Date(date) : date;
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  return `${y}-${m}`;
}

const MONTH_NAMES_FR = [
  "Janvier", "Fevrier", "Mars", "Avril", "Mai", "Juin",
  "Juillet", "Aout", "Septembre", "Octobre", "Novembre", "Decembre"
];

const MONTH_NAMES_EN = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December"
];

const MONTH_NAMES_AR = [
  "يناير", "فبراير", "مارس", "أفريل", "ماي", "جوان",
  "جويلية", "أوت", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"
];

/**
 * Formats month and year label, e.g. "Novembre 2026", "November 2026", "نوفمبر 2026".
 * Always uses Western Arabic numerals (0-9). No emojis.
 */
export function formatMonthLabel(
  date: Date | string,
  locale: "en" | "fr" | "ar" | string = "fr"
): string {
  const d = typeof date === "string" ? new Date(date) : date;
  const monthIdx = d.getUTCMonth();
  const year = d.getUTCFullYear();

  let name = MONTH_NAMES_FR[monthIdx] || "";
  if (locale === "en") {
    name = MONTH_NAMES_EN[monthIdx] || "";
  } else if (locale === "ar") {
    name = MONTH_NAMES_AR[monthIdx] || "";
  }
  return `${name} ${year}`;
}

export interface NextMonthPaidResult {
  isPaid: boolean;
  amount: number;
  monthKey: string;
  monthLabel: string;
  paymentId?: string;
  paidAt?: string;
  notes?: string;
}

/**
 * Checks whether a member has a payment recorded for the next month
 * or has notes tagged with [NEXT_MONTH:YYYY-MM].
 */
export function isMemberNextMonthPaid(
  member: {
    duration?: string | null;
    formula?: string | null;
    priceDA?: number | null;
    notes?: string | null;
    subscriptionEnd?: Date | string | null;
    payments?: Array<{ id?: string; notes?: string | null; amount?: number; paidAt?: Date | string | null }>;
  } | null | undefined,
  targetMonthKey?: string,
  locale = "fr"
): NextMonthPaidResult {
  const defaultNextMonthDate = getNextMonthDate(member?.subscriptionEnd);
  const expectedMonthKey = targetMonthKey || formatMonthKey(defaultNextMonthDate);
  const monthLabel = formatMonthLabel(
    targetMonthKey ? new Date(`${targetMonthKey}-01T00:00:00.000Z`) : defaultNextMonthDate,
    locale
  );

  if (!member) {
    return { isPaid: false, amount: 0, monthKey: expectedMonthKey, monthLabel };
  }

  let partialTaggedAmount = 0;
  let partialTaggedPayment: { id?: string; notes?: string | null; amount?: number; paidAt?: Date | string | null } | undefined;

  // 1. Look in payments array (summing all payments tagged for expectedMonthKey)
  if (Array.isArray(member.payments) && member.payments.length > 0) {
    const taggedPayments = member.payments.filter((p) => {
      const pNotes = p?.notes || "";
      return (
        pNotes.includes(`[NEXT_MONTH:${expectedMonthKey}]`) ||
        pNotes.includes(`[MONTH:${expectedMonthKey}]`)
      );
    });

    if (taggedPayments.length > 0) {
      const totalTaggedAmount = taggedPayments.reduce((sum, p) => {
        const pNotes = p?.notes || "";
        const usedMatch = pNotes.match(/\[USED_SIDE_POCKET:([0-9]+)\]/);
        const usedPocket = usedMatch && usedMatch[1] ? parseInt(usedMatch[1], 10) || 0 : 0;
        return sum + (p?.amount || 0) + usedPocket;
      }, 0);

      const expectedTariff = member.priceDA && member.priceDA > 0 ? member.priceDA : 0;
      const firstTagged = taggedPayments[0];
      const isCovered = expectedTariff > 0 ? totalTaggedAmount >= expectedTariff : totalTaggedAmount > 0;

      if (isCovered) {
        return {
          isPaid: true,
          amount: totalTaggedAmount,
          monthKey: expectedMonthKey,
          monthLabel,
          paymentId: firstTagged.id,
          paidAt: firstTagged.paidAt ? new Date(firstTagged.paidAt).toISOString() : undefined,
          notes: firstTagged.notes || undefined,
        };
      }

      partialTaggedAmount = totalTaggedAmount;
      partialTaggedPayment = firstTagged;
    }
  }

  // 2. The [NEXT_MONTH_PAID:YYYY-MM] member-notes tag is informational only and never
  //    counts as a payment. A month is paid only by recorded SwimPayment amounts.

  // 3. Look in chronological billing cycle calculation for Starter subscribers
  const mAny = member as { duration?: string | null; formula?: string | null } | null | undefined;
  if (isStarterFormula(mAny?.duration, mAny?.formula)) {
    const cycleRefDate = new Date(`${expectedMonthKey}-01T00:00:00.000Z`);
    const sit = getStarterBillingCycles(
      member as any,
      !isNaN(cycleRefDate.getTime()) ? cycleRefDate : new Date(),
      locale
    );
    const targetCycle = sit.cycles.find((c) => c.monthKey === expectedMonthKey);
    if (targetCycle && targetCycle.status === "paid") {
      return {
        isPaid: true,
        amount: targetCycle.paidAmount,
        monthKey: expectedMonthKey,
        monthLabel,
        paymentId: partialTaggedPayment?.id,
        paidAt: partialTaggedPayment?.paidAt ? new Date(partialTaggedPayment.paidAt).toISOString() : undefined,
        notes: partialTaggedPayment?.notes || undefined,
      };
    }
    if (targetCycle && targetCycle.paidAmount > 0) {
      return {
        isPaid: false,
        amount: Math.max(partialTaggedAmount, targetCycle.paidAmount),
        monthKey: expectedMonthKey,
        monthLabel,
        paymentId: partialTaggedPayment?.id,
        paidAt: partialTaggedPayment?.paidAt ? new Date(partialTaggedPayment.paidAt).toISOString() : undefined,
        notes: partialTaggedPayment?.notes || undefined,
      };
    }
  }

  if (partialTaggedAmount > 0 && partialTaggedPayment) {
    return {
      isPaid: false,
      amount: partialTaggedAmount,
      monthKey: expectedMonthKey,
      monthLabel,
      paymentId: partialTaggedPayment.id,
      paidAt: partialTaggedPayment.paidAt ? new Date(partialTaggedPayment.paidAt).toISOString() : undefined,
      notes: partialTaggedPayment.notes || undefined,
    };
  }

  return {
    isPaid: false,
    amount: 0,
    monthKey: expectedMonthKey,
    monthLabel,
  };
}

/**
 * Encodes or updates the [NEXT_MONTH_PAID:YYYY-MM] tag in member notes.
 */
export function encodeNextMonthPaidTag(
  notes: string | null | undefined,
  monthKey: string
): string {
  const tag = `[NEXT_MONTH_PAID:${monthKey}]`;
  const base = (notes || "").trim();
  if (!base) return tag;
  if (base.includes("[NEXT_MONTH_PAID:")) {
    return base.replace(/\[NEXT_MONTH_PAID:[0-9]{4}-[0-9]{2}\]/, tag);
  }
  return `${base} | ${tag}`;
}

// ─── Side Pocket (Avoir Club) Utilities ───────────────────────────────────────

export const SIDE_POCKET_TAG_PREFIX = "[SIDE_POCKET:";

/**
 * Parses the side pocket credit balance stored in member notes.
 * Format: [SIDE_POCKET:amount]
 */
export function parseSidePocketBalance(notes?: string | null): number {
  if (!notes) return 0;
  const match = notes.match(/\[SIDE_POCKET:([0-9]+)\]/);
  if (!match || !match[1]) return 0;
  const parsed = parseInt(match[1], 10);
  return isNaN(parsed) || parsed < 0 ? 0 : parsed;
}

/**
 * Encodes or updates the [SIDE_POCKET:amount] tag in member notes.
 * If balance is 0 or negative, removes the tag cleanly.
 */
export function encodeSidePocketBalance(
  notes: string | null | undefined,
  balance: number
): string {
  const cleanedBalance = Math.max(0, Math.round(balance));
  const base = (notes || "").trim();
  const hasTag = /\[SIDE_POCKET:[0-9]+\]/.test(base);

  if (cleanedBalance <= 0) {
    if (!hasTag) return base;
    return base
      .replace(/\[SIDE_POCKET:[0-9]+\]/g, "")
      .replace(/\|\s*\|/g, "|")
      .replace(/^\s*\|\s*/, "")
      .replace(/\s*\|\s*$/, "")
      .trim();
  }

  const newTag = `[SIDE_POCKET:${cleanedBalance}]`;
  if (hasTag) {
    return base.replace(/\[SIDE_POCKET:[0-9]+\]/, newTag);
  }
  return base ? `${base} | ${newTag}` : newTag;
}

// ─── AQA Event Card Linking Utilities ─────────────────────────────────────────

export const AQA_EVENT_CARD_TAG_PREFIX = "[AQA_EVENT_CARD:";

export interface LinkedEventCardInfo {
  cardCode: string;
  amount?: number;
}

/**
 * Parses any linked AQA Event Card code stored in notes.
 * Format: [AQA_EVENT_CARD:CRD-12345] or [AQA_EVENT_CARD:CRD-12345:amount]
 */
export function parseLinkedEventCard(notes?: string | null): LinkedEventCardInfo | null {
  if (!notes) return null;
  const match = notes.match(/\[AQA_EVENT_CARD:([A-Za-z0-9_-]+)(?::([0-9]+))?\]/);
  if (!match || !match[1]) return null;
  const cardCode = match[1].trim();
  const amount = match[2] ? parseInt(match[2], 10) : undefined;
  return { cardCode, amount: !isNaN(amount as number) ? amount : undefined };
}

/**
 * Encodes or updates the [AQA_EVENT_CARD:code] tag in notes.
 */
export function encodeLinkedEventCard(
  notes: string | null | undefined,
  cardCode: string,
  amount?: number
): string {
  const code = (cardCode || "").trim();
  const base = (notes || "").trim();
  if (!code) return base;
  const newTag = amount && amount > 0
    ? `[AQA_EVENT_CARD:${code}:${amount}]`
    : `[AQA_EVENT_CARD:${code}]`;
  if (/\[AQA_EVENT_CARD:[^\]]+\]/.test(base)) {
    return base.replace(/\[AQA_EVENT_CARD:[^\]]+\]/, newTag);
  }
  return base ? `${base} | ${newTag}` : newTag;
}

// ─── Terms: upgrade and renewal ───────────────────────────────────────────────

export interface BillingMember {
  formula?: string | null;
  duration?: string | null;
  priceDA?: number | null;
  paymentStatus?: string | null;
  notes?: string | null;
  dateOfStart?: Date | string | null;
  subscriptionStart?: Date | string | null;
  subscriptionEnd?: Date | string | null;
  payments?: Array<{ id?: string; amount?: number; notes?: string | null; paidAt?: Date | string | null }>;
}

const isoDay = (date: Date) => date.toISOString().slice(0, 10);

/** Active group levels when the caller has them, else what the formula name says. */
export function upgradeLevels(member: {
  formula?: string | null;
  groups?: Array<{ level?: string | null; active?: boolean }> | null;
}): string[] {
  const fromGroups = (member.groups ?? []).filter((g) => g.active !== false && g.level).map((g) => g.level!);
  if (fromGroups.length) return fromGroups;
  const fromFormula = formulaToLevels(member.formula);
  return fromFormula.length ? fromFormula : ["G10"];
}

/**
 * What an upgrade keeps. A monthly swimmer starts again at the current month and keeps the money
 * paid for that month and later ones; `owed` lists earlier months that are still unpaid. A swimmer
 * already on a longer formula keeps the start and everything paid for the term.
 */
export function upgradeCredit(member: BillingMember, referenceDate: Date = new Date()) {
  const payments = member.payments ?? [];
  const oldStart = getEffectiveSubscriptionStart(member.subscriptionStart ?? member.dateOfStart);
  if (!isStarterFormula(member.duration, member.formula)) {
    return {
      credit: termPaid(payments, member.notes),
      priorDA: currentTerm(member.notes)?.priorDA ?? 0,
      start: oldStart,
      owed: [] as StarterBillingCycle[],
    };
  }

  // "unpaid" stops the billing helper from crediting a month that has no recorded payment.
  const billing = getStarterBillingCycles({ ...member, paymentStatus: "unpaid" }, referenceDate);
  const current = billing.cycles.find((c) => c.isCurrentDue) ?? billing.cycles[0]!;
  const surplus = billing.sidePocketDA - parseSidePocketBalance(member.notes);
  const credit = payments.length
    ? billing.cycles
        .filter((c) => c.monthKey >= current.monthKey)
        .reduce((sum, c) => sum + c.paidAmount, surplus)
    : 0;
  const owed =
    (member.priceDA ?? 0) > 0
      ? billing.cycles.filter((c) => c.monthKey < current.monthKey && c.debtDA > 0)
      : [];

  return {
    credit,
    priorDA: Math.max(0, totalCredit(payments) - credit),
    start: current.firstDay > oldStart ? current.firstDay : oldStart,
    owed,
  };
}

/**
 * Plans a renewal: the new start date and the notes that close the old term. Nothing owed on the
 * old term may disappear, so it either stays on the books or the renewal is refused.
 */
export function planRenewal(
  member: BillingMember,
  next: { start: Date; duration: string; formula: string },
  referenceDate: Date = new Date()
): { error: string } | { notes: string; subscriptionStart: Date } {
  const payments = member.payments ?? [];
  const oldStart = getEffectiveSubscriptionStart(member.subscriptionStart ?? member.dateOfStart);
  const newStart = getEffectiveSubscriptionStart(next.start);
  const newKey = formatMonthKey(newStart);
  const price = member.priceDA ?? 0;
  const monthly = isStarterFormula(member.duration, member.formula);

  if (monthly && price > 0) {
    const owed = getStarterBillingCycles(
      { ...member, paymentStatus: "unpaid" },
      referenceDate
    ).cycles.filter((c) => c.monthKey < newKey && c.firstDay <= referenceDate && c.debtDA > 0);
    if (owed.length) {
      // Monthly to monthly: keeping the start keeps the unpaid months visible.
      if (isStarterFormula(next.duration, next.formula)) {
        return { notes: member.notes || "", subscriptionStart: oldStart };
      }
      return {
        error: `Settle ${owed.map((c) => `${c.monthKey} (${c.debtDA} DA)`).join(", ")} before renewing, or move the subscription start date`,
      };
    }
  } else if (!monthly) {
    const paid = termPaid(payments, member.notes);
    if (paid > 0 && price > paid) {
      return { error: `${price - paid} DA is still owed on the current term. Record it before renewing` };
    }
  }

  // For Starter renewals, advance money tagged for a month inside the new term stays with it.
  // For multi-month (3m/6m/9m) renewals, all recorded credits prior to renewal belong to prior terms.
  const priorDA = monthly
    ? payments
        .filter((p) => (paidMonthKey(p.notes) ?? "") < newKey)
        .reduce((sum, p) => sum + tariffCredit(p), 0)
    : totalCredit(payments);

  const oldEnd = getEffectiveSubscriptionEnd(member);
  const oldDuration = normalizeDurationCode(member.duration, member.formula);
  // The price of a 3, 6 or 9 month term holds the old debt: once paid, it must not follow into the new term.
  const settled = !monthly && price > 0 && termPaid(payments, member.notes) >= price;

  return {
    notes: appendTermMarker(settled ? removeDebtFromNotes(member.notes) : member.notes, {
      start: isoDay(newStart),
      priorDA,
      previousStart: isoDay(oldStart),
      recordedAt: referenceDate.getTime(),
      previousDuration: oldDuration,
      previousPriceDA: price,
      previousEnd: isoDay(oldEnd),
      kind: "renewal",
    }),
    subscriptionStart: newStart,
  };
}

/**
 * Suggests the best start date when renewing a subscription:
 * - Active or recently expired (<= 14 days ago): day immediately after the current end date (continuous).
 * - Expired > 14 days ago (member took a break): today, clamped to SUBSCRIPTION_FLOOR.
 */
export function getSuggestedRenewalStart(
  currentEnd: Date | string | null | undefined,
  referenceDate: Date = new Date()
): Date {
  const today = getEffectiveSubscriptionStart(referenceDate);
  if (!currentEnd) return today;
  const parsed = typeof currentEnd === "string" ? new Date(currentEnd) : currentEnd;
  if (isNaN(parsed.getTime())) return today;
  const endUTC = toUTCMidnight(parsed);
  const diffDays = Math.round((today.getTime() - endUTC.getTime()) / (24 * 60 * 60 * 1000));
  if (diffDays <= 14) {
    return getEffectiveSubscriptionStart(addDays(endUTC, 1));
  }
  return today;
}

export interface SubscriptionTermEntry {
  index: number;
  isCurrent: boolean;
  kind: "initial" | TermTransitionKind;
  duration: "1m" | "3m" | "6m" | "9m" | null;
  start: Date;
  end: Date;
  tariffDA: number | null;
  paidDA: number;
  debtDA: number;
  status: EffectivePaymentStatus;
  recordedAt: number | null;
  upgradedFromDuration?: string | null;
}

export interface MemberTermLedger {
  terms: SubscriptionTermEntry[];
  currentTerm: SubscriptionTermEntry;
  lifetimePaidDA: number;
  priorTermsPaidDA: number;
  currentTermPaidDA: number;
  currentTermDebtDA: number;
  daysLeft: number;
  subStatus: "active" | "expiring_soon" | "expired";
  suggestedRenewalStart: Date;
}

/**
 * Builds the complete chronological subscription term ledger for a swimmer
 * (especially 3m Silver, 6m Gold, 9m Diamond and upgraded/renewed members).
 */
export function getMemberTermLedger(
  member: BillingMember,
  referenceDate: Date = new Date(),
  periods: ExcludedPeriod[] = DEFAULT_EXCLUDED_PERIODS
): MemberTermLedger {
  const payments = member.payments ?? [];
  const markers = parseTermMarkers(member.notes);
  const currentStart = getEffectiveSubscriptionStart(member.subscriptionStart ?? member.dateOfStart);
  const currentEnd = getEffectiveSubscriptionEnd(member, periods);
  const currentDur = normalizeDurationCode(member.duration, member.formula);
  const currentPrice = Math.max(0, member.priceDA ?? 0);
  const lifetimePaidDA = totalCredit(payments);
  const priorTermsPaidDA = markers.at(-1)?.priorDA ?? 0;
  const currentTermPaidDA = termPaid(payments, member.notes);
  const currentTermDebtDA = Math.max(0, currentPrice - currentTermPaidDA);

  const terms: SubscriptionTermEntry[] = [];
  let prevPrior = 0;
  let lastUpgradedFrom: string | null = null;

  for (let i = 0; i < markers.length; i++) {
    const m = markers[i]!;
    const paidInClosed = Math.max(0, m.priorDA - prevPrior);
    const isInPlaceUpgrade =
      m.kind === "upgrade" && m.start === m.previousStart && paidInClosed === 0;

    if (isInPlaceUpgrade) {
      lastUpgradedFrom = m.previousDuration ?? null;
      prevPrior = m.priorDA;
      continue;
    }

    const histStart = getEffectiveSubscriptionStart(m.previousStart);
    const histDuration = (m.previousDuration as "1m" | "3m" | "6m" | "9m" | undefined) ?? null;
    const histEnd = m.previousEnd
      ? toUTCMidnight(new Date(`${m.previousEnd}T00:00:00.000Z`))
      : addDays(toUTCMidnight(new Date(`${m.start}T00:00:00.000Z`)), -1);
    const histTariff = m.previousPriceDA !== undefined ? m.previousPriceDA : null;
    const histDebt = histTariff !== null ? Math.max(0, histTariff - paidInClosed) : 0;
    const histStatus: EffectivePaymentStatus =
      histTariff !== null && histTariff > 0
        ? histDebt === 0 && paidInClosed >= histTariff
          ? "paid"
          : paidInClosed > 0
          ? "partial"
          : "unpaid"
        : paidInClosed > 0
        ? "paid"
        : "unpaid";

    terms.push({
      index: terms.length + 1,
      isCurrent: false,
      kind: terms.length === 0 ? "initial" : (markers[i - 1]?.kind ?? "renewal"),
      duration: histDuration,
      start: histStart,
      end: histEnd >= histStart ? histEnd : histStart,
      tariffDA: histTariff,
      paidDA: paidInClosed,
      debtDA: histDebt,
      status: histStatus,
      recordedAt: i > 0 ? markers[i - 1]!.recordedAt : null,
      upgradedFromDuration: lastUpgradedFrom,
    });
    lastUpgradedFrom = null;
    prevPrior = m.priorDA;
  }

  const lastMarker = markers.at(-1) ?? null;
  const currentStatus: EffectivePaymentStatus =
    currentPrice > 0
      ? currentTermDebtDA === 0 &&
        (currentTermPaidDA >= currentPrice || (member.paymentStatus || "").toLowerCase() === "paid")
        ? "paid"
        : currentTermPaidDA > 0 || (member.paymentStatus || "").toLowerCase() === "partial"
        ? "partial"
        : "unpaid"
      : (member.paymentStatus || "").toLowerCase() === "paid"
      ? "paid"
      : (member.paymentStatus || "").toLowerCase() === "partial"
      ? "partial"
      : "unpaid";

  const currentEntry: SubscriptionTermEntry = {
    index: terms.length + 1,
    isCurrent: true,
    kind: lastMarker ? (lastMarker.kind ?? "renewal") : "initial",
    duration: currentDur,
    start: currentStart,
    end: currentEnd,
    tariffDA: currentPrice,
    paidDA: currentTermPaidDA,
    debtDA: currentTermDebtDA,
    status: currentStatus,
    recordedAt: lastMarker?.recordedAt ?? null,
    upgradedFromDuration: lastUpgradedFrom,
  };
  terms.push(currentEntry);

  const daysLeft = Math.ceil(
    (toUTCMidnight(currentEnd).getTime() - toUTCMidnight(referenceDate).getTime()) /
      (24 * 60 * 60 * 1000)
  );
  const subStatus: "active" | "expiring_soon" | "expired" =
    daysLeft < 0 ? "expired" : daysLeft <= 14 ? "expiring_soon" : "active";

  return {
    terms,
    currentTerm: currentEntry,
    lifetimePaidDA,
    priorTermsPaidDA,
    currentTermPaidDA,
    currentTermDebtDA,
    daysLeft,
    subStatus,
    suggestedRenewalStart: getSuggestedRenewalStart(currentEnd, referenceDate),
  };
}

/** Status to store after groups, price or payments change. */
export function paymentStatusFor(
  member: BillingMember,
  referenceDate: Date = new Date()
): EffectivePaymentStatus {
  const paid = termPaid(member.payments, member.notes);
  if (paid <= 0) return "unpaid";
  if (isStarterFormula(member.duration, member.formula)) {
    return getStarterBillingCycles({ ...member, paymentStatus: "unpaid" }, referenceDate).effectiveStatus;
  }
  const price = member.priceDA ?? 0;
  return price > 0 && paid >= price ? "paid" : "partial";
}

// ─── Formula Upgrade Options ──────────────────────────────────────────────────

export interface FormulaUpgradeTier {
  targetTier: "silver" | "gold" | "diamond";
  targetDuration: "3m" | "6m" | "9m";
  targetFormula: string;
  totalPriceDA: number;
  currentPaidDA: number;
  complementDA: number;
  nominalMonths: number;
  savingsDA: number;
  newEndDate: Date;
}

/**
 * Calculates dynamic formula upgrade options strictly longer than the member's
 * current duration (1m -> 3m/6m/9m, 3m -> 6m/9m, 6m -> 9m, 9m -> []),
 * deducting what was already paid in the current cycle/term.
 */
export function getFormulaUpgradeOptions(
  member: BillingMember & {
    category?: string | null;
    groups?: Array<{ level?: string | null; active?: boolean }> | null;
  },
  referenceDate: Date = new Date()
): FormulaUpgradeTier[] {
  const cat = (member.category || "homme").toLowerCase().trim();
  if (cat === "apnea" || cat === "apnee") return [];

  const currentMonths = resolveDurationMonths(member.duration, member.formula);
  const levels = upgradeLevels(member);
  const plan = upgradeCredit(member, referenceDate);
  const currentPaidDA = plan.credit;

  // Baseline monthly reference price to compute genuine bundle savings regardless of current tier
  const monthlyBaseDA =
    cat === "enfants"
      ? KIDS_PRICES.decouverte / 3
      : swimPriceFor({ category: cat, levels, duration: "1m", formula: member.formula });

  const tiers: Array<{
    targetTier: "silver" | "gold" | "diamond";
    targetDuration: "3m" | "6m" | "9m";
    months: number;
  }> = [
    { targetTier: "silver", targetDuration: "3m", months: 3 },
    { targetTier: "gold", targetDuration: "6m", months: 6 },
    { targetTier: "diamond", targetDuration: "9m", months: 9 },
  ];

  return tiers
    .filter(({ months }) => months > currentMonths)
    .map(({ targetTier, targetDuration, months }) => {
      const targetFormula = formatFormulaForDuration({
        category: cat,
        levels,
        duration: targetDuration,
        currentFormula: member.formula,
      });
      const totalPriceDA = swimPriceFor({
        category: cat,
        levels,
        duration: targetDuration,
        formula: targetFormula,
      });
      const complementDA = Math.max(0, totalPriceDA - currentPaidDA);
      const unbundledTotal = Math.round(monthlyBaseDA * months);
      const savingsDA = Math.max(0, unbundledTotal - totalPriceDA);
      const newEndDate = computeSubscriptionEnd(plan.start, targetDuration, undefined, targetFormula);

      return {
        targetTier,
        targetDuration,
        targetFormula,
        totalPriceDA,
        currentPaidDA,
        complementDA,
        nominalMonths: months,
        savingsDA,
        newEndDate,
      };
    });
}

// ─── Starter Billing Cycles Engine ───────────────────────────────────────────

export interface StarterBillingCycle {
  monthKey: string;
  monthLabel: string;
  firstDay: Date;
  lastDay: Date;
  cutoffDate: Date;
  tariffDA: number;
  paidAmount: number;
  debtDA: number;
  status: "paid" | "partial" | "unpaid";
  isCurrentDue: boolean;
  isUpcoming: boolean;
  isPastCutoff: boolean;
}

export interface StarterBillingSituation {
  cycles: StarterBillingCycle[];
  activeCycles: StarterBillingCycle[];
  totalExpectedDA: number;
  totalPaidDA: number;
  totalDebtDA: number;
  effectiveStatus: EffectivePaymentStatus;
  currentDueMonthKey: string;
  currentDueMonthLabel: string;
  nextUpcomingMonthKey: string;
  nextUpcomingMonthLabel: string;
  isAfterCutoff: boolean;
  isNextMonthPaid: boolean;
  nextMonthAmount: number;
  sidePocketDA: number;
  linkedEventCard: string | null;
}

/**
 * Computes the complete chronological sequence of monthly billing cycles
 * for a Starter (1m) subscriber.
 *
 * Rules:
 * - Season floor: 1 October 2026.
 * - Each calendar month has a tariff (e.g. 7,800 DA).
 * - On the 25th of month M-1, month M is activated and becomes due.
 *   All Starter subscribers must settle month M or they turn "unpaid".
 * - Payments are attributed to explicit tagged months first, then chronologically
 *   cover unpaid active months.
 * - Works seamlessly across October, November, December, January, etc.
 */
export function getStarterBillingCycles(
  member: {
    duration?: string | null;
    formula?: string | null;
    priceDA?: number | null;
    paymentStatus?: string | null;
    notes?: string | null;
    dateOfStart?: Date | string | null;
    subscriptionStart?: Date | string | null;
    subscriptionEnd?: Date | string | null;
    payments?: Array<{ id?: string; notes?: string | null; amount?: number; paidAt?: Date | string | null }>;
  } | null | undefined,
  referenceDate: Date = new Date(),
  locale = "fr"
): StarterBillingSituation {
  const refUTC = toUTCMidnight(referenceDate);
  const isRefDay25OrLater = referenceDate.getUTCDate() >= 25 || referenceDate.getDate() >= 25;
  const sidePocketBalance = parseSidePocketBalance(member?.notes);
  const linkedCardInfo = parseLinkedEventCard(member?.notes);

  const effStart = getEffectiveSubscriptionStart(member?.subscriptionStart ?? member?.dateOfStart);
  const startMonthDate = new Date(Date.UTC(effStart.getUTCFullYear(), effStart.getUTCMonth(), 1));

  const monthlyTariff = member?.priceDA && member.priceDA > 0 ? member.priceDA : 7800;

  const refMonthDate = new Date(Date.UTC(refUTC.getUTCFullYear(), refUTC.getUTCMonth(), 1));
  const nextMonthAfterRef = getNextMonthDate(refUTC);

  // The latest active due month: if on or after 25th, includes next calendar month
  const maxDueMonthDate = isRefDay25OrLater ? nextMonthAfterRef : refMonthDate;

  // Check if member has explicit future month tags beyond maxDueMonthDate
  const allFutureMonthKeys = new Set<string>();
  const payments = Array.isArray(member?.payments) ? member.payments : [];
  for (const p of payments) {
    const notesStr = p?.notes || "";
    const m = notesStr.match(/\[(?:NEXT_MONTH|MONTH):([0-9]{4}-[0-9]{2})\]/);
    if (m && m[1]) allFutureMonthKeys.add(m[1]);
  }
  let endMonthDate = new Date(maxDueMonthDate.getTime());
  for (const fKey of allFutureMonthKeys) {
    const d = new Date(`${fKey}-01T00:00:00.000Z`);
    if (!isNaN(d.getTime()) && d.getTime() > endMonthDate.getTime()) {
      endMonthDate = d;
    }
  }

  // Generate sequence of cycles from startMonthDate to endMonthDate
  const cycles: StarterBillingCycle[] = [];
  let cursor = new Date(startMonthDate.getTime());
  while (cursor.getTime() <= endMonthDate.getTime()) {
    const mKey = formatMonthKey(cursor);
    const mLabel = formatMonthLabel(cursor, locale);
    const firstDay = new Date(cursor.getTime());
    const lastDay = getLastDayOfSameMonth(cursor);

    const cutoffDate = new Date(Date.UTC(cursor.getUTCFullYear(), cursor.getUTCMonth() - 1, 25));
    const isPastCutoff = refUTC.getTime() >= cutoffDate.getTime();
    const isDue = cursor.getTime() <= maxDueMonthDate.getTime();
    const isUpcoming = cursor.getTime() > refMonthDate.getTime();
    const isCurrentDue = mKey === formatMonthKey(refMonthDate);

    cycles.push({
      monthKey: mKey,
      monthLabel: mLabel,
      firstDay,
      lastDay,
      cutoffDate,
      tariffDA: monthlyTariff,
      paidAmount: 0,
      debtDA: monthlyTariff,
      status: "unpaid",
      isCurrentDue,
      isUpcoming,
      isPastCutoff,
    });

    cursor = new Date(Date.UTC(cursor.getUTCFullYear(), cursor.getUTCMonth() + 1, 1));
  }

  if (cycles.length === 0) {
    const mKey = formatMonthKey(refMonthDate);
    const mLabel = formatMonthLabel(refMonthDate, locale);
    cycles.push({
      monthKey: mKey,
      monthLabel: mLabel,
      firstDay: refMonthDate,
      lastDay: getLastDayOfSameMonth(refMonthDate),
      cutoffDate: new Date(Date.UTC(refMonthDate.getUTCFullYear(), refMonthDate.getUTCMonth() - 1, 25)),
      tariffDA: monthlyTariff,
      paidAmount: 0,
      debtDA: monthlyTariff,
      status: "unpaid",
      isCurrentDue: true,
      isUpcoming: false,
      isPastCutoff: true,
    });
  }

  // Payment allocation
  const allocatedPerMonth: Record<string, number> = {};
  let unallocatedPool = 0;

  // Pass 0: If member has no payments array or empty payments (or only explicit tags for months
  // strictly after startMonthDate), and has paymentStatus === "paid"/"partial", credit the starting
  // cycle when no payment record exists for startMonthDate.
  const originalStatus = (member?.paymentStatus || "").toLowerCase().trim();
  const startMonthKey = formatMonthKey(startMonthDate);
  const allPaymentsForLaterMonths =
    payments.length > 0 &&
    payments.every((p) => {
      const m = (p?.notes || "").match(/\[(?:NEXT_MONTH|MONTH):([0-9]{4}-[0-9]{2})\]/);
      return Boolean(m && m[1] && m[1] > startMonthKey);
    });
  const term = currentTerm(member?.notes);
  if (
    !term &&
    ((payments.length === 0 && (originalStatus === "paid" || (member?.priceDA ?? 0) === 0)) ||
      (allPaymentsForLaterMonths && (originalStatus === "paid" || originalStatus === "partial")))
  ) {
    allocatedPerMonth[startMonthKey] = monthlyTariff;
  }

  // Pass 1: Explicit tagged payments
  for (const p of payments) {
    const notesStr = p?.notes || "";
    if (/\[SIDE_POCKET_DEPOSIT:[0-9]+\]/.test(notesStr)) {
      continue;
    }
    const usedMatch = notesStr.match(/\[USED_SIDE_POCKET:([0-9]+)\]/);
    const usedPocket = usedMatch && usedMatch[1] ? parseInt(usedMatch[1], 10) || 0 : 0;
    const pAmt = (p?.amount || 0) + usedPocket;
    if (pAmt <= 0) continue;
    const m = notesStr.match(/\[(?:NEXT_MONTH|MONTH):([0-9]{4}-[0-9]{2})\]/);
    if (m && m[1]) {
      const targetK = m[1];
      allocatedPerMonth[targetK] = (allocatedPerMonth[targetK] || 0) + pAmt;
    } else {
      unallocatedPool += pAmt;
    }
  }

  // Pass 2 (removed): the [NEXT_MONTH_PAID:YYYY-MM] notes tag used to grant a full month
  // without any recorded money. Months are only covered by real SwimPayment amounts.

  if (term) {
    const taggedBefore = payments
      .filter((p) => (paidMonthKey(p?.notes) ?? "9999") < startMonthKey)
      .reduce((sum, p) => sum + tariffCredit(p), 0);
    unallocatedPool = Math.max(0, unallocatedPool - Math.max(0, term.priorDA - taggedBefore));
  }

  // Pass 3: Chronological allocation across cycles
  for (const cycle of cycles) {
    if (unallocatedPool <= 0) break;
    const currentAlloc = allocatedPerMonth[cycle.monthKey] || 0;
    const needed = Math.max(0, cycle.tariffDA - currentAlloc);
    if (needed > 0) {
      const take = Math.min(needed, unallocatedPool);
      allocatedPerMonth[cycle.monthKey] = currentAlloc + take;
      unallocatedPool -= take;
    }
  }

  // Compute final amounts per cycle
  for (const cycle of cycles) {
    const paidAmt = allocatedPerMonth[cycle.monthKey] || 0;
    cycle.paidAmount = paidAmt;
    cycle.debtDA = Math.max(0, cycle.tariffDA - paidAmt);
    cycle.status = paidAmt >= cycle.tariffDA ? "paid" : paidAmt > 0 ? "partial" : "unpaid";
  }

  const activeCycles = cycles.filter((c) => c.firstDay.getTime() <= maxDueMonthDate.getTime());
  const totalExpectedDA = activeCycles.reduce((sum, c) => sum + c.tariffDA, 0);
  const totalPaidForActive = activeCycles.reduce((sum, c) => sum + c.paidAmount, 0);
  const totalPaidAll = payments.reduce((sum, p) => sum + (p?.amount || 0), 0);
  const totalDebtDA = Math.max(0, totalExpectedDA - totalPaidForActive);

  const upcomingCycle = cycles.find((c) => c.firstDay.getTime() > refMonthDate.getTime()) || cycles[cycles.length - 1];
  const currentMonthCycle = cycles.find((c) => c.monthKey === formatMonthKey(refMonthDate)) || cycles[0];
  const currentDueCycle = isRefDay25OrLater && upcomingCycle ? upcomingCycle : currentMonthCycle;

  const isNextMonthPaid = upcomingCycle ? upcomingCycle.status === "paid" : false;
  const nextMonthAmount = upcomingCycle ? upcomingCycle.paidAmount : 0;

  let effectiveStatus: EffectivePaymentStatus;
  if (totalDebtDA === 0) {
    effectiveStatus = "paid";
  } else if (totalPaidForActive > 0 || (currentDueCycle && currentDueCycle.paidAmount > 0)) {
    effectiveStatus = "partial";
  } else {
    effectiveStatus = "unpaid";
  }

  return {
    cycles,
    activeCycles,
    totalExpectedDA,
    totalPaidDA: totalPaidAll,
    totalDebtDA,
    effectiveStatus,
    currentDueMonthKey: currentDueCycle.monthKey,
    currentDueMonthLabel: currentDueCycle.monthLabel,
    nextUpcomingMonthKey: upcomingCycle ? upcomingCycle.monthKey : formatMonthKey(getNextMonthDate(refUTC)),
    nextUpcomingMonthLabel: upcomingCycle ? upcomingCycle.monthLabel : formatMonthLabel(getNextMonthDate(refUTC), locale),
    isAfterCutoff: isRefDay25OrLater,
    isNextMonthPaid,
    nextMonthAmount,
    sidePocketDA: sidePocketBalance + unallocatedPool,
    linkedEventCard: linkedCardInfo ? linkedCardInfo.cardCode : null,
  };
}

export interface SwimmerNextMonthInfo {
  isStarter: boolean;
  targetMonthKey: string;
  targetMonthLabel: string;
  targetMonthDate: Date;
  targetMonthEndDate: Date;
  targetMonthStartDisplay: string;
  targetMonthEndDisplay: string;
  isPaid: boolean;
  paidAmount: number;
  paymentId?: string;
}

/**
 * Resolves the effective subscription end date for a member.
 * For Starter (1m) subscribers, enforces the strict month-end boundary rule
 * (last day of the starting month, or last day of the latest paid [NEXT_MONTH:YYYY-MM] cycle),
 * preventing stale multi-month end dates in the database from misrepresenting Starter periods.
 */
export function getEffectiveSubscriptionEnd(
  member: {
    duration?: string | null;
    formula?: string | null;
    priceDA?: number | null;
    paymentStatus?: string | null;
    dateOfStart?: Date | string | null;
    subscriptionStart?: Date | string | null;
    subscriptionEnd?: Date | string | null;
    notes?: string | null;
    payments?: Array<{ amount?: number; notes?: string | null; paidAt?: Date | string | null }>;
  } | null | undefined,
  periods: ExcludedPeriod[] = DEFAULT_EXCLUDED_PERIODS
): Date {
  const isStarter = isStarterFormula(member?.duration, member?.formula);
  const hasStart = Boolean(member?.subscriptionStart || member?.dateOfStart);
  const subStart = hasStart
    ? getEffectiveSubscriptionStart(member?.subscriptionStart ?? member?.dateOfStart)
    : member?.subscriptionEnd
    ? toUTCMidnight(new Date(member.subscriptionEnd))
    : getEffectiveSubscriptionStart(null);

  if (!isStarter) {
    if (member?.subscriptionEnd) {
      const parsed = new Date(member.subscriptionEnd);
      if (!isNaN(parsed.getTime())) {
        return toUTCMidnight(parsed);
      }
    }
    return computeSubscriptionEnd(subStart, member?.duration, periods, member?.formula);
  }

  let end = getLastDayOfSameMonth(subStart);

  // Only fully paid [NEXT_MONTH:YYYY-MM] / [MONTH:YYYY-MM] payments or paid billing cycles
  // (real recorded money) extend the Starter end date.
  const monthKeys: string[] = [];

  const paymentsList = Array.isArray(member?.payments) ? member.payments : [];
  if (paymentsList.length > 0) {
    const expectedTariff = member?.priceDA && member.priceDA > 0 ? member.priceDA : 0;
    const taggedTotals: Record<string, number> = {};

    for (const p of paymentsList) {
      const pNotes = p?.notes || "";
      const m = pNotes.match(/\[(?:NEXT_MONTH|MONTH):([0-9]{4}-[0-9]{2})\]/);
      if (m && m[1]) {
        const usedMatch = pNotes.match(/\[USED_SIDE_POCKET:([0-9]+)\]/);
        const usedPocket = usedMatch && usedMatch[1] ? parseInt(usedMatch[1], 10) || 0 : 0;
        if (typeof p?.amount === "number") {
          taggedTotals[m[1]] = (taggedTotals[m[1]] || 0) + p.amount + usedPocket;
        } else {
          monthKeys.push(m[1]);
        }
      }
    }

    for (const [key, sum] of Object.entries(taggedTotals)) {
      if (expectedTariff > 0 ? sum >= expectedTariff : sum > 0) {
        monthKeys.push(key);
      }
    }

    if (paymentsList.some((p) => typeof p?.amount === "number")) {
      const sit = getStarterBillingCycles(member as any);
      for (const cycle of sit.cycles) {
        if (cycle.status === "paid") {
          monthKeys.push(cycle.monthKey);
        }
      }
    }
  }

  for (const key of monthKeys) {
    const paidMonthStart = new Date(`${key}-01T00:00:00.000Z`);
    if (!isNaN(paidMonthStart.getTime())) {
      const paidMonthEnd = getLastDayOfSameMonth(paidMonthStart);
      if (paidMonthEnd.getTime() > end.getTime()) {
        end = paidMonthEnd;
      }
    }
  }

  return end;
}

/**
 * Computes the nominal cycle duration in days for a Starter (1m) subscriber.
 * When subStart and subEnd are in the same calendar month, uses (subEnd - subStart) + 1.
 * When subEnd has rolled into a subsequent calendar month (e.g. November), uses the
 * number of days in the active subEnd calendar month (~30-31 days).
 */
export function getStarterNominalDays(
  subStart: Date | string | null | undefined,
  subEnd: Date | string | null | undefined
): number {
  if (!subEnd) return 30;
  const endD = toUTCMidnight(typeof subEnd === "string" ? new Date(subEnd) : subEnd);
  if (isNaN(endD.getTime())) return 30;
  if (subStart) {
    const startD = toUTCMidnight(typeof subStart === "string" ? new Date(subStart) : subStart);
    if (
      !isNaN(startD.getTime()) &&
      startD.getUTCFullYear() === endD.getUTCFullYear() &&
      startD.getUTCMonth() === endD.getUTCMonth()
    ) {
      return Math.max(1, Math.round((endD.getTime() - startD.getTime()) / (24 * 60 * 60 * 1000)) + 1);
    }
  }
  const monthStart = new Date(Date.UTC(endD.getUTCFullYear(), endD.getUTCMonth(), 1));
  return Math.max(1, Math.round((endD.getTime() - monthStart.getTime()) / (24 * 60 * 60 * 1000)) + 1);
}

/**
 * Provides comprehensive next-month projection and payment status for a swimmer.
 */
export function getMemberNextMonthInfo(
  member: {
    duration?: string | null;
    formula?: string | null;
    paymentStatus?: string | null;
    priceDA?: number | null;
    notes?: string | null;
    dateOfStart?: Date | string | null;
    subscriptionStart?: Date | string | null;
    subscriptionEnd?: Date | string | null;
    payments?: Array<{ id?: string; notes?: string | null; amount?: number; paidAt?: Date | string | null }>;
  } | null | undefined,
  locale = "fr",
  referenceDate?: Date
): SwimmerNextMonthInfo {
  const isStarter = isStarterFormula(member?.duration, member?.formula);

  let targetMonthDate: Date;
  if (isStarter && (referenceDate || member?.subscriptionStart || member?.dateOfStart)) {
    const effStatus = getEffectiveMemberPaymentStatus(member, referenceDate ?? new Date(), locale);
    targetMonthDate = new Date(`${effStatus.nextMonthKey}-01T00:00:00.000Z`);
  } else {
    targetMonthDate = getNextMonthDate(member?.subscriptionEnd);
  }

  const targetMonthEndDate = getLastDayOfSameMonth(targetMonthDate);
  const targetMonthKey = formatMonthKey(targetMonthDate);
  const targetMonthLabel = formatMonthLabel(targetMonthDate, locale);

  const startDay = String(targetMonthDate.getUTCDate()).padStart(2, "0");
  const startMonth = String(targetMonthDate.getUTCMonth() + 1).padStart(2, "0");
  const startYear = targetMonthDate.getUTCFullYear();
  const targetMonthStartDisplay = `${startDay}/${startMonth}/${startYear}`;

  const endDay = String(targetMonthEndDate.getUTCDate()).padStart(2, "0");
  const endMonth = String(targetMonthEndDate.getUTCMonth() + 1).padStart(2, "0");
  const endYear = targetMonthEndDate.getUTCFullYear();
  const targetMonthEndDisplay = `${endDay}/${endMonth}/${endYear}`;

  const paidResult = isMemberNextMonthPaid(member, targetMonthKey, locale);
  const effCheck = isStarter
    ? getEffectiveMemberPaymentStatus(member, referenceDate ?? new Date(), locale)
    : null;
  const isPaid = paidResult.isPaid || Boolean(effCheck && effCheck.nextMonthKey === targetMonthKey && effCheck.isNextMonthPaid);
  const paidAmount = paidResult.amount || effCheck?.nextMonthAmount || 0;

  return {
    isStarter,
    targetMonthKey,
    targetMonthLabel,
    targetMonthDate,
    targetMonthEndDate,
    targetMonthStartDisplay,
    targetMonthEndDisplay,
    isPaid,
    paidAmount,
    paymentId: paidResult.paymentId,
  };
}

// ─── Formula Tier Badge & Effective Payment Status ────────────────────────────

export type SwimFormulaTier = "starter" | "silver" | "gold" | "diamond";

export interface FormulaBadgeInfo {
  tier: SwimFormulaTier;
  label: string;
  duration: string;
  pillClass: string;
  tone: "sky" | "slate" | "amber" | "purple";
}

/**
 * Resolves the formula tier badge info (label, duration code, styling).
 * Starter: 1m (Sky Blue)
 * Silver: 3m (Slate / Silver)
 * Gold: 6m (Amber / Gold)
 * Diamond: 9m (Purple / Diamond)
 *
 * Strictly Western Arabic numerals (0-9). No emojis.
 */
export function getFormulaBadgeInfo(
  duration?: string | null,
  formula?: string | null
): FormulaBadgeInfo {
  const d = (duration || "").toLowerCase().trim();
  const f = (formula || "").toLowerCase().trim();

  if (d === "9m" || f.includes("diamond") || f.includes("econom")) {
    return {
      tier: "diamond",
      label: "Diamond",
      duration: "9m",
      pillClass: "bg-purple-950/80 text-purple-300 border-purple-500/40",
      tone: "purple",
    };
  }
  if (d === "6m" || f.includes("gold") || f.includes("recommand")) {
    return {
      tier: "gold",
      label: "Gold",
      duration: "6m",
      pillClass: "bg-amber-950/80 text-amber-300 border-amber-500/40",
      tone: "amber",
    };
  }
  if (d === "3m" || f.includes("silver") || f.includes("decouverte")) {
    return {
      tier: "silver",
      label: "Silver",
      duration: "3m",
      pillClass: "bg-slate-800 text-slate-200 border-slate-600/50",
      tone: "slate",
    };
  }
  // Default to Starter (1m)
  return {
    tier: "starter",
    label: "Starter",
    duration: "1m",
    pillClass: "bg-sky-950/80 text-sky-300 border-sky-500/40",
    tone: "sky",
  };
}

export type EffectivePaymentStatus = "paid" | "partial" | "unpaid";

export interface EffectivePaymentStatusResult {
  effectiveStatus: EffectivePaymentStatus;
  originalStatus: string;
  isStarter: boolean;
  isAfterCutoff: boolean;
  isNextMonthPaid: boolean;
  nextMonthKey: string;
  nextMonthLabel: string;
  nextMonthAmount?: number;
}

/**
 * Evaluates the effective payment status for a swimmer.
 *
 * Rules:
 * - Premium formulas (Silver 3m, Gold 6m, Diamond 9m) maintain their recorded paymentStatus (paid/partial/unpaid).
 * - Starter formula (1m) follows a strict monthly cycle:
 *   - On or after the 25th of the month:
 *     If the member has NOT paid for the next month, their effective payment status becomes "unpaid".
 *     If the member HAS paid for the next month (via [NEXT_MONTH:YYYY-MM] payment, [NEXT_MONTH_PAID:YYYY-MM] notes,
 *     or active subscriptionEnd covering next month), they remain "paid".
 *   - Before the 25th of the month:
 *     Reflects their recorded paymentStatus (paid/partial/unpaid), or "paid" if advance payment was already recorded.
 *
 * Strictly Western Arabic numerals (0-9). No emojis.
 */
export function getEffectiveMemberPaymentStatus(
  member: {
    duration?: string | null;
    formula?: string | null;
    paymentStatus?: string | null;
    priceDA?: number | null;
    notes?: string | null;
    dateOfStart?: Date | string | null;
    subscriptionStart?: Date | string | null;
    subscriptionEnd?: Date | string | null;
    payments?: Array<{ id?: string; notes?: string | null; amount?: number; paidAt?: Date | string | null }>;
  } | null | undefined,
  referenceDate: Date = new Date(),
  locale = "fr"
): EffectivePaymentStatusResult {
  const originalStatus = (member?.paymentStatus || "unpaid").toLowerCase().trim();
  const isStarter = isStarterFormula(member?.duration, member?.formula);

  const defaultNextMonthDate = getNextMonthDate(referenceDate);
  const defaultNextMonthKey = formatMonthKey(defaultNextMonthDate);
  const defaultNextMonthLabel = formatMonthLabel(defaultNextMonthDate, locale);

  if (!isStarter) {
    const effectiveStatus: EffectivePaymentStatus =
      originalStatus === "paid" ? "paid" : originalStatus === "partial" ? "partial" : "unpaid";
    return {
      effectiveStatus,
      originalStatus,
      isStarter: false,
      isAfterCutoff: false,
      isNextMonthPaid: false,
      nextMonthKey: defaultNextMonthKey,
      nextMonthLabel: defaultNextMonthLabel,
    };
  }

  // Starter formula (1m)
  const refUTC = toUTCMidnight(referenceDate);
  const isRefDay25OrLater = referenceDate.getUTCDate() >= 25 || referenceDate.getDate() >= 25;

  // Determine the member's base starting month and its 25th cutoff date
  let baseMonthEnd: Date;
  if (member?.subscriptionStart || member?.dateOfStart) {
    const effStart = getEffectiveSubscriptionStart(member.subscriptionStart ?? member.dateOfStart);
    baseMonthEnd = getLastDayOfSameMonth(effStart);
  } else if (member?.subscriptionEnd) {
    const subEnd = new Date(member.subscriptionEnd);
    baseMonthEnd = !isNaN(subEnd.getTime()) ? getLastDayOfSameMonth(subEnd) : getLastDayOfSameMonth(refUTC);
  } else {
    baseMonthEnd = getLastDayOfSameMonth(refUTC);
  }

  const baseCutoffDate = new Date(Date.UTC(baseMonthEnd.getUTCFullYear(), baseMonthEnd.getUTCMonth(), 25));
  const isPastBaseCutoff = refUTC.getTime() >= baseCutoffDate.getTime();
  const isAfterCutoff = isPastBaseCutoff || isRefDay25OrLater;

  let targetMonthDate: Date;
  if (isRefDay25OrLater) {
    targetMonthDate = defaultNextMonthDate;
  } else if (isPastBaseCutoff) {
    targetMonthDate = new Date(Date.UTC(refUTC.getUTCFullYear(), refUTC.getUTCMonth(), 1));
  } else {
    targetMonthDate = defaultNextMonthDate;
  }

  const nextMonthKey = formatMonthKey(targetMonthDate);
  const nextMonthLabel = formatMonthLabel(targetMonthDate, locale);

  // 1. Check explicit next-month tags
  const nextMonthCheck = isMemberNextMonthPaid(member, nextMonthKey, locale);
  const isNextMonthPaid = nextMonthCheck.isPaid;
  const nextMonthAmount = nextMonthCheck.amount;
  const isRenewalPartial = !isNextMonthPaid && nextMonthAmount > 0;

  // 2. (removed) Next month is NOT inferred from payment dates or multi-month totals.
  //    isMemberNextMonthPaid already accounts for explicitly tagged payments and real money
  //    allocated through the chronological Starter billing cycles.

  let effectiveStatus: EffectivePaymentStatus;
  if (isAfterCutoff) {
    if (isNextMonthPaid) {
      effectiveStatus = "paid";
    } else if (isRenewalPartial) {
      effectiveStatus = "partial";
    } else {
      effectiveStatus = "unpaid";
    }
  } else {
    if (isNextMonthPaid) {
      effectiveStatus = "paid";
    } else {
      effectiveStatus =
        originalStatus === "paid" ? "paid" : originalStatus === "partial" ? "partial" : "unpaid";
    }
  }

  return {
    effectiveStatus,
    originalStatus,
    isStarter: true,
    isAfterCutoff,
    isNextMonthPaid,
    nextMonthKey,
    nextMonthLabel,
    nextMonthAmount,
  };
}
