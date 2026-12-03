import { describe, expect, it } from "vitest";
import { computeSwimMonthlyReport, memberShares, poolServiceMonthKey } from "./swim-finance-monthly";
import type { FinanceMemberInput, SwimCustomExpense } from "./swim-finance";
import type { PoolBordereau } from "./swim-pool-dispatch";

const now = new Date("2026-11-10T10:00:00.000Z");
const month = (monthKey: string) => ({ kind: "month" as const, monthKey });
const season = { kind: "all" as const };

function member(over: Partial<FinanceMemberInput>): FinanceMemberInput {
  return {
    id: "m1",
    swimId: "SWM-1",
    fullName: "A",
    phone: "",
    category: "homme",
    level: "beginner",
    formula: "G10",
    duration: "3m",
    priceDA: 3000,
    paymentStatus: "unpaid",
    notes: null,
    groupId: "g1",
    dateOfStart: "2026-10-15T00:00:00.000Z",
    payments: [],
    ...over,
  };
}

const paid = (amount: number, paidAt = "2026-10-15T00:00:00.000Z") => ({ id: "p", amount, method: "cash", paidAt });

function bordereau(over: Partial<PoolBordereau>): PoolBordereau {
  return {
    id: "b1",
    title: "Piscine",
    referenceNumber: "n:1",
    date: "03/11/2026",
    month: "Octobre",
    year: "2026",
    poolId: "azal",
    memberIds: ["m1"],
    customRows: [],
    paymentStatus: "paid",
    paidAt: "2026-11-03T09:00:00.000Z",
    paidSnapshot: [{ memberId: "m1", swimId: "SWM-1", month: "Octobre", billingMode: "monthly", priceDA: 500 }],
    createdAt: "2026-10-01T00:00:00.000Z",
    updatedAt: "2026-11-03T09:00:00.000Z",
    ...over,
  };
}

const report = (over: Partial<Parameters<typeof computeSwimMonthlyReport>[0]>) =>
  computeSwimMonthlyReport({ members: [], bordereaux: [], expenses: [], period: season, now, ...over });

describe("memberShares", () => {
  it("splits a 3 month subscription into 3 equal months, received and waited", () => {
    const { shares } = memberShares(member({ payments: [paid(1500)] }), now);
    expect(shares).toEqual([
      { monthKey: "2026-10", receivedDA: 500, waitingDA: 500 },
      { monthKey: "2026-11", receivedDA: 500, waitingDA: 500 },
      { monthKey: "2026-12", receivedDA: 500, waitingDA: 500 },
    ]);
  });

  it("keeps the total exact when the price does not divide", () => {
    const { shares } = memberShares(member({ priceDA: 1000 }), now);
    expect(shares.reduce((s, x) => s + x.waitingDA, 0)).toBe(1000);
  });

  it("counts a Starter month received and the next one waited", () => {
    const starter = member({ duration: "1m", priceDA: 800, payments: [paid(800)] });
    expect(memberShares(starter, now).shares).toEqual([
      { monthKey: "2026-10", receivedDA: 800, waitingDA: 0 },
      { monthKey: "2026-11", receivedDA: 0, waitingDA: 800 },
    ]);
  });

  it("drops waited money, not received money, once the swimmer leaves the group", () => {
    const gone = member({ groupId: null, payments: [paid(1500)] });
    expect(memberShares(gone, now).shares.map((s) => [s.receivedDA, s.waitingDA])).toEqual([
      [500, 0],
      [500, 0],
      [500, 0],
    ]);
  });

  it("does not turn a 'paid' flag without a payment into received money", () => {
    const flagged = member({ duration: "1m", paymentStatus: "paid" });
    const r = memberShares(flagged, now);
    expect(r.issue).toBe("MEMBER_PAID_NO_RECORD");
    expect(r.shares.every((s) => s.receivedDA === 0)).toBe(true);
  });

  it("counts 0 and warns when the price or the formula is missing", () => {
    expect(memberShares(member({ duration: "1m", priceDA: 0 }), now)).toEqual({ shares: [], issue: "MEMBER_NO_PRICE" });
    expect(memberShares(member({ duration: "x" }), now)).toEqual({ shares: [], issue: "MEMBER_UNKNOWN_FORMULA" });
  });
});

describe("renewals: only a new payment is recorded", () => {
  const later = new Date("2027-03-10T10:00:00.000Z");
  const pay = (amount: number, paidAt: string, notes?: string) => ({ ...paid(amount, paidAt), notes });
  const received = (payments: ReturnType<typeof pay>[], over: Partial<FinanceMemberInput> = {}) =>
    Object.fromEntries(
      memberShares(member({ payments, ...over }), later).shares.map((s) => [s.monthKey, [s.receivedDA, s.waitingDA]])
    );
  const first = pay(3000, "2026-10-15T00:00:00.000Z");

  it("starts the next period after the previous one, even when paid early", () => {
    const r = received([first, pay(3000, "2026-12-20T00:00:00.000Z")]);
    expect(r["2026-12"]).toEqual([1000, 0]);
    expect(r["2027-01"]).toEqual([1000, 0]);
    expect(r["2027-03"]).toEqual([1000, 0]);
  });

  it("starts in the payment month after a break, or the tagged month", () => {
    expect(Object.keys(received([first, pay(3000, "2027-03-02T00:00:00.000Z")]))).not.toContain("2027-01");
    const tagged = received([first, pay(3000, "2027-03-02T00:00:00.000Z", "[NEXT_MONTH:2027-02]")]);
    expect(tagged["2027-02"]).toEqual([1000, 0]);
  });

  it("shows the rest of a partly paid renewal as waited, only while in a group", () => {
    const payments = [first, pay(900, "2027-01-05T00:00:00.000Z")];
    expect(received(payments)["2027-01"]).toEqual([300, 700]);
    expect(received(payments, { groupId: null })["2027-01"]).toEqual([300, 0]);
  });

  it("does not guess an unpaid renewal, it warns", () => {
    const r = memberShares(member({ payments: [first] }), later);
    expect(r.shares).toHaveLength(3);
    expect(r.issue).toBe("MEMBER_RENEWAL_UNPAID");
  });

  it("does not turn money paid before an upgrade into a renewal", () => {
    const r = received([
      pay(800, "2026-10-01T00:00:00.000Z"),
      pay(800, "2026-11-01T00:00:00.000Z"),
      pay(2200, "2026-12-01T00:00:00.000Z", "[UPGRADE:3m]"),
    ]);
    expect(Object.keys(r)).toEqual(["2026-10", "2026-11", "2026-12"]);
  });
});

describe("pool", () => {
  it("counts a confirmed bordereau in the month it covers, not the day it was confirmed", () => {
    const b = [bordereau({})];
    expect(report({ bordereaux: b, period: month("2026-10") }).poolDA).toBe(500);
    expect(report({ bordereaux: b, period: month("2026-11") }).poolDA).toBe(0);
  });

  it("ignores an unconfirmed bordereau and says so", () => {
    const r = report({ bordereaux: [bordereau({ paymentStatus: "unpaid" })] });
    expect(r.poolDA).toBe(0);
    expect(r.warnings).toContainEqual({ code: "POOL_UNPAID_BORDEREAUX", count: 1 });
  });

  it("moves a January line of a December bordereau to the next year", () => {
    expect(poolServiceMonthKey("Janvier", { month: "Décembre", year: "2026" })).toBe("2027-01");
  });
});

describe("computeSwimMonthlyReport", () => {
  const expense = (over: Partial<SwimCustomExpense>): SwimCustomExpense => ({
    id: "e",
    label: "Coach",
    category: "coach",
    department: "sports",
    amountDA: 200,
    date: "2026-10-01",
    monthKey: "2026-10",
    recurring: false,
    status: "paid",
    ...over,
  });

  it("is share minus coach, confirmed pool and every added expense of that month", () => {
    const r = report({
      members: [member({})],
      bordereaux: [bordereau({})],
      expenses: [expense({}), expense({ id: "x", category: "admin", amountDA: 100, status: "pending" })],
      period: month("2026-10"),
    });
    expect(r.subscriptionsDA).toBe(1000);
    expect(r.waitingDA).toBe(1000);
    expect(r.profitDA).toBe(1000 - 500 - 200 - 100);
  });

  it("counts a coach entry only in its own month", () => {
    expect(report({ expenses: [expense({})], period: month("2026-11") }).coachDA).toBe(0);
  });

  it("stops the season at the current month and lists later months apart", () => {
    const r = report({ members: [member({})] });
    expect(r.subscriptionsDA).toBe(2000);
    expect(r.months.map((m) => m.monthKey)).toEqual(["2026-10", "2026-11"]);
    expect(r.futureMonths).toEqual(["2026-12"]);
  });
});
