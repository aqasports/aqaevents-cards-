import { describe, expect, it } from "vitest";
import { cashReportFor, DEPT_KEYS, setCoachMonth, type DeptInputs } from "./aqa-departments";
import { formatSaleNotes, STORE_CANCELED_NOTE } from "./swim-equipment-utils";
import type { SwimCustomExpense } from "./swim-finance";

const oct = { kind: "month" as const, monthKey: "2026-10" };
const all = { kind: "all" as const };

function bill(over: Partial<SwimCustomExpense>): SwimCustomExpense {
  return {
    id: "b1",
    label: "Facture",
    category: "admin",
    amountDA: 1000,
    date: "2026-10-05",
    monthKey: "2026-10",
    recurring: false,
    status: "paid",
    ...over,
  };
}

const inputs: DeptInputs = {
  members: [
    {
      id: "m1",
      swimId: "SWM-1",
      fullName: "A",
      phone: "",
      category: "homme",
      level: "beginner",
      duration: "1m",
      priceDA: 20000,
      paymentStatus: "paid",
      notes: null,
      groupId: "g1",
      dateOfStart: "2026-10-03T10:00:00.000Z",
      payments: [{ id: "p", amount: 20000, method: "cash", paidAt: "2026-10-03T10:00:00.000Z" }],
    },
  ],
  invoices: [{ amount: 50000, paidAt: "2026-10-12T10:00:00.000Z" }],
  equipmentSales: [{ sellPrice: 3000, costPrice: 2000, quantity: 1, soldAt: "2026-10-09T10:00:00.000Z" }],
  sessionExpenses: [],
  bordereaux: [
    {
      id: "p1",
      title: "Piscine",
      referenceNumber: "n:1",
      date: "08/10/2026",
      month: "Octobre",
      year: "2026",
      poolId: "azal",
      memberIds: [],
      customRows: [],
      paymentStatus: "paid",
      paidAt: "2026-10-08T09:00:00.000Z",
      createdAt: "2026-10-01T00:00:00.000Z",
      updatedAt: "2026-10-08T09:00:00.000Z",
    },
  ],
  expenses: [
    bill({ id: "c-sp", label: "Coach A", category: "coach", department: "sports", amountDA: 6000 }),
    bill({ id: "c-ev", label: "Coach B", category: "coach", department: "events", amountDA: 4000 }),
    bill({ id: "m-st", label: "Achat", category: "equipment", department: "store", amountDA: 500 }),
    bill({ id: "old", label: "Ancienne charge", department: undefined, amountDA: 700 }),
  ],
};

describe("cashReportFor: each department is isolated", () => {
  it("sports keeps subscriptions, pool and sports costs only", () => {
    const r = cashReportFor(inputs, oct, ["sports"]);
    expect(r.subscriptionsDA).toBe(20000);
    expect(r.totalIncomeDA).toBe(20000);
    expect(r.poolDA).toBe(0); // the bordereau has no amounts, so it adds nothing
    expect(r.coachDA).toBe(6000);
    expect(r.equipmentSalesDA).toBe(0);
  });

  it("events keeps paid invoices and events costs only", () => {
    const r = cashReportFor(inputs, oct, ["events"]);
    expect(r.totalIncomeDA).toBe(50000);
    expect(r.coachDA).toBe(4000);
    expect(r.totalExpensesDA).toBe(4000);
    expect(r.profitDA).toBe(46000);
  });

  it("store keeps equipment sales and their cost only", () => {
    const r = cashReportFor(inputs, oct, ["store"]);
    expect(r.equipmentSalesDA).toBe(3000);
    expect(r.equipmentCostDA).toBe(2000);
    expect(r.billsDA).toBe(500);
    expect(r.profitDA).toBe(3000 - 2000 - 500);
  });

  it("unassigned holds only bills with no department", () => {
    const r = cashReportFor(inputs, oct, ["unassigned"]);
    expect(r.billsDA).toBe(700);
    expect(r.totalIncomeDA).toBe(0);
  });

  it("all equals the sum of the departments and the unassigned bills", () => {
    const sum = (k: "totalIncomeDA" | "totalExpensesDA" | "profitDA") =>
      DEPT_KEYS.reduce(
        (s, d) => s + cashReportFor(inputs, oct, [d])[k],
        0
      );
    const total = cashReportFor(inputs, oct, DEPT_KEYS);
    expect(total.totalIncomeDA).toBe(sum("totalIncomeDA"));
    expect(total.totalExpensesDA).toBe(sum("totalExpensesDA"));
    expect(total.profitDA).toBe(sum("profitDA"));
  });

  it("a season report is the sum of its months for each department", () => {
    const season = cashReportFor(inputs, all, ["events"]);
    expect(season.months.reduce((s, m) => s + m.profitDA, 0)).toBe(season.profitDA);
  });
});

describe("cashReportFor: only money received, in the right department", () => {
  const at = "2026-10-10T10:00:00.000Z";
  const now = new Date("2026-10-20T00:00:00.000Z");
  const empty: DeptInputs = {
    members: [],
    invoices: [],
    equipmentSales: [],
    bordereaux: [],
    sessionExpenses: [],
    expenses: [],
  };
  const saleInvoice = (paymentMethod: string) => ({
    amount: 2000,
    paidAt: at,
    category: "sale",
    notes: JSON.stringify({ type: "sale", paymentMethod }),
  });
  const gear = (notes: string | null) => ({ sellPrice: 1000, costPrice: 600, quantity: 2, soldAt: at, notes });

  it("a Products page sale is Store money, not Events", () => {
    const i = { ...empty, invoices: [saleInvoice("cash")] };
    expect(cashReportFor(i, oct, ["store"]).totalIncomeDA).toBe(2000);
    expect(cashReportFor(i, oct, ["events"]).totalIncomeDA).toBe(0);
  });

  it("a sale paid with card credits is not counted a second time", () => {
    const i = { ...empty, invoices: [{ amount: 9000, paidAt: at, category: "package" }, saleInvoice("card")] };
    const r = cashReportFor(i, oct, DEPT_KEYS);
    expect(r.totalIncomeDA).toBe(9000);
    expect(r.creditSalesCount).toBe(1);
  });

  it("reserved orders are pending and canceled orders are dropped", () => {
    const i = {
      ...empty,
      equipmentSales: [
        gear(null),
        gear(formatSaleNotes({ saleStatus: "reserved" }, "x")),
        gear(formatSaleNotes({ saleStatus: "reserved" }, STORE_CANCELED_NOTE)),
      ],
    };
    const r = cashReportFor(i, oct, ["store"]);
    expect(r.totalIncomeDA).toBe(2000);
    expect(r.equipmentCostDA).toBe(1200);
    expect(r.reservedDA).toBe(2000);
    expect(r.reservedCount).toBe(1);
  });

  it("session costs are Events costs on the session date, pending until the session happens", () => {
    const i = {
      ...empty,
      sessionExpenses: [
        { id: "s1", label: "Bus", amount: 3000, date: at },
        { id: "s2", label: "Bus", amount: 500, date: "2026-10-25T10:00:00.000Z" },
      ],
    };
    const r = cashReportFor(i, oct, ["events"], now);
    expect(r.billsDA).toBe(3000);
    expect(r.pendingBillsDA).toBe(500);
    expect(cashReportFor(i, oct, ["sports", "store"], now).totalExpensesDA).toBe(0);
  });

  it("two ticked departments add up, and nothing ticked is zero", () => {
    const sum = cashReportFor(inputs, oct, ["sports"]).profitDA + cashReportFor(inputs, oct, ["store"]).profitDA;
    expect(cashReportFor(inputs, oct, ["sports", "store"]).profitDA).toBe(sum);
    expect(cashReportFor(inputs, oct, []).totalIncomeDA).toBe(0);
  });
});

describe("setCoachMonth", () => {
  const base: SwimCustomExpense[] = [];
  const cell = { coachName: "Coach A", department: "sports" as const, monthKey: "2026-10" };

  it("adds one entry for a coach, department and month", () => {
    const next = setCoachMonth(base, { ...cell, amountDA: 30000 });
    expect(next).toHaveLength(1);
    expect(next[0]).toMatchObject({ category: "coach", department: "sports", monthKey: "2026-10", amountDA: 30000 });
    expect(base).toHaveLength(0); // input not mutated
  });

  it("updates the same month instead of adding a second entry", () => {
    const once = setCoachMonth(base, { ...cell, amountDA: 30000 });
    const twice = setCoachMonth(once, { ...cell, amountDA: 35000 });
    expect(twice).toHaveLength(1);
    expect(twice[0].amountDA).toBe(35000);
  });

  it("keeps the same coach in another month or department separate", () => {
    let list = setCoachMonth(base, { ...cell, amountDA: 30000 });
    list = setCoachMonth(list, { ...cell, monthKey: "2026-11", amountDA: 30000 });
    list = setCoachMonth(list, { ...cell, department: "events", amountDA: 9000 });
    expect(list).toHaveLength(3);
  });

  it("removes the entry when the amount is set to zero", () => {
    const once = setCoachMonth(base, { ...cell, amountDA: 30000 });
    expect(setCoachMonth(once, { ...cell, amountDA: 0 })).toHaveLength(0);
  });
});
