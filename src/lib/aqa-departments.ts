// The three AQA departments, and the cash result for each one.
// Sports Academy: swim subscriptions and pool bordereaux.
// Events: paid invoices.
// Store: equipment and store sales.
// Bills and coach costs carry a department. Bills saved before departments existed have none
// and are reported as "unassigned", never guessed into a department.

import type { SwimCustomExpense } from "./swim-finance";
import {
  computeCashReport,
  type CashEquipmentSaleInput,
  type CashPaymentInput,
  type CashPeriod,
  type CashReport,
} from "./swim-finance-cash";
import type { PoolBordereau } from "./swim-pool-dispatch";

export const DEPARTMENTS = ["sports", "events", "store"] as const;
export type Department = (typeof DEPARTMENTS)[number];
export type DeptFilter = "all" | "unassigned" | Department;

export interface DeptInputs {
  payments: CashPaymentInput[]; // Sports Academy subscriptions
  invoices: CashPaymentInput[]; // Events: paid invoices
  equipmentSales: CashEquipmentSaleInput[]; // Store
  bordereaux: PoolBordereau[]; // Sports Academy pool
  expenses: SwimCustomExpense[];
}

/** Cash result for one department, or for all of them together, over one period. */
export function cashReportFor(inputs: DeptInputs, period: CashPeriod, filter: DeptFilter): CashReport {
  const { payments, invoices, equipmentSales, bordereaux, expenses } = inputs;
  const of = (d: Department) => expenses.filter((e) => e.department === d);
  switch (filter) {
    case "sports":
      return computeCashReport({ payments, equipmentSales: [], bordereaux, expenses: of("sports"), period });
    case "events":
      return computeCashReport({ payments: invoices, equipmentSales: [], bordereaux: [], expenses: of("events"), period });
    case "store":
      return computeCashReport({ payments: [], equipmentSales, bordereaux: [], expenses: of("store"), period });
    case "unassigned":
      return computeCashReport({
        payments: [],
        equipmentSales: [],
        bordereaux: [],
        expenses: expenses.filter((e) => !e.department),
        period,
      });
    case "all":
    default:
      return computeCashReport({
        payments: [...payments, ...invoices],
        equipmentSales,
        bordereaux,
        expenses,
        period,
      });
  }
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
