import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const { db } = vi.hoisted(() => ({
  db: {
    swimMember: { findFirst: vi.fn() },
    swimAttendance: { groupBy: vi.fn() },
    swimApneaPresence: { groupBy: vi.fn() },
    swimApneaRecord: { groupBy: vi.fn() },
    swimGroup: { findMany: vi.fn() },
    swimCard: { findUnique: vi.fn() },
    swimPayment: { findMany: vi.fn() },
    swimSession: { findMany: vi.fn() },
    coach: { findMany: vi.fn() },
    swimMemberRequest: { findMany: vi.fn() },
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

function group(id: string, name: string, schedule: string) {
  return { id, name, level: "beginner", schedule, active: true, coachName: null, staff: [{ coachId: "co_1", role: "lead" }] };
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
    group: group("grp_1", "Kids Dauphins", "Samedi 18:00 · Azal"),
    groupStatus: "accepted",
    formula: "G10",
    duration: "6m",
    priceDA: 1000,
    paymentStatus: "unpaid",
    dateOfStart: new Date("2026-10-01T00:00:00Z"),
    subscriptionStart: null,
    subscriptionEnd: new Date("2027-05-21T00:00:00Z"),
    attendances: [],
    apneaPacks: [],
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
  db.swimCard.findUnique.mockResolvedValue({ publicToken: "tok_public", status: "active" });
  db.swimPayment.findMany.mockResolvedValue([{ id: "pay_1", amount: 1000, method: "cash", notes: "[MONTH:2026-10] texte interne", paidAt: new Date("2026-10-02T00:00:00Z") }]);
  db.swimSession.findMany.mockResolvedValue([]);
  db.swimMemberRequest.findMany.mockResolvedValue([]);
  db.coach.findMany.mockResolvedValue([{ id: "co_1", name: "Amine Test" }]);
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

  it("does not read the coach's private text from the database", async () => {
    await GET(get(), params());
    const select = db.swimMember.findFirst.mock.calls[0][0].select;
    expect(Object.keys(select.techReviews.select).sort()).toEqual(
      ["coachId", "createdAt", "metrics", "recommendedLevel", "skills"].sort()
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

  it("never returns notes or phone, nor the notes of a payment", async () => {
    const body = await (await GET(get(), params())).json();
    const json = JSON.stringify(body);
    expect(json).not.toContain("DEBT");
    expect(json).not.toContain("Paiement");
    expect(json).not.toContain("texte interne");
    expect(json).not.toContain("MONTH:");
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
      group("grp_2", "Kids Requins", "Mercredi 17:30 · Azal"),
    ]);
    const body = await (await GET(get(), params())).json();
    expect(db.swimGroup.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: { in: ["grp_2"] } } })
    );
    expect(body.groups.map((g: { id: string }) => g.id)).toEqual(["grp_1", "grp_2"]);
    expect(body.groups[1].slots).toEqual([{ day: "wednesday", time: "17:30", location: "Azal" }]);
  });

  it("returns the next sessions and the card, with what is paid and left to pay", async () => {
    const body = await (await GET(get(), params())).json();
    expect(body.groupStatus).toBe("accepted");
    expect(body.upcoming[0]).toMatchObject({
      time: "18:00",
      location: "Azal",
      groupName: "Kids Dauphins",
      coachName: "Amine Test",
      coachId: "co_1",
    });
    expect(body.card).toMatchObject({ tier: "gold", validUntil: "2027-05-21", paymentStatus: "paid" });
    expect(body.card.qrDataUrl).toMatch(/^data:image\/png;base64,/);
    expect(body.money).toEqual({
      totalDA: 1000,
      paidDA: 1000,
      leftDA: 0,
      startedDue: false,
      months: null,
      allPaidDA: 1000,
      payments: [{ id: "pay_1", amountDA: 1000, method: "cash", date: "2026-10-02T00:00:00.000Z" }],
    });
    expect(body.subscription).toEqual({ start: "2026-10-01", end: "2027-05-21" });
    expect(body.pendingRequests).toEqual([]);
  });

  it("gives no amount when the ERP has no price", async () => {
    db.swimMember.findFirst.mockResolvedValueOnce(member({ priceDA: 0, duration: "1m", formula: "G10 Starter (1m)" }));
    db.swimPayment.findMany.mockResolvedValueOnce([]);
    const body = await (await GET(get(), params())).json();
    expect(body.money).toBeNull();
    expect(JSON.stringify(body)).not.toContain("7800");
  });

  it("shows no plan, session or QR for a swimmer without group or card", async () => {
    db.swimMember.findFirst.mockResolvedValueOnce(
      member({ groupId: null, group: null, notes: null, groupStatus: "proposed" })
    );
    db.swimCard.findUnique.mockResolvedValueOnce(null);
    const body = await (await GET(get(), params())).json();
    expect(body).toMatchObject({
      groupStatus: "none",
      upcoming: [],
      card: { tier: "unassigned", validUntil: null, paymentStatus: null, qrDataUrl: null },
      money: null,
      subscription: null,
    });
  });

  it("answers a server error without details", async () => {
    db.swimMember.findFirst.mockRejectedValueOnce(new Error("db down"));
    const res = await GET(get(), params());
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "SERVER_ERROR" });
  });
});
