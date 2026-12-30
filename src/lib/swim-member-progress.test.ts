import { describe, expect, it } from "vitest";
import {
  bestReviewRecords,
  buildMemberProgress,
  buildSkillLabelLookup,
  isPresentAttendance,
  shapeTechReview,
  toMemberScheduleSlots,
  type MemberProgressInput,
} from "./swim-member-progress";
import { memberProgressResponseSchema } from "./member-contract";

function v2Skills(bars: Record<string, number>, badge: string, extra: Record<string, unknown> = {}) {
  return JSON.stringify({
    bars,
    lastTouchedBar: "crawl",
    _meta: {
      bars,
      lastTouchedBar: "crawl",
      awardedBadgeKey: badge,
      recommendedLevel: badge,
      observation: "Bonne glisse",
      wordFromCoach: "Bravo, continue",
      weightKg: 31,
      heightCm: 136,
      ...extra,
    },
  });
}

function input(overrides: Partial<MemberProgressInput> = {}): MemberProgressInput {
  return {
    member: {
      id: "mem_1",
      swimId: "SWM-000123",
      fullName: "Lina Benali",
      category: "enfants",
      level: "beginner",
      photoUrl: null,
      attendances: [
        {
          status: "late",
          session: {
            sessionDate: new Date("2026-11-18T00:00:00Z"),
            startTime: "18:00",
            group: { name: "Kids Dauphins" },
          },
        },
        {
          status: "excused",
          session: { sessionDate: new Date("2026-11-16T00:00:00Z"), startTime: "18:00", group: null },
        },
      ],
      techReviews: [
        {
          skills: v2Skills(
            { basics: 120, crawl: 80, backstroke: 40, breaststroke: 20, butterfly: 0 },
            "crawler",
            { chrono25mFreestyle: 23.4, chrono50mFreestyle: 55, maxDistanceMeters: 300, sessionVolumeMeters: 300 }
          ),
          metrics: null,
          recommendedLevel: "crawler",
          createdAt: new Date("2026-11-20T19:00:00Z"),
        },
        {
          skills: v2Skills(
            { basics: 100, crawl: 50, backstroke: 10, breaststroke: 0, butterfly: 0 },
            "floater",
            { chrono25mFreestyle: 22.1, chrono50mFreestyle: 58, maxDistanceMeters: 400, sessionVolumeMeters: 400 }
          ),
          metrics: null,
          recommendedLevel: "floater",
          createdAt: new Date("2026-11-06T19:00:00Z"),
        },
      ],
    },
    groups: [
      { id: "grp_1", name: "Kids Dauphins", level: "beginner", schedule: "Samedi 18:00 + Mercredi 17:30 · Azal" },
    ],
    attendanceCounts: [
      { status: "present", _count: { _all: 5 } },
      { status: "late", _count: { _all: 2 } },
      { status: "absent", _count: { _all: 1 } },
      { status: "excused", _count: { _all: 1 } },
    ],
    apneaPresenceCounts: [{ status: "present", _count: { _all: 1 } }],
    apneaRecordMax: [],
    now: new Date("2026-11-26T12:00:00Z"),
    ...overrides,
  };
}

describe("schedule and attendance helpers", () => {
  it("turns French schedule text into day keys", () => {
    expect(toMemberScheduleSlots("Samedi 18:00 + Mercredi 17:30 · Azal")).toEqual([
      { day: "saturday", time: "18:00", location: "Azal" },
      { day: "wednesday", time: "17:30", location: "Azal" },
    ]);
    expect(toMemberScheduleSlots("")).toEqual([]);
  });

  it("counts late as present, like the coach app", () => {
    expect(isPresentAttendance("present")).toBe(true);
    expect(isPresentAttendance("LATE")).toBe(true);
    expect(isPresentAttendance("absent")).toBe(false);
    expect(isPresentAttendance("excused")).toBe(false);
  });
});

describe("bestReviewRecords", () => {
  it("keeps the fastest times and the longest distance", () => {
    const labels = buildSkillLabelLookup("enfants");
    const shaped = input().member.techReviews.map((r) =>
      shapeTechReview(r, { skillLabelMap: labels, memberLevel: "beginner" })
    );
    expect(bestReviewRecords(shaped)).toEqual({
      chrono25mSec: 22.1,
      chrono50mSec: 55,
      maxDistanceMeters: 400,
    });
  });

  it("reads legacy metrics too", () => {
    const labels = buildSkillLabelLookup("homme");
    const shaped = [
      shapeTechReview(
        {
          skills: null,
          metrics: JSON.stringify({ time25mSec: 26, maxDistanceM: 200 }),
          recommendedLevel: null,
          createdAt: new Date("2026-10-01T00:00:00Z"),
        },
        { skillLabelMap: labels, memberLevel: "beginner" }
      ),
    ];
    expect(bestReviewRecords(shaped)).toEqual({
      chrono25mSec: 26,
      chrono50mSec: null,
      maxDistanceMeters: 200,
    });
  });
});

describe("buildMemberProgress", () => {
  it("matches the contract and summarises bars, badges, attendance and records", () => {
    const result = buildMemberProgress(input());
    expect(memberProgressResponseSchema.parse(result)).toEqual(result);

    expect(result.swimmer).toEqual({
      id: "mem_1",
      swimId: "SWM-000123",
      fullName: "Lina Benali",
      firstName: "Lina",
      category: "enfants",
      photoUrl: null,
    });
    expect(result.bars).toEqual({ basics: 120, crawl: 80, backstroke: 40, breaststroke: 20, butterfly: 0 });
    expect(result.badgeKey).toBe("crawler");
    expect(result.unlockedBadgeKeys).toEqual(expect.arrayContaining(["starter", "beginner", "floater", "crawler"]));
    expect(result.reviewCount).toBe(2);
    expect(result.lastReviewAt).toBe("2026-11-20T19:00:00.000Z");

    expect(result.attendance).toEqual({
      present: 8,
      // One real absence out of 9 counted sessions: the excused one does not lower the rate.
      absent: 1,
      excused: 1,
      total: 9,
      rate: 89,
      recent: [
        { date: "2026-11-18", time: "18:00", groupName: "Kids Dauphins", status: "present" },
        { date: "2026-11-16", time: "18:00", groupName: null, status: "absent", excused: true },
      ],
    });

    expect(result.records).toEqual({
      chrono25mSec: 22.1,
      chrono50mSec: 55,
      maxDistanceMeters: 400,
      totalDistanceMeters: 700,
      apneaStaticSec: null,
      apneaDynamicMeters: null,
    });
    expect(result.groups[0].slots[0]).toEqual({ day: "saturday", time: "18:00", location: "Azal" });
    expect(result.generatedAt).toBe("2026-11-26T12:00:00.000Z");
  });

  it("never carries the technical observation or body measurements", () => {
    const json = JSON.stringify(buildMemberProgress(input()));
    expect(json).not.toContain("Bonne glisse");
    expect(json).not.toContain("weightKg");
    expect(json).not.toContain("heightCm");
    expect(json).not.toContain("wordFromCoach");
  });

  it("gives the coach's word to its first author and day, and hides words from before it was public", () => {
    const review = (day: string, coachId: string, wordFromCoach: string | null) => ({
      skills: v2Skills({ basics: 50, crawl: 0, backstroke: 0, breaststroke: 0, butterfly: 0 }, "floater", { wordFromCoach }),
      metrics: null,
      recommendedLevel: null,
      createdAt: new Date(`${day}T19:00:00Z`),
      coachId,
    });
    const word = (...techReviews: ReturnType<typeof review>[]) =>
      buildMemberProgress(
        input({
          member: { ...input().member, techReviews },
          coaches: [{ id: "co_1", name: "Amine Test" }, { id: "co_2", name: "Sara Test" }],
        })
      ).coachWord;

    // Copied by another coach's later review: still Amine's word, from the 20th.
    expect(
      word(
        review("2026-12-10", "co_2", null),
        review("2026-12-05", "co_2", "Bravo"),
        review("2026-11-20", "co_1", "Bravo"),
        review("2026-11-15", "co_2", "Continue")
      )
    ).toEqual({ text: "Bravo", coachName: "Amine Test", date: "2026-11-20T19:00:00.000Z" });
    expect(word(review("2026-11-20", "gone", "Bravo"))?.coachName).toBeNull();
    expect(word(review("2026-12-05", "co_2", "Bravo"), review("2026-11-09", "co_1", "Bravo"))).toBeNull();
    expect(word(review("2026-12-05", "co_2", null))).toBeNull();
  });

  it("has no rate and no review date before the first session and evaluation", () => {
    const empty = input();
    empty.member.techReviews = [];
    empty.member.attendances = [];
    const result = buildMemberProgress({ ...empty, attendanceCounts: [], apneaPresenceCounts: [] });
    expect(result.attendance.rate).toBeNull();
    expect(result.attendance.total).toBe(0);
    expect(result.reviewCount).toBe(0);
    expect(result.lastReviewAt).toBeNull();
    expect(memberProgressResponseSchema.safeParse(result).success).toBe(true);
  });

  it("returns apnea bests from the aggregates", () => {
    const result = buildMemberProgress(
      input({
        apneaRecordMax: [
          { kind: "static", _max: { value: 95 } },
          { kind: "dynamic", _max: { value: 50 } },
        ],
      })
    );
    expect(result.records.apneaStaticSec).toBe(95);
    expect(result.records.apneaDynamicMeters).toBe(50);
  });
});
