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

describe("POST /api/admin/swim/payments -- side pocket and upgrade", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-10T12:00:00.000Z"));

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

  const paid = (month: string, amount = 7800) => ({
    id: `p-${month}`,
    amount,
    method: "cash",
    notes: `[MONTH:${month}]`,
    paidAt: new Date(`${month}-02T10:00:00.000Z`),
  });
  const written = () => (vi.mocked(prisma.swimMember.update).mock.calls[0]![0] as any).data;
  const createdRow = () => (vi.mocked(prisma.swimPayment.create).mock.calls[0]![0] as any).data;

  it("using the side pocket saves a real line with no cash on it", async () => {
    vi.mocked(prisma.swimMember.findUnique).mockResolvedValue({
      ...starterMember([paid("2026-10"), paid("2026-11")], "unpaid"),
      notes: "[SIDE_POCKET:7800]",
    } as any);

    const res = await POST(
      postBody({ memberId: "mem-1", amount: 7800, sidePocketAmount: 7800, action: "use_side_pocket" })
    );
    expect(res.status).toBe(201);
    expect(createdRow().amount).toBe(0);
    expect(createdRow().notes).toContain("[USED_SIDE_POCKET:7800]");
    expect(written().notes).not.toContain("[SIDE_POCKET:");
    expect(written().paymentStatus).toBe("paid");
  });

  it("a second pocket use of another amount within 5 seconds is not merged", async () => {
    const first = {
      id: "u1",
      amount: 0,
      method: "cash",
      notes: "[USED_SIDE_POCKET:1000]",
      paidAt: new Date("2026-12-10T11:59:58.000Z"),
    };
    vi.mocked(prisma.swimMember.findUnique).mockResolvedValue({
      ...starterMember([first], "partial"),
      notes: "[SIDE_POCKET:5000]",
    } as any);

    await POST(postBody({ memberId: "mem-1", amount: 2000, sidePocketAmount: 2000, action: "use_side_pocket" }));
    expect(createdRow().notes).toContain("[USED_SIDE_POCKET:2000]");
  });

  it("an upgrade is priced by the server and starts at the current month", async () => {
    vi.mocked(prisma.swimMember.findUnique).mockResolvedValue(
      starterMember([paid("2026-10"), paid("2026-11"), paid("2026-12", 1000)], "partial") as any
    );

    const res = await POST(
      postBody({
        memberId: "mem-1",
        amount: 14100,
        action: "upgrade_formula",
        targetDuration: "3m",
        targetPriceDA: 1,
      })
    );
    expect(res.status).toBe(201);
    expect(written().priceDA).toBe(21900);
    expect(written().formula).toBe("G10 Silver (3m)");
    expect(written().subscriptionStart.toISOString().slice(0, 10)).toBe("2026-12-01");
    expect(written().notes).toContain("[TERM:2026-12-01:15600:2026-10-01:");
    // 1000 already paid for December plus 14100 is short of 21900.
    expect(written().paymentStatus).toBe("partial");
  });

  it("an upgrade is refused while an earlier month is unpaid", async () => {
    vi.mocked(prisma.swimMember.findUnique).mockResolvedValue(
      starterMember([paid("2026-10")], "partial") as any
    );

    const res = await POST(
      postBody({ memberId: "mem-1", amount: 100, action: "upgrade_formula", targetDuration: "3m" })
    );
    expect(res.status).toBe(409);
    expect((await res.json()).error).toContain("2026-11");
    expect(prisma.swimPayment.create).not.toHaveBeenCalled();
    expect(prisma.swimMember.update).not.toHaveBeenCalled();
  });
});

describe("POST /api/admin/swim/payments -- high formulas (3m, 6m, 9m) renewal & upgrade", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-26T12:00:00.000Z"));

    vi.mocked(logAdminAction).mockResolvedValue({} as any);
    vi.mocked(requireAdminSession).mockResolvedValue({
      session: { user: { id: "admin-1", role: "admin" } } as any,
      error: null,
    });
    (vi.mocked(prisma.swimPayment.create) as any).mockImplementation(
      async ({ data }: any) => ({ id: "pay-new", createdAt: new Date(), ...data }) as any
    );
    (vi.mocked(prisma.swimMember.update) as any).mockImplementation(
      async ({ data }: any) => ({ ...silver3mMember(), ...data, group: null }) as any
    );
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  function silver3mMember(overrides: Record<string, unknown> = {}) {
    return {
      id: "mem-3m",
      swimId: "SWM-003001",
      fullName: "Silver Swimmer",
      category: "homme",
      duration: "3m",
      formula: "G10 Silver (3m)",
      priceDA: 21900,
      paymentStatus: "paid",
      groupId: null,
      notes: "",
      dateOfStart: new Date("2026-10-01T00:00:00.000Z"),
      subscriptionStart: new Date("2026-10-01T00:00:00.000Z"),
      subscriptionEnd: new Date("2026-12-29T00:00:00.000Z"),
      payments: [
        { id: "p-old", amount: 21900, method: "cash", notes: null, paidAt: new Date("2026-10-02T10:00:00.000Z") },
      ],
      ...overrides,
    };
  }

  const written = () => (vi.mocked(prisma.swimMember.update).mock.calls[0]![0] as any).data;
  const createdRow = () => (vi.mocked(prisma.swimPayment.create).mock.calls[0]![0] as any).data;

  it("renews a paid 3m swimmer into a 6m term automatically with exclusions and partial payment tracking", async () => {
    vi.mocked(prisma.swimMember.findUnique).mockResolvedValue(silver3mMember() as any);

    const res = await POST(
      postBody({
        memberId: "mem-3m",
        amount: 20000,
        method: "cash",
        action: "renew_subscription",
        targetDuration: "6m",
      })
    );
    expect(res.status).toBe(201);
    expect(createdRow().notes).toContain("[RENEWAL:6m]");
    expect(written().duration).toBe("6m");
    expect(written().formula).toBe("G10 Gold (6m)");
    expect(written().priceDA).toBe(43500);
    // Continuous renewal: starts Dec 30 (day after Dec 29 end) and skips Ramadan + Eid 2027
    expect(new Date(written().subscriptionStart).toISOString().slice(0, 10)).toBe("2026-12-30");
    expect(new Date(written().subscriptionEnd).toISOString().slice(0, 10)).toBe("2027-08-02");
    expect(written().notes).toContain("[TERM:2026-12-30:21900:2026-10-01:");
    expect(written().notes).toContain(":3m:21900:2026-12-29:renewal]");
    // 20,000 DA paid toward new 43,500 DA term -> partial (old 21,900 DA is closed in priorDA)
    expect(written().paymentStatus).toBe("partial");
  });

  it("opens an unpaid renewed term cleanly when amount is 0", async () => {
    vi.mocked(prisma.swimMember.findUnique).mockResolvedValue(silver3mMember() as any);

    const res = await POST(
      postBody({
        memberId: "mem-3m",
        amount: 0,
        action: "renew_subscription",
        targetDuration: "3m",
      })
    );
    expect(res.status).toBe(201);
    expect(prisma.swimPayment.create).not.toHaveBeenCalled();
    expect(written().priceDA).toBe(21900);
    expect(new Date(written().subscriptionStart).toISOString().slice(0, 10)).toBe("2026-12-30");
    expect(written().paymentStatus).toBe("unpaid");
  });

  it("does not charge a settled old debt again at the renewal", async () => {
    vi.mocked(prisma.swimMember.findUnique).mockResolvedValue(
      silver3mMember({
        priceDA: 25900,
        notes: "[DEBT:4000:Old season]",
        payments: [{ id: "p-old", amount: 25900, method: "cash", notes: null, paidAt: new Date("2026-10-02T10:00:00.000Z") }],
      }) as any
    );

    const res = await POST(postBody({ memberId: "mem-3m", amount: 21900, action: "renew_subscription", targetDuration: "3m" }));
    expect(res.status).toBe(201);
    expect(written().priceDA).toBe(21900);
    expect(written().paymentStatus).toBe("paid");
  });

  it("refuses renewal while current 3m term still has unpaid partial balance", async () => {
    vi.mocked(prisma.swimMember.findUnique).mockResolvedValue(
      silver3mMember({
        paymentStatus: "partial",
        payments: [{ id: "p-part", amount: 10000, method: "cash", notes: null, paidAt: new Date("2026-10-02T10:00:00.000Z") }],
      }) as any
    );

    const res = await POST(
      postBody({ memberId: "mem-3m", amount: 21900, action: "renew_subscription", targetDuration: "3m" })
    );
    expect(res.status).toBe(409);
    expect((await res.json()).error).toContain("11900");
    expect(prisma.swimPayment.create).not.toHaveBeenCalled();
  });

  it("rejects cover_month on a 3m/6m/9m swimmer", async () => {
    vi.mocked(prisma.swimMember.findUnique).mockResolvedValue(silver3mMember() as any);

    const res = await POST(
      postBody({
        memberId: "mem-3m",
        amount: 21900,
        action: "cover_month",
        targetMonth: "2027-01",
      })
    );
    expect(res.status).toBe(400);
    expect(prisma.swimPayment.create).not.toHaveBeenCalled();
  });

  it("rejects downgrade or same-tier upgrade and expired mid-term upgrades", async () => {
    vi.mocked(prisma.swimMember.findUnique).mockResolvedValue(silver3mMember() as any);

    const sameTier = await POST(
      postBody({ memberId: "mem-3m", amount: 1000, action: "upgrade_formula", targetDuration: "3m" })
    );
    expect(sameTier.status).toBe(400);

    vi.setSystemTime(new Date("2027-01-10T12:00:00.000Z"));
    const expiredUpg = await POST(
      postBody({ memberId: "mem-3m", amount: 21600, action: "upgrade_formula", targetDuration: "6m" })
    );
    expect(expiredUpg.status).toBe(409);
    expect((await expiredUpg.json()).error).toContain("expired");
  });

  it("upgrades an active 3m swimmer to 6m deducting current term payment and recording enriched upgrade marker", async () => {
    vi.mocked(prisma.swimMember.findUnique).mockResolvedValue(silver3mMember() as any);

    const res = await POST(
      postBody({ memberId: "mem-3m", amount: 21600, action: "upgrade_formula", targetDuration: "6m" })
    );
    expect(res.status).toBe(201);
    expect(written().duration).toBe("6m");
    expect(written().formula).toBe("G10 Gold (6m)");
    expect(written().priceDA).toBe(43500);
    expect(written().paymentStatus).toBe("paid");
    expect(written().notes).toContain(":3m:21900:2026-12-29:upgrade]");
  });
});
