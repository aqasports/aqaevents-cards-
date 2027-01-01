/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";
import { POST } from "./route";
import { requireAdminSession } from "@/lib/api-auth";
import { prisma } from "@/lib/prisma";
import { updateCallRecords } from "@/lib/swim-calls-server";
import { logAdminAction } from "@/lib/audit";

vi.mock("@/lib/api-auth", () => ({ requireAdminSession: vi.fn() }));
vi.mock("@/lib/audit", () => ({ logAdminAction: vi.fn() }));
vi.mock("@/lib/swim-calls-server", () => ({ updateCallRecords: vi.fn() }));
vi.mock("@/lib/prisma", () => ({
  isSqlite: true,
  prisma: {
    swimMember: { findUnique: vi.fn(), update: vi.fn() },
    swimGroup: { findMany: vi.fn() },
  },
}));

const groups = [
  { id: "a", level: "G10", active: true },
  { id: "b", level: "G10", active: true },
];
const swimmer = {
  id: "m1",
  swimId: "SWM-1",
  fullName: "Two Groups",
  category: "homme",
  formula: "2x G10",
  duration: "3m",
  priceDA: 41600,
  groupId: "a",
  groupStatus: "accepted",
  notes: "[GROUPS:a,b]",
  dateOfStart: new Date("2026-10-01T00:00:00.000Z"),
  payments: [{ amount: 41600, notes: null }],
};

const renew = (body: Record<string, unknown>) =>
  POST(
    new NextRequest("http://localhost/x", { method: "POST", body: JSON.stringify({ memberId: "m1", ...body }) })
  );
const written = () => (vi.mocked(prisma.swimMember.update).mock.calls[0]![0] as any).data;

describe("renewal", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2027-01-05T12:00:00.000Z"));
    vi.mocked(requireAdminSession).mockResolvedValue({
      session: { user: { id: "admin-1", role: "admin" } } as any,
      error: null,
    });
    vi.mocked(logAdminAction).mockResolvedValue({} as any);
    vi.mocked(updateCallRecords).mockImplementation(async (change) => void change({}));
    vi.mocked(prisma.swimMember.findUnique).mockResolvedValue(swimmer as any);
    (vi.mocked(prisma.swimGroup.findMany) as any).mockImplementation(async ({ where }: any) =>
      groups.filter((g) => where.id.in.includes(g.id))
    );
    (vi.mocked(prisma.swimMember.update) as any).mockImplementation(async ({ data }: any) => ({ ...swimmer, ...data }));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("still reports success when only the call log cannot be read", async () => {
    vi.mocked(updateCallRecords).mockRejectedValue(new Error("db timeout"));
    const res = await renew({ groupId: "b", startDate: "2027-01-10", formula: "2x G10", duration: "9m" });
    expect(res.status).toBe(200);
  });

  it("keeps both groups, uses the chosen date and starts a new unpaid term", async () => {
    const res = await renew({ groupId: "b", startDate: "2027-01-10", formula: "2x G10", duration: "9m" });
    expect(res.status).toBe(200);
    expect(written().groupId).toBe("a");
    expect(written().notes).toContain("[GROUPS:a,b]");
    expect(written().notes).toContain("[TERM:2027-01-10:41600:2026-10-01:");
    expect(written().subscriptionStart.toISOString().slice(0, 10)).toBe("2027-01-10");
    expect(written().subscriptionEnd).toBeInstanceOf(Date);
    // Blank price with a new duration: priced from the two groups kept.
    expect(written().priceDA).toBe(124500);
    expect(written().paymentStatus).toBe("unpaid");
    expect(written().groupStatus).toBe("accepted");
  });

  it("does not charge a settled old debt again", async () => {
    vi.mocked(prisma.swimMember.findUnique).mockResolvedValue({
      ...swimmer,
      priceDA: 45600,
      notes: "[GROUPS:a,b] [DEBT:4000:Old season]",
      payments: [{ amount: 45600, notes: null }],
    } as any);
    const res = await renew({ groupId: "b", startDate: "2027-01-10", formula: "2x G10", duration: "3m" });
    expect(res.status).toBe(200);
    expect(written().priceDA).toBe(41600);
    expect(written().notes).not.toContain("DEBT");
    expect(written().notes).toContain("[GROUPS:a,b]");
  });
});
