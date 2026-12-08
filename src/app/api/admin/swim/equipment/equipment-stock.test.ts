/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";
import { GET, POST } from "./route";
import { PATCH, DELETE } from "./[id]/route";
import { PATCH as PATCH_ARTICLE } from "./articles/[articleId]/route";
import { requireAdminSession } from "@/lib/api-auth";
import { POST as SEND } from "../../store/stock/send/route";

const { db, prisma } = vi.hoisted(() => {
  const db = {
    sales: new Map<string, any>(),
    articles: new Map<string, any>(),
    settings: new Map<string, string>(),
    ids: new Map<string, number>(),
  };
  const nextId = () => {
    const n = (db.ids.get("sale") ?? 0) + 1;
    db.ids.set("sale", n);
    return `s${n}`;
  };
  const articleBy = (where: any) =>
    [...db.articles.values()].find((a) => (where.code ? a.code === where.code : a.id === where.id)) ?? null;
  const settingsFor = (where: any) =>
    [...db.settings].filter(([key]) => key.startsWith(where.key.startsWith)).map(([key, value]) => ({ key, value }));
  const prisma = {
    swimEquipmentSale: {
      findMany: async () => [...db.sales.values()],
      findUnique: async ({ where }: any) => db.sales.get(where.id) ?? null,
      create: async ({ data }: any) => {
        const row = { id: nextId(), ...data };
        db.sales.set(row.id, row);
        return row;
      },
      update: async ({ where, data }: any) => {
        const row = { ...db.sales.get(where.id), ...data };
        db.sales.set(where.id, row);
        return row;
      },
      delete: async ({ where }: any) => {
        db.sales.delete(where.id);
      },
    },
    swimEquipmentArticle: {
      findMany: async (args?: any) =>
        [...db.articles.values()].filter((a) => !args?.where?.code?.in || args.where.code.in.includes(a.code)),
      findUnique: async ({ where }: any) => articleBy(where),
      update: async ({ where, data }: any) => {
        const row = { ...articleBy(where), ...data };
        db.articles.set(row.code, row);
        return row;
      },
    },
    swimLead: { findUnique: async () => null },
    platformSetting: {
      findMany: async ({ where }: any) => settingsFor(where),
      count: async ({ where }: any) => settingsFor(where).length,
      upsert: async ({ where, create, update }: any) => {
        db.settings.set(where.key, db.settings.has(where.key) ? update.value : create.value);
      },
      deleteMany: async ({ where }: any) => {
        if (where.value !== undefined && db.settings.get(where.key) !== where.value) return { count: 0 };
        return { count: db.settings.delete(where.key) ? 1 : 0 };
      },
    },
    // Rolls back everything the callback wrote when it throws, as the database does.
    $transaction: async (fn: any): Promise<any> => {
      const saved = Object.entries(db).map(([name, map]) => [name, new Map(map as Map<string, any>)] as const);
      try {
        return await fn(prisma);
      } catch (error) {
        for (const [name, copy] of saved) {
          const map = (db as any)[name] as Map<string, any>;
          map.clear();
          for (const [key, value] of copy) map.set(key, value);
        }
        throw error;
      }
    },
  };
  return { db, prisma };
});

vi.mock("@/lib/prisma", () => ({ prisma }));
vi.mock("@/lib/api-auth", () => ({ requireAdminSession: vi.fn() }));
vi.mock("@/lib/logger", () => ({ logger: { error: vi.fn(), info: vi.fn(), warn: vi.fn() } }));

const meta = (tag: "SALE" | "CAT", value: Record<string, unknown>) =>
  `[${tag}_META_START]${JSON.stringify(value)}[${tag}_META_END]`;
const article = (code: string, value: Record<string, unknown>) => ({
  id: `id-${code}`,
  code,
  name: code,
  active: true,
  description: meta("CAT", value),
});
const sizeNotes = (size: string, more: Record<string, unknown> = {}) => meta("SALE", { size, ...more });
const saleBody = (over: Record<string, unknown> = {}) => ({
  article: "test-jammer",
  clientName: "TEST",
  clientPhone: "",
  sellPrice: 1000,
  costPrice: 600,
  quantity: 1,
  notes: sizeNotes("M"),
  ...over,
});

const request = (method: string, body?: unknown, url = "http://localhost/x") =>
  new NextRequest(url, { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
const idParams = (id: string) => ({ params: Promise.resolve({ id }) });
const create = (body: unknown) => POST(request("POST", body));
const edit = (id: string, body: unknown) => PATCH(request("PATCH", body), idParams(id));
const remove = (id: string) => DELETE(request("DELETE"), idParams(id));
const editArticle = (code: string, body: unknown) =>
  PATCH_ARTICLE(request("PATCH", body), { params: Promise.resolve({ articleId: `id-${code}` }) });
const list = async () =>
  (await GET(request("GET", undefined, "http://localhost/api/admin/swim/equipment?include=articles"))).json();
const stockOf = (code: string) => /"stockQty":(\d+)/.exec(db.articles.get(code).description)?.[1];

const shop = vi.fn();

beforeEach(() => {
  for (const map of Object.values(db)) map.clear();
  db.articles.set("test-jammer", article("test-jammer", { inStore: true, sizes: ["S", "M"], stockQty: 9 }));
  db.articles.set("test-cap", article("test-cap", { sizes: ["Unique"], stockQty: 9 }));
  vi.mocked(requireAdminSession).mockResolvedValue({ session: { user: { id: "u1", role: "staff" } } as any, error: null });
  shop.mockReset();
  vi.stubGlobal("fetch", shop);
  vi.stubEnv("STORE_API_URL", "");
  vi.stubEnv("STORE_API_KEY", "");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

// Written against the code as it was, before the shop had anything to do with pool sales.
describe("pool sales with no online shop connected, as before", () => {
  it("saves the notes as sent and lowers the ERP number only when asked", async () => {
    const res = await create({ ...saleBody(), decrementStock: true });
    expect(res.status).toBe(201);
    const saved = await res.json();
    expect(saved).toMatchObject({ id: "s1", notes: sizeNotes("M") });
    expect(Object.keys(saved)).not.toContain("storeSend");
    expect(stockOf("test-jammer")).toBe("8");

    await create(saleBody({ article: "test-cap", notes: null }));
    expect(stockOf("test-cap")).toBe("9");
    expect(db.settings.size).toBe(0);
    expect(shop).not.toHaveBeenCalled();
  });

  it("saves a batch and lowers the ERP numbers unless told not to", async () => {
    const res = await create({ items: [saleBody(), saleBody({ article: "test-cap", notes: null, quantity: 2 })] });
    expect(res.status).toBe(201);
    expect(Object.keys(await res.json()).sort()).toEqual(["count", "sales"]);
    expect([stockOf("test-jammer"), stockOf("test-cap")]).toEqual(["8", "7"]);
    expect(db.settings.size).toBe(0);
  });

  it("edits and deletes without moving any stock", async () => {
    await create(saleBody());
    const edited = await edit("s1", saleBody({ quantity: 3, notes: null }));
    expect(edited.status).toBe(200);
    expect(db.sales.get("s1")).toMatchObject({ quantity: 3, notes: null });
    const deleted = await remove("s1");
    expect(await deleted.json()).toEqual({ success: true });
    expect(db.sales.size).toBe(0);
    expect(stockOf("test-jammer")).toBe("9");
    expect(db.settings.size).toBe(0);
    expect(shop).not.toHaveBeenCalled();
  });

  it("answers the list with sales, figures and catalog only", async () => {
    expect(Object.keys(await list()).sort()).toEqual(["articles", "sales", "stats"]);
    expect(shop).not.toHaveBeenCalled();
  });

  it("replaces an article's text with what was sent", async () => {
    const res = await editArticle("test-cap", { description: "plain words" });
    expect(res.status).toBe(200);
    expect(db.articles.get("test-cap").description).toBe("plain words");
  });
});

const PENDING = "store_stock_pending:";
const connect = () => {
  vi.stubEnv("STORE_API_URL", "http://shop.test:9000");
  vi.stubEnv("STORE_API_KEY", "sk_test");
};
const shopDown = () => shop.mockRejectedValue(new TypeError("fetch failed"));
type Level = { sku: string; stocked: number; reserved: number; available: number };
/** Answers like the store's stock routes. `refuse` names the SKUs of a sale it does not apply. */
const shopUp = (stock: Level[] = [], refuse: (ref: string) => string[] | null = () => null) =>
  shop.mockImplementation(async (url: string, init: any) => {
    if (!url.endsWith("/stock/holds")) return Response.json({ stock });
    const { holds } = JSON.parse(init.body);
    return Response.json({
      results: holds.map(({ ref }: any) => ({ ref, ok: refuse(ref) === null, unknown_skus: refuse(ref) ?? [] })),
      stock,
    });
  });
const sentHolds = () =>
  shop.mock.calls.filter(([url]) => url.endsWith("/stock/holds")).map(([, init]) => JSON.parse(init.body).holds);
const waiting = (id: string) => JSON.parse(db.settings.get(PENDING + id) ?? "null");
const send = async () => (await SEND()).json();
const jammerLine = (size: string, quantity: number) => ({ sku: `test-jammer/${size}`, quantity });

describe("pool sales of an item the online shop counts", () => {
  beforeEach(connect);

  it("keeps the sale when the shop is off, and sends the stock once when it is back", async () => {
    shopDown();
    const res = await create({ ...saleBody({ soldAt: "2026-01-05" }), decrementStock: false });
    expect(res.status).toBe(201);
    expect((await res.json()).storeSend).toEqual({ pending: 1, warnings: [] });
    expect(db.sales.get("s1").notes).toBe(sizeNotes("M", { storeStock: true }));
    expect([...db.settings.keys()]).toEqual([`${PENDING}s1`]);
    expect(waiting("s1").lines).toEqual([jammerLine("M", 1)]);
    expect(new Date(waiting("s1").at).toISOString()).toBe(waiting("s1").at);
    const { at } = waiting("s1");

    shopUp();
    expect(await send()).toEqual({ pending: 0, warnings: [] });
    expect(sentHolds().at(-1)).toEqual([{ ref: "erp-sale:s1", at, lines: [jammerLine("M", 1)] }]);
    expect(db.settings.size).toBe(0);
    shop.mockClear();
    expect(await send()).toEqual({ pending: 0, warnings: [] });
    expect(shop).not.toHaveBeenCalled();
  });

  it("never lowers the ERP number of a shop item, and still lowers a pool-only one", async () => {
    shopUp();
    const res = await create({ items: [saleBody(), saleBody({ article: "test-cap", notes: null, quantity: 2 })] });
    expect(res.status).toBe(201);
    expect((await res.json()).storeSend).toEqual({ pending: 0, warnings: [] });
    expect([stockOf("test-jammer"), stockOf("test-cap")]).toEqual(["9", "7"]);
    expect(sentHolds()).toEqual([[expect.objectContaining({ ref: "erp-sale:s1", lines: [jammerLine("M", 1)] })]]);
    expect(db.sales.get("s2").notes).toBeNull();
  });

  it("saves neither the sale nor anything else when the waiting note cannot be written", async () => {
    shopUp();
    const broken = vi.spyOn(prisma.platformSetting, "upsert").mockRejectedValueOnce(new Error("disk"));
    expect((await create(saleBody())).status).toBe(500);
    expect(db.sales.size).toBe(0);
    expect(shop).not.toHaveBeenCalled();
    broken.mockRestore();
  });

  it("keeps a note rewritten while it was being sent", async () => {
    shopDown();
    await create(saleBody());
    const newer = JSON.stringify({ at: new Date().toISOString(), lines: [jammerLine("M", 4)] });
    shopUp();
    const answer = shop.getMockImplementation()!;
    shop.mockImplementationOnce(async (url: string, init: any) => {
      db.settings.set(`${PENDING}s1`, newer);
      return answer(url, init);
    });
    expect(await send()).toEqual({ pending: 1, warnings: [] });
    expect(db.settings.get(`${PENDING}s1`)).toBe(newer);
  });

  it("warns when a pool sale took a unit promised to an online order", async () => {
    shopUp([{ sku: "test-jammer/M", stocked: 0, reserved: 1, available: -1 }]);
    const res = await create(saleBody());
    expect((await res.json()).storeSend).toEqual({ pending: 0, warnings: ["short:test-jammer/M"] });
  });

  it("keeps what the shop did not apply, and names a size it does not have", async () => {
    shopDown();
    await create(saleBody());
    await create(saleBody({ notes: sizeNotes("S") }));
    shopUp([], (ref) => (ref === "erp-sale:s1" ? ["test-jammer/M"] : []));
    expect(await send()).toEqual({ pending: 2, warnings: ["unknown:test-jammer/M"] });
    expect([...db.settings.keys()]).toEqual([`${PENDING}s1`, `${PENDING}s2`]);
  });

  it("splits a long wait into calls the shop accepts", async () => {
    for (let i = 0; i < 501; i++) {
      db.settings.set(`${PENDING}x${i}`, JSON.stringify({ at: "2027-01-01T00:00:00.000Z", lines: [] }));
    }
    shopUp();
    expect(await send()).toEqual({ pending: 0, warnings: [] });
    expect(sentHolds().map((holds) => holds.length)).toEqual([500, 1]);
  });

  it("follows edits and deletion, and keeps the mark the browser leaves out", async () => {
    shopDown();
    await create(saleBody());
    await edit("s1", saleBody({ quantity: 3 }));
    expect(waiting("s1").lines).toEqual([jammerLine("M", 3)]);
    expect(db.sales.get("s1").notes).toBe(sizeNotes("M", { storeStock: true }));
    await edit("s1", saleBody({ quantity: 3, notes: sizeNotes("S") }));
    expect(waiting("s1").lines).toEqual([jammerLine("M", 0), jammerLine("S", 3)]);
    const res = await remove("s1");
    expect(await res.json()).toEqual({ success: true, storeSend: { pending: 1, warnings: [] } });
    expect(waiting("s1").lines).toEqual([jammerLine("S", 0)]);
    expect(db.sales.size).toBe(0);
  });

  it("says nothing to the shop for an edit that changes no stock", async () => {
    shopUp();
    await create(saleBody());
    shop.mockClear();
    const res = await edit("s1", saleBody({ notes: sizeNotes("M", { storeStock: true, paymentMethod: "ccp" }) }));
    expect(res.status).toBe(200);
    expect(await res.json()).not.toHaveProperty("storeSend");
    expect(db.settings.size).toBe(0);
    expect(shop).not.toHaveBeenCalled();
  });

  it("leaves a sale from before the article joined the shop alone", async () => {
    db.sales.set("old", { id: "old", ...saleBody({ notes: null }), soldAt: new Date("2026-01-01") });
    expect((await edit("old", saleBody({ notes: null, quantity: 5 }))).status).toBe(200);
    expect(db.sales.get("old").notes).toBeNull();
    expect((await remove("old")).status).toBe(200);
    expect(db.settings.size).toBe(0);
    expect(shop).not.toHaveBeenCalled();
  });

  it("gives back when the article was deleted after the sale", async () => {
    shopDown();
    await create(saleBody());
    db.articles.delete("test-jammer");
    await remove("s1");
    expect(waiting("s1").lines).toEqual([jammerLine("M", 0)]);
  });

  it("refuses a shop item without a size of that article, and saves nothing", async () => {
    for (const notes of [null, sizeNotes("XXL")]) {
      expect((await create(saleBody({ notes }))).status).toBe(400);
      expect((await create({ items: [saleBody(), saleBody({ notes })] })).status).toBe(400);
    }
    expect([db.sales.size, db.settings.size]).toEqual([0, 0]);
  });
});

describe("the catalog and the shop's counts", () => {
  beforeEach(connect);

  it("answers the counts of shop items and what is waiting, in the one list request", async () => {
    const stock = [{ sku: "test-jammer/M", stocked: 4, reserved: 1, available: 3 }];
    shopUp(stock);
    db.settings.set(`${PENDING}s9`, "{}");
    expect(await list()).toMatchObject({ storeStock: stock, stockPending: 1 });
    expect(shop.mock.calls.map(([url]) => url)).toEqual(["http://shop.test:9000/admin/aqa/stock?code=test-jammer"]);
  });

  it("answers no counts when the shop cannot be reached, and does not call it with no shop item", async () => {
    shopDown();
    expect(await list()).toMatchObject({ storeStock: null, stockPending: 0, sales: [] });
    shop.mockClear();
    db.articles.delete("test-jammer");
    expect(await list()).toMatchObject({ storeStock: [], stockPending: 0 });
    expect(shop).not.toHaveBeenCalled();
  });

  it("keeps an article in the shop when the saved text does not say so", async () => {
    for (const description of ["new words", meta("CAT", { sizes: ["S"] }), null]) {
      await editArticle("test-jammer", { description });
      expect(db.articles.get("test-jammer").description).toContain('"inStore":true');
    }
    await editArticle("test-jammer", { name: "TEST renamed" });
    expect(db.articles.get("test-jammer").description).toContain('"inStore":true');
    await editArticle("test-jammer", { description: meta("CAT", { inStore: false }) });
    expect(db.articles.get("test-jammer").description).toContain('"inStore":false');
  });
});
