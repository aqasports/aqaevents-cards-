import { describe, expect, it } from "vitest";
import { translate } from "../../members-mobile/src/i18n/translations";
import { formatMonths, moneyState } from "../../members-mobile/src/state/money";

const money = (leftDA: number) => ({ totalDA: 1000, paidDA: 1000 - leftDA, leftDA, startedDue: leftDA > 0, months: null, allPaidDA: 0, payments: [] });
const request = (kind: "payment" | "upgrade") => ({
  id: "r1", kind, method: "cash", amountDA: 1000, targetDuration: null, status: "pending" as const,
  note: null, decisionNote: null, createdAt: "2026-12-30T10:00:00Z", decidedAt: null,
});

describe("members-mobile money", () => {
  it("turns red only when money is left and no payment is being checked", () => {
    expect(moneyState({ money: money(1000), groupStatus: "accepted" })).toBe("due");
    expect(moneyState({ money: money(1000), groupStatus: "none" })).toBe("due");
    expect(moneyState({ money: money(1000), groupStatus: "accepted", pendingRequests: [request("payment")] })).toBe("pending");
    expect(moneyState({ money: money(1000), groupStatus: "accepted", pendingRequests: [request("upgrade")] })).toBe("due");
    expect(moneyState({ money: money(0), groupStatus: "accepted" })).toBe("paid");
  });

  it("shows nothing without an amount, on an older server, or before the group is accepted", () => {
    expect(moneyState({ money: null, groupStatus: "accepted" })).toBe("none");
    expect(moneyState({ groupStatus: "accepted" })).toBe("none");
    expect(moneyState({ money: money(1000), groupStatus: "proposed" })).toBe("none");
    expect(moneyState({ money: money(1000), groupStatus: "rejected" })).toBe("none");
  });

  it("names one month or the first and last", () => {
    const t = (key: string) => translate("fr", key);
    expect(formatMonths(t, { from: "2027-01", to: "2027-01" })).toBe("janvier 2027");
    expect(formatMonths(t, { from: "2026-10", to: "2027-01" })).toBe("octobre 2026 - janvier 2027");
  });
});
