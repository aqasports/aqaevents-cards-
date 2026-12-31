// Pure helpers behind the Comptabilite tabs. Everything here is derived from the cash report
// (recorded money only) or from member payments. No estimates, no tariffs, no invented amounts.

import type { FinanceMemberInput, SwimCustomExpense } from "./swim-finance";
import type {
  CashEquipmentSaleInput,
  CashPaymentInput,
  CashPeriod,
  CashReport,
} from "./swim-finance-cash";
import { getMemberPaymentSituation } from "./swim-groups";
import { parseTermMarkers } from "./swim-billing";
import {
  getEffectiveSubscriptionEnd,
  getEffectiveSubscriptionStart,
  getSubscriptionStatus,
  isStarterFormula,
  subscriptionDaysLeft,
} from "./swim-subscription";
import type { PoolBordereau } from "./swim-pool-dispatch";

/** The recorded facts every tab reads. */
export interface CashInputs {
  payments: CashPaymentInput[];
  equipmentSales: CashEquipmentSaleInput[];
  bordereaux: PoolBordereau[];
  expenses: SwimCustomExpense[];
}

/** "all" is the whole season, anything else is a YYYY-MM month key. */
export function periodFromKey(key: string): CashPeriod {
  return key === "all" ? { kind: "all" } : { kind: "month", monthKey: key };
}

export type CompareKey =
  | "subscriptions"
  | "eventsIncome"
  | "equipmentSales"
  | "income"
  | "pool"
  | "coaches"
  | "bills"
  | "equipmentCost"
  | "expenses"
  | "profit";

export interface CompareRow {
  key: CompareKey;
  a: number;
  b: number;
  deltaDA: number;
  /** Change of A against B in percent, null when B is zero (no base to compare to). */
  pct: number | null;
}

function pick(r: CashReport): Record<CompareKey, number> {
  return {
    subscriptions: r.subscriptionsDA,
    eventsIncome: r.eventsDA,
    equipmentSales: r.equipmentSalesDA,
    income: r.totalIncomeDA,
    pool: r.poolDA,
    coaches: r.coachDA,
    bills: r.billsDA,
    equipmentCost: r.equipmentCostDA,
    expenses: r.totalExpensesDA,
    profit: r.profitDA,
  };
}

export function compareCashReports(a: CashReport, b: CashReport): CompareRow[] {
  const pa = pick(a);
  const pb = pick(b);
  return (Object.keys(pa) as CompareKey[]).map((key) => ({
    key,
    a: pa[key],
    b: pb[key],
    deltaDA: pa[key] - pb[key],
    pct: pb[key] === 0 ? null : Math.round(((pa[key] - pb[key]) / Math.abs(pb[key])) * 1000) / 10,
  }));
}

export interface MonthlyBaseline {
  monthsCount: number;
  incomeDA: number;
  poolDA: number;
  coachDA: number;
  billsDA: number;
  equipmentCostDA: number;
  expensesDA: number;
  profitDA: number;
}

/** Average per active month (a month with any recorded money in or out) over a season report. */
export function monthlyBaseline(season: CashReport): MonthlyBaseline {
  const n = season.months.length;
  const avg = (v: number) => (n === 0 ? 0 : Math.round(v / n));
  return {
    monthsCount: n,
    incomeDA: avg(season.totalIncomeDA),
    poolDA: avg(season.poolDA),
    coachDA: avg(season.coachDA),
    billsDA: avg(season.billsDA),
    equipmentCostDA: avg(season.equipmentCostDA),
    expensesDA: avg(season.totalExpensesDA),
    profitDA: avg(season.profitDA),
  };
}

export interface Scenario {
  incomeChangePct: number;
  poolChangePct: number;
  coachChangePct: number;
  billsChangePct: number;
  /** Extra money in per month typed by the admin (new swimmers, new products). */
  extraIncomeDA: number;
}

export interface ScenarioResult {
  incomeDA: number;
  expensesDA: number;
  profitDA: number;
  deltaProfitDA: number;
}

export function projectScenario(base: MonthlyBaseline, s: Scenario): ScenarioResult {
  const up = (v: number, pct: number) => v * (1 + (Number(pct) || 0) / 100);
  const incomeDA = Math.round(up(base.incomeDA, s.incomeChangePct) + (Number(s.extraIncomeDA) || 0));
  const expensesDA = Math.round(
    up(base.poolDA, s.poolChangePct) +
      up(base.coachDA, s.coachChangePct) +
      up(base.billsDA, s.billsChangePct) +
      base.equipmentCostDA
  );
  const profitDA = incomeDA - expensesDA;
  return { incomeDA, expensesDA, profitDA, deltaProfitDA: profitDA - base.profitDA };
}

/** Progress toward a target in percent, null when no target is set. */
export function goalProgressPct(actual: number, target: number): number | null {
  if (!(target > 0)) return null;
  return Math.max(0, Math.round((actual / target) * 100));
}

export interface MemberLedgerRow {
  id: string;
  swimId: string;
  fullName: string;
  formula: string;
  duration: string | null;
  isStarter: boolean;
  tariffDA: number;
  termPaidDA: number;
  paidDA: number;
  debtDA: number;
  paymentsCount: number;
  termsCount: number;
  subscriptionStart: string | null;
  subscriptionEnd: string | null;
  daysLeft: number | null;
  subStatus: "active" | "expiring_soon" | "expired" | null;
  lastPaidAt: string | null;
}

/** One row per member: what they really paid, current term balance, and active period. */
export function buildMemberLedger(members: FinanceMemberInput[]): MemberLedgerRow[] {
  return members
    .map((m) => {
      const payments = Array.isArray(m.payments) ? m.payments : [];
      const paidDA = payments.reduce((s, p) => s + (Number(p.amount) || 0), 0);
      const dates = payments
        .map((p) => p.paidAt)
        .filter((d): d is string => !!d && !isNaN(new Date(d).getTime()))
        .sort();
      const sit = getMemberPaymentSituation(m);
      const isStarter = isStarterFormula(m.duration, m.formula);
      const hasDates = sit.isAssigned || Boolean(m.subscriptionStart || m.subscriptionEnd || m.dateOfStart);
      const subStart = hasDates
        ? getEffectiveSubscriptionStart(m.subscriptionStart ?? m.dateOfStart)
        : null;
      const subEnd = hasDates ? getEffectiveSubscriptionEnd(m) : null;
      const daysLeft = subEnd ? subscriptionDaysLeft(subEnd) : null;
      const subStatus = subEnd ? getSubscriptionStatus(subEnd) : null;
      const termsCount = parseTermMarkers(m.notes).length + 1;

      return {
        id: m.id,
        swimId: m.swimId,
        fullName: m.fullName,
        formula: m.formula || "",
        duration: m.duration ?? null,
        isStarter,
        tariffDA: sit.isLinkedToPayment ? sit.effectivePriceDA : 0,
        termPaidDA: sit.isLinkedToPayment ? sit.totalPaid : 0,
        paidDA,
        debtDA: sit.isLinkedToPayment ? Math.max(0, sit.debt) : 0,
        paymentsCount: payments.length,
        termsCount,
        subscriptionStart: subStart ? subStart.toISOString().slice(0, 10) : null,
        subscriptionEnd: subEnd ? subEnd.toISOString().slice(0, 10) : null,
        daysLeft,
        subStatus,
        lastPaidAt: dates.length ? dates[dates.length - 1] : null,
      };
    })
    .sort((x, y) => y.debtDA - x.debtDA || x.fullName.localeCompare(y.fullName));
}
