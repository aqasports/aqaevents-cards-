import { describe, expect, it } from "vitest";
import type { MemberProgressResponse } from "../lib/member-contract";
import { formatAmount } from "../../members-mobile/src/i18n/format";
import { planReminders } from "../../members-mobile/src/notifications/reminder-plan";
import { absenceKey } from "../../members-mobile/src/state/sessions";

const at = (day: number, hour: number, minute = 0) => new Date(2027, 0, day, hour, minute);
const session = (start: Date) => ({
  startsAt: start.toISOString(),
  date: "2027-01-05",
  time: "17:00",
  location: "Bassin",
  groupName: "Groupe",
  coachName: null,
  coachId: null,
});
const progress = (upcoming: ReturnType<typeof session>[], validUntil: string | null = null) =>
  ({ swimmer: { id: "m1" }, upcoming, card: { validUntil } }) as unknown as MemberProgressResponse;

describe("members app reminders", () => {
  it("reminds 2 hours before, or the evening before an early session", () => {
    const plan = planReminders(progress([session(at(5, 17)), session(at(6, 9, 30))]), [], at(4, 12));
    expect(plan.map((r) => r.at)).toEqual([at(5, 15), at(5, 19)]);
  });

  it("skips what is past and a session the family said it will miss", () => {
    const missed = session(at(5, 17));
    expect(planReminders(progress([missed]), [absenceKey("m1", missed)], at(4, 12))).toEqual([]);
    expect(planReminders(progress([missed]), [], at(5, 15))).toEqual([]);
  });

  it("reminds once of the plan's end, 3 days before, across a month", () => {
    const plan = planReminders(progress([], "2027-02-02"), [], at(4, 12));
    expect(plan.map((r) => [r.kind, r.at])).toEqual([["renewal", at(30, 18)]]);
    expect(planReminders(progress([], "2027-01-05"), [], at(4, 12))).toEqual([]);
  });
});

describe("members app prices", () => {
  it("groups thousands with digits 0-9", () => {
    expect([950, 2800, 1234567].map(formatAmount)).toEqual(["950", "2\u00A0800", "1\u00A0234\u00A0567"]);
  });
});
