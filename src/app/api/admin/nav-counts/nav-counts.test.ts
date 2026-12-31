/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { GET as getNavCounts } from "./route";
import { requireAdminSession } from "@/lib/api-auth";
import { prisma } from "@/lib/prisma";
import { NextRequest, NextResponse } from "next/server";

vi.mock("@/lib/api-auth", () => ({
  requireAdminSession: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    invoice: {
      findMany: vi.fn(),
    },
    cardDemand: {
      count: vi.fn(),
    },
    activityProposal: {
      count: vi.fn(),
    },
    checkIn: {
      count: vi.fn(),
    },
    swimLead: {
      count: vi.fn(),
    },
    swimMemberRequest: {
      count: vi.fn(),
    },
    swimGroupChangeRequest: {
      count: vi.fn(),
    },
  },
}));

describe("GET /api/admin/nav-counts", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(requireAdminSession).mockResolvedValue({
      session: { user: { id: "admin-1", role: "super_admin" } } as any,
      error: null,
    });
    // Without the shop settings, whatever this PC's own settings are.
    vi.stubEnv("STORE_API_URL", "");
    vi.stubEnv("STORE_API_KEY", "");
    vi.mocked(prisma.swimMemberRequest.count).mockResolvedValue(0);
    vi.mocked(prisma.swimGroupChangeRequest.count).mockResolvedValue(0);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("returns 401 when admin session is missing", async () => {
    vi.mocked(requireAdminSession).mockResolvedValueOnce({
      session: null,
      error: NextResponse.json({ error: "Unauthorized" }, { status: 401 }),
    });

    const req = new NextRequest("http://localhost:3000/api/admin/nav-counts");
    const res = await getNavCounts(req);
    expect(res.status).toBe(401);
  });

  it("returns consolidated counts for all navigation badges in a single call", async () => {
    vi.mocked(prisma.invoice.findMany).mockResolvedValue([
      { notes: JSON.stringify({ type: "package" }) },
      { notes: JSON.stringify({ type: "custom" }) },
      { notes: JSON.stringify({ type: "other" }) },
      { notes: "invalid-json" },
    ] as any);
    vi.mocked(prisma.cardDemand.count).mockResolvedValue(4);
    vi.mocked(prisma.activityProposal.count).mockResolvedValue(2);
    vi.mocked(prisma.checkIn.count).mockResolvedValue(7);
    // 5 pending registrations, 2 of them for a formation.
    vi.mocked(prisma.swimLead.count).mockImplementation(((args: any) =>
      Promise.resolve(args.where.category === "formation" ? 2 : 5)) as any);
    vi.mocked(prisma.swimMemberRequest.count).mockResolvedValue(3);
    vi.mocked(prisma.swimGroupChangeRequest.count).mockResolvedValue(1);

    const since = "2026-09-27T00:00:00.000Z";
    const req = new NextRequest(
      `http://localhost:3000/api/admin/nav-counts?since=${encodeURIComponent(since)}`
    );
    const res = await getNavCounts(req);
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body).toEqual({
      invoices: 2,
      demands: 4,
      proposals: 2,
      checkIns: 7,
      swim: 5,
      swimFormations: 2,
      appRequests: 4,
      store: 0,
    });
    expect(prisma.checkIn.count).toHaveBeenCalledWith({
      where: {
        status: "SUCCESS",
        scannedAt: {
          gt: new Date(since),
        },
      },
    });
  });

  it("skips checkIn query and returns 0 when since parameter is omitted or invalid", async () => {
    vi.mocked(prisma.invoice.findMany).mockResolvedValue([] as any);
    vi.mocked(prisma.cardDemand.count).mockResolvedValue(0);
    vi.mocked(prisma.activityProposal.count).mockResolvedValue(0);
    vi.mocked(prisma.swimLead.count).mockResolvedValue(1);

    const req = new NextRequest(
      "http://localhost:3000/api/admin/nav-counts?since=not-a-date"
    );
    const res = await getNavCounts(req);
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body).toEqual({
      invoices: 0,
      demands: 0,
      proposals: 0,
      checkIns: 0,
      swim: 1,
      swimFormations: 1,
      appRequests: 0,
      store: 0,
    });
    expect(prisma.checkIn.count).not.toHaveBeenCalled();
  });

  /** One call of the menu with the shop connected and the given way of answering. */
  async function countsWithShop(shop: (url: string, init: RequestInit) => Promise<Response>) {
    vi.mocked(prisma.invoice.findMany).mockResolvedValue([] as any);
    vi.mocked(prisma.cardDemand.count).mockResolvedValue(0);
    vi.mocked(prisma.activityProposal.count).mockResolvedValue(0);
    vi.mocked(prisma.swimLead.count).mockResolvedValue(1);
    vi.stubEnv("STORE_API_URL", "http://shop.test:9000");
    vi.stubEnv("STORE_API_KEY", "sk_test");
    vi.stubGlobal("fetch", vi.fn(shop));
    const res = await getNavCounts(new NextRequest("http://localhost:3000/api/admin/nav-counts"));
    return [res.status, await res.json()] as const;
  }

  it("counts the new online orders", async () => {
    const asked: string[] = [];
    const [status, body] = await countsWithShop(async (url) => {
      asked.push(url);
      return Response.json({ count: 3 });
    });
    expect([status, body.store, body.swim]).toEqual([200, 3, 1]);
    expect(asked).toEqual(["http://shop.test:9000/admin/aqa/orders/new-count"]);
  });

  it("still answers the other counts when the shop is down", async () => {
    const [status, body] = await countsWithShop(async () => {
      throw new TypeError("fetch failed");
    });
    expect([status, body.store, body.swim]).toEqual([200, 0, 1]);
  });

  it("does not wait more than 2 seconds for the shop", async () => {
    const started = Date.now();
    const [status, body] = await countsWithShop(
      (_url, init) =>
        new Promise((_resolve, reject) => init.signal!.addEventListener("abort", () => reject(init.signal!.reason)))
    );
    expect([status, body.store, body.swim]).toEqual([200, 0, 1]);
    expect(Date.now() - started).toBeLessThan(4000);
  }, 10_000);
});
