import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));

import { buildMemberCard, memberGroupStatus, upcomingSessions, type SessionGroup } from "@/lib/member-home";
import { isDateExcluded } from "@/lib/swim-sessions";
import { DEFAULT_EXCLUDED_PERIODS } from "@/lib/swim-subscription";

const coaches = [
  { id: "co_1", name: "Amine Test" },
  { id: "co_2", name: "Samir Test" },
];

function group(overrides: Partial<SessionGroup> = {}): SessionGroup {
  return {
    id: "grp_1",
    name: "Crawl B",
    schedule: "Samedi 10:00 + Mardi 18:00 · Azal",
    active: true,
    coachName: null,
    staff: [
      { coachId: "co_1", role: "assistant" },
      { coachId: "co_2", role: "lead" },
    ],
    ...overrides,
  };
}

// Wednesday 30 December 2026.
const now = new Date("2026-12-30T12:00:00Z");
const dates = (list: ReturnType<typeof upcomingSessions>) => list.map((s) => `${s.date} ${s.time}`);

afterEach(() => vi.unstubAllEnvs());

describe("upcomingSessions", () => {
  it("lists the next sessions in order, in Algiers time, with the lead coach", () => {
    const list = upcomingSessions({ groups: [group()], cancelled: [], coaches, now });
    expect(dates(list).slice(0, 3)).toEqual(["2027-01-02 10:00", "2027-01-05 18:00", "2027-01-09 10:00"]);
    expect(list[0]).toMatchObject({
      startsAt: "2027-01-02T09:00:00.000Z",
      location: "Azal",
      coachName: "Samir Test",
      coachId: "co_2",
    });
  });

  it("skips a cancelled session and an archived group", () => {
    const cancelled = [{ groupId: "grp_1", sessionDate: new Date("2027-01-02T00:00:00Z"), startTime: "10:00" }];
    expect(dates(upcomingSessions({ groups: [group()], cancelled, coaches, now }))[0]).toBe("2027-01-05 18:00");
    expect(upcomingSessions({ groups: [group({ active: false })], cancelled: [], coaches, now })).toEqual([]);
  });

  it("reads 9:00 as 09:00 and skips an impossible time instead of failing", () => {
    const schedule = "Samedi 9:00 + Mardi 29:00 · Azal";
    const cancelled = [{ groupId: "grp_1", sessionDate: new Date("2027-01-02T00:00:00Z"), startTime: "09:00" }];
    const list = upcomingSessions({ groups: [group({ schedule })], cancelled, coaches, now });
    expect(dates(list)[0]).toBe("2027-01-09 09:00");
    expect(list.every((s) => s.time === "09:00")).toBe(true);
  });

  it("keeps a session until it ends", () => {
    const at = (iso: string) => dates(upcomingSessions({ groups: [group()], cancelled: [], coaches, now: new Date(iso) }))[0];
    expect(at("2027-01-02T09:59:00Z")).toBe("2027-01-02 10:00");
    expect(at("2027-01-02T10:00:00Z")).toBe("2027-01-05 18:00");
  });

  it("uses the Algiers day around midnight", () => {
    // 23:30 UTC on Friday is already Saturday 00:30 in Algiers.
    const list = upcomingSessions({ groups: [group()], cancelled: [], coaches, now: new Date("2027-01-01T23:30:00Z") });
    expect(list[0].date).toBe("2027-01-02");
  });

  it("jumps over Ramadan and Eid", () => {
    const inBreak = new Date(DEFAULT_EXCLUDED_PERIODS[0].start.getTime() + 12 * 60 * 60 * 1000);
    const list = upcomingSessions({ groups: [group()], cancelled: [], coaches, now: inBreak });
    expect(list.length).toBeGreaterThan(0);
    expect(list.some((s) => isDateExcluded(new Date(`${s.date}T00:00:00Z`)))).toBe(false);
  });

  it("gives no coach to write to when family-coach messages are off", () => {
    vi.stubEnv("MEMBER_CHAT_COACH_THREADS", "off");
    const [first] = upcomingSessions({ groups: [group()], cancelled: [], coaches, now });
    expect(first).toMatchObject({ coachName: "Samir Test", coachId: null });
  });
});

describe("memberGroupStatus", () => {
  it("is none without a group, whatever the stored status", () => {
    expect(memberGroupStatus({ groupStatus: "proposed", groupId: null, notes: null })).toBe("none");
    expect(memberGroupStatus({ groupStatus: "proposed", groupId: "grp_1", notes: null })).toBe("proposed");
  });
});

describe("buildMemberCard", () => {
  it("has no QR for a voided card", async () => {
    const card = await buildMemberCard({ groupId: "grp_1", formula: "G10", duration: "3m" }, { publicToken: "t", status: "voided" });
    expect(card).toMatchObject({ tier: "silver", paymentStatus: "unpaid", qrDataUrl: null });
  });
});
