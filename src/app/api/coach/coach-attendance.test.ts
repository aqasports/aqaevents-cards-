import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { AQA_SUIVI_BADGES } from "@/lib/swim-skills";

const { db } = vi.hoisted(() => ({
  db: {
    swimSession: { findUnique: vi.fn(), update: vi.fn() },
    swimMember: { findMany: vi.fn() },
    swimTechReview: { findMany: vi.fn(), create: vi.fn() },
    swimAttendance: { findMany: vi.fn(), createMany: vi.fn(), update: vi.fn() },
    $transaction: vi.fn(),
  },
}));

vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/lib/coach-auth", () => ({
  requireCoachSession: vi.fn().mockResolvedValue({ coach: { id: "c1", name: "Sam" }, role: "head_coach" }),
}));
vi.mock("@/lib/coach-rbac", () => ({ canEditAttendance: vi.fn().mockResolvedValue({ allowed: true }) }));
vi.mock("@/lib/audit", () => ({ logAdminAction: vi.fn() }));
vi.mock("@/lib/swim-honors", () => ({ submitSwimmerHonorNomination: vi.fn().mockResolvedValue({ allowed: true }) }));

vi.mock("@/lib/member-push", () => ({ scheduleMemberProgressPush: vi.fn() }));

import { PUT } from "./sessions/[id]/attendance/route";
import { submitSwimmerHonorNomination } from "@/lib/swim-honors";
import { scheduleMemberProgressPush } from "@/lib/member-push";

const save = (body: unknown) =>
  PUT(
    new NextRequest("http://localhost/api/coach/sessions/s1/attendance", { method: "PUT", body: JSON.stringify(body) }),
    { params: Promise.resolve({ id: "s1" }) }
  );

const evolution = { memberId: "m1", observation: "good kick" };

beforeEach(() => {
  vi.clearAllMocks();
  db.swimSession.findUnique.mockResolvedValue({ id: "s1", sessionDate: new Date("2026-01-01"), startTime: "10:00" });
  db.swimMember.findMany.mockResolvedValue([{ id: "m1" }, { id: "m2" }]);
  db.swimTechReview.findMany.mockResolvedValue([]);
  db.swimAttendance.findMany.mockResolvedValue([]);
  db.$transaction.mockImplementation((fn: (tx: typeof db) => unknown) => fn(db));
});

describe("PUT coach attendance", () => {
  it("refuses to close a session with an empty list", async () => {
    const res = await save({ records: [], closeSession: true });
    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe("EMPTY_ATTENDANCE");
    expect(db.swimSession.update).not.toHaveBeenCalled();
  });

  it("inserts new rows in one query and rewrites only the existing ones", async () => {
    db.swimAttendance.findMany.mockResolvedValue([{ memberId: "m2" }]);
    const res = await save({
      records: [
        { memberId: "m1", status: "present" },
        { memberId: "m2", status: "absent" },
      ],
    });
    expect(res.status).toBe(200);
    expect(db.swimAttendance.createMany.mock.calls[0][0].data).toMatchObject([{ memberId: "m1", sessionId: "s1" }]);
    expect(db.swimAttendance.update).toHaveBeenCalledTimes(1);
  });

  it("stores the batch id on the evaluation and skips it when the same save is replayed", async () => {
    const body = { clientMutationId: "batch-1", records: [{ memberId: "m1", status: "present" }], quickEvolutions: [evolution] };
    await save(body);
    expect(db.swimTechReview.create.mock.calls[0][0].data.clientMutationId).toBe("batch-1-m1");

    db.swimTechReview.create.mockClear();
    db.swimTechReview.findMany.mockImplementation(async ({ where }: { where: { clientMutationId?: unknown } }) =>
      where.clientMutationId ? [{ clientMutationId: "batch-1-m1" }] : []
    );
    const replay = await save(body);
    expect(replay.status).toBe(200);
    expect(db.swimTechReview.create).not.toHaveBeenCalled();
    expect(scheduleMemberProgressPush).toHaveBeenCalledTimes(1);
  });

  const stored = {
    memberId: "m1",
    metrics: null,
    strengths: null,
    skills: JSON.stringify({
      bars: { basics: 120, crawl: 80, backstroke: 40, breaststroke: 0, butterfly: 0 },
      _meta: { awardedBadgeKey: "crawler", sessionVolumeMeters: 400, totalDistanceMeters: 400 },
    }),
  };
  const present = [{ memberId: "m1", status: "present" }];
  const savedReview = () => {
    const { data } = db.swimTechReview.create.mock.calls[0][0];
    return { data, skills: JSON.parse(data.skills) };
  };

  it("saves the swimmer of the month without nominating them again", async () => {
    db.swimTechReview.findMany.mockResolvedValue([stored]);
    const res = await save({
      records: present,
      quickEvolutions: [{ ...evolution, badgeKey: "swimmer_of_the_month", recommendedLevel: "Nageur du mois" }],
    });
    expect(res.status).toBe(200);
    expect(submitSwimmerHonorNomination).not.toHaveBeenCalled();
    expect(savedReview().skills._meta.awardedBadgeKey).toBe("crawler");
  });

  it("keeps the session when a nomination is refused, and says so", async () => {
    vi.mocked(submitSwimmerHonorNomination).mockResolvedValueOnce({
      allowed: false,
      locked: true,
      periodKey: "2026-12",
      reason: "locked",
    });
    const res = await save({
      records: present,
      quickEvolutions: [{ ...evolution, honorRequestType: "swimmer_of_the_month" }],
    });
    expect(res.status).toBe(200);
    expect((await res.json()).honorRefusedReason).toBe("locked");
    expect(db.swimAttendance.createMany).toHaveBeenCalled();
    expect(db.swimTechReview.create).toHaveBeenCalled();
  });

  it("changes only the bars that were sent, and names the badge the same in every language", async () => {
    db.swimTechReview.findMany.mockResolvedValue([stored]);
    await save({
      records: present,
      quickEvolutions: [{ memberId: "m1", bars: { crawl: 90 }, badgeKey: "crawler", recommendedLevel: "زاحف" }],
    });
    const { data, skills } = savedReview();
    expect(skills.bars).toEqual({ basics: 120, crawl: 90, backstroke: 40, breaststroke: 0, butterfly: 0 });
    expect(data.recommendedLevel).toBe(AQA_SUIVI_BADGES.find((b) => b.key === "crawler")?.label);
  });

  it("does not create an evaluation out of untouched zeros", async () => {
    await save({
      records: present,
      quickEvolutions: [{ memberId: "m1", bars: { basics: 0, crawl: 0, backstroke: 0, breaststroke: 0, butterfly: 0 } }],
    });
    expect(db.swimTechReview.create).not.toHaveBeenCalled();
  });
});
