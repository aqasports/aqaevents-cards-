import { describe, it, expect, vi, beforeEach } from "vitest";
import { canEditAttendance, resolveCoachGroupIds } from "./coach-rbac";
import { prisma } from "@/lib/prisma";

vi.mock("@/lib/prisma", () => ({
  prisma: {
    coach: {
      findUnique: vi.fn(),
    },
    swimGroup: {
      findMany: vi.fn(),
    },
    swimGroupStaff: {
      findMany: vi.fn(),
    },
    swimReplacement: {
      findMany: vi.fn(),
      findFirst: vi.fn(),
    },
    swimSession: {
      findMany: vi.fn(),
      groupBy: vi.fn(),
    },
  },
}));

describe("resolveCoachGroupIds RBAC fail-closed behavior", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns empty array instead of all groups when a coach has no assignments", async () => {
    vi.mocked(prisma.swimGroup.findMany).mockResolvedValue([
      { id: "grp-1", coachName: "Other Coach" },
      { id: "grp-2", coachName: "Another Coach" },
    ] as never);
    vi.mocked(prisma.swimGroupStaff.findMany).mockResolvedValue([]);
    vi.mocked(prisma.swimReplacement.findMany).mockResolvedValue([]);
    // resolveCoachGroupIds now uses groupBy (SQL GROUP BY) for the coach's past sessions.
    vi.mocked(prisma.swimSession.groupBy).mockResolvedValue([] as never);

    const result = await resolveCoachGroupIds({
      coachId: "coach-unassigned",
      role: "coach",
      coachName: "New Coach",
    });

    expect(result).toEqual([]);
  });

  it("still grants all active groups for head_coach", async () => {
    vi.mocked(prisma.swimGroup.findMany).mockResolvedValue([
      { id: "grp-1" },
      { id: "grp-2" },
    ] as never);

    const result = await resolveCoachGroupIds({
      coachId: "coach-head",
      role: "head_coach",
    });

    expect(result).toEqual(["grp-1", "grp-2"]);
  });

  it("looks at recent covered sessions only", async () => {
    vi.mocked(prisma.swimGroup.findMany).mockResolvedValue([]);
    vi.mocked(prisma.swimGroupStaff.findMany).mockResolvedValue([]);
    vi.mocked(prisma.swimReplacement.findMany).mockResolvedValue([]);
    vi.mocked(prisma.swimSession.groupBy).mockResolvedValue([] as never);
    await resolveCoachGroupIds({ coachId: "c1", role: "coach", coachName: "Sam" });
    const eightDaysAgo = new Date(Date.now() - 8 * 86_400_000);
    const covered = vi.mocked(prisma.swimReplacement.findMany).mock.calls[0][0] as never as {
      where: { session: { sessionDate: { gte: Date } } };
    };
    const taught = vi.mocked(prisma.swimSession.groupBy).mock.calls[0][0] as never as {
      where: { sessionDate: { gte: Date } };
    };
    expect(covered.where.session.sessionDate.gte > eightDaysAgo).toBe(true);
    expect(taught.where.sessionDate.gte > eightDaysAgo).toBe(true);
  });

  it("lets the coach named on the session save it, whatever replacements came before", async () => {
    vi.mocked(prisma.swimReplacement.findFirst).mockResolvedValue({ id: "old", substituteCoachId: "c2" } as never);
    const session = { id: "s1", groupId: "g1", plannedCoachId: "c3", actualCoachId: "c1", status: "scheduled" };
    const ask = (coachId: string) => canEditAttendance({ coachId, role: "coach", coachName: "X" }, session as never);
    expect((await ask("c1")).allowed).toBe(true);
    expect((await ask("c3")).allowed).toBe(false);
  });
});
