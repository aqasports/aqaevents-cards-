import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const { db } = vi.hoisted(() => ({
  db: {
    swimMember: { findMany: vi.fn() },
    platformSetting: { findUnique: vi.fn(), create: vi.fn(), updateMany: vi.fn() },
  },
}));
vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/lib/api-auth", () => ({ requireAdminSession: vi.fn().mockResolvedValue({ session: { user: { id: "a1" } } }) }));
vi.mock("@/lib/audit", () => ({ logAdminAction: vi.fn().mockResolvedValue(undefined) }));
vi.mock("@/lib/swim-member-lock", () => ({ withMemberLock: vi.fn() }));

import { POST } from "./route";

const snapshot = [{ memberId: "m1", swimId: "s1", month: "Janvier", billingMode: "monthly", priceDA: 3000 }];
const stored = (iso: string) => ({ value: JSON.stringify([{ id: "b1", paymentStatus: "unpaid" }]), updatedAt: new Date(iso) });

beforeEach(() => {
  vi.clearAllMocks();
  db.swimMember.findMany.mockResolvedValue([{ id: "m1", swimId: "s1", fullName: "A", notes: null }]);
});

describe("confirming a pool payment", () => {
  it("stores the status and the paid snapshot in one write, only over the version it read", async () => {
    db.platformSetting.findUnique.mockResolvedValue(stored("2026-01-01"));
    db.platformSetting.updateMany.mockResolvedValue({ count: 1 });
    const res = await POST(
      new NextRequest("http://localhost/x", {
        method: "POST",
        body: JSON.stringify({ memberIds: ["m1"], bordereauId: "b1", paidSnapshot: snapshot }),
      })
    );
    expect((await res.json()).bordereauSaved).toBe(true);
    const { where, data } = db.platformSetting.updateMany.mock.calls[0][0];
    expect(where.updatedAt).toEqual(new Date("2026-01-01"));
    expect(JSON.parse(data.value)[0]).toMatchObject({ paymentStatus: "paid", paidSnapshot: snapshot });
  });
});
