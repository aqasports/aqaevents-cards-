import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const { db } = vi.hoisted(() => ({
  db: {
    swimMember: { findFirst: vi.fn() },
    swimAttendance: { groupBy: vi.fn() },
    swimApneaPresence: { groupBy: vi.fn() },
    swimApneaRecord: { groupBy: vi.fn() },
    swimGroup: { findMany: vi.fn() },
  },
}));

vi.mock("@/lib/prisma", () => ({ prisma: db }));

import { GET } from "./[id]/progress/route";
import { signMemberAccessToken } from "@/lib/member-auth";
import { encodeMemberGroupIds } from "@/lib/swim-groups";
import { memberProgressResponseSchema } from "@/lib/member-contract";

const params = (id = "mem_1") => ({ params: Promise.resolve({ id }) });

function get(withToken = true) {
  return new NextRequest("http://localhost/api/members/swimmers/mem_1/progress", {
    headers: withToken ? { Authorization: `Bearer ${signMemberAccessToken("acc_1", "ses_1")}` } : {},
  });
}

function member(overrides: Record<string, unknown> = {}) {
  return {
    id: "mem_1",
    swimId: "SWM-000123",
    fullName: "Lina Benali",
    category: "enfants",
    level: "beginner",
    photoUrl: null,
    groupId: "grp_1",
    notes: "Paiement en 2 fois [DEBT:2000]",
    group: { id: "grp_1", name: "Kids Dauphins", level: "beginner", schedule: "Samedi 18:00 · Azal" },
    attendances: [],
    techReviews: [],
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  db.swimMember.findFirst.mockResolvedValue(member());
  db.swimAttendance.groupBy.mockResolvedValue([
    { status: "present", _count: { _all: 3 } },
    { status: "absent", _count: { _all: 1 } },
  ]);
  db.swimApneaPresence.groupBy.mockResolvedValue([]);
  db.swimApneaRecord.groupBy.mockResolvedValue([]);
  db.swimGroup.findMany.mockResolvedValue([]);
});

describe("GET /api/members/swimmers/[id]/progress", () => {
  it("needs a member token and queries nothing without one", async () => {
    const res = await GET(get(false), params());
    expect(res.status).toBe(401);
    expect(db.swimMember.findFirst).not.toHaveBeenCalled();
  });

  it("only finds swimmers linked to the signed-in account", async () => {
    db.swimMember.findFirst.mockResolvedValueOnce(null);
    const res = await GET(get(), params());
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "NOT_FOUND" });
    expect(db.swimMember.findFirst.mock.calls[0][0].where).toEqual({
      id: "mem_1",
      appAccountLinks: { some: { accountId: "acc_1" } },
    });
  });

  it("does not read coach free text from the database", async () => {
    await GET(get(), params());
    const select = db.swimMember.findFirst.mock.calls[0][0].select;
    expect(Object.keys(select.techReviews.select).sort()).toEqual(
      ["createdAt", "metrics", "recommendedLevel", "skills"].sort()
    );
    expect(select.techReviews.where).toEqual({ status: { not: "draft" } });
  });

  it("uses SQL aggregates for totals and returns a contract-valid reply", async () => {
    const res = await GET(get(), params());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(memberProgressResponseSchema.safeParse(body).success).toBe(true);
    expect(body.attendance).toMatchObject({ present: 3, absent: 1, total: 4, rate: 75 });
    expect(db.swimAttendance.groupBy).toHaveBeenCalledWith(
      expect.objectContaining({ by: ["status"], where: { memberId: "mem_1" } })
    );
    expect(db.swimApneaRecord.groupBy).toHaveBeenCalledWith(
      expect.objectContaining({ by: ["kind"], _max: { value: true } })
    );
  });

  it("never returns notes, phone or payments", async () => {
    const body = await (await GET(get(), params())).json();
    const json = JSON.stringify(body);
    expect(json).not.toContain("DEBT");
    expect(json).not.toContain("Paiement");
    expect(body.swimmer).not.toHaveProperty("notes");
    expect(body.swimmer).not.toHaveProperty("phone");
    expect(body).not.toHaveProperty("payments");
  });

  it("loads other groups only for swimmers in several groups", async () => {
    await GET(get(), params());
    expect(db.swimGroup.findMany).not.toHaveBeenCalled();

    db.swimMember.findFirst.mockResolvedValueOnce(
      member({ notes: encodeMemberGroupIds("", ["grp_1", "grp_2"]) })
    );
    db.swimGroup.findMany.mockResolvedValueOnce([
      { id: "grp_2", name: "Kids Requins", level: "intermediate", schedule: "Mercredi 17:30 · Azal" },
    ]);
    const body = await (await GET(get(), params())).json();
    expect(db.swimGroup.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: { in: ["grp_2"] } } })
    );
    expect(body.groups.map((g: { id: string }) => g.id)).toEqual(["grp_1", "grp_2"]);
    expect(body.groups[1].slots).toEqual([{ day: "wednesday", time: "17:30", location: "Azal" }]);
  });

  it("answers a server error without details", async () => {
    db.swimMember.findFirst.mockRejectedValueOnce(new Error("db down"));
    const res = await GET(get(), params());
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "SERVER_ERROR" });
  });
});
