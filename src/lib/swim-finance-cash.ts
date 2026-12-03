// AQA Swim - real cash result. Profit = money in - money out, from recorded facts only.
// No tariff estimates, no contract amortization, no hardcoded rates.
// Income: SwimPayment by paidAt + equipment sales by soldAt.
// Pool: paid bordereaux (frozen paidSnapshot + custom rows), dated by paidAt.
// Coaches: ledger bills of category "coach" only (payout invoices belong to the events module).
// Bills: ledger expenses with status "paid".

import type { SwimCustomExpense } from "./swim-finance";
import { FRENCH_MONTHS, normalizeMonth } from "./swim-groups";
import type { PoolBordereau } from "./swim-pool-dispatch";

const BUSINESS_TIMEZONE = "Africa/Algiers";

export interface CashPaymentInput {
  amount: number;
  paidAt?: string | Date | null;
}

export interface CashEquipmentSaleInput {
  sellPrice: number;
  costPrice: number;
  quantity: number;
  soldAt?: string | Date | null;
}

export type CashPeriod = { kind: "all" } | { kind: "month"; monthKey: string };

export type CashWarningCode =
  | "POOL_PAID_WITHOUT_SNAPSHOT"
  | "POOL_UNPAID_BORDEREAUX"
  | "NO_COACH_COST_RECORDED"
  | "BILLS_PENDING"
  | "INVALID_DATE_SKIPPED"
  | "MEMBER_NO_PRICE"
  | "MEMBER_UNKNOWN_FORMULA"
  | "MEMBER_PAID_NO_RECORD"
  | "MEMBER_RENEWAL_UNPAID";

export interface CashWarning {
  code: CashWarningCode;
  count: number;
  detail?: string;
}

export interface CashLine {
  id: string;
  label: string;
  amountDA: number;
  monthKey: string;
  category?: string;
}

export interface CashMonthRow {
  monthKey: string;
  incomeDA: number;
  expensesDA: number;
  profitDA: number;
}

export interface CashReport {
  periodKey: string; // "all" or "YYYY-MM"
  subscriptionsDA: number;
  eventsDA: number;
  equipmentSalesDA: number;
  totalIncomeDA: number;
  poolDA: number;
  coachDA: number;
  billsDA: number;
  billsByCategory: Record<string, number>;
  equipmentCostDA: number;
  totalExpensesDA: number;
  profitDA: number;
  marginPct: number;
  pendingBillsDA: number;
  poolLines: CashLine[];
  coachLines: CashLine[];
  billLines: CashLine[];
  months: CashMonthRow[];
  warnings: CashWarning[];
}

/** YYYY-MM of an instant in the club timezone, or null when the date is missing or invalid. */
export function cashMonthKey(value: string | Date | null | undefined): string | null {
  if (!value) return null;
  const d = value instanceof Date ? value : new Date(value);
  if (isNaN(d.getTime())) return null;
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: BUSINESS_TIMEZONE,
    year: "numeric",
    month: "2-digit",
  }).formatToParts(d);
  const y = parts.find((p) => p.type === "year")?.value;
  const m = parts.find((p) => p.type === "month")?.value;
  return y && m ? `${y}-${m}` : null;
}

/** Month key of a bordereau: paidAt first, else its own month name and year. Null when neither resolves. */
export function bordereauMonthKey(b: Pick<PoolBordereau, "paidAt" | "month" | "year">): string | null {
  const fromPaid = cashMonthKey(b.paidAt);
  if (fromPaid) return fromPaid;
  const norm = normalizeMonth(b.month);
  const idx = FRENCH_MONTHS.findIndex((fm) => normalizeMonth(fm) === norm);
  const year = parseInt(b.year, 10);
  if (idx === -1 || !Number.isFinite(year)) return null;
  return `${year}-${String(idx + 1).padStart(2, "0")}`;
}

/** Real amount paid to the pool for one bordereau: frozen snapshot plus custom rows. */
export function bordereauPaidAmountDA(b: PoolBordereau): { amountDA: number; hasSnapshot: boolean } {
  const snapshot = (b.paidSnapshot || []).reduce((s, e) => s + (Number(e.priceDA) || 0), 0);
  const custom = (b.customRows || []).reduce((s, r) => s + (Number(r.poolPriceDA) || 0), 0);
  // Members were billed but their frozen amounts were never recorded: unknown, not zero.
  const hasSnapshot = (b.memberIds || []).length === 0 || (b.paidSnapshot || []).length > 0;
  return { amountDA: Math.round(snapshot + custom), hasSnapshot };
}

export function monthsInclusive(fromKey: string, toKey: string): string[] {
  const out: string[] = [];
  let [y, m] = fromKey.split("-").map(Number);
  const [ty, tm] = toKey.split("-").map(Number);
  while (y < ty || (y === ty && m <= tm)) {
    out.push(`${y}-${String(m).padStart(2, "0")}`);
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  return out;
}

export function computeCashReport(params: {
  payments: CashPaymentInput[];
  invoices?: CashPaymentInput[];
  equipmentSales: CashEquipmentSaleInput[];
  bordereaux: PoolBordereau[];
  expenses: SwimCustomExpense[];
  period: CashPeriod;
  now?: Date;
}): CashReport {
  const { payments, equipmentSales, bordereaux, expenses, period } = params;
  const currentMonthKey = cashMonthKey(params.now ?? new Date()) as string;
  const inPeriod = (key: string | null): key is string =>
    key !== null && (period.kind === "all" || key === period.monthKey);

  const income = new Map<string, number>();
  const outgo = new Map<string, number>();
  const add = (map: Map<string, number>, key: string, v: number) =>
    map.set(key, (map.get(key) || 0) + v);

  let subscriptionsDA = 0;
  let eventsDA = 0;
  let equipmentSalesDA = 0;
  let equipmentCostDA = 0;
  let poolDA = 0;
  let coachDA = 0;
  let billsDA = 0;
  let pendingBillsDA = 0;
  const billsByCategory: Record<string, number> = {};
  const poolLines: CashLine[] = [];
  const coachLines: CashLine[] = [];
  const billLines: CashLine[] = [];
  let skippedDates = 0;
  let paidWithoutSnapshot = 0;
  let unpaidBordereaux = 0;
  let pendingBillsCount = 0;

  for (const p of payments) {
    const key = cashMonthKey(p.paidAt);
    if (!key) {
      skippedDates += 1;
      continue;
    }
    const amount = Number(p.amount) || 0;
    add(income, key, amount);
    if (inPeriod(key)) subscriptionsDA += amount;
  }

  for (const i of params.invoices ?? []) {
    const key = cashMonthKey(i.paidAt);
    if (!key) {
      skippedDates += 1;
      continue;
    }
    const amount = Number(i.amount) || 0;
    add(income, key, amount);
    if (inPeriod(key)) eventsDA += amount;
  }

  for (const s of equipmentSales) {
    const key = cashMonthKey(s.soldAt);
    if (!key) {
      skippedDates += 1;
      continue;
    }
    const qty = Math.max(1, s.quantity || 1);
    const revenue = (Number(s.sellPrice) || 0) * qty;
    const cost = (Number(s.costPrice) || 0) * qty;
    add(income, key, revenue);
    add(outgo, key, cost);
    if (inPeriod(key)) {
      equipmentSalesDA += revenue;
      equipmentCostDA += cost;
    }
  }

  for (const b of bordereaux) {
    if (b.paymentStatus !== "paid") {
      unpaidBordereaux += 1;
      continue;
    }
    const key = bordereauMonthKey(b);
    if (!key) {
      skippedDates += 1;
      continue;
    }
    const { amountDA, hasSnapshot } = bordereauPaidAmountDA(b);
    if (!hasSnapshot && inPeriod(key)) paidWithoutSnapshot += 1;
    add(outgo, key, amountDA);
    if (inPeriod(key)) {
      poolDA += amountDA;
      poolLines.push({
        id: b.id,
        label: [b.referenceNumber, b.title].filter(Boolean).join(" - "),
        amountDA,
        monthKey: key,
      });
    }
  }

  for (const e of expenses) {
    const amount = Math.round(Number(e.amountDA) || 0);
    const startKey = e.monthKey || cashMonthKey(e.date);
    if (!startKey) {
      skippedDates += 1;
      continue;
    }
    if (e.status !== "paid") {
      pendingBillsDA += amount;
      pendingBillsCount += 1;
      continue;
    }
    // A recurring bill repeats every month from its start month to the current month.
    const keys = e.recurring ? monthsInclusive(startKey, currentMonthKey) : [startKey];
    for (const key of keys) {
      add(outgo, key, amount);
      if (!inPeriod(key)) continue;
      if (e.category === "coach") {
        coachDA += amount;
        coachLines.push({ id: `${e.id}:${key}`, label: e.label, amountDA: amount, monthKey: key });
      } else {
        billsDA += amount;
        billsByCategory[e.category] = (billsByCategory[e.category] || 0) + amount;
        billLines.push({ id: `${e.id}:${key}`, label: e.label, amountDA: amount, monthKey: key, category: e.category });
      }
    }
  }

  const totalIncomeDA = subscriptionsDA + eventsDA + equipmentSalesDA;
  const totalExpensesDA = poolDA + coachDA + billsDA + equipmentCostDA;
  const profitDA = totalIncomeDA - totalExpensesDA;
  const marginPct =
    totalIncomeDA > 0 ? Math.round((profitDA / totalIncomeDA) * 1000) / 10 : 0;

  const monthKeys = Array.from(new Set([...income.keys(), ...outgo.keys()])).sort();
  const months: CashMonthRow[] = monthKeys.map((monthKey) => {
    const incomeDA = income.get(monthKey) || 0;
    const expensesDA = outgo.get(monthKey) || 0;
    return { monthKey, incomeDA, expensesDA, profitDA: incomeDA - expensesDA };
  });

  const warnings: CashWarning[] = [];
  if (paidWithoutSnapshot > 0) {
    warnings.push({ code: "POOL_PAID_WITHOUT_SNAPSHOT", count: paidWithoutSnapshot });
  }
  if (unpaidBordereaux > 0) {
    warnings.push({ code: "POOL_UNPAID_BORDEREAUX", count: unpaidBordereaux });
  }
  if (totalIncomeDA > 0 && coachDA === 0) {
    warnings.push({ code: "NO_COACH_COST_RECORDED", count: 1 });
  }
  if (pendingBillsCount > 0) {
    warnings.push({ code: "BILLS_PENDING", count: pendingBillsCount });
  }
  if (skippedDates > 0) {
    warnings.push({ code: "INVALID_DATE_SKIPPED", count: skippedDates });
  }

  return {
    periodKey: period.kind === "all" ? "all" : period.monthKey,
    subscriptionsDA,
    eventsDA,
    equipmentSalesDA,
    totalIncomeDA,
    poolDA,
    coachDA,
    billsDA,
    billsByCategory,
    equipmentCostDA,
    totalExpensesDA,
    profitDA,
    marginPct,
    pendingBillsDA,
    poolLines,
    coachLines,
    billLines,
    months,
    warnings,
  };
}
