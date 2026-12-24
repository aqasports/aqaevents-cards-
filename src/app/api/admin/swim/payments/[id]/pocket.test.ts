/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { PATCH } from "./route";
import { requireAdminSession } from "@/lib/api-auth";
import { prisma } from "@/lib/prisma";
import { logAdminAction } from "@/lib/audit";

vi.mock("@/lib/api-auth", () => ({ requireAdminSession: vi.fn() }));
vi.mock("@/lib/audit", () => ({ logAdminAction: vi.fn().mockResolvedValue({}) }));
vi.mock("@/lib/prisma", () => ({
  isSqlite: true,
  prisma: {
    swimPayment: { findUnique: vi.fn(), update: vi.fn() },
    swimMember: { update: vi.fn() },
  },
}));

const pocketRow = {
  id: "p1",
  memberId: "m1",
  amount: 0,
  method: "cash",
  notes: "[USED_SIDE_POCKET:3900]",
  paidAt: new Date("2026-12-01T10:00:00.000Z"),
  createdAt: new Date("2026-12-01T10:00:00.000Z"),
};
const member = {
  id: "m1",
  swimId: "SWM-1",
  fullName: "Pocket Swimmer",
  category: "homme",
  duration: "3m",
  formula: "G10",
  priceDA: 21900,
  paymentStatus: "partial",
  notes: "[SIDE_POCKET:100]",
  groupId: null,
  group: null,
  dateOfStart: new Date("2026-10-01T00:00:00.000Z"),
  payments: [pocketRow],
};

const patch = (amount: number) =>
  PATCH(
    new NextRequest("http://localhost/api/admin/swim/payments/p1", {
      method: "PATCH",
      body: JSON.stringify({ amount, method: "cash" }),
    }),
    { params: Promise.resolve({ id: "p1" }) }
  );

describe("PATCH a payment made from the side pocket", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(logAdminAction).mockResolvedValue({} as any);
    vi.mocked(requireAdminSession).mockResolvedValue({
      session: { user: { id: "admin-1", role: "admin" } } as any,
      error: null,
    });
    vi.mocked(prisma.swimPayment.findUnique).mockResolvedValue({ ...pocketRow, member } as any);
    (vi.mocked(prisma.swimPayment.update) as any).mockImplementation(async ({ data }: any) => ({ ...pocketRow, ...data }));
    (vi.mocked(prisma.swimMember.update) as any).mockImplementation(async ({ data }: any) => ({ ...member, ...data }));
  });

  it("corrects the pocket amount and gives the difference back", async () => {
    expect((await patch(1000)).status).toBe(200);
    const row = (vi.mocked(prisma.swimPayment.update).mock.calls[0]![0] as any).data;
    expect(row.amount).toBe(0);
    expect(row.notes).toContain("[USED_SIDE_POCKET:1000]");
    const swimmer = (vi.mocked(prisma.swimMember.update).mock.calls[0]![0] as any).data;
    expect(swimmer.notes).toContain("[SIDE_POCKET:3000]");
  });

  it("refuses to take more than the pocket holds", async () => {
    expect((await patch(4100)).status).toBe(400);
    expect(prisma.swimPayment.update).not.toHaveBeenCalled();
  });
});
