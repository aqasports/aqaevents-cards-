import { describe, it, expect } from "vitest";
import {
  tariffCredit,
  formulaToLevels,
  swimPriceFor,
  appendTermMarker,
  currentTerm,
  parseTermMarkers,
  termPaid,
  keepSystemTags,
} from "./swim-billing";
import {
  getStarterBillingCycles,
  getFormulaUpgradeOptions,
  getMemberTermLedger,
  getSuggestedRenewalStart,
  upgradeCredit,
  planRenewal,
  paymentStatusFor,
} from "./swim-subscription";
import { getMemberPaymentSituation } from "./swim-groups";
import { reconcileMemberAfterPaymentChange } from "./swim-payment-reconcile";
import { memberShares } from "./swim-finance-monthly";

const day = (iso: string) => new Date(`${iso}T12:00:00.000Z`);
const DEC_10 = day("2026-12-10");

function monthly(payments: Array<{ amount: number; notes?: string | null }>, notes = "") {
  return {
    category: "homme",
    formula: "G10",
    duration: "1m",
    priceDA: 7800,
    paymentStatus: "partial",
    groupId: "g1",
    notes,
    dateOfStart: day("2026-10-01"),
    subscriptionStart: day("2026-10-01"),
    payments,
  };
}

const paidMonth = (key: string, amount = 7800) => ({ amount, notes: `[MONTH:${key}]` });
const threeMonths = [paidMonth("2026-10"), paidMonth("2026-11"), paidMonth("2026-12")];

describe("price of the real groups", () => {
  it.each([
    [["G10", "G10"], "3m", 41600],
    [["G10", "G10"], "9m", 124500],
    [["G10", "MAX5"], "3m", 46400],
    [["G10", "MAX5"], "9m", 139000],
    [["G10", "G10", "G10"], "3m", 57500],
    [["G10", "G10", "G10"], "9m", 153000],
  ])("%s for %s costs %i", (levels, duration, price) => {
    expect(swimPriceFor({ category: "homme", levels, duration })).toBe(price);
  });

  it("reads the levels out of a formula name", () => {
    expect(formulaToLevels("2x G10 + MAX5 Silver (3m)")).toEqual(["G10", "G10", "MAX5"]);
    expect(formulaToLevels("G10 + MAX5")).toEqual(["G10", "MAX5"]);
    expect(formulaToLevels("Starter")).toEqual([]);
  });
});

describe("side pocket money toward a tariff", () => {
  it("counts a use and not a deposit", () => {
    expect(tariffCredit({ amount: 3900, notes: "[SIDE_POCKET_DEPOSIT:3900]" })).toBe(0);
    expect(tariffCredit({ amount: 0, notes: "[USED_SIDE_POCKET:3900] [MONTH:2026-12]" })).toBe(3900);
  });

  it("deposit 3900 then use 3900 shows 3900 paid, once", () => {
    const situation = getMemberPaymentSituation(
      {
        ...monthly([
          { amount: 3900, notes: "[SIDE_POCKET_DEPOSIT:3900]" },
          { amount: 0, notes: "[USED_SIDE_POCKET:3900] [MONTH:2026-10]" },
        ]),
      },
      day("2026-10-10")
    );
    expect(situation.totalPaid).toBe(3900);
    expect(situation.debt).toBe(3900);
  });
});

describe("upgrade (D4: start at the current paid month, deduct what was paid for it)", () => {
  it("credits only what was really paid for the current month", () => {
    const member = monthly([paidMonth("2026-10"), paidMonth("2026-11"), paidMonth("2026-12", 1000)]);
    const plan = upgradeCredit(member, DEC_10);
    expect(plan.credit).toBe(1000);
    expect(plan.priorDA).toBe(15600);
    expect(plan.start.toISOString().slice(0, 10)).toBe("2026-12-01");
    expect(plan.owed).toEqual([]);
  });

  it("credits a month already paid in advance", () => {
    const member = monthly([...threeMonths, { amount: 7800, notes: "[NEXT_MONTH:2027-01]" }]);
    expect(upgradeCredit(member, DEC_10).credit).toBe(15600);
  });

  it("names the earlier months still unpaid", () => {
    const member = monthly([paidMonth("2026-10"), paidMonth("2026-12")]);
    expect(upgradeCredit(member, DEC_10).owed.map((c) => c.monthKey)).toEqual(["2026-11"]);
  });

  it("credits nothing to a swimmer who paid nothing", () => {
    expect(upgradeCredit({ ...monthly([]), paymentStatus: "paid" }, DEC_10).credit).toBe(0);
  });

  it("offers the price of the swimmer's groups", () => {
    const member = {
      ...monthly([]),
      formula: "2x G10",
      groups: [
        { level: "G10", active: true },
        { level: "G10", active: true },
      ],
    };
    expect(getFormulaUpgradeOptions(member)[0]?.totalPriceDA).toBe(41600);
  });

  it("does not show paid when only old months were paid", () => {
    const upgraded = {
      ...monthly(threeMonths),
      formula: "G10",
      duration: "3m",
      priceDA: 21900,
      notes: appendTermMarker("", {
        start: "2026-12-01",
        priorDA: 15600,
        previousStart: "2026-10-01",
        recordedAt: 1,
      }),
    };
    expect(termPaid(upgraded.payments, upgraded.notes)).toBe(7800);
    expect(paymentStatusFor(upgraded, DEC_10)).toBe("partial");
    const situation = getMemberPaymentSituation(upgraded, DEC_10);
    expect(situation.effectivePaymentStatus).toBe("partial");
    expect(situation.debt).toBe(14100);
  });
});

describe("renewal", () => {
  const paid3m = {
    ...monthly([{ amount: 21900, notes: null }]),
    duration: "3m",
    priceDA: 21900,
  };

  it("a 3 month swimmer renewing monthly starts owing, old money does not count again", () => {
    const plan = planRenewal(paid3m, { start: day("2027-01-05"), duration: "1m", formula: "G10" }, day("2027-01-05"));
    if ("error" in plan) throw new Error(plan.error);
    expect(plan.subscriptionStart.toISOString().slice(0, 10)).toBe("2027-01-05");
    const after = {
      ...paid3m,
      duration: "1m",
      priceDA: 7800,
      notes: plan.notes,
      subscriptionStart: plan.subscriptionStart,
    };
    expect(getStarterBillingCycles(after, day("2027-01-05")).totalDebtDA).toBe(7800);
    expect(termPaid(after.payments, after.notes)).toBe(0);
  });

  it("a settled old debt does not follow a 3 month swimmer into a monthly plan", () => {
    const withDebt = { ...paid3m, priceDA: 25900, notes: "[DEBT:4000:Old season]", payments: [{ amount: 25900, notes: null }] };
    const plan = planRenewal(withDebt, { start: day("2027-01-05"), duration: "1m", formula: "G10" }, day("2027-01-05"));
    if ("error" in plan) throw new Error(plan.error);
    const after = { ...withDebt, groupId: "g1", duration: "1m", priceDA: 7800, notes: plan.notes, subscriptionStart: plan.subscriptionStart };
    expect(getMemberPaymentSituation(after, day("2027-01-05")).debt).toBe(7800);
  });

  it("refuses to drop a balance still owed on the current term", () => {
    const partly = { ...paid3m, payments: [{ amount: 10000, notes: null }] };
    const plan = planRenewal(partly, { start: day("2027-01-05"), duration: "3m", formula: "G10" }, day("2027-01-05"));
    expect("error" in plan && plan.error).toContain("11900");
  });

  it("monthly to monthly with an unpaid month keeps the start so the debt stays", () => {
    const member = monthly([paidMonth("2026-10")]);
    const plan = planRenewal(member, { start: day("2026-12-10"), duration: "1m", formula: "G10" }, DEC_10);
    if ("error" in plan) throw new Error(plan.error);
    expect(plan.subscriptionStart.toISOString().slice(0, 10)).toBe("2026-10-01");
    expect(currentTerm(plan.notes)).toBeNull();
  });

  it("does not move past months in the monthly accounts", () => {
    const before = monthly(threeMonths);
    const renewed = {
      ...before,
      subscriptionStart: day("2027-01-05"),
      notes: appendTermMarker("", {
        start: "2027-01-05",
        priorDA: 23400,
        previousStart: "2026-10-01",
        recordedAt: 1,
      }),
    };
    const months = (m: typeof before) =>
      memberShares(m as never, DEC_10).shares.map((s) => `${s.monthKey}:${s.receivedDA}`);
    expect(months(renewed)).toEqual(months(before));
  });
});

describe("correcting or deleting payments", () => {
  const base = {
    category: "homme",
    formula: "G10",
    priceDA: 21900,
    paymentStatus: "partial",
    dateOfStart: day("2026-10-01"),
  };

  it("deleting a pocket payment gives the money back to the pocket", () => {
    const used = {
      id: "p1",
      amount: 0,
      method: "cash",
      notes: "[USED_SIDE_POCKET:3900]",
      paidAt: day("2026-12-01"),
    };
    const result = reconcileMemberAfterPaymentChange({
      member: { ...base, duration: "3m", notes: "[SIDE_POCKET:100]" },
      oldPayment: used,
      updatedPayment: null,
      otherPayments: [],
    });
    expect(result.notes).toContain("[SIDE_POCKET:4000]");
    expect(result.paymentStatus).toBe("unpaid");
  });

  it("deleting an upgrade payment restores the start and removes the term", () => {
    const upgradeAt = day("2026-12-10").getTime();
    const result = reconcileMemberAfterPaymentChange({
      member: {
        ...base,
        duration: "3m",
        notes: appendTermMarker("", {
          start: "2026-12-01",
          priorDA: 15600,
          previousStart: "2026-10-01",
          recordedAt: upgradeAt,
        }),
        subscriptionStart: day("2026-12-01"),
      },
      oldPayment: {
        id: "up",
        amount: 14100,
        method: "cash",
        notes: "[UPGRADE:3m]",
        paidAt: new Date(upgradeAt),
        createdAt: new Date(upgradeAt),
      },
      updatedPayment: null,
      otherPayments: threeMonths.map((p, i) => ({ ...p, id: `m${i}`, method: "cash", paidAt: day("2026-10-01") })),
    });
    expect(result.duration).toBe("1m");
    expect(result.subscriptionStart?.toISOString().slice(0, 10)).toBe("2026-10-01");
    expect(currentTerm(result.notes)).toBeNull();
  });

  it("deleting a payment from before the term does not change what the term has received", () => {
    const old = {
      id: "old",
      amount: 7800,
      method: "cash",
      notes: "[MONTH:2026-10]",
      paidAt: day("2026-10-01"),
      createdAt: day("2026-10-01"),
    };
    const fresh = { id: "new", amount: 5000, method: "cash", notes: null, paidAt: day("2026-12-12") };
    const result = reconcileMemberAfterPaymentChange({
      member: {
        ...base,
        duration: "3m",
        notes: appendTermMarker("", {
          start: "2026-12-01",
          priorDA: 7800,
          previousStart: "2026-10-01",
          recordedAt: day("2026-12-10").getTime(),
        }),
      },
      oldPayment: old,
      updatedPayment: null,
      otherPayments: [fresh],
    });
    expect(termPaid([fresh], result.notes)).toBe(5000);
  });
});

describe("hand edited notes", () => {
  it("keeps the stored money tags whatever the screen sends back", () => {
    const merged = keepSystemTags(
      "Called the father | [SIDE_POCKET:9999] | [DEBT:500]",
      "Old | [SIDE_POCKET:100] | [TERM:2026-12-01:5:2026-10-01:7]"
    );
    expect(merged).toContain("Called the father");
    expect(merged).toContain("[DEBT:500]");
    expect(merged).toContain("[SIDE_POCKET:100]");
    expect(merged).toContain("[TERM:2026-12-01:5:2026-10-01:7]");
    expect(merged).not.toContain("9999");
  });
});

describe("high formulas (3m, 6m, 9m): upgrades, term ledger, and enriched monthly shares", () => {
  it("filters upgrade options strictly above current tier and computes real bundle savings", () => {
    const silver3m = {
      category: "homme",
      formula: "G10 Silver (3m)",
      duration: "3m",
      priceDA: 21900,
      subscriptionStart: day("2026-10-01"),
      subscriptionEnd: day("2026-12-29"),
      payments: [{ amount: 21900 }],
      groups: [{ level: "G10", active: true }],
    };
    const from3m = getFormulaUpgradeOptions(silver3m, day("2026-11-10"));
    expect(from3m.map((o) => o.targetDuration)).toEqual(["6m", "9m"]);
    expect(from3m[0]).toMatchObject({
      totalPriceDA: 43500,
      currentPaidDA: 21900,
      complementDA: 21600,
      // 7800 * 6 - 43500 = 3300 (never 21900 * 6 - 43500)
      savingsDA: 3300,
    });
    expect(from3m[1]).toMatchObject({
      totalPriceDA: 65200,
      currentPaidDA: 21900,
      complementDA: 43300,
      savingsDA: 5000,
    });

    const gold6m = { ...silver3m, duration: "6m", formula: "G10 Gold (6m)", priceDA: 43500 };
    expect(getFormulaUpgradeOptions(gold6m, day("2026-11-10")).map((o) => o.targetDuration)).toEqual(["9m"]);

    const diamond9m = { ...silver3m, duration: "9m", formula: "G10 Diamond (9m)", priceDA: 65200 };
    expect(getFormulaUpgradeOptions(diamond9m, day("2026-11-10"))).toEqual([]);

    const apnea = { ...silver3m, category: "apnea" };
    expect(getFormulaUpgradeOptions(apnea, day("2026-11-10"))).toEqual([]);
  });

  it("suggests day-after-end for continuous renewal and today after a break", () => {
    expect(getSuggestedRenewalStart(day("2026-12-29"), day("2026-12-26")).toISOString().slice(0, 10)).toBe("2026-12-30");
    expect(getSuggestedRenewalStart(day("2026-12-29"), day("2027-01-05")).toISOString().slice(0, 10)).toBe("2026-12-30");
    expect(getSuggestedRenewalStart(day("2026-12-29"), day("2027-02-01")).toISOString().slice(0, 10)).toBe("2027-02-01");
  });

  it("encodes and parses enriched [TERM] markers and builds chronological term ledger", () => {
    const t1 = day("2026-12-28").getTime();
    const notes = appendTermMarker("", {
      start: "2026-12-30",
      priorDA: 21900,
      previousStart: "2026-10-01",
      recordedAt: t1,
      previousDuration: "3m",
      previousPriceDA: 21900,
      previousEnd: "2026-12-29",
      kind: "renewal",
    });

    const parsed = parseTermMarkers(notes);
    expect(parsed[0]).toMatchObject({
      start: "2026-12-30",
      priorDA: 21900,
      previousStart: "2026-10-01",
      previousDuration: "3m",
      previousPriceDA: 21900,
      previousEnd: "2026-12-29",
      kind: "renewal",
    });

    const ledger = getMemberTermLedger(
      {
        formula: "G10 Gold (6m)",
        duration: "6m",
        priceDA: 43500,
        paymentStatus: "partial",
        notes,
        subscriptionStart: day("2026-12-30"),
        subscriptionEnd: day("2027-08-03"),
        payments: [
          { amount: 21900, notes: null },
          { amount: 15000, notes: "[RENEWAL:6m]" },
        ],
      },
      day("2027-01-10")
    );
    expect(ledger.terms).toHaveLength(2);
    expect(ledger.terms[0]).toMatchObject({
      index: 1,
      isCurrent: false,
      duration: "3m",
      tariffDA: 21900,
      paidDA: 21900,
      debtDA: 0,
      status: "paid",
    });
    expect(ledger.terms[1]).toMatchObject({
      index: 2,
      isCurrent: true,
      kind: "renewal",
      duration: "6m",
      tariffDA: 43500,
      paidDA: 15000,
      debtDA: 28500,
      status: "partial",
    });
    expect(ledger.lifetimePaidDA).toBe(36900);
    expect(ledger.priorTermsPaidDA).toBe(21900);
  });

  it("computes assigned 3m/6m/9m current term debt without leaking prior term payments", () => {
    const renNotes = appendTermMarker("", {
      start: "2026-12-30",
      priorDA: 21900,
      previousStart: "2026-10-01",
      recordedAt: day("2026-12-28").getTime(),
      previousDuration: "3m",
      previousPriceDA: 21900,
      previousEnd: "2026-12-29",
      kind: "renewal",
    });
    const sit = getMemberPaymentSituation(
      {
        groupId: "g1",
        duration: "6m",
        formula: "G10 Gold (6m)",
        priceDA: 43500,
        notes: renNotes,
        paymentStatus: "partial",
        payments: [{ amount: 21900 }, { amount: 15000, notes: "[RENEWAL:6m]" }],
      },
      day("2027-01-10")
    );
    expect(sit.totalPaid).toBe(15000);
    expect(sit.debt).toBe(28500);
    expect(sit.hasDebt).toBe(true);
    expect(sit.effectivePaymentStatus).toBe("partial");
  });

  it("reconstructs exact monthly shares across Starter -> 3m upgrade and 3m -> 6m renewal", () => {
    const upgNotes = appendTermMarker("", {
      start: "2026-12-01",
      priorDA: 15600,
      previousStart: "2026-10-01",
      recordedAt: day("2026-12-05").getTime(),
      previousDuration: "1m",
      previousPriceDA: 7800,
      previousEnd: "2026-11-30",
      kind: "upgrade",
    });
    const upgraded = {
      id: "m-upg",
      swimId: "SWM-UPG",
      fullName: "Starter Upgraded",
      phone: "",
      category: "homme",
      level: "new_aqa",
      formula: "G10 Silver (3m)",
      duration: "3m",
      priceDA: 21900,
      paymentStatus: "paid" as const,
      groupId: "g1",
      notes: upgNotes,
      dateOfStart: "2026-10-01T00:00:00.000Z",
      subscriptionStart: "2026-12-01T00:00:00.000Z",
      payments: [
        { amount: 7800, notes: "[MONTH:2026-10]", paidAt: "2026-10-02T10:00:00.000Z" },
        { amount: 7800, notes: "[MONTH:2026-11]", paidAt: "2026-11-02T10:00:00.000Z" },
        { amount: 7800, notes: "[MONTH:2026-12]", paidAt: "2026-12-02T10:00:00.000Z" },
        { amount: 14100, notes: "[UPGRADE:3m]", paidAt: "2026-12-05T10:00:00.000Z" },
      ],
    };
    const upgShares = memberShares(upgraded, day("2027-02-15")).shares;
    const totalReceived = upgShares.reduce((sum, s) => sum + s.receivedDA, 0);
    // Every single dinar accounted for: 7800 + 7800 + 21900 = 37500 DA (zero dropped!)
    expect(totalReceived).toBe(37500);
    expect(upgShares.find((s) => s.monthKey === "2026-10")?.receivedDA).toBe(7800);
    expect(upgShares.find((s) => s.monthKey === "2026-11")?.receivedDA).toBe(7800);
    expect(upgShares.find((s) => s.monthKey === "2026-12")?.receivedDA).toBe(7300);
    expect(upgShares.find((s) => s.monthKey === "2027-01")?.receivedDA).toBe(7300);
    expect(upgShares.find((s) => s.monthKey === "2027-02")?.receivedDA).toBe(7300);

    // Silver 3m (21,900 paid) renewed into Gold 6m (43,500, partial 15,000 paid)
    const renNotes = appendTermMarker("", {
      start: "2027-01-01",
      priorDA: 21900,
      previousStart: "2026-10-01",
      recordedAt: day("2026-12-30").getTime(),
      previousDuration: "3m",
      previousPriceDA: 21900,
      previousEnd: "2026-12-29",
      kind: "renewal",
    });
    const renewed = {
      ...upgraded,
      formula: "G10 Gold (6m)",
      duration: "6m",
      priceDA: 43500,
      paymentStatus: "partial" as const,
      notes: renNotes,
      subscriptionStart: "2027-01-01T00:00:00.000Z",
      payments: [
        { amount: 21900, notes: null, paidAt: "2026-10-02T10:00:00.000Z" },
        { amount: 15000, notes: "[RENEWAL:6m]", paidAt: "2026-12-30T10:00:00.000Z" },
      ],
    };
    const renShares = memberShares(renewed, day("2027-02-15")).shares;
    expect(renShares.reduce((sum, s) => sum + s.receivedDA, 0)).toBe(36900);
    expect(renShares.reduce((sum, s) => sum + s.waitingDA, 0)).toBe(28500);
    expect(renShares.find((s) => s.monthKey === "2026-10")).toEqual({
      monthKey: "2026-10",
      receivedDA: 7300,
      waitingDA: 0,
    });
    expect(renShares.find((s) => s.monthKey === "2027-01")).toEqual({
      monthKey: "2027-01",
      receivedDA: 2500,
      waitingDA: 4750,
    });
  });
});
