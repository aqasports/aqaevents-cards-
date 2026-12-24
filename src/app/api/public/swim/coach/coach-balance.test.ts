/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "./[coachId]/route";
import { prisma } from "@/lib/prisma";

vi.mock("@/lib/rate-limit", () => ({
  checkAndIncrement: vi.fn().mockResolvedValue({ limited: false }),
  getClientIp: vi.fn().mockReturnValue("1.1.1.1"),
}));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    coach: { findUnique: vi.fn() },
    swimGroup: { findMany: vi.fn() },
    swimMember: { findMany: vi.fn() },
  },
}));

describe("public coach page balance", () => {
  it("counts side pocket use and leaves out the previous term", async () => {
    const swimmer = {
      id: "m1",
      swimId: "SWM-000001",
      fullName: "Amine Test",
      category: "homme",
      formula: "G10",
      duration: "3m",
      priceDA: 3000,
      groupId: "a",
      notes: "[TERM:2026-10-01:2000:2026-07-01:0]",
      dateOfStart: new Date("2026-10-01T00:00:00.000Z"),
      payments: [
        { id: "old", amount: 2000, method: "cash", notes: null, paidAt: new Date() },
        { id: "new", amount: 1000, method: "cash", notes: null, paidAt: new Date() },
        { id: "pocket", amount: 0, method: "cash", notes: "[USED_SIDE_POCKET:500]", paidAt: new Date() },
      ],
    };
    vi.mocked(prisma.coach.findUnique).mockResolvedValue({ id: "c1", name: "Sami", active: true } as any);
    vi.mocked(prisma.swimGroup.findMany).mockResolvedValue([
      { id: "a", name: "A", level: "G10", coachName: "Sami", schedule: "", capacity: 10, notes: null, swimmers: [swimmer] },
    ] as any);
    vi.mocked(prisma.swimMember.findMany).mockResolvedValue([]);

    const res = await GET(new NextRequest("http://localhost/x"), { params: Promise.resolve({ coachId: "c1" }) });
    const body = await res.json();

    expect(body.groups[0].swimmers[0]).toMatchObject({ totalPaid: 1500, remaining: 1500 });
  });
});
