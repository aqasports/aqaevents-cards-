/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";
import { getServerSession } from "next-auth";
import { GET as LIST, POST as CREATE } from "./route";
import { POST as EDIT } from "./[id]/route";
import { POST as UPLOAD } from "../uploads/route";
import { prisma } from "@/lib/prisma";
import { formatArticleDescription } from "@/lib/swim-equipment-utils";

// The real role check runs: only the signed-in user is faked.
vi.mock("next-auth", () => ({ getServerSession: vi.fn() }));
vi.mock("@/lib/auth-options", () => ({ authOptions: {} }));
vi.mock("@/lib/logger", () => ({ logger: { error: vi.fn(), info: vi.fn(), warn: vi.fn() } }));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    adminUser: { findUnique: vi.fn() },
    auditLog: { create: vi.fn() },
    swimEquipmentArticle: { findMany: vi.fn(), create: vi.fn(), update: vi.fn() },
  },
}));

const shop = vi.fn();
const signedIn = (role: string) => {
  vi.mocked(getServerSession).mockResolvedValue({ user: { id: "u1" } } as any);
  vi.mocked(prisma.adminUser.findUnique).mockResolvedValue({ id: "u1", role } as any);
};

const body = {
  texts: { fr: { title: "TEST Bonnet" } },
  brand: "",
  categories: [],
  published: true,
  featured: false,
  is_new: false,
  no_member_discount: false,
  colours: [{ name: null, code: "test-cap", price: 900, cost: 400, photos: [], sizes: [{ size: "Unique", stock: 3 }] }],
};
const product = { ...body, id: "prod_1", version: "v1", stock: [] };

const request = (sent: unknown) => new NextRequest("http://localhost/x", { method: "POST", body: JSON.stringify(sent) });
const edit = (sent: unknown, id = "prod_1") => EDIT(request(sent), { params: Promise.resolve({ id }) });
const answer = async (res: any) => [res.status, await res.json()];

const jpeg = (size = 100) => {
  const bytes = new Uint8Array(size);
  bytes.set([0xff, 0xd8, 0xff]);
  return new Blob([bytes], { type: "image/jpeg" });
};
const upload = (file: Blob | string) => {
  const data = new FormData();
  data.append("file", file);
  return UPLOAD(new NextRequest("http://localhost/x", { method: "POST", body: data }));
};

beforeEach(() => {
  vi.resetAllMocks();
  signedIn("super_admin");
  vi.mocked(prisma.swimEquipmentArticle.findMany).mockResolvedValue([]);
  vi.stubGlobal("fetch", shop);
  vi.stubEnv("STORE_API_URL", "http://shop.test:9000");
  vi.stubEnv("STORE_API_KEY", "sk_test");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("online product routes", () => {
  it("answer staff 403 on create, edit and upload, and touch nothing", async () => {
    signedIn("staff");
    for (const res of [await CREATE(request(body)), await edit(body), await upload(jpeg())]) {
      expect(res!.status).toBe(403);
    }
    expect(shop).not.toHaveBeenCalled();
    expect(prisma.swimEquipmentArticle.create).not.toHaveBeenCalled();
    expect(prisma.swimEquipmentArticle.update).not.toHaveBeenCalled();
  });

  it("let staff list the shop's products with the ERP articles", async () => {
    signedIn("staff");
    shop.mockResolvedValue(Response.json({ products: [product] }));
    vi.mocked(prisma.swimEquipmentArticle.findMany).mockResolvedValue([
      { code: "test-cap", name: "TEST", defaultCostPrice: 400, active: true,
        description: formatArticleDescription({ category: "cap", stockQty: 5, sizes: ["Unique"], inStore: true }) },
    ] as any);
    expect(await answer(await LIST())).toEqual([
      200,
      {
        products: [product],
        articles: [
          { code: "test-cap", name: "TEST", cost: 400, category: "cap", sizes: ["Unique"], inStore: true, active: true, stockQty: 5 },
        ],
      },
    ]);
  });

  it("answer 503 when the store is not connected", async () => {
    vi.stubEnv("STORE_API_KEY", "");
    for (const res of [await LIST(), await CREATE(request(body)), await edit(body), await upload(jpeg())]) {
      expect(await answer(res)).toEqual([503, { error: "store not connected" }]);
    }
    expect(shop).not.toHaveBeenCalled();
  });

  it("save a product and keep a line in the audit log", async () => {
    shop.mockResolvedValue(Response.json({ product }));
    expect(await answer(await CREATE(request(body)))).toEqual([200, { product, recorded: true }]);
    expect(vi.mocked(prisma.auditLog.create).mock.calls[0][0].data).toMatchObject({
      userId: "u1",
      action: "STORE_PRODUCT_CREATE",
      target: "prod_1",
    });
  });

  it("pass on the shop's refusal, and say when a new article has no cost", async () => {
    shop.mockResolvedValue(Response.json({ message: "code_taken" }, { status: 400 }));
    expect(await answer(await CREATE(request(body)))).toEqual([400, { error: "code_taken" }]);
    const noCost = { ...body, colours: [{ ...body.colours[0], cost: null }] };
    expect(await answer(await CREATE(request(noCost)))).toEqual([400, { error: "cost_required" }]);
    expect(prisma.auditLog.create).not.toHaveBeenCalled();
  });

  it("refuse a broken form and an id that is not one, before anything", async () => {
    expect((await CREATE(request({ ...body, colours: [] })))!.status).toBe(400);
    expect((await edit(body, "../orders"))!.status).toBe(404);
    expect(shop).not.toHaveBeenCalled();
    expect(prisma.swimEquipmentArticle.create).not.toHaveBeenCalled();
  });
});

describe("photo upload", () => {
  it("passes one photo to the store under its own name and answers its address", async () => {
    const limit = vi.spyOn(AbortSignal, "timeout");
    shop.mockResolvedValue(Response.json({ files: [{ id: "f1", url: "http://shop.test:9000/static/1-photo.jpg" }] }));
    expect(await answer(await upload(jpeg()))).toEqual([200, { url: "http://shop.test:9000/static/1-photo.jpg" }]);
    const [url, init] = shop.mock.calls[0];
    expect(url).toBe("http://shop.test:9000/admin/uploads");
    const [sent] = (init.body as FormData).getAll("files") as File[];
    expect([sent.name, sent.type, sent.size]).toEqual(["photo.jpg", "image/jpeg", 100]);
    expect(limit).toHaveBeenCalledWith(25000);
    limit.mockRestore();
  });

  it("refuses over 4 MB and anything that is not a JPG or PNG, whatever it calls itself", async () => {
    expect(await answer(await upload(jpeg(4 * 1024 * 1024 + 1)))).toEqual([413, { error: "photo_too_big" }]);
    const page = new Blob(["<html></html>"], { type: "image/jpeg" });
    expect(await answer(await upload(page))).toEqual([400, { error: "photo_type" }]);
    expect(await answer(await upload("not a file"))).toEqual([400, { error: "photo_type" }]);
    expect(shop).not.toHaveBeenCalled();
  });

  it("says the store is unavailable when the photo did not arrive", async () => {
    shop.mockRejectedValue(new DOMException("too slow", "TimeoutError"));
    expect(await answer(await upload(jpeg()))).toEqual([502, { error: "store unavailable" }]);
  });
});
