import { describe, expect, it } from "vitest";
import { buildMemberMoney, buildMemberUpgrade, isMemberRequestApplied, moneyStatus, type MoneyMember } from "@/lib/member-money";
import { getMemberPaymentSituation } from "@/lib/swim-groups";
import { memberRequestCreateSchema } from "@/lib/member-contract";

const pay = (amount: number, date: string, notes: string | null = null) => ({
  id: `p_${date}_${amount}`,
  amount,
  method: "cash",
  notes,
  paidAt: new Date(`${date}T10:00:00Z`),
  createdAt: new Date(`${date}T10:00:00Z`),
});
type Row = ReturnType<typeof pay>;

function member(overrides: Partial<MoneyMember> & { payments?: Row[] } = {}) {
  return {
    category: "homme",
    groupId: "g1",
    group: { id: "g1", active: true },
    formula: "G10 Starter (1m)",
    duration: "1m",
    priceDA: 1000,
    paymentStatus: "unpaid",
    dateOfStart: new Date("2026-10-01T00:00:00Z"),
    subscriptionStart: new Date("2026-10-01T00:00:00Z"),
    subscriptionEnd: null,
    notes: null,
    payments: [] as Row[],
    ...overrides,
  };
}
const midDecember = new Date("2026-12-10T12:00:00Z");
const endDecember = new Date("2026-12-31T12:00:00Z");

describe("buildMemberMoney", () => {
  it("adds up the season of a monthly swimmer", () => {
    const m = member({ payments: [pay(1000, "2026-10-02"), pay(1000, "2026-11-02")] });
    const money = buildMemberMoney(m, midDecember)!;
    expect(money).toMatchObject({ totalDA: 3000, paidDA: 2000, leftDA: 1000, allPaidDA: 2000 });
    expect(money.months).toEqual({ from: "2026-10", to: "2026-12" });
    expect(moneyStatus(money)).toBe("partial");
  });

  it("asks for next month from the 25th, as the ERP does", () => {
    const months = [pay(1000, "2026-10-02"), pay(1000, "2026-11-02"), pay(1000, "2026-12-02")];
    expect(buildMemberMoney(member({ payments: months }), midDecember)!.leftDA).toBe(0);
    const late = buildMemberMoney(member({ payments: months }), endDecember)!;
    expect(late).toMatchObject({ totalDA: 4000, paidDA: 3000, leftDA: 1000 });
    expect(late.months!.to).toBe("2027-01");
    // January has not started: no alert in the app yet, then one from 1 January.
    expect(late.startedDue).toBe(false);
    expect(buildMemberMoney(member({ payments: months }), new Date("2027-01-01T12:00:00Z"))!.startedDue).toBe(true);
    expect(buildMemberMoney(member({ payments: months.slice(0, 2) }), midDecember)!.startedDue).toBe(true);
    expect(buildMemberMoney(member({ payments: months }), midDecember)!.startedDue).toBe(false);
  });

  it("shows only the month the ERP claims when older months miss money too", () => {
    const money = buildMemberMoney(member(), endDecember)!;
    expect(money).toMatchObject({ totalDA: 1000, paidDA: 0, leftDA: 1000, months: { from: "2027-01", to: "2027-01" }, startedDue: true });
  });

  it("never contradicts the ERP and always adds up", () => {
    const cases = [
      member(),
      member({ payments: [pay(400, "2026-12-01")] }),
      member({ payments: [pay(1000, "2026-12-26", "[NEXT_MONTH:2027-01]")] }),
      member({ duration: "3m", formula: "G10 Silver (3m)", priceDA: 2500, payments: [pay(900, "2026-10-02")] }),
      member({ duration: "6m", formula: "G10 Gold (6m)", priceDA: 5000, payments: [pay(6000, "2026-10-02")] }),
      member({ notes: "[DEBT:300]", payments: [pay(1000, "2026-10-02")] }),
    ];
    for (const m of cases) {
      for (const now of [midDecember, endDecember]) {
        const money = buildMemberMoney(m, now)!;
        expect(money.paidDA + money.leftDA).toBe(money.totalDA);
        expect(money.leftDA).toBe(getMemberPaymentSituation(m, now).debt);
      }
    }
  });

  it("leaves out money of the plan before an upgrade", () => {
    const m = member({
      duration: "3m",
      formula: "G10 Silver (3m)",
      priceDA: 2500,
      notes: "[TERM:2026-12-01:2000:2026-10-01:1796000000000]",
      payments: [pay(1000, "2026-10-02"), pay(1000, "2026-11-02"), pay(1500, "2026-12-02")],
    });
    expect(buildMemberMoney(m, midDecember)).toMatchObject({ totalDA: 2500, paidDA: 1500, leftDA: 1000, allPaidDA: 3500 });
  });

  it("gives no amount without a recorded price, a group, or a known payment", () => {
    expect(buildMemberMoney(member({ priceDA: 0 }), endDecember)).toBeNull();
    expect(buildMemberMoney(member({ groupId: null, group: null }), endDecember)).toBeNull();
    expect(buildMemberMoney(member({ duration: "3m", formula: "G10 Silver (3m)", paymentStatus: "paid" }), midDecember)).toBeNull();
  });

  it("uses the packs for freediving", () => {
    const packs = [{ sessionsTotal: 4, priceDA: 800, withFins: false }];
    const m = member({ category: "apnea", groupId: null, group: null, priceDA: 0, apneaPacks: packs, payments: [pay(300, "2026-12-01")] });
    expect(buildMemberMoney(m, midDecember)).toMatchObject({ totalDA: 800, paidDA: 300, leftDA: 500, months: null });
  });

  it("returns payments without their notes", () => {
    const m = member({ payments: [pay(1000, "2026-10-02", "[MONTH:2026-10] texte interne"), pay(0, "2026-11-02", "[USED_SIDE_POCKET:1000]")] });
    const money = buildMemberMoney(m, midDecember)!;
    expect(money.payments).toEqual([{ id: "p_2026-10-02_1000", amountDA: 1000, method: "cash", date: "2026-10-02T10:00:00.000Z" }]);
  });
});

describe("buildMemberUpgrade", () => {
  const groups = [{ id: "g1", level: "G10", active: true }];

  it("offers only longer plans, less what is already paid", () => {
    const paidAll = [pay(1000, "2026-12-02", "[MONTH:2026-12]"), pay(1000, "2026-10-02"), pay(1000, "2026-11-02")];
    const up = buildMemberUpgrade({ ...member({ payments: paidAll }), groups }, midDecember);
    expect(up.settleFirst).toEqual([]);
    expect(up.options.map((o) => [o.duration, o.tier])).toEqual([["3m", "silver"], ["6m", "gold"], ["9m", "diamond"]]);
    for (const o of up.options) expect(o.paidDA + o.leftDA).toBe(o.totalDA);
    expect(up.options[0]!.paidDA).toBe(1000);

    const gold = member({ duration: "6m", formula: "G10 Gold (6m)", priceDA: 5000 });
    expect(buildMemberUpgrade({ ...gold, groups }, midDecember).options.map((o) => o.duration)).toEqual(["9m"]);
  });

  it("names the months to settle first", () => {
    expect(buildMemberUpgrade({ ...member(), groups }, midDecember).settleFirst).toEqual(["2026-10", "2026-11"]);
  });

  it("offers nothing for freediving, without a price or without a group", () => {
    for (const m of [member({ category: "apnea" }), member({ priceDA: 0 }), member({ groupId: null, group: null })]) {
      expect(buildMemberUpgrade({ ...m, groups: [] }, midDecember).options).toEqual([]);
    }
  });
});

describe("isMemberRequestApplied", () => {
  const asked = new Date("2026-12-10T12:00:00Z");
  const payment = { kind: "payment", targetDuration: null, createdAt: asked };

  it("needs money recorded since the request, or nothing left to pay", () => {
    expect(isMemberRequestApplied(payment, member(), asked)).toBe(false);
    expect(isMemberRequestApplied(payment, member({ payments: [pay(500, "2026-12-01")] }), asked)).toBe(false);
    expect(isMemberRequestApplied(payment, member({ payments: [pay(500, "2026-12-11")] }), asked)).toBe(true);
    expect(isMemberRequestApplied(payment, member({ payments: [pay(3000, "2026-12-01")] }), asked)).toBe(true);
  });

  it("needs the new plan on the swimmer, even when nothing was left to pay", () => {
    const upgrade = { kind: "upgrade", targetDuration: "6m", createdAt: asked };
    expect(isMemberRequestApplied(upgrade, member({ payments: [pay(9000, "2026-12-11")] }), asked)).toBe(false);
    expect(isMemberRequestApplied(upgrade, member({ duration: "6m" }), asked)).toBe(true);
  });
});

describe("memberRequestCreateSchema", () => {
  it("refuses other methods, amounts that are not whole, and a price for an upgrade", () => {
    const ok = { kind: "payment", method: "cash", amountDA: 500 };
    expect(memberRequestCreateSchema.safeParse(ok).success).toBe(true);
    for (const bad of [{ method: "card" }, { amountDA: 0 }, { amountDA: -5 }, { amountDA: 10.5 }]) {
      expect(memberRequestCreateSchema.safeParse({ ...ok, ...bad }).success).toBe(false);
    }
    expect(memberRequestCreateSchema.parse({ kind: "upgrade", duration: "6m", method: "cash", amountDA: 1 })).not.toHaveProperty("amountDA");
  });
});
