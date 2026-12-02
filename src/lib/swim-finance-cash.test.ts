import { describe, expect, it } from "vitest";
import { bordereauMonthKey, cashMonthKey, computeCashReport } from "./swim-finance-cash";
import type { PoolBordereau } from "./swim-pool-dispatch";
import type { SwimCustomExpense } from "./swim-finance";

const NOW = new Date("2026-11-15T10:00:00.000Z");

function bordereau(over: Partial<PoolBordereau>): PoolBordereau {
  return {
    id: "b1",
    title: "Demande d'acces",
    referenceNumber: "n:0010/26",
    date: "08/10/2026",
    month: "Octobre",
    year: "2026",
    poolId: "azal",
    memberIds: [],
    customRows: [],
    paymentStatus: "paid",
    paidAt: "2026-10-08T09:00:00.000Z",
    paidSnapshot: [
      { memberId: "m1", swimId: "S1", month: "Octobre", billingMode: "monthly", priceDA: 4000 },
      { memberId: "m2", swimId: "S2", month: "Octobre", billingMode: "monthly", priceDA: 3500 },
    ],
    createdAt: "2026-10-01T00:00:00.000Z",
    updatedAt: "2026-10-08T09:00:00.000Z",
    ...over,
  };
}

function bill(over: Partial<SwimCustomExpense>): SwimCustomExpense {
  return {
    id: "e1",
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

describe("cashMonthKey", () => {
  it("uses the club timezone at month boundaries", () => {
    // 2026-09-30 23:30 UTC is already 1 Oct in Algiers (UTC+1)
    expect(cashMonthKey("2026-09-30T23:30:00.000Z")).toBe("2026-10");
  });
  it("returns null for missing or invalid dates", () => {
    expect(cashMonthKey(null)).toBeNull();
    expect(cashMonthKey("not a date")).toBeNull();
  });
});

describe("bordereauMonthKey", () => {
  it("falls back to month name and year when never paid", () => {
    expect(bordereauMonthKey({ month: "Novembre", year: "2026", paidAt: undefined })).toBe("2026-11");
  });
  it("separates the same month name in different years", () => {
    const a = bordereauMonthKey({ month: "Octobre", year: "2026" });
    const b = bordereauMonthKey({ month: "Octobre", year: "2027" });
    expect(a).not.toBe(b);
  });
});

describe("computeCashReport", () => {
  const base = {
    payments: [
      { amount: 21900, paidAt: "2026-10-03T10:00:00.000Z" },
      { amount: 7800, paidAt: "2026-11-02T10:00:00.000Z" },
    ],
    equipmentSales: [{ sellPrice: 2500, costPrice: 1500, quantity: 2, soldAt: "2026-10-10T10:00:00.000Z" }],
    bordereaux: [bordereau({})],
    expenses: [bill({}), bill({ id: "e2", category: "coach", label: "Coach A octobre", amountDA: 5000, date: "2026-10-30" })],
    now: NOW,
  };

  it("counts a 21900 payment fully in the month it was paid, not spread over the contract", () => {
    const r = computeCashReport({ ...base, period: { kind: "month", monthKey: "2026-10" } });
    expect(r.subscriptionsDA).toBe(21900);
    expect(r.equipmentSalesDA).toBe(5000);
    expect(r.totalIncomeDA).toBe(26900);
  });

  it("computes profit as income minus pool, coaches, bills and equipment cost", () => {
    const r = computeCashReport({ ...base, period: { kind: "month", monthKey: "2026-10" } });
    expect(r.poolDA).toBe(7500);
    expect(r.coachDA).toBe(5000);
    expect(r.billsDA).toBe(1000);
    expect(r.equipmentCostDA).toBe(3000);
    expect(r.totalExpensesDA).toBe(16500);
    expect(r.profitDA).toBe(26900 - 16500);
  });

  it("season total equals the sum of its months", () => {
    const all = computeCashReport({ ...base, period: { kind: "all" } });
    expect(all.subscriptionsDA).toBe(29700);
    expect(all.months.reduce((s, m) => s + m.profitDA, 0)).toBe(all.profitDA);
  });

  it("does not estimate a paid bordereau that has no frozen amount, and flags it", () => {
    const r = computeCashReport({
      ...base,
      bordereaux: [bordereau({ memberIds: ["m1", "m2"], paidSnapshot: undefined })],
      period: { kind: "month", monthKey: "2026-10" },
    });
    expect(r.poolDA).toBe(0);
    expect(r.warnings.map((w) => w.code)).toContain("POOL_PAID_WITHOUT_SNAPSHOT");
  });

  it("flags a paid bordereau that has members and custom rows but no member snapshot", () => {
    const r = computeCashReport({
      ...base,
      bordereaux: [
        bordereau({
          memberIds: ["m1"],
          paidSnapshot: undefined,
          customRows: [{ id: "c1", fullName: "Kids", poolPriceDA: 3500 }],
        }),
      ],
      period: { kind: "month", monthKey: "2026-10" },
    });
    expect(r.poolDA).toBe(3500);
    expect(r.warnings.map((w) => w.code)).toContain("POOL_PAID_WITHOUT_SNAPSHOT");
  });

  it("ignores unpaid bordereaux in cost but reports them", () => {
    const r = computeCashReport({
      ...base,
      bordereaux: [bordereau({ paymentStatus: "unpaid", paidAt: undefined })],
      period: { kind: "all" },
    });
    expect(r.poolDA).toBe(0);
    expect(r.warnings.map((w) => w.code)).toContain("POOL_UNPAID_BORDEREAUX");
  });

  it("keeps pending bills out of profit", () => {
    const r = computeCashReport({
      ...base,
      expenses: [bill({ status: "pending", amountDA: 9000 })],
      period: { kind: "all" },
    });
    expect(r.billsDA).toBe(0);
    expect(r.coachDA).toBe(0);
    expect(r.pendingBillsDA).toBe(9000);
  });

  it("repeats a recurring bill every month up to the current month", () => {
    const r = computeCashReport({
      ...base,
      expenses: [bill({ recurring: true, monthKey: "2026-09", amountDA: 100 })],
      period: { kind: "all" },
    });
    expect(r.billsDA).toBe(300); // Sep, Oct, Nov
  });

  it("routes bills of category coach to coach cost", () => {
    const r = computeCashReport({
      ...base,
      expenses: [bill({ category: "coach", label: "Coach A octobre", amountDA: 12000 })],
      period: { kind: "month", monthKey: "2026-10" },
    });
    expect(r.coachDA).toBe(12000);
    expect(r.billsDA).toBe(0);
  });

  it("warns when income exists but no coach cost is recorded", () => {
    const r = computeCashReport({
      ...base,
      expenses: [],
      period: { kind: "month", monthKey: "2026-10" },
    });
    expect(r.warnings.map((w) => w.code)).toContain("NO_COACH_COST_RECORDED");
  });

  it("returns zeros for an empty club instead of invented numbers", () => {
    const r = computeCashReport({
      payments: [],
      equipmentSales: [],
      bordereaux: [],
      expenses: [],
      period: { kind: "all" },
      now: NOW,
    });
    expect(r.profitDA).toBe(0);
    expect(r.marginPct).toBe(0);
    expect(r.months).toEqual([]);
  });
});
