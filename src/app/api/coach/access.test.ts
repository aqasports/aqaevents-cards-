/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { GET as getSwimmer } from "./members/[id]/route";
import { POST as declareAbsence } from "./absences/route";
import { POST as respond } from "./replacements/[id]/respond/route";
import { prisma } from "@/lib/prisma";
import { requireCoachSession } from "@/lib/coach-auth";
import { resolveCoachGroupIds, canManageTechReview } from "@/lib/coach-rbac";

vi.mock("@/lib/coach-auth", () => ({ requireCoachSession: vi.fn() }));
vi.mock("@/lib/coach-rbac", () => ({ resolveCoachGroupIds: vi.fn(), canManageTechReview: vi.fn() }));
vi.mock("@/lib/swim-honors", () => ({ getCurrentHonorLockStatus: vi.fn().mockResolvedValue({}) }));
vi.mock("@/lib/swim-coach-notifications", () => ({
  computeIsNewClientSwimmer: vi.fn(),
  getMovedSwimmerIds: vi.fn().mockResolvedValue(new Set()),
  getNewClientSwimmerIds: vi.fn().mockResolvedValue(new Set()),
}));
vi.mock("@/lib/coach-push", () => ({ sendCoachPushNotification: vi.fn() }));
vi.mock("@/lib/audit", () => ({ logAdminAction: vi.fn() }));
vi.mock("@/lib/swim-sessions", () => ({ ensureSessions: vi.fn(), toMidnightUTC: (d: Date) => d }));
vi.mock("@/lib/prisma", () => ({
  isSqlite: true,
  prisma: {
    swimMember: { findUnique: vi.fn() },
    swimAttendance: { groupBy: vi.fn().mockResolvedValue([]) },
    swimSession: { findUnique: vi.fn(), findMany: vi.fn() },
    swimCoachAbsence: { create: vi.fn() },
    swimReplacement: { findUnique: vi.fn(), update: vi.fn(), updateMany: vi.fn(), createMany: vi.fn() },
    coach: { findFirst: vi.fn().mockResolvedValue({ id: "coach-2" }) },
    $transaction: vi.fn(),
  },
}));

const json = (body: unknown) =>
  new NextRequest("http://localhost/x", { method: "POST", body: JSON.stringify(body) });
const params = (id: string) => ({ params: Promise.resolve({ id }) });

describe("a coach only reaches his own groups", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(requireCoachSession).mockResolvedValue({
      error: null,
      coach: { id: "coach-1", name: "Sami" },
      role: "coach",
    } as any);
    vi.mocked(resolveCoachGroupIds).mockResolvedValue(["mine"]);
    vi.mocked(canManageTechReview).mockResolvedValue({ allowed: false });
    (vi.mocked(prisma.$transaction) as any).mockImplementation(async (work: any) => work(prisma));
  });

  it("cannot open a swimmer of another group", async () => {
    vi.mocked(prisma.swimMember.findUnique).mockResolvedValue({ groupId: "other", notes: null } as any);
    const res = await getSwimmer(new NextRequest("http://localhost/x"), params("m1"));
    expect(res.status).toBe(403);
  });

  it("cannot declare an absence on another coach's session", async () => {
    vi.mocked(prisma.swimSession.findUnique).mockResolvedValue({ id: "s1", groupId: "other" } as any);
    const res = await declareAbsence(json({ startDate: "2027-01-05", sessionId: "s1" }));
    expect(res.status).toBe(403);
    expect(prisma.swimCoachAbsence.create).not.toHaveBeenCalled();
  });

  it("cannot name himself as substitute", async () => {
    const res = await declareAbsence(json({ startDate: "2027-01-05", substituteCoachId: "coach-1" }));
    expect(res.status).toBe(400);
    expect(prisma.swimCoachAbsence.create).not.toHaveBeenCalled();
  });

  it("asks for a substitute on every session of the absence, and only on his own", async () => {
    vi.mocked(requireCoachSession).mockResolvedValue({
      error: null,
      coach: { id: "coach-1", name: "Sami" },
      role: "head_coach",
    } as any);
    vi.mocked(prisma.swimCoachAbsence.create).mockResolvedValue({ id: "a1", reason: "other" } as any);
    vi.mocked(prisma.swimSession.findMany).mockResolvedValue(Array.from({ length: 15 }, (_, i) => ({ id: `s${i}` })) as any);
    const res = await declareAbsence(json({ startDate: "2027-01-05", endDate: "2027-01-30" }));
    expect((await res.json()).replacementsCreated).toBe(15);
    const query = vi.mocked(prisma.swimSession.findMany).mock.calls[0][0] as any;
    expect(query.where.actualCoachId).toBe("coach-1");
    expect(query.take).toBeUndefined();
    const rows = (prisma.swimReplacement as any).createMany.mock.calls[0][0].data;
    expect(rows).toHaveLength(15);
    expect(rows[0]).toMatchObject({ absenceId: "a1", originalCoachId: "coach-1", status: "proposed" });
  });

  it("cannot answer a replacement request twice", async () => {
    vi.mocked(prisma.swimReplacement.findUnique).mockResolvedValue({
      id: "r1",
      sessionId: "s1",
      originalCoachId: "coach-2",
      substituteCoachId: "coach-1",
      status: "accepted",
    } as any);
    vi.mocked(prisma.swimReplacement.updateMany).mockResolvedValue({ count: 0 } as any);
    const res = await respond(json({ accept: false }), params("r1"));
    expect(res.status).toBe(409);
  });
});
