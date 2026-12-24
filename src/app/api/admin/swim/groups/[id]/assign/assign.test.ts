/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { POST, DELETE } from "./route";
import { requireAdminSession } from "@/lib/api-auth";
import { prisma } from "@/lib/prisma";

vi.mock("@/lib/api-auth", () => ({ requireAdminSession: vi.fn() }));
vi.mock("@/lib/swim-coach-notifications", () => ({ recordSwimmerGroupChangeNotification: vi.fn() }));
vi.mock("@/lib/prisma", () => ({
  isSqlite: true,
  prisma: {
    swimMember: { findUnique: vi.fn(), findMany: vi.fn(), update: vi.fn() },
    swimGroup: { findUnique: vi.fn(), findMany: vi.fn() },
  },
}));

const groups = [
  { id: "a", level: "G10", category: "homme", active: true, capacity: 10, _count: { swimmers: 0 } },
  { id: "b", level: "G10", category: "homme", active: true, capacity: 10, _count: { swimmers: 0 } },
  { id: "c", level: "MAX5", category: "homme", active: true, capacity: 10, _count: { swimmers: 0 } },
];

const swimmer = (over: Record<string, unknown>) => ({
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
  ...over,
});

const assign = (groupId: string) =>
  POST(
    new NextRequest("http://localhost/x", { method: "POST", body: JSON.stringify({ memberId: "m1" }) }),
    { params: Promise.resolve({ id: groupId }) }
  );
const remove = (groupId: string) =>
  DELETE(new NextRequest("http://localhost/x?memberId=m1", { method: "DELETE" }), {
    params: Promise.resolve({ id: groupId }),
  });
const written = () => (vi.mocked(prisma.swimMember.update).mock.calls[0]![0] as any).data;

describe("swimmers with more than one group", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(requireAdminSession).mockResolvedValue({
      session: { user: { id: "admin-1", role: "admin" } } as any,
      error: null,
    });
    (vi.mocked(prisma.swimGroup.findUnique) as any).mockImplementation(
      async ({ where }: any) => groups.find((g) => g.id === where.id) ?? null
    );
    (vi.mocked(prisma.swimGroup.findMany) as any).mockImplementation(async ({ where }: any) =>
      groups.filter((g) => where.id.in.includes(g.id))
    );
    vi.mocked(prisma.swimMember.findMany).mockResolvedValue([]);
    (vi.mocked(prisma.swimMember.update) as any).mockImplementation(async ({ data }: any) => ({
      ...swimmer({}),
      ...data,
    }));
  });

  it("a confirmed swimmer given a second group stays confirmed", async () => {
    vi.mocked(prisma.swimMember.findUnique).mockResolvedValue(
      swimmer({ notes: "", priceDA: 21900, payments: [{ amount: 21900, notes: null }] }) as any
    );
    expect((await assign("b")).status).toBe(200);
    expect(written().groupStatus).toBe("accepted");
    expect(written().notes).toContain("[GROUPS:a,b]");
    expect(written().priceDA).toBe(41600);
    expect(written().paymentStatus).toBe("partial");
  });

  it("refuses a transfer when both slots are taken", async () => {
    vi.mocked(prisma.swimMember.findUnique).mockResolvedValue(swimmer({}) as any);
    expect((await assign("c")).status).toBe(409);
    expect(prisma.swimMember.update).not.toHaveBeenCalled();
  });

  it("counts a mixed formula as two slots", async () => {
    vi.mocked(prisma.swimMember.findUnique).mockResolvedValue(
      swimmer({ formula: "G10 + MAX5", notes: "" }) as any
    );
    expect((await assign("c")).status).toBe(200);
    expect(written().formula).toBe("G10 + MAX5");
    expect(written().priceDA).toBe(46400);
  });

  it("removing one group reprices from the one that remains and keeps the confirmation", async () => {
    vi.mocked(prisma.swimMember.findUnique).mockResolvedValue(swimmer({}) as any);
    expect((await remove("b")).status).toBe(200);
    expect(written()).toMatchObject({
      groupId: "a",
      formula: "G10",
      priceDA: 21900,
      paymentStatus: "paid",
    });
    // Left as it was, so the swimmer stays confirmed.
    expect(written().groupStatus).toBeUndefined();
  });
});
