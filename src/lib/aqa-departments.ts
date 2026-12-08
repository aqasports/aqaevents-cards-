// The AQA departments, and the cash result for any selection of them.
// Sports Academy: the monthly swim rule (swim-finance-monthly.ts). The others are cash based.
// Events: paid invoices (cards, packages, walk-ins, organizations) and session costs.
// Store: till sales from the Products page and equipment sales. An AQA Store order counts only once
// the courier has paid (sale-money.ts); the fee of a returned order is a Store bill.
// Bills and coach costs carry a department. Bills saved before departments existed have none
// and are reported as "unassigned", never guessed into a department.

import type { FinanceMemberInput, SwimCustomExpense } from "./swim-finance";
import { computeSwimMonthlyReport, type SwimMonthlyReport } from "./swim-finance-monthly";
import {
  cashMonthKey,
  computeCashReport,
  type CashEquipmentSaleInput,
  type CashPaymentInput,
  type CashPeriod,
  type CashReport,
} from "./swim-finance-cash";
import { countedSale, isStoreOrderOver, isStoreOrderSale } from "./sale-money";
import { parseSaleNotes, STORE_CANCELED_NOTE } from "./swim-equipment-utils";
import type { PoolBordereau } from "./swim-pool-dispatch";

export const DEPARTMENTS = ["sports", "events", "store"] as const;
export type Department = (typeof DEPARTMENTS)[number];
export type DeptKey = Department | "unassigned";
export const DEPT_KEYS: readonly DeptKey[] = [...DEPARTMENTS, "unassigned"];

export interface InvoiceInput extends CashPaymentInput {
  category?: string | null;
  notes?: string | null;
}

export interface DeptSaleInput extends CashEquipmentSaleInput {
  notes?: string | null;
}

export interface SessionExpenseInput {
  id: string;
  label: string;
  amount: number;
  date?: string | null; // the date of the session the cost belongs to
}

export interface DeptInputs {
  members: FinanceMemberInput[]; // Sports Academy swimmers and their payments
  invoices: InvoiceInput[]; // paid invoices, Events or Store depending on the category
  equipmentSales: DeptSaleInput[]; // Store
  bordereaux: PoolBordereau[]; // Sports Academy pool
  sessionExpenses: SessionExpenseInput[]; // Events
  expenses: SwimCustomExpense[];
}

export interface DeptReport extends CashReport {
  waitingDA: number; // swim money counted in income but not received yet
  futureMonths: string[];
  reservedDA: number; // Store orders not paid yet, never part of income
  reservedCount: number;
  creditSalesCount: number; // sales paid with card credits, cash already counted when the credits were sold
}

function isCreditPaid(notes: string | null | undefined): boolean {
  try {
    return JSON.parse(notes || "")?.paymentMethod === "card";
  } catch {
    return false;
  }
}

/** Which money an invoice is. "credit" and "ignored" bring no new cash. */
export function invoiceBucket(i: InvoiceInput): "events" | "store" | "credit" | "ignored" {
  if (i.category === "not_paid_flag") return "ignored";
  if (i.category !== "sale") return "events";
  return isCreditPaid(i.notes) ? "credit" : "store";
}

export function saleState(notes: string | null | undefined): "cash" | "reserved" | "canceled" {
  const parsed = parseSaleNotes(notes);
  if (isStoreOrderOver(parsed)) return "canceled";
  return parsed.meta.saleStatus === "reserved" ? "reserved" : "cash";
}

function mergeSwim(cash: CashReport, swim: SwimMonthlyReport | null): CashReport {
  if (!swim) return cash;
  const months = new Map<string, CashReport["months"][number]>();
  for (const m of [...cash.months, ...swim.months]) {
    const prev = months.get(m.monthKey);
    months.set(m.monthKey, {
      monthKey: m.monthKey,
      incomeDA: m.incomeDA + (prev?.incomeDA ?? 0),
      expensesDA: m.expensesDA + (prev?.expensesDA ?? 0),
      profitDA: m.profitDA + (prev?.profitDA ?? 0),
    });
  }
  const warnings = new Map<CashReport["warnings"][number]["code"], number>();
  for (const w of [...cash.warnings, ...swim.warnings]) {
    warnings.set(w.code, w.code === "NO_COACH_COST_RECORDED" ? 1 : (warnings.get(w.code) || 0) + w.count);
  }
  const billsByCategory = { ...cash.billsByCategory };
  for (const [k, v] of Object.entries(swim.billsByCategory)) billsByCategory[k] = (billsByCategory[k] || 0) + v;
  const totalIncomeDA = cash.totalIncomeDA + swim.totalIncomeDA;
  const profitDA = cash.profitDA + swim.profitDA;
  return {
    periodKey: cash.periodKey,
    subscriptionsDA: cash.subscriptionsDA + swim.subscriptionsDA,
    eventsDA: cash.eventsDA + swim.eventsDA,
    equipmentSalesDA: cash.equipmentSalesDA + swim.equipmentSalesDA,
    totalIncomeDA,
    poolDA: cash.poolDA + swim.poolDA,
    coachDA: cash.coachDA + swim.coachDA,
    billsDA: cash.billsDA + swim.billsDA,
    billsByCategory,
    equipmentCostDA: cash.equipmentCostDA + swim.equipmentCostDA,
    totalExpensesDA: cash.totalExpensesDA + swim.totalExpensesDA,
    profitDA,
    marginPct: totalIncomeDA > 0 ? Math.round((profitDA / totalIncomeDA) * 1000) / 10 : 0,
    pendingBillsDA: cash.pendingBillsDA + swim.pendingBillsDA,
    poolLines: [...swim.poolLines, ...cash.poolLines],
    coachLines: [...swim.coachLines, ...cash.coachLines],
    billLines: [...swim.billLines, ...cash.billLines],
    months: Array.from(months.values()).sort((a, b) => a.monthKey.localeCompare(b.monthKey)),
    warnings: Array.from(warnings, ([code, count]) => ({ code, count })),
  };
}

/** Result for the ticked departments together, over one period. */
export function cashReportFor(
  inputs: DeptInputs,
  period: CashPeriod,
  selected: readonly DeptKey[],
  now: Date = new Date()
): DeptReport {
  const has = (k: DeptKey) => selected.includes(k);
  const inPeriod = (date: string | Date | null | undefined) => {
    const key = cashMonthKey(date);
    return key !== null && (period.kind === "all" || key === period.monthKey);
  };

  let reservedDA = 0;
  let reservedCount = 0;
  let creditSalesCount = 0;
  const sales: CashEquipmentSaleInput[] = [];
  const returnFees: SwimCustomExpense[] = [];
  if (has("store")) {
    for (const s of inputs.equipmentSales) {
      const state = saleState(s.notes);
      const online = isStoreOrderSale(s.notes);
      const counted = countedSale({ ...s, soldAt: s.soldAt ?? "" });
      // shortcut: a pool sale paid later is counted on its order date, SwimEquipmentSale has no payment date.
      if (counted && (online || state === "cash")) sales.push(counted);
      else if (state !== "canceled" && (online || state === "reserved") && inPeriod(s.soldAt)) {
        reservedCount += 1;
        reservedDA += (Number(s.sellPrice) || 0) * Math.max(1, s.quantity || 1);
      }
      if (online) {
        const { meta, userNotes } = parseSaleNotes(s.notes);
        if (meta.returnFeeDA) {
          returnFees.push({
            id: `return_${meta.bundleId}`,
            label: userNotes.replace(STORE_CANCELED_NOTE, "").trim(),
            category: "other",
            department: "store",
            amountDA: meta.returnFeeDA,
            date: meta.returnedAt ?? "",
            monthKey: cashMonthKey(meta.returnedAt) ?? "",
            recurring: false,
            status: "paid",
          });
        }
      }
    }
    for (const i of inputs.invoices) {
      const bucket = invoiceBucket(i);
      // Products have no recorded purchase cost: stock purchases are entered as Store bills.
      if (bucket === "store") sales.push({ sellPrice: i.amount, costPrice: 0, quantity: 1, soldAt: i.paidAt });
      else if (bucket === "credit" && inPeriod(i.paidAt)) creditSalesCount += 1;
    }
  }

  const swim = has("sports")
    ? computeSwimMonthlyReport({
        members: inputs.members,
        bordereaux: inputs.bordereaux,
        expenses: inputs.expenses.filter((e) => e.department === "sports"),
        period,
        now,
      })
    : null;
  const expenses = inputs.expenses.filter((e) => e.department !== "sports" && has(e.department ?? "unassigned"));
  expenses.push(...returnFees);
  if (has("events")) {
    for (const s of inputs.sessionExpenses) {
      const date = s.date || "";
      expenses.push({
        id: `session_${s.id}`,
        label: s.label,
        category: "other",
        department: "events",
        amountDA: s.amount,
        date,
        monthKey: cashMonthKey(date) ?? "",
        recurring: false,
        // A cost on a session that has not happened yet is not money spent.
        status: new Date(date).getTime() > now.getTime() ? "pending" : "paid",
      });
    }
  }

  const cash = computeCashReport({
    payments: [],
    invoices: has("events") ? inputs.invoices.filter((i) => invoiceBucket(i) === "events") : [],
    equipmentSales: sales,
    bordereaux: [],
    expenses,
    period,
    now,
  });
  const report = mergeSwim(cash, swim);
  const expectsCoaches = has("sports") || has("events");

  return {
    ...report,
    warnings: report.warnings.filter((w) => expectsCoaches || w.code !== "NO_COACH_COST_RECORDED"),
    reservedDA,
    reservedCount,
    creditSalesCount,
    waitingDA: swim?.waitingDA ?? 0,
    futureMonths: (swim?.futureMonths ?? []).filter((k) => !report.months.some((m) => m.monthKey === k)),
  };
}

export interface CoachCellInput {
  coachName: string;
  department: Department;
  monthKey: string;
  amountDA: number;
}

/**
 * Set the monthly coach cost for one coach, department and month.
 * A zero amount removes the entry. Returns a new list; the input is not changed.
 */
export function setCoachMonth(expenses: SwimCustomExpense[], cell: CoachCellInput): SwimCustomExpense[] {
  const name = cell.coachName.trim();
  const same = (e: SwimCustomExpense) =>
    e.category === "coach" &&
    e.department === cell.department &&
    e.monthKey === cell.monthKey &&
    e.label.trim().toLowerCase() === name.toLowerCase();
  const amount = Math.round(Number(cell.amountDA) || 0);
  const existing = expenses.find(same);
  if (amount <= 0) return expenses.filter((e) => !same(e));
  if (existing) return expenses.map((e) => (same(e) ? { ...e, amountDA: amount } : e));
  return [
    ...expenses,
    {
      id: `coach_${cell.department}_${cell.monthKey}_${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`,
      label: name,
      category: "coach",
      department: cell.department,
      amountDA: amount,
      date: `${cell.monthKey}-01`,
      monthKey: cell.monthKey,
      recurring: false,
      status: "paid",
    },
  ];
}
