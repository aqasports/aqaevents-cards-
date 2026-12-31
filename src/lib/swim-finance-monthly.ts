// AQA Swim monthly benefit, the club's own rule (Sports Academy only; Events and Store stay cash).
// Month M = Starter amounts for M + one share of each longer subscription running in M,
// received or still waited, minus coach costs entered for M, confirmed RealFinalPool for M and
// the other expenses added for M. Missing data counts as 0 with a warning, never a guess.

import type { FinanceMemberInput, SwimCustomExpense } from "./swim-finance";
import {
  cashMonthKey,
  monthsInclusive,
  type CashLine,
  type CashMonthRow,
  type CashPeriod,
  type CashReport,
  type CashWarning,
  type CashWarningCode,
} from "./swim-finance-cash";
import { FRENCH_MONTHS, isMemberAssignedToGroup, normalizeMonth } from "./swim-groups";
import type { PoolBordereau } from "./swim-pool-dispatch";
import { mapTermMarkers, parseTermMarkers, termPaid } from "./swim-billing";
import {
  getEffectiveSubscriptionStart,
  getStarterBillingCycles,
  isStarterFormula,
} from "./swim-subscription";

export interface SwimMonthlyReport extends CashReport {
  waitingDA: number; // part of subscriptionsDA not received yet
  futureMonths: string[]; // months after the current one that already hold amounts
}

export interface MemberShare {
  monthKey: string;
  receivedDA: number;
  waitingDA: number;
}

type MemberIssue = Extract<CashWarningCode, `MEMBER_${string}`>;

/** Months a subscription is spread over, null when the formula cannot be recognised. */
export function formulaMonths(duration?: string | null, formula?: string | null): number | null {
  if (isStarterFormula(duration, formula)) return 1;
  const code = /^([369])m$/.exec((duration || "").trim().toLowerCase());
  if (code) return Number(code[1]);
  const name = (formula || "").toLowerCase();
  if (name.includes("diamond") || name.includes("diamant") || name.includes("econom") || name.includes("économ")) return 9;
  if (name.includes("gold") || name.includes("recommand")) return 6;
  if (name.includes("silver") || name.includes("decouvert") || name.includes("découvert")) return 3;
  return null;
}

function addMonths(monthKey: string, count: number): string {
  const date = new Date(`${monthKey}-01T00:00:00.000Z`);
  date.setUTCMonth(date.getUTCMonth() + count);
  return date.toISOString().slice(0, 7);
}

/**
 * A renewal is only a new payment (the start date does not move), so periods come from the money:
 * each payment fills the current period up to the price, the rest opens the next one. That one
 * starts after the previous period, or in the month paid for when the swimmer came back later.
 */
function subscriptionPeriods(member: FinanceMemberInput, months: number, price: number) {
  const start = getEffectiveSubscriptionStart(member.subscriptionStart ?? member.dateOfStart);
  const periods = [{ startKey: start.toISOString().slice(0, 7), received: 0 }];
  const payments = [...(member.payments ?? [])]
    .sort((a, b) => String(a.paidAt ?? "").localeCompare(String(b.paidAt ?? "")))
    .filter((p) => !/\[SIDE_POCKET_DEPOSIT:\d+\]/.test(p.notes || ""));
  // Money up to a formula upgrade also paid for earlier Starter months: it never opens a renewal.
  const upgradeAt = payments.map((p) => /\[UPGRADE:/.test(p.notes || "")).lastIndexOf(true);

  payments.forEach((p, index) => {
    const notes = p.notes || "";
    const paidFor = /\[(?:NEXT_MONTH|MONTH):(\d{4}-\d{2})\]/.exec(notes)?.[1] ?? cashMonthKey(p.paidAt) ?? "";
    let left = (Number(p.amount) || 0) + Number(/\[USED_SIDE_POCKET:(\d+)\]/.exec(notes)?.[1] || 0);
    while (left > 0) {
      const current = periods[periods.length - 1];
      if (current.received >= price) {
        if (index <= upgradeAt) break;
        const next = addMonths(current.startKey, months);
        periods.push({ startKey: paidFor > next ? paidFor : next, received: 0 });
        continue;
      }
      const taken = Math.min(price - current.received, left);
      current.received += taken;
      left -= taken;
    }
  });
  return periods;
}

function spreadTerm(
  startKey: string,
  months: number,
  price: number,
  received: number,
  countWaiting: boolean
): MemberShare[] {
  const base = Math.floor(price / months);
  const clampedReceived = Math.min(price, Math.max(0, received));
  const shares: MemberShare[] = [];
  let spread = 0;
  for (let i = 0; i < months; i += 1) {
    const last = i === months - 1;
    const share = last ? price - base * (months - 1) : base;
    const receivedDA =
      price > 0
        ? last
          ? clampedReceived - spread
          : Math.round((share * clampedReceived) / price)
        : 0;
    spread += receivedDA;
    shares.push({
      monthKey: addMonths(startKey, i),
      receivedDA,
      waitingDA: countWaiting ? Math.max(0, share - receivedDA) : 0,
    });
  }
  return shares;
}

/** What one swimmer brings to each month. Waited money counts only while they are in a group. */
export function memberShares(
  member: FinanceMemberInput,
  now: Date
): { shares: MemberShare[]; issue: MemberIssue | null } {
  const markers = parseTermMarkers(member.notes);
  const hasEnrichedTerms = markers.some((m) => Boolean(m.previousDuration));
  const assigned = isMemberAssignedToGroup(member);
  const payments = member.payments ?? [];
  if (!assigned && payments.length === 0) return { shares: [], issue: null };

  const months = formulaMonths(member.duration, member.formula);
  if (months === null) return { shares: [], issue: "MEMBER_UNKNOWN_FORMULA" };
  const price = Number(member.priceDA) || 0;
  if (price <= 0) return { shares: [], issue: "MEMBER_NO_PRICE" };
  let issue: MemberIssue | null =
    member.paymentStatus === "paid" && payments.length === 0 ? "MEMBER_PAID_NO_RECORD" : null;

  // Enriched [TERM:...] history: reconstruct every historical term with its real duration, price & money.
  if (hasEnrichedTerms) {
    const currentKey = cashMonthKey(now) as string;
    const byMonth = new Map<string, MemberShare>();
    const merge = (list: MemberShare[]) => {
      for (const item of list) {
        const prev = byMonth.get(item.monthKey);
        if (prev) {
          prev.receivedDA += item.receivedDA;
          prev.waitingDA += item.waitingDA;
        } else {
          byMonth.set(item.monthKey, { ...item });
        }
      }
    };

    let prevPrior = 0;
    for (const m of markers) {
      const paidInClosed = Math.max(0, m.priorDA - prevPrior);
      const isInPlaceUpgrade =
        m.kind === "upgrade" && m.start === m.previousStart && paidInClosed === 0;
      prevPrior = m.priorDA;
      if (isInPlaceUpgrade || paidInClosed <= 0) continue;

      const histStartKey = m.previousStart.slice(0, 7);
      const histMonths = formulaMonths(m.previousDuration) ?? 3;
      const histPrice = m.previousPriceDA && m.previousPriceDA > 0 ? m.previousPriceDA : paidInClosed;

      if (histMonths === 1) {
        // Closed Starter months running from previousStart up to the month before m.start
        const nextStartKey = m.start.slice(0, 7);
        let cursor = histStartKey;
        let remaining = paidInClosed;
        let guard = 0;
        while (remaining > 0 && guard < 36) {
          const take = cursor < nextStartKey ? Math.min(histPrice, remaining) : remaining;
          merge([{ monthKey: cursor, receivedDA: take, waitingDA: 0 }]);
          remaining -= take;
          cursor = addMonths(cursor, 1);
          guard += 1;
          if (cursor >= nextStartKey && remaining > 0) {
            merge([{ monthKey: addMonths(cursor, -1), receivedDA: remaining, waitingDA: 0 }]);
            remaining = 0;
          }
        }
      } else {
        merge(spreadTerm(histStartKey, histMonths, Math.max(histPrice, paidInClosed), paidInClosed, false));
      }
    }

    const lastMarker = markers.at(-1)!;
    const currentStartKey = lastMarker.start.slice(0, 7);
    const currentReceived = termPaid(payments, member.notes);

    if (months === 1) {
      const { cycles } = getStarterBillingCycles({ ...member, paymentStatus: "unpaid" }, now);
      merge(
        cycles
          .map((c) => ({
            monthKey: c.monthKey,
            receivedDA: c.paidAmount,
            waitingDA: assigned && c.monthKey <= currentKey ? c.debtDA : 0,
          }))
          .filter((s) => s.receivedDA > 0 || s.waitingDA > 0)
      );
    } else {
      let rem = currentReceived;
      let termCursor = currentStartKey;
      let periodsCount = 0;
      do {
        const taken = Math.min(price, rem);
        merge(spreadTerm(termCursor, months, price, taken, assigned));
        rem -= taken;
        periodsCount += 1;
        if (rem > 0) {
          termCursor = addMonths(termCursor, months);
        }
      } while (rem > 0 && periodsCount < 12);

      const lastKey = addMonths(termCursor, months - 1);
      if (!issue && assigned && lastKey < currentKey) issue = "MEMBER_RENEWAL_UNPAID";
    }

    const shares = Array.from(byMonth.values())
      .filter((s) => s.receivedDA > 0 || s.waitingDA > 0)
      .sort((a, b) => a.monthKey.localeCompare(b.monthKey));
    return { shares, issue };
  }

  // Legacy 4-field [TERM] fallback: keep reading from the first start date.
  const firstStart = markers[0]?.previousStart;
  if (firstStart) {
    member = { ...member, subscriptionStart: firstStart, notes: mapTermMarkers(member.notes, () => null) };
  }

  if (months === 1) {
    const currentKey = cashMonthKey(now) as string;
    // "unpaid" stops the billing helper from crediting a month that has no recorded payment.
    const { cycles } = getStarterBillingCycles({ ...member, paymentStatus: "unpaid" }, now);
    const shares = cycles
      .map((c) => ({
        monthKey: c.monthKey,
        receivedDA: c.paidAmount,
        waitingDA: assigned && c.monthKey <= currentKey ? c.debtDA : 0,
      }))
      .filter((s) => s.receivedDA > 0 || s.waitingDA > 0);
    return { shares, issue };
  }

  const periods = subscriptionPeriods(member, months, price);
  // An ended subscription with no new payment is not guessed as renewed, only reported.
  const lastKey = addMonths(periods[periods.length - 1].startKey, months - 1);
  if (!issue && assigned && lastKey < (cashMonthKey(now) as string)) issue = "MEMBER_RENEWAL_UNPAID";

  const shares: MemberShare[] = [];
  for (const period of periods) {
    shares.push(...spreadTerm(period.startKey, months, price, period.received, assigned));
  }
  return { shares, issue };
}

function frenchMonthIndex(label: string | undefined): number {
  const wanted = normalizeMonth(label);
  return wanted ? FRENCH_MONTHS.findIndex((m) => wanted.startsWith(normalizeMonth(m))) : -1;
}

/** The month a pool line covers (not the day it was confirmed). */
export function poolServiceMonthKey(
  label: string | undefined,
  bordereau: Pick<PoolBordereau, "month" | "year">
): string | null {
  const own = frenchMonthIndex(bordereau.month);
  const asked = frenchMonthIndex(label);
  const index = asked === -1 ? own : asked;
  let year = parseInt(bordereau.year, 10);
  if (index === -1 || !Number.isFinite(year)) return null;
  // A December bordereau can carry January lines, and the other way round.
  if (own !== -1 && index - own > 6) year -= 1;
  if (own !== -1 && own - index > 6) year += 1;
  return `${year}-${String(index + 1).padStart(2, "0")}`;
}

export function computeSwimMonthlyReport(params: {
  members: FinanceMemberInput[];
  bordereaux: PoolBordereau[];
  expenses: SwimCustomExpense[]; // Sports Academy expenses only
  period: CashPeriod;
  now?: Date;
}): SwimMonthlyReport {
  const { members, bordereaux, expenses, period } = params;
  const now = params.now ?? new Date();
  const currentKey = cashMonthKey(now) as string;
  // The season stops at the current month; later months are read one by one.
  const inPeriod = (key: string) => (period.kind === "all" ? key <= currentKey : key === period.monthKey);

  const income = new Map<string, number>();
  const outgo = new Map<string, number>();
  const add = (map: Map<string, number>, key: string, v: number) => map.set(key, (map.get(key) || 0) + v);
  const issues = new Map<CashWarningCode, number>();
  const flag = (code: CashWarningCode) => issues.set(code, (issues.get(code) || 0) + 1);

  let subscriptionsDA = 0;
  let waitingDA = 0;
  for (const member of members) {
    const { shares, issue } = memberShares(member, now);
    if (issue) flag(issue);
    for (const s of shares) {
      add(income, s.monthKey, s.receivedDA + s.waitingDA);
      if (!inPeriod(s.monthKey)) continue;
      subscriptionsDA += s.receivedDA + s.waitingDA;
      waitingDA += s.waitingDA;
    }
  }

  let poolDA = 0;
  const poolLines: CashLine[] = [];
  for (const b of bordereaux) {
    const ownKey = poolServiceMonthKey(undefined, b);
    if (b.paymentStatus !== "paid") {
      if (ownKey && inPeriod(ownKey)) flag("POOL_UNPAID_BORDEREAUX");
      continue;
    }
    if ((b.memberIds || []).length > 0 && (b.paidSnapshot || []).length === 0 && ownKey && inPeriod(ownKey)) {
      flag("POOL_PAID_WITHOUT_SNAPSHOT");
    }
    const byMonth = new Map<string, number>();
    const lines = [
      ...(b.paidSnapshot || []).map((e) => ({ month: e.month, amount: e.priceDA })),
      ...(b.customRows || []).map((r) => ({ month: r.month, amount: r.poolPriceDA })),
    ];
    for (const line of lines) {
      const key = poolServiceMonthKey(line.month, b);
      if (!key) flag("INVALID_DATE_SKIPPED");
      else add(byMonth, key, Number(line.amount) || 0);
    }
    for (const [key, amount] of byMonth) {
      const amountDA = Math.round(amount);
      add(outgo, key, amountDA);
      if (!inPeriod(key)) continue;
      poolDA += amountDA;
      poolLines.push({
        id: `${b.id}:${key}`,
        label: [b.referenceNumber, b.title].filter(Boolean).join(" - "),
        amountDA,
        monthKey: key,
      });
    }
  }

  let coachDA = 0;
  let billsDA = 0;
  const billsByCategory: Record<string, number> = {};
  const coachLines: CashLine[] = [];
  const billLines: CashLine[] = [];
  for (const e of expenses) {
    const startKey = e.monthKey || cashMonthKey(e.date);
    if (!startKey) {
      flag("INVALID_DATE_SKIPPED");
      continue;
    }
    const amountDA = Math.round(Number(e.amountDA) || 0);
    // Every added expense counts, paid or still to pay.
    for (const key of e.recurring ? monthsInclusive(startKey, currentKey) : [startKey]) {
      add(outgo, key, amountDA);
      if (!inPeriod(key)) continue;
      const line = { id: `${e.id}:${key}`, label: e.label, amountDA, monthKey: key, category: e.category };
      if (e.category === "coach") {
        coachDA += amountDA;
        coachLines.push(line);
      } else {
        billsDA += amountDA;
        billsByCategory[e.category] = (billsByCategory[e.category] || 0) + amountDA;
        billLines.push(line);
      }
    }
  }

  if (subscriptionsDA > 0 && coachDA === 0) flag("NO_COACH_COST_RECORDED");

  const allKeys = Array.from(new Set([...income.keys(), ...outgo.keys()])).sort();
  const months: CashMonthRow[] = allKeys
    .filter((key) => key <= currentKey)
    .map((monthKey) => {
      const incomeDA = income.get(monthKey) || 0;
      const expensesDA = outgo.get(monthKey) || 0;
      return { monthKey, incomeDA, expensesDA, profitDA: incomeDA - expensesDA };
    });
  const warnings: CashWarning[] = Array.from(issues, ([code, count]) => ({ code, count }));
  const totalExpensesDA = poolDA + coachDA + billsDA;
  const profitDA = subscriptionsDA - totalExpensesDA;

  return {
    periodKey: period.kind === "all" ? "all" : period.monthKey,
    subscriptionsDA,
    waitingDA,
    eventsDA: 0,
    equipmentSalesDA: 0,
    totalIncomeDA: subscriptionsDA,
    poolDA,
    coachDA,
    billsDA,
    billsByCategory,
    equipmentCostDA: 0,
    totalExpensesDA,
    profitDA,
    marginPct: subscriptionsDA > 0 ? Math.round((profitDA / subscriptionsDA) * 1000) / 10 : 0,
    pendingBillsDA: 0,
    poolLines,
    coachLines,
    billLines,
    months,
    futureMonths: allKeys.filter((key) => key > currentKey),
    warnings,
  };
}
