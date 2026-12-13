/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest, NextResponse } from "next/server";
import { POST as COUNT } from "./route";
import { POST as SEND } from "./send/route";
import { requireAdminSession } from "@/lib/api-auth";
import { prisma } from "@/lib/prisma";

vi.mock("@/lib/api-auth", () => ({ requireAdminSession: vi.fn() }));
vi.mock("@/lib/logger", () => ({ logger: { error: vi.fn(), info: vi.fn(), warn: vi.fn() } }));
vi.mock("@/lib/prisma", () => ({
  prisma: { platformSetting: { findMany: vi.fn(), count: vi.fn(), deleteMany: vi.fn() } },
}));

const shop = vi.fn();
const count = (body: unknown) =>
  COUNT(new NextRequest("http://localhost/x", { method: "POST", body: JSON.stringify(body) }));

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(requireAdminSession).mockResolvedValue({ session: { user: { id: "u1", role: "staff" } } as any, error: null });
  vi.mocked(prisma.platformSetting.findMany).mockResolvedValue([]);
  vi.mocked(prisma.platformSetting.count).mockResolvedValue(0);
  vi.stubGlobal("fetch", shop);
  vi.stubEnv("STORE_API_URL", "http://shop.test:9000");
  vi.stubEnv("STORE_API_KEY", "sk_test");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("POST /api/admin/store/stock", () => {
  it("lets staff pass a count to the store", async () => {
    const stock = [{ sku: "test-jammer/M", stocked: 7, reserved: 0, available: 7 }];
    shop.mockResolvedValue(Response.json({ stock }));
    const res = await count({ sku: "test-jammer/M", count: 7 });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ stock });
    const [url, init] = shop.mock.calls[0];
    expect(url).toBe("http://shop.test:9000/admin/aqa/stock/count");
    expect(JSON.parse(init.body)).toEqual({ sku: "test-jammer/M", count: 7 });
  });

  it("sends the waiting pool sales before the count, or they would come off the new number again", async () => {
    vi.mocked(prisma.platformSetting.findMany).mockResolvedValue([
      { key: "store_stock_pending:s1", value: JSON.stringify({ at: "2026-12-08T09:00:00.000Z", lines: [] }) },
    ] as any);
    shop.mockImplementation(async () => Response.json({ results: [{ ok: true, unknown_skus: [] }], stock: [] }));
    await count({ sku: "test-jammer/M", count: 7 });
    expect(shop.mock.calls.map(([url]) => url.replace("http://shop.test:9000", ""))).toEqual([
      "/admin/aqa/stock/holds",
      "/admin/aqa/stock/count",
    ]);
  });

  it("refuses anything but a whole number from 0", async () => {
    for (const body of [{ sku: "a/M", count: -1 }, { sku: "a/M", count: 1.5 }, { sku: "a/M", count: "7" }, { count: 1 }]) {
      expect((await count(body)).status).toBe(400);
    }
    expect(shop).not.toHaveBeenCalled();
  });

  it("answers what the store refused, and 502 when it cannot be reached", async () => {
    shop.mockResolvedValueOnce(Response.json({ message: "unknown_sku" }, { status: 404 }));
    const unknown = await count({ sku: "test-jammer/XL", count: 3 });
    expect([unknown.status, await unknown.json()]).toEqual([404, { error: "unknown_sku" }]);
    shop.mockRejectedValueOnce(new TypeError("fetch failed"));
    expect((await count({ sku: "test-jammer/M", count: 3 })).status).toBe(502);
  });

  it("answers 503 when the store is not connected, and asks for a sign-in first", async () => {
    vi.stubEnv("STORE_API_KEY", "");
    for (const res of [await count({ sku: "a/M", count: 1 }), await SEND()]) {
      expect([res.status, await res.json()]).toEqual([503, { error: "store not connected" }]);
    }
    vi.mocked(requireAdminSession).mockResolvedValue({
      session: null,
      error: NextResponse.json({ error: "Unauthorized" }, { status: 401 }),
    } as any);
    expect((await count({ sku: "a/M", count: 1 })).status).toBe(401);
    expect((await SEND()).status).toBe(401);
    expect(shop).not.toHaveBeenCalled();
  });
});

describe("POST /api/admin/store/stock/send", () => {
  it("lets staff send what is waiting", async () => {
    const res = await SEND();
    expect([res.status, await res.json()]).toEqual([200, { pending: 0, warnings: [] }]);
    expect(shop).not.toHaveBeenCalled();
  });
});
