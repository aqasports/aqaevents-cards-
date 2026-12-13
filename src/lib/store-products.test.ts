/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { CostRequired, ProductInput, saveStoreProduct } from "./store-products";
import { StoreRefused, StoreUnavailable } from "./store-api";
import { formatArticleDescription, parseArticleDescription } from "./swim-equipment-utils";
import { prisma } from "@/lib/prisma";

vi.mock("@/lib/logger", () => ({ logger: { error: vi.fn(), info: vi.fn(), warn: vi.fn() } }));
vi.mock("@/lib/prisma", () => ({
  prisma: { swimEquipmentArticle: { findMany: vi.fn(), create: vi.fn(), update: vi.fn() } },
}));

/** The ERP's articles, in memory. */
let rows: any[];
const shop = vi.fn();
const row = (code: string) => rows.find((r) => r.code === code);
const meta = (code: string) => parseArticleDescription(row(code).description, code).meta;
const articles = vi.mocked(prisma.swimEquipmentArticle);

const colour = (code: string, over: Record<string, unknown> = {}) => ({
  name: { fr: code === "test-blue" ? "Bleu" : "Noir" },
  code,
  price: 3000,
  cost: 1200,
  photos: ["http://shop.test:9000/static/1-photo.jpg"],
  sizes: [{ size: "S", stock: 2 }, { size: "M", stock: 4 }],
  ...over,
});

const form = (colours: unknown[], over: Record<string, unknown> = {}) =>
  ProductInput.parse({
    texts: { fr: { title: "TEST Maillot" } },
    brand: "",
    categories: ["men"],
    published: true,
    featured: false,
    is_new: false,
    no_member_discount: false,
    colours,
    ...over,
  });

/** What the shop answers after a save: the form it got, with its id and version. */
const saves = () =>
  shop.mockImplementation(async (_url: string, init: RequestInit) => {
    const sent = JSON.parse(init.body as string);
    const colours = sent.colours.map((c: any) => ({ ...c, sizes: c.sizes.map(({ size }: any) => ({ size })) }));
    return Response.json({ product: { ...sent, id: "prod_1", version: "v2", colours, stock: [] } });
  });

const old = () => ({
  code: "test-black",
  name: "Vieux maillot",
  defaultSellPrice: 2500,
  defaultCostPrice: 900,
  active: false,
  description: formatArticleDescription(
    { category: "swimsuit", stockQty: 7, minStockAlert: 2, sizes: ["Unique"], sku: "OLD-1" },
    "Tissu resistant au chlore"
  ),
});

beforeEach(() => {
  vi.resetAllMocks();
  rows = [];
  articles.findMany.mockImplementation((async ({ where }: any = {}) =>
    rows.filter((r) => !where?.code?.in || where.code.in.includes(r.code)).map((r) => ({ ...r }))) as any);
  articles.create.mockImplementation((async ({ data }: any) => {
    if (row(data.code)) throw new Error("unique code");
    rows.push({ active: true, ...data });
    return data;
  }) as any);
  articles.update.mockImplementation((async ({ where, data }: any) => {
    if (!row(where.code)) throw new Error("no such article");
    return Object.assign(row(where.code), data);
  }) as any);
  vi.stubGlobal("fetch", shop);
  vi.stubEnv("STORE_API_URL", "http://shop.test:9000");
  vi.stubEnv("STORE_API_KEY", "sk_test");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("saving an online product", () => {
  it("creates one article for a new code, with the typed cost, and links it once the shop saved", async () => {
    let whileSaving: any;
    saves();
    const answer = shop.getMockImplementation()!;
    shop.mockImplementation(async (...args: any[]) => {
      whileSaving = { inStore: meta("test-black").inStore, active: row("test-black").active };
      return answer(...args);
    });

    const result = await saveStoreProduct(form([colour("test-black")]));

    expect(whileSaving).toEqual({ inStore: undefined, active: false });
    expect(result.recorded).toBe(true);
    expect(rows).toHaveLength(1);
    expect(row("test-black")).toMatchObject({
      name: "TEST Maillot - Noir",
      defaultSellPrice: 3000,
      defaultCostPrice: 1200,
      active: true,
    });
    expect(meta("test-black")).toMatchObject({ inStore: true, sizes: ["S", "M"], category: "accessories" });
  });

  it("updates the article that has the code, keeps what is not the shop's, and switches it on", async () => {
    rows = [old()];
    saves();
    await saveStoreProduct(form([colour("test-black", { cost: 1500 })]));

    expect(articles.create).not.toHaveBeenCalled();
    expect(rows).toHaveLength(1);
    expect(row("test-black")).toMatchObject({ name: "TEST Maillot - Noir", defaultSellPrice: 3000, defaultCostPrice: 1500, active: true });
    expect(meta("test-black")).toEqual({
      category: "swimsuit",
      stockQty: 7,
      minStockAlert: 2,
      sizes: ["S", "M"],
      sku: "OLD-1",
      inStore: true,
    });
    expect(row("test-black").description).toContain("Tissu resistant au chlore");
  });

  it("never turns an empty cost into 0 or over the cost that is there", async () => {
    rows = [old()];
    saves();
    await saveStoreProduct(form([colour("test-black", { cost: null })]));
    expect(row("test-black").defaultCostPrice).toBe(900);
  });

  it("writes nothing and asks no one when a new article has no cost", async () => {
    saves();
    await expect(saveStoreProduct(form([colour("test-black", { cost: null })]))).rejects.toBeInstanceOf(CostRequired);
    expect(rows).toHaveLength(0);
    expect(shop).not.toHaveBeenCalled();
  });

  it("leaves no article marked inStore when the shop fails", async () => {
    shop.mockRejectedValue(new TypeError("fetch failed"));
    await expect(saveStoreProduct(form([colour("test-black")]))).rejects.toBeInstanceOf(StoreUnavailable);
    expect(meta("test-black").inStore).toBeUndefined();
    expect(row("test-black").active).toBe(false);
    expect(articles.update).not.toHaveBeenCalled();
  });

  it("leaves an existing article as it was when the shop refuses the save", async () => {
    rows = [old()];
    shop.mockResolvedValue(Response.json({ message: "stale" }, { status: 400 }));
    const refused = await saveStoreProduct(form([colour("test-black")], { version: "v1" }), "prod_1").catch((e) => e);
    expect(refused).toBeInstanceOf(StoreRefused);
    expect(refused.code).toBe("stale");
    expect(rows).toEqual([old()]);
    expect(articles.update).not.toHaveBeenCalled();
    expect(articles.create).not.toHaveBeenCalled();
  });

  it("sends the shop its own form only, with the version on an edit", async () => {
    saves();
    await saveStoreProduct(form([colour("test-black", { category: "swimsuit" })], { version: "v1", had: ["test-black"] }), "prod_1");
    const [url, init] = shop.mock.calls[0];
    expect(url).toBe("http://shop.test:9000/admin/aqa/products/prod_1");
    const sent = JSON.parse(init.body);
    expect(sent.version).toBe("v1");
    expect(sent).not.toHaveProperty("had");
    expect(Object.keys(sent.colours[0]).sort()).toEqual(["code", "name", "photos", "price", "sizes"]);
  });

  it("sets inStore and exactly the shop's sizes on an edit, and switches off a removed colour", async () => {
    rows = [
      { ...old(), active: true },
      { code: "test-blue", name: "TEST Maillot - Bleu", defaultSellPrice: 3000, defaultCostPrice: 1100, active: true,
        description: formatArticleDescription({ category: "swimsuit", sizes: ["S", "M"], inStore: true }) },
    ];
    saves();
    await saveStoreProduct(
      form([colour("test-black", { sizes: [{ size: "L" }] })], { version: "v1", had: ["test-black", "test-blue"] }),
      "prod_1"
    );
    expect(meta("test-black")).toMatchObject({ inStore: true, sizes: ["L"] });
    expect(meta("test-blue")).toMatchObject({ inStore: false, sizes: ["S", "M"], category: "swimsuit" });
    expect(row("test-blue")).toMatchObject({ defaultCostPrice: 1100, active: true });
  });

  it("leaves a shop article that the owner switched off as it is", async () => {
    rows = [{ ...old(), description: formatArticleDescription({ sizes: ["S"], inStore: true }) }];
    saves();
    await saveStoreProduct(form([colour("test-black")], { version: "v1" }), "prod_1");
    expect(row("test-black").active).toBe(false);
  });

  it("says the shop has it but the ERP does not, and saving again repairs it", async () => {
    saves();
    articles.update.mockRejectedValueOnce(new Error("database is busy"));
    const first = await saveStoreProduct(form([colour("test-black")]));
    expect(first).toMatchObject({ recorded: false, product: { id: "prod_1", version: "v2" } });
    expect(meta("test-black").inStore).toBeUndefined();

    const second = await saveStoreProduct(form([colour("test-black", { cost: null })], { version: "v2" }), "prod_1");
    expect(second.recorded).toBe(true);
    expect(meta("test-black")).toMatchObject({ inStore: true, sizes: ["S", "M"] });
    expect(row("test-black")).toMatchObject({ active: true, defaultCostPrice: 1200 });
  });

  it("switches nothing off from an answer with no colour", async () => {
    rows = [{ ...old(), description: formatArticleDescription({ sizes: ["S"], inStore: true }) }];
    shop.mockResolvedValue(Response.json({ product: { id: "prod_1", version: "v2", colours: [], stock: [] } }));
    const result = await saveStoreProduct(form([colour("test-black")], { had: ["test-black"] }), "prod_1");
    expect(result.recorded).toBe(false);
    expect(meta("test-black").inStore).toBe(true);
  });

  it("refuses a form that could not be saved before any article is made", () => {
    for (const colours of [
      [],
      [colour("Test-Black")],
      [colour("test-black"), colour("test-black")],
      [colour("test-black"), colour("test-blue", { name: null })],
      [colour("test-black", { sizes: [{ size: "S/M" }] })],
      [colour("test-black", { sizes: [{ size: "m" }, { size: "M" }] })],
      [colour("test-black", { price: 0 })],
      [colour("test-black", { cost: -1 })],
      [colour("a".repeat(61))],
    ]) {
      expect(() => form(colours)).toThrow();
    }
  });
});
