import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "./route";
import { prisma } from "@/lib/prisma";
import { signStoreRequest } from "@/lib/store-integration";
import { formatArticleDescription } from "@/lib/swim-equipment-utils";

vi.mock("@/lib/prisma", () => ({
  prisma: { swimEquipmentArticle: { findMany: vi.fn() } },
}));

vi.mock("@/lib/logger", () => ({
  logger: { error: vi.fn(), info: vi.fn(), warn: vi.fn() },
}));

const SECRET = "stock-secret";

function signedGet(secret = SECRET) {
  const ts = Math.floor(Date.now() / 1000);
  return new NextRequest("http://localhost:3000/api/integrations/store/stock", {
    headers: { "x-aqa-timestamp": String(ts), "x-aqa-signature": signStoreRequest(secret, ts, "") },
  });
}

describe("Store stock API (/api/integrations/store/stock)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.STORE_WEBHOOK_SECRET = SECRET;
  });

  afterEach(() => {
    delete process.env.STORE_WEBHOOK_SECRET;
  });

  it("returns 401 for a wrong signature", async () => {
    const res = await GET(signedGet("wrong"));
    expect(res.status).toBe(401);
    expect(prisma.swimEquipmentArticle.findMany).not.toHaveBeenCalled();
  });

  it("lists tracked stock keyed by SKU or code, skipping untracked articles", async () => {
    vi.mocked(prisma.swimEquipmentArticle.findMany).mockResolvedValue([
      { code: "goggles", description: formatArticleDescription({ stockQty: 14, sku: "AQA-GOG" }, "x") },
      { code: "cap", description: formatArticleDescription({ stockQty: 0 }, "") },
      { code: "fins", description: "no tracking" },
    ] as never);

    const res = await GET(signedGet());
    expect(res.status).toBe(200);
    expect((await res.json()).items).toEqual([
      { sku: "aqa-gog", code: "goggles", quantity: 14 },
      { sku: "cap", code: "cap", quantity: 0 },
    ]);
  });
});
