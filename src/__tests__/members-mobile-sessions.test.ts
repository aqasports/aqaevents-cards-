import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { formatChatStamp, formatDate, formatLongDate } from "../../members-mobile/src/i18n/format";
import { translate } from "../../members-mobile/src/i18n/translations";
import { daysUntil, nextSession, slotOrder } from "../../members-mobile/src/state/sessions";

const session = (startsAt: string) => ({
  startsAt,
  date: startsAt.slice(0, 10),
  time: "10:00",
  location: "Bassin",
  groupName: "Groupe",
  coachName: null,
  coachId: null,
});

describe("members app next session", () => {
  const list = [session("2027-01-02T09:00:00.000Z"), session("2027-01-05T17:00:00.000Z")];

  it("keeps a session until it ends, then moves to the next one without a new reply", () => {
    expect(nextSession(list, new Date("2027-01-02T09:59:00Z"))).toBe(list[0]);
    expect(nextSession(list, new Date("2027-01-02T10:00:00Z"))).toBe(list[1]);
    expect(nextSession(list, new Date("2027-01-06T10:00:00Z"))).toBeNull();
    expect(nextSession(undefined, new Date())).toBeNull();
  });

  it("counts whole days, whatever the hour", () => {
    expect(daysUntil("2027-01-02", new Date(2026, 11, 30, 23, 50))).toBe(3);
    expect(daysUntil("2027-01-02", new Date(2027, 0, 2, 0, 5))).toBe(0);
    expect(daysUntil("2027-01-02", new Date(2027, 0, 3, 8, 0))).toBe(-1);
  });
});

describe("members app group list", () => {
  const slot = (day: "monday" | "tuesday" | "sunday" | null, time: string) => ({ day, time, location: "Bassin" });

  it("orders by day of the week, then by hour, with undated groups last", () => {
    const groups = [[slot(null, "06:00")], [], [slot("tuesday", "10:00")], [slot("tuesday", "7:00")], [slot("sunday", "09:00"), slot("monday", "18:00")]];
    const sorted = [...groups].sort((a, b) => slotOrder(a, null).localeCompare(slotOrder(b, null)));
    expect(sorted).toEqual([groups[4], groups[3], groups[2], groups[0], groups[1]]);
  });

  it("uses the session of the chosen day", () => {
    const both = [slot("monday", "18:00"), slot("sunday", "09:00")];
    expect(slotOrder(both, "sunday") > slotOrder([slot("sunday", "08:00")], "sunday")).toBe(true);
  });
});

describe("members app pages opened from the header", () => {
  it("are hidden from the tab bar without href: null, which made them jump back to Home", () => {
    const layout = readFileSync("members-mobile/app/(tabs)/_layout.tsx", "utf8");
    expect(layout).not.toMatch(/options=\{\{\s*href: null/);
  });
});

describe("members app long dates", () => {
  it("uses the app language, Algerian month names and digits 0-9", () => {
    const t = (locale: "fr" | "en" | "ar") => (key: string, p?: Record<string, string | number>) => translate(locale, key, p);
    expect(formatLongDate(t("fr"), "2027-01-02", "weekday")).toBe("Samedi 2 janvier");
    expect(formatLongDate(t("fr"), "2027-05-01", "year")).toBe("1er mai 2027");
    expect(formatLongDate(t("ar"), "2027-01-02", "weekday")).toBe("السبت 2 جانفي");
    expect(formatLongDate(t("en"), "2026-12-20T10:00:00.000Z", "year")).toBe("20 December 2026");
  });

  it("uses the phone's day for a date-time, so the day and the hour agree just after midnight", () => {
    const now = new Date(2026, 11, 30, 18, 0);
    const at = (...parts: [number, number, number, number, number]) => new Date(...parts).toISOString();
    expect(formatDate(at(2026, 11, 30, 0, 30))).toBe("30/12/2026");
    expect(formatDate("2026-12-30")).toBe("30/12/2026");
    expect(formatChatStamp(at(2026, 11, 30, 0, 30), now)).toBe("00:30");
    expect(formatChatStamp(at(2026, 10, 18, 14, 5), now)).toBe("18/11 14:05");
    expect(formatChatStamp(at(2025, 10, 18, 14, 5), now)).toBe("18/11/2025 14:05");
  });
});
