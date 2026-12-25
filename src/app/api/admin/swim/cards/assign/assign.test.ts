/* eslint-disable @typescript-eslint/no-explicit-any */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const { db } = vi.hoisted(() => ({
  db: {
    swimMember: { findFirst: vi.fn(), findMany: vi.fn() },
    swimCard: { findUnique: vi.fn(), updateMany: vi.fn(), update: vi.fn() },
    $transaction: vi.fn((writes: Promise<unknown>[]) => Promise.all(writes)),
  },
}));
vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/lib/api-auth", () => ({ requireAdminSession: vi.fn().mockResolvedValue({ session: { user: {} } }) }));

import { POST } from "./route";

const assign = () =>
  POST(new NextRequest("http://localhost/x", { method: "POST", body: JSON.stringify({ cardCode: "SWM-2", memberId: "m1" }) }));

beforeEach(() => {
  vi.clearAllMocks();
  db.swimMember.findFirst.mockResolvedValue({ id: "m1" });
  db.swimCard.update.mockResolvedValue({});
});

describe("assigning a swim card", () => {
  it("voids the card it replaces, never the one being assigned", async () => {
    db.swimCard.findUnique.mockResolvedValue({ id: "c2", memberId: null, status: "active" });
    expect((await assign()).status).toBe(200);
    expect(db.swimCard.updateMany).toHaveBeenCalledWith({
      where: { memberId: "m1", id: { not: "c2" } },
      data: { memberId: null, status: "voided" },
    });
  });

  it("refuses a voided card", async () => {
    db.swimCard.findUnique.mockResolvedValue({ id: "c2", memberId: null, status: "voided" });
    expect((await assign()).status).toBe(400);
    expect(db.swimCard.update).not.toHaveBeenCalled();
  });
});
