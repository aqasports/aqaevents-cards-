/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { GET, POST } from "./route";
import { prisma } from "@/lib/prisma";

vi.mock("@/lib/rate-limit", () => ({
  checkAndIncrement: vi.fn().mockResolvedValue({ limited: false }),
  getClientIp: vi.fn().mockReturnValue("1.1.1.1"),
}));
vi.mock("@/lib/swim-apnea-profile", () => ({ loadApneaProfile: vi.fn().mockResolvedValue(null) }));
vi.mock("@/lib/swim-kids-physical-server", () => ({ loadPublicKidsPhysicalProfile: vi.fn().mockResolvedValue(null) }));
vi.mock("@/lib/prisma", () => ({
  isSqlite: true,
  prisma: {
    swimMember: { findUnique: vi.fn(), findFirst: vi.fn(), findMany: vi.fn(), update: vi.fn() },
    swimGroup: { findMany: vi.fn() },
    swimLead: { create: vi.fn() },
  },
}));

const member = {
  id: "me-internal",
  swimId: "SWM-000001",
  fullName: "Amine Test",
  phone: "0555000000",
  level: "intermediate",
  category: "homme",
  formula: "G10",
  duration: "3m",
  priceDA: 21900,
  paymentStatus: "partial",
  groupId: "a",
  groupStatus: "accepted",
  notes: "[DEBT:500:owes for a broken locker]",
  dateOfStart: new Date("2026-10-01T00:00:00.000Z"),
  card: { publicToken: "tok", cardCode: "C-1" },
  payments: [
    { id: "p1", amount: 1000, method: "cash", notes: "staff remark about the family", paidAt: new Date() },
    { id: "p2", amount: 0, method: "cash", notes: "[USED_SIDE_POCKET:500]", paidAt: new Date() },
  ],
};
const group = {
  id: "a",
  name: "A",
  level: "G10",
  active: true,
  notes: "private staff note",
  swimmers: [{ id: "mate-internal", swimId: "SWM-000002", fullName: "Sami Mate", groupStatus: "accepted" }],
};
const params = { params: Promise.resolve({ swimId: "SWM-000001" }) };

describe("public swimmer profile", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(prisma.swimMember.findUnique).mockResolvedValue(member as any);
    vi.mocked(prisma.swimMember.findMany).mockResolvedValue([]);
    vi.mocked(prisma.swimGroup.findMany).mockResolvedValue([group] as any);
  });

  it("sends no teammate id, staff note or debt reason", async () => {
    const res = await GET(new NextRequest("http://localhost/x"), params);
    expect(res.status).toBe(200);
    const text = await res.text();
    for (const secret of ["mate-internal", "staff remark", "private staff note", "broken locker"]) {
      expect(text).not.toContain(secret);
    }
    const body = JSON.parse(text);
    expect(body.payments).toHaveLength(1);
    expect(body.totalPaid).toBe(1500);
    expect(body.teammates).toEqual(["Sami"]);
  });

  it("accepts a refusal only while the group is still proposed", async () => {
    const res = await POST(
      new NextRequest("http://localhost/x", { method: "POST", body: JSON.stringify({ action: "reject" }) }),
      params
    );
    expect(res.status).toBe(409);
    expect(prisma.swimMember.update).not.toHaveBeenCalled();
  });

  const answer = (action: string) =>
    POST(new NextRequest("http://localhost/x", { method: "POST", body: JSON.stringify({ action }) }), params);

  it.each(["accept", "reject"])("refuses %s for a swimmer with no group", async (action) => {
    vi.mocked(prisma.swimMember.findUnique).mockResolvedValue({ ...member, groupId: null, groupStatus: "proposed" } as any);
    expect((await answer(action)).status).toBe(409);
    expect(prisma.swimMember.update).not.toHaveBeenCalled();
    expect(prisma.swimLead.create).not.toHaveBeenCalled();
  });

  // The last row is the "Re-confirm This Group" link shown after a refusal.
  it.each([
    ["accept", "proposed", "accepted"],
    ["reject", "proposed", "rejected"],
    ["accept", "rejected", "accepted"],
  ])("saves %s on a %s group", async (action, before, after) => {
    vi.mocked(prisma.swimMember.findUnique).mockResolvedValue({ ...member, groupStatus: before } as any);
    vi.mocked(prisma.swimMember.update).mockResolvedValue({ ...member, groupStatus: after } as any);
    expect((await answer(action)).status).toBe(200);
    expect(vi.mocked(prisma.swimMember.update).mock.calls[0][0].data).toMatchObject({ groupStatus: after });
  });
});
