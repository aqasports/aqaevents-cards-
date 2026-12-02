import { describe, expect, it } from "vitest";
import { computeCashReport } from "./swim-finance-cash";
import type { FinanceMemberInput, SwimCustomExpense } from "./swim-finance";
import {
  buildMemberLedger,
  compareCashReports,
  goalProgressPct,
  monthlyBaseline,
  projectScenario,
} from "./swim-finance-views";

const NOW = new Date("2026-11-15T10:00:00.000Z");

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

const inputs = {
  payments: [
    { amount: 10000, paidAt: "2026-10-03T10:00:00.000Z" },
    { amount: 6000, paidAt: "2026-11-02T10:00:00.000Z" },
  ],
  equipmentSales: [],
  bordereaux: [],
  expenses: [
    bill({ category: "coach", amountDA: 4000, monthKey: "2026-10", date: "2026-10-30" }),
    bill({ id: "e2", amountDA: 2000, monthKey: "2026-11", date: "2026-11-05" }),
  ],
  now: NOW,
};

describe("compareCashReports", () => {
  const oct = computeCashReport({ ...inputs, period: { kind: "month", monthKey: "2026-10" } });
  const nov = computeCashReport({ ...inputs, period: { kind: "month", monthKey: "2026-11" } });

  it("computes delta and percent of A against B", () => {
    const rows = compareCashReports(nov, oct);
    const income = rows.find((r) => r.key === "income")!;
    expect(income).toMatchObject({ a: 6000, b: 10000, deltaDA: -4000, pct: -40 });
  });

  it("returns a null percent when B is zero", () => {
    const rows = compareCashReports(oct, nov);
    expect(rows.find((r) => r.key === "coaches")!.pct).toBeNull();
  });
});

describe("monthlyBaseline and projectScenario", () => {
  const season = computeCashReport({ ...inputs, period: { kind: "all" } });

  it("averages over the months that have recorded money", () => {
    const base = monthlyBaseline(season);
    expect(base.monthsCount).toBe(2);
    expect(base.incomeDA).toBe(8000);
    expect(base.expensesDA).toBe(3000);
    expect(base.profitDA).toBe(5000);
  });

  it("returns zeros for an empty club", () => {
    const empty = computeCashReport({
      payments: [],
      equipmentSales: [],
      bordereaux: [],
      expenses: [],
      period: { kind: "all" },
      now: NOW,
    });
    expect(monthlyBaseline(empty).profitDA).toBe(0);
  });

  it("projects a scenario from the real baseline", () => {
    const base = monthlyBaseline(season);
    const r = projectScenario(base, {
      incomeChangePct: 10,
      poolChangePct: 0,
      coachChangePct: 50,
      billsChangePct: 0,
      extraIncomeDA: 1000,
    });
    expect(r.incomeDA).toBe(9800); // 8000 * 1.1 + 1000
    expect(r.expensesDA).toBe(4000); // coach 2000 * 1.5 + bills 1000
    expect(r.deltaProfitDA).toBe(r.profitDA - base.profitDA);
  });

  it("reports no progress value without a target", () => {
    expect(goalProgressPct(5000, 0)).toBeNull();
    expect(goalProgressPct(5000, 10000)).toBe(50);
  });
});

describe("buildMemberLedger", () => {
  const member = (over: Partial<FinanceMemberInput>): FinanceMemberInput => ({
    id: "m1",
    swimId: "S1",
    fullName: "Test Member",
    phone: "",
    category: "homme",
    level: "debutant",
    paymentStatus: "paid",
    notes: null,
    groupId: null,
    payments: [],
    ...over,
  });

  it("sums real payments and reports the last payment date", () => {
    const rows = buildMemberLedger([
      member({
        payments: [
          { amount: 4000, paidAt: "2026-09-02T10:00:00.000Z" },
          { amount: 3500, paidAt: "2026-10-02T10:00:00.000Z" },
        ],
      }),
    ]);
    expect(rows[0]).toMatchObject({ paidDA: 7500, paymentsCount: 2, lastPaidAt: "2026-10-02T10:00:00.000Z" });
  });

  it("never invents a debt for a member that is not linked to a payment", () => {
    const rows = buildMemberLedger([member({})]);
    expect(rows[0].debtDA).toBe(0);
    expect(rows[0].lastPaidAt).toBeNull();
  });
});
