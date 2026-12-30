import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));

import { GET } from "./store/route";
import { signMemberAccessToken } from "@/lib/member-auth";
import { memberStoreResponseSchema } from "@/lib/member-contract";

const get = (withToken = true) =>
  new NextRequest("http://localhost/api/members/store", {
    headers: withToken ? { Authorization: `Bearer ${signMemberAccessToken("acc_1", "ses_1")}` } : {},
  });

const product = (over: object = {}) => ({
  id: "p1",
  version: "1",
  texts: { fr: { title: "Lunettes" }, ar: { title: "" }, en: { title: "Goggles" } },
  brand: "arena",
  categories: [],
  published: true,
  featured: false,
  is_new: true,
  no_member_discount: false,
  colours: [
    { name: null, code: "gog-1", price: 0, photos: [], sizes: [{ size: "U" }] },
    { name: null, code: "gog-2", price: 2800, photos: ["https://x.test/a.jpg"], sizes: [{ size: "U" }] },
  ],
  stock: [{ sku: "gog-1/U", stocked: 4, reserved: 1, available: 3 }],
  ...over,
});

const shop = vi.fn();
beforeEach(() => {
  vi.stubEnv("STORE_API_URL", "https://shop.test");
  vi.stubEnv("STORE_API_KEY", "secret-key");
  vi.stubGlobal("fetch", shop);
  shop.mockReset();
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("GET /api/members/store", () => {
  it("needs a member token", async () => {
    expect((await GET(get(false))).status).toBe(401);
    expect(shop).not.toHaveBeenCalled();
  });

  it("shows published products only, without stock, a price of 0 or an empty Arabic title", async () => {
    shop.mockResolvedValue(
      Response.json({ products: [product(), product({ id: "draft", published: false }), product({ id: "p2", colours: [] })] })
    );
    const body = await (await GET(get())).json();
    expect(memberStoreResponseSchema.parse(body)).toEqual(body);
    expect(body).toEqual({
      available: true,
      products: [
        {
          id: "p1",
          code: "gog-1",
          title: "Lunettes",
          titleAr: null,
          titleEn: "Goggles",
          brand: "arena",
          photoUrl: "https://x.test/a.jpg",
          priceFrom: 2800,
          isNew: true,
        },
        expect.objectContaining({ id: "p2", code: null, photoUrl: null, priceFrom: null }),
      ],
    });
  });

  it("says the shop could not be read, never that it is empty", async () => {
    shop.mockRejectedValue(new Error("down"));
    expect(await (await GET(get())).json()).toEqual({ available: false, products: [] });
    vi.stubEnv("STORE_API_KEY", "");
    shop.mockClear();
    expect(await (await GET(get())).json()).toEqual({ available: false, products: [] });
    expect(shop).not.toHaveBeenCalled();
  });
});
