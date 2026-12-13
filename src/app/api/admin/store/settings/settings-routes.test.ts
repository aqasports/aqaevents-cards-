/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";
import { getServerSession } from "next-auth";
import { GET as SETTINGS, POST as SAVE_SETTINGS } from "./route";
import { GET as RATES, POST as SAVE_RATES } from "../delivery/route";
import { prisma } from "@/lib/prisma";

// The real role check runs: only the signed-in user is faked.
vi.mock("next-auth", () => ({ getServerSession: vi.fn() }));
vi.mock("@/lib/auth-options", () => ({ authOptions: {} }));
vi.mock("@/lib/logger", () => ({ logger: { error: vi.fn(), info: vi.fn(), warn: vi.fn() } }));
vi.mock("@/lib/prisma", () => ({
  prisma: { adminUser: { findUnique: vi.fn() }, auditLog: { create: vi.fn() } },
}));

const shop = vi.fn();
const signedIn = (role: string) => {
  vi.mocked(getServerSession).mockResolvedValue({ user: { id: "u1" } } as any);
  vi.mocked(prisma.adminUser.findUnique).mockResolvedValue({ id: "u1", role } as any);
};
const request = (sent: unknown) => new NextRequest("http://localhost/x", { method: "POST", body: JSON.stringify(sent) });
const answer = async (res: any) => [res.status, await res.json()];

const rate = { wilaya_code: 16, wilaya_name: "Alger", home_price: 500, desk_price: null, active: true };
const saves = [
  ["settings", () => SAVE_SETTINGS(request({ settings: { whatsapp: "0550000000" } }))],
  ["delivery", () => SAVE_RATES(request({ rates: [rate] }))],
] as const;

beforeEach(() => {
  vi.resetAllMocks();
  signedIn("super_admin");
  vi.stubGlobal("fetch", shop);
  vi.stubEnv("STORE_API_URL", "http://shop.test:9000");
  vi.stubEnv("STORE_API_KEY", "sk_test");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe.each(saves)("saving %s", (_name, save) => {
  it("is refused to staff", async () => {
    signedIn("staff");
    expect((await save()).status).toBe(403);
    expect(shop).not.toHaveBeenCalled();
    expect(prisma.auditLog.create).not.toHaveBeenCalled();
  });

  it("answers 503 when the store is not configured", async () => {
    vi.stubEnv("STORE_API_KEY", "");
    expect(await answer(await save())).toEqual([503, { error: "store not connected" }]);
    expect(shop).not.toHaveBeenCalled();
  });

  it("writes an audit line only after the store said yes", async () => {
    shop.mockResolvedValueOnce(new Response("boom", { status: 500 }));
    expect((await save()).status).toBe(502);
    expect(prisma.auditLog.create).not.toHaveBeenCalled();
    shop.mockResolvedValueOnce(Response.json({ settings: {}, featured_product_ids: [], rates: [] }));
    expect((await save()).status).toBe(200);
    expect(prisma.auditLog.create).toHaveBeenCalledTimes(1);
  });
});

describe("shop settings", () => {
  it("lets staff read them", async () => {
    signedIn("staff");
    const stored = { settings: { whatsapp: "213550000000" }, featured_product_ids: ["prod_1"] };
    shop.mockResolvedValue(Response.json(stored));
    expect(await answer(await SETTINGS())).toEqual([200, stored]);
    expect(shop.mock.calls[0][0]).toBe("http://shop.test:9000/admin/aqa/settings");
  });

  it("shows which keys the store refused", async () => {
    shop.mockResolvedValue(Response.json({ message: "invalid_settings", keys: ["whatsapp"] }, { status: 400 }));
    expect(await answer(await SAVE_SETTINGS(request({ settings: { whatsapp: "12" } })))).toEqual([
      400,
      { error: "invalid_settings", keys: ["whatsapp"] },
    ]);
  });

  it("sends only what was given, so nothing else changes", async () => {
    shop.mockResolvedValue(Response.json({ settings: {}, featured_product_ids: ["prod_1"] }));
    await SAVE_SETTINGS(request({ featured_product_ids: ["prod_1"] }));
    expect(JSON.parse(shop.mock.calls[0][1].body)).toEqual({ featured_product_ids: ["prod_1"] });
  });

  it("refuses a body that is not settings", async () => {
    expect((await SAVE_SETTINGS(request({ settings: { whatsapp: 5 } }))).status).toBe(400);
    expect((await SAVE_SETTINGS(request({}))).status).toBe(400);
    expect(shop).not.toHaveBeenCalled();
  });
});

describe("delivery prices", () => {
  it("lets staff read them", async () => {
    signedIn("staff");
    shop.mockResolvedValue(Response.json({ rates: [rate] }));
    expect(await answer(await RATES())).toEqual([200, { rates: [rate] }]);
    expect(shop.mock.calls[0][0]).toBe("http://shop.test:9000/admin/aqa/delivery/rates");
  });

  it("sends the five fields of a rate and nothing else", async () => {
    shop.mockResolvedValue(Response.json({ rates: [] }));
    await SAVE_RATES(request({ rates: [{ ...rate, id: "dr_1", created_at: "2026-01-01" }] }));
    expect(JSON.parse(shop.mock.calls[0][1].body)).toEqual({ rates: [rate] });
  });

  it("refuses a price that is not a whole number of dinars, or no rate at all", async () => {
    for (const rates of [[{ ...rate, home_price: -1 }], [{ ...rate, home_price: 1.5 }], [{ ...rate, home_price: "5" }], []]) {
      expect((await SAVE_RATES(request({ rates }))).status).toBe(400);
    }
    expect(shop).not.toHaveBeenCalled();
  });
});
