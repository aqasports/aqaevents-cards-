import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const { db } = vi.hoisted(() => ({
  db: {
    swimMember: { findFirst: vi.fn(), findUnique: vi.fn() },
    swimGroup: { findMany: vi.fn() },
    swimLead: { findFirst: vi.fn(), findMany: vi.fn(), create: vi.fn(), update: vi.fn() },
  },
}));
vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/lib/rate-limit", () => ({
  checkAndIncrement: vi.fn().mockResolvedValue({ limited: false }),
  getClientIp: vi.fn(() => "127.0.0.1"),
}));

import { POST } from "./route";
import { formatSwimLeadNotes, parseSwimLeadNotes } from "@/lib/swim-lead-details";

const send = (body: unknown) =>
  POST(new NextRequest("http://localhost/api/public/inscriptions", { method: "POST", body: JSON.stringify(body) }));
const savedPrice = () => parseSwimLeadNotes(db.swimLead.create.mock.calls[0][0].data.notes).demographics.priceDA;

beforeEach(() => {
  vi.clearAllMocks();
  db.swimLead.create.mockResolvedValue({ id: "l1" });
  db.swimLead.findFirst.mockResolvedValue(null);
  db.swimLead.findMany.mockResolvedValue([]);
  db.swimMember.findFirst.mockResolvedValue(null);
});

describe("public inscriptions", () => {
  it("never stores the price sent by the website", async () => {
    const res = await send({ fullName: "A B", phone: "0550000000", priceDA: 1 });
    expect(res.status).toBe(201);
    expect(savedPrice() ?? null).toBeNull();
  });

  it("finds a returning swimmer by the whole id only", async () => {
    await send({ memberType: "old", personalId: "1234", phone: "0550000000", fullName: "A B" });
    const asked = JSON.stringify(db.swimMember.findFirst.mock.calls[0][0].where);
    expect(asked).not.toContain("endsWith");
  });
});

describe("public inscriptions: pending requests", () => {
  const pending = (demographics: Record<string, unknown>) => ({ id: "other", notes: formatSwimLeadNotes({ demographics }) });

  it("never overwrites a pending request when the typed id matches no swimmer", async () => {
    db.swimLead.findMany.mockResolvedValue([pending({ personalId: "SWM-999999", city: "1234" })]);
    await send({ memberType: "old", personalId: "1234", phone: "0550000000", fullName: "A B" });
    expect(db.swimLead.update).not.toHaveBeenCalled();
    expect(db.swimLead.create).toHaveBeenCalledTimes(1);
  });

  it("completes the pending request of the same swimmer only", async () => {
    db.swimMember.findFirst.mockResolvedValue({ id: "m1", swimId: "SWM-111111", fullName: "A B", phone: "0550000000" });
    db.swimLead.findMany.mockResolvedValue([
      pending({ personalId: "SWM-999999", city: "SWM-111111" }),
      { ...pending({ memberId: "m1", personalId: "SWM-111111" }), id: "mine" },
    ]);
    db.swimLead.update.mockResolvedValue({ id: "mine" });
    await send({ memberType: "old", personalId: "111111" });
    expect(db.swimLead.update.mock.calls[0][0].where).toEqual({ id: "mine" });
  });
});
