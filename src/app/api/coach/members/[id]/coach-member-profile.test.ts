/**
 * Characterization test for GET /api/coach/members/[id].
 * Written before the progress code moved to src/lib/swim-member-progress.ts, so the snapshot
 * records what the coach app received before the move. It must stay unchanged.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const { db } = vi.hoisted(() => ({
  db: {
    swimMember: { findUnique: vi.fn() },
    swimAttendance: {
      groupBy: vi.fn(async () =>
        ["present", "late", "absent"].map((status) => ({ status, _count: { _all: 1 } }))
      ),
    },
  },
}));

vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/lib/coach-auth", () => ({
  requireCoachSession: vi.fn(async () => ({
    error: null,
    coach: { id: "coach_1", name: "Coach Amine" },
    role: "head_coach",
  })),
}));
vi.mock("@/lib/coach-rbac", () => ({
  canManageTechReview: vi.fn(async () => ({ allowed: true })),
}));
vi.mock("@/lib/swim-honors", () => ({
  getCurrentHonorLockStatus: vi.fn(async () => ({ monthLocked: false, yearLocked: false })),
}));
vi.mock("@/lib/swim-coach-notifications", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/swim-coach-notifications")>();
  return {
    ...actual,
    getMovedSwimmerIds: vi.fn(async () => new Set<string>()),
    getNewClientSwimmerIds: vi.fn(async () => new Set<string>()),
  };
});

import { GET } from "./route";
import {
  AQA_BIOMECHANICAL_DOMAINS,
  AQA_HONOR_BADGES,
  AQA_STROKE_BAR_DEFS,
  AQA_SUIVI_BADGES,
  AQA_SUIVI_STAGES,
  SWIM_SKILLS_CATALOG_V1,
} from "@/lib/swim-skills";

function v2Skills(params: {
  bars: Record<string, number>;
  lastTouchedBar: string;
  badge: string;
  volume: number;
  chrono25: number;
  record50: number;
}) {
  return JSON.stringify({
    bars: params.bars,
    lastTouchedBar: params.lastTouchedBar,
    _meta: {
      bars: params.bars,
      lastTouchedBar: params.lastTouchedBar,
      sessionVolumeMeters: params.volume,
      totalDistanceMeters: params.volume,
      observation: "Bonne glisse",
      record50m: params.record50,
      recordApnea: null,
      weightKg: 31,
      heightCm: 136,
      wordFromCoach: "Bravo, continue",
      awardedBadgeKey: params.badge,
      honorRequestType: null,
      recommendedLevel: params.badge,
      chrono25mFreestyle: params.chrono25,
      chrono50mFreestyle: params.record50,
      maxDistanceMeters: params.volume,
    },
  });
}

const fixtureMember = {
  id: "mem_1",
  swimId: "SWM-000123",
  fullName: "Lina Benali",
  phone: "0555123456",
  category: "enfants",
  level: "beginner",
  formula: "G10",
  duration: "3m",
  groupId: "grp_1",
  notes: null,
  subscriptionStart: new Date("2026-10-01T00:00:00Z"),
  subscriptionEnd: new Date("2026-12-31T00:00:00Z"),
  paymentStatus: "paid",
  card: { cardCode: "SWM-100123", status: "active" },
  group: { id: "grp_1", name: "Kids Dauphins", category: "enfants", level: "beginner" },
  attendances: [
    {
      id: "att_3",
      status: "absent",
      method: "manual",
      note: null,
      session: { sessionDate: new Date("2026-11-20T00:00:00Z"), startTime: "18:00" },
    },
    {
      id: "att_2",
      status: "late",
      method: "qr",
      note: null,
      session: { sessionDate: new Date("2026-11-18T00:00:00Z"), startTime: "18:00" },
    },
    {
      id: "att_1",
      status: "present",
      method: "qr",
      note: null,
      session: { sessionDate: new Date("2026-11-16T00:00:00Z"), startTime: "18:00" },
    },
  ],
  techReviews: [
    {
      id: "rev_3",
      memberId: "mem_1",
      coachId: "coach_1",
      sessionId: "ses_3",
      kind: "assessment",
      skills: v2Skills({
        bars: { basics: 120, crawl: 80, backstroke: 40, breaststroke: 20, butterfly: 0 },
        lastTouchedBar: "crawl",
        badge: "crawler",
        volume: 400,
        chrono25: 22.1,
        record50: 52.4,
      }),
      metrics: null,
      strengths: "Bonne glisse",
      improvements: "Respiration",
      nextGoals: "Bravo, continue",
      recommendedLevel: "crawler",
      createdAt: new Date("2026-11-20T19:00:00Z"),
      coach: { id: "coach_1", name: "Coach Amine" },
    },
    {
      id: "rev_2",
      memberId: "mem_1",
      coachId: "coach_1",
      sessionId: "ses_2",
      kind: "assessment",
      skills: v2Skills({
        bars: { basics: 100, crawl: 50, backstroke: 10, breaststroke: 0, butterfly: 0 },
        lastTouchedBar: "basics",
        badge: "floater",
        volume: 300,
        chrono25: 24.5,
        record50: 58,
      }),
      metrics: null,
      strengths: null,
      improvements: null,
      nextGoals: null,
      recommendedLevel: "floater",
      createdAt: new Date("2026-11-06T19:00:00Z"),
      coach: { id: "coach_1", name: "Coach Amine" },
    },
    {
      id: "rev_1",
      memberId: "mem_1",
      coachId: null,
      sessionId: null,
      kind: "observation",
      skills: JSON.stringify([
        { key: "water_comfort", score: 3 },
        { key: "freestyle", score: 2 },
      ]),
      metrics: JSON.stringify({ time25mSec: 26, maxDistanceM: 200 }),
      strengths: "Premiers pas",
      improvements: null,
      nextGoals: null,
      recommendedLevel: "beginner",
      createdAt: new Date("2026-10-15T19:00:00Z"),
      coach: null,
    },
  ],
};

describe("GET /api/coach/members/[id] (characterization)", () => {
  beforeEach(() => {
    db.swimMember.findUnique.mockResolvedValue(fixtureMember);
  });

  it("returns the same computed profile as before the progress code moved", async () => {
    const res = await GET(new NextRequest("http://localhost/api/coach/members/mem_1"), {
      params: Promise.resolve({ id: "mem_1" }),
    });
    expect(res.status).toBe(200);
    const body = await res.json();

    // Static catalogs are passed through as-is.
    expect(body.allStages).toEqual(AQA_SUIVI_STAGES);
    expect(body.allBadges).toEqual(AQA_SUIVI_BADGES);
    expect(body.progressionBadges).toEqual(AQA_SUIVI_BADGES);
    expect(body.strokeBarDefs).toEqual(AQA_STROKE_BAR_DEFS);
    expect(body.honorBadges).toEqual(AQA_HONOR_BADGES);
    expect(body.biomechanicalDomains).toEqual(AQA_BIOMECHANICAL_DOMAINS);
    expect(body.skillsCatalog).toEqual(SWIM_SKILLS_CATALOG_V1);

    const {
      allStages: _a,
      allBadges: _b,
      progressionBadges: _c,
      strokeBarDefs: _d,
      honorBadges: _e,
      biomechanicalDomains: _f,
      skillsCatalog: _g,
      categorySkillsCatalog: _h,
      ...computed
    } = body;
    void [_a, _b, _c, _d, _e, _f, _g, _h];
    expect(computed).toMatchSnapshot();
  });
});
