/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { POST } from "./route";
import { requireAdminSession } from "@/lib/api-auth";
import { prisma } from "@/lib/prisma";
import { logAdminAction } from "@/lib/audit";
import { NextRequest } from "next/server";

vi.mock("@/lib/api-auth", () => ({
  requireAdminSession: vi.fn(),
}));

vi.mock("@/lib/audit", () => ({
  logAdminAction: vi.fn().mockResolvedValue({}),
}));

vi.mock("@/lib/prisma", () => ({
  isSqlite: true,
  prisma: {
    swimMember: {
      findUnique: vi.fn(),
      update: vi.fn(),
    },
    swimPayment: {
      create: vi.fn(),
    },
  },
}));

function starterMember(payments: any[] = [], paymentStatus = "paid") {
  return {
    id: "mem-1",
    swimId: "SWM-001001",
    fullName: "Test Starter",
    duration: "1m",
    formula: "Starter",
    priceDA: 7800,
    paymentStatus,
    notes: "",
    dateOfStart: new Date("2026-10-01T00:00:00.000Z"),
    subscriptionStart: new Date("2026-10-01T00:00:00.000Z"),
    subscriptionEnd: new Date("2026-10-31T00:00:00.000Z"),
    payments,
  };
}

function postBody(body: Record<string, unknown>) {
  return new NextRequest("http://localhost:3000/api/admin/swim/payments", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

describe("POST /api/admin/swim/payments -- no automatic next-month encaissement", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.useFakeTimers();
    // After the 25th: next month (November) is already active, October is still owed.
    vi.setSystemTime(new Date("2026-10-28T12:00:00.000Z"));

    vi.mocked(logAdminAction).mockResolvedValue({} as any);
    vi.mocked(requireAdminSession).mockResolvedValue({
      session: { user: { id: "admin-1", role: "admin" } } as any,
      error: null,
    });
    (vi.mocked(prisma.swimPayment.create) as any).mockImplementation(
      async ({ data }: any) => ({ id: "pay-new", createdAt: new Date(), ...data }) as any
    );
    (vi.mocked(prisma.swimMember.update) as any).mockImplementation(
      async ({ data }: any) => ({ ...starterMember(), ...data, group: null }) as any
    );
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("a plain settle after the 25th goes to the oldest unpaid month, not next month", async () => {
    vi.mocked(prisma.swimMember.findUnique).mockResolvedValue(starterMember([], "unpaid") as any);

    const res = await POST(postBody({ memberId: "mem-1", amount: 7800, method: "cash" }));
    expect(res.status).toBe(201);

    const created = vi.mocked(prisma.swimPayment.create).mock.calls[0]![0] as any;
    expect(created.data.notes).toContain("[MONTH:2026-10]");
    expect(created.data.notes).not.toContain("2026-11");

    const updated = vi.mocked(prisma.swimMember.update).mock.calls[0]![0] as any;
    expect(updated.data.notes || "").not.toContain("[NEXT_MONTH_PAID:");
  });

  it("a partial advance for next month does not write [NEXT_MONTH_PAID] or extend the period", async () => {
    vi.mocked(prisma.swimMember.findUnique).mockResolvedValue(
      starterMember([
        { id: "p1", amount: 7800, method: "cash", notes: "[MONTH:2026-10] Octobre", paidAt: new Date("2026-10-02T10:00:00.000Z") },
      ]) as any
    );

    const res = await POST(
      postBody({
        memberId: "mem-1",
        amount: 3000,
        method: "cash",
        action: "cover_month",
        targetMonth: "2026-11",
        isNextMonth: true,
        extendSubscription: true,
      })
    );
    expect(res.status).toBe(201);

    const updated = vi.mocked(prisma.swimMember.update).mock.calls[0]![0] as any;
    expect(updated.data.notes || "").not.toContain("[NEXT_MONTH_PAID:");
    expect(updated.data.subscriptionEnd).toBeUndefined();
    expect(updated.data.paymentStatus).toBe("partial");
  });

  it("a full manual payment for next month marks it paid and extends to its last day", async () => {
    vi.mocked(prisma.swimMember.findUnique).mockResolvedValue(
      starterMember([
        { id: "p1", amount: 7800, method: "cash", notes: "[MONTH:2026-10] Octobre", paidAt: new Date("2026-10-02T10:00:00.000Z") },
      ]) as any
    );

    const res = await POST(
      postBody({
        memberId: "mem-1",
        amount: 7800,
        method: "cash",
        action: "cover_month",
        targetMonth: "2026-11",
        isNextMonth: true,
        extendSubscription: true,
      })
    );
    expect(res.status).toBe(201);

    const updated = vi.mocked(prisma.swimMember.update).mock.calls[0]![0] as any;
    expect(updated.data.notes).toContain("[NEXT_MONTH_PAID:2026-11]");
    expect(new Date(updated.data.subscriptionEnd).toISOString().slice(0, 10)).toBe("2026-11-30");
    expect(updated.data.paymentStatus).toBe("paid");
  });
});
