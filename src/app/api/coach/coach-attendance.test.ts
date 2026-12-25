import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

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

import { PUT } from "./sessions/[id]/attendance/route";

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
  });
});
