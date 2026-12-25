import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const { db } = vi.hoisted(() => ({
  db: {
    swimLead: { findUnique: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
    swimGroup: { findMany: vi.fn() },
    swimMember: { findUnique: vi.fn(), findFirst: vi.fn(), create: vi.fn(), update: vi.fn() },
    swimCard: { create: vi.fn() },
  },
}));
vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/lib/api-auth", () => ({ requireAdminSession: vi.fn().mockResolvedValue({ session: { user: { id: "a1" } } }) }));
vi.mock("@/lib/swim-coach-notifications", () => ({ recordSwimmerGroupChangeNotification: vi.fn() }));

import { POST } from "./route";
import { formatSwimLeadNotes } from "@/lib/swim-lead-details";

const promote = (body: Record<string, unknown> = {}) =>
  POST(
    new NextRequest("http://localhost/api/admin/swim/leads/promote", {
      method: "POST",
      body: JSON.stringify({ leadId: "l1", ...body }),
    })
  );
const lead = (demographics: Record<string, unknown>) => ({
  id: "l1",
  fullName: "A B",
  phone: "0550000000",
  category: "homme",
  duration: "3m",
  formula: "G10",
  status: "pending",
  notes: formatSwimLeadNotes({ demographics }),
});

beforeEach(() => {
  vi.clearAllMocks();
  db.swimLead.updateMany.mockResolvedValue({ count: 1 });
  db.swimMember.findUnique.mockResolvedValue(null);
  db.swimMember.findFirst.mockResolvedValue(null);
  db.swimGroup.findMany.mockResolvedValue([]);
  db.swimMember.create.mockImplementation(async ({ data }: { data: object }) => ({ id: "m1", ...data }));
  db.swimMember.update.mockImplementation(async ({ data }: { data: object }) => ({ id: "m9", swimId: "SWM-1", ...data }));
});

describe("promoting a swim lead", () => {
  it("creates one member when the button is clicked twice", async () => {
    db.swimLead.findUnique.mockResolvedValue(lead({}));
    db.swimLead.updateMany.mockResolvedValueOnce({ count: 1 }).mockResolvedValueOnce({ count: 0 });
    expect((await promote()).status).toBe(201);
    expect((await promote()).status).toBe(409);
    expect(db.swimMember.create).toHaveBeenCalledTimes(1);
  });

  it("does not turn a price stored on the lead into a debt", async () => {
    db.swimLead.findUnique.mockResolvedValue(lead({ priceDA: 9999 }));
    await promote();
    const data = db.swimMember.create.mock.calls[0][0].data;
    expect(data.priceDA).toBe(0);
    expect(data.notes).not.toContain("[DEBT");
  });

  it("leaves formula and price of an existing swimmer alone when no group is chosen", async () => {
    db.swimLead.findUnique.mockResolvedValue(lead({ memberId: "m9" }));
    db.swimMember.findUnique.mockResolvedValue({ id: "m9", groupId: "g1", notes: null, groupStatus: "accepted", card: {} });
    await promote();
    const data = db.swimMember.update.mock.calls[0][0].data;
    for (const field of ["formula", "priceDA", "duration"]) expect(data).not.toHaveProperty(field);
  });

  it("gives the lead back when the member could not be saved", async () => {
    db.swimLead.findUnique.mockResolvedValue(lead({}));
    db.swimMember.create.mockRejectedValue(new Error("db down"));
    expect((await promote()).status).toBe(500);
    expect(db.swimLead.update).toHaveBeenCalledWith({ where: { id: "l1" }, data: { status: "pending" } });
  });
});
