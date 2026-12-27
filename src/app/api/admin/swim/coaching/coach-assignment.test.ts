import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const { db } = vi.hoisted(() => ({
  db: {
    swimGroup: { findUnique: vi.fn(), update: vi.fn() },
    swimGroupStaff: { updateMany: vi.fn(), create: vi.fn() },
    coach: { findMany: vi.fn() },
    swimSession: { findUnique: vi.fn(), update: vi.fn() },
    swimReplacement: { updateMany: vi.fn(), create: vi.fn() },
    $transaction: vi.fn(),
  },
}));
vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/lib/api-auth", () => ({
  requireAdminSession: vi.fn(async () => ({ session: { user: { id: "admin" } }, error: null })),
}));
vi.mock("@/lib/audit", () => ({ logAdminAction: vi.fn() }));
vi.mock("@/lib/coach-push", () => ({ sendCoachPushNotification: vi.fn() }));

import { PATCH } from "../groups/[id]/route";
import { POST as replace } from "./replacements/route";
import { sendCoachPushNotification } from "@/lib/coach-push";

const request = (body: unknown) => new NextRequest("http://localhost/x", { method: "POST", body: JSON.stringify(body) });

beforeEach(() => {
  vi.clearAllMocks();
  db.$transaction.mockImplementation((fn: (tx: typeof db) => unknown) => fn(db));
  db.swimGroup.findUnique.mockResolvedValue({ coachName: "Sami" });
  db.swimGroup.update.mockResolvedValue({ notes: null });
  db.coach.findMany.mockResolvedValue([{ id: "c2", name: "Lina" }]);
});

describe("coach of a group, changed from the Groups page", () => {
  const save = (body: unknown) => PATCH(request(body), { params: Promise.resolve({ id: "g1" }) });

  it("moves the lead of the coach app with it", async () => {
    expect((await save({ coachName: "Lina" })).status).toBe(200);
    expect(db.swimGroupStaff.updateMany).toHaveBeenCalledTimes(1);
    expect(db.swimGroupStaff.create.mock.calls[0][0].data).toMatchObject({ groupId: "g1", coachId: "c2", role: "lead" });
  });

  it("leaves the staff alone when the same coach is saved again", async () => {
    await save({ coachName: "Sami ", capacity: "12" });
    expect(db.swimGroupStaff.updateMany).not.toHaveBeenCalled();
    expect(db.swimGroupStaff.create).not.toHaveBeenCalled();
  });
});

describe("replacement named from the ERP", () => {
  beforeEach(() => {
    db.swimSession.findUnique.mockResolvedValue({
      id: "s1",
      sessionDate: new Date("2027-01-05T00:00:00Z"),
      startTime: "18:00",
      group: { name: "G1" },
    });
    db.swimReplacement.create.mockResolvedValue({ id: "r2" });
  });

  it("takes the place of the earlier one and tells the new coach", async () => {
    expect((await replace(request({ sessionId: "s1", substituteCoachId: "c2" }))).status).toBe(200);
    expect(db.swimReplacement.updateMany.mock.calls[0][0]).toEqual({
      where: { sessionId: "s1", status: { in: ["proposed", "accepted", "assigned"] } },
      data: { status: "cancelled" },
    });
    expect(vi.mocked(sendCoachPushNotification).mock.calls[0][0].coachIds).toEqual(["c2"]);
  });

  it("keeps an accepted substitute until a new request is answered", async () => {
    await replace(request({ sessionId: "s1", substituteCoachId: "c2", status: "proposed" }));
    expect(db.swimReplacement.updateMany.mock.calls[0][0].where.status.in).toEqual(["proposed"]);
    expect(db.swimSession.update).not.toHaveBeenCalled();
  });
});
