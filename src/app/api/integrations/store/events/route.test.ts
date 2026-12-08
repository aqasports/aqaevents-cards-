/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";
import { POST } from "./route";
import { prisma } from "@/lib/prisma";
import { signStoreRequest, STORE_CANCELED_NOTE } from "@/lib/store-integration";
import { formatArticleDescription, parseSaleNotes } from "@/lib/swim-equipment-utils";

// A database small enough to read: what is written stays for the next message.
let db: { sales: any[]; audit: any[]; articles: any[]; clients: any[] };
let ids = 0;

const tx = {
  auditLog: {
    findMany: vi.fn(async ({ where }: any) =>
      db.audit.filter((a) => a.action === where.action && a.target.startsWith(where.target.startsWith))
    ),
    create: vi.fn(async ({ data }: any) => void db.audit.push(data)),
  },
  swimEquipmentArticle: { findMany: vi.fn(async () => db.articles), update: vi.fn() },
  swimEquipmentSale: {
    findMany: vi.fn(async ({ where }: any) => db.sales.filter((s) => s.notes.includes(where.notes.contains))),
    deleteMany: vi.fn(async ({ where }: any) => {
      db.sales = db.sales.filter((s) => !where.id.in.includes(s.id));
    }),
    create: vi.fn(async ({ data }: any) => void db.sales.push({ id: `sale_${++ids}`, ...data })),
  },
  client: {
    // Like the database: `contains` looks at the stored text, spaces and all.
    findMany: vi.fn(async ({ where }: any) => db.clients.filter((c) => c.phone.includes(where.phone.contains))),
    create: vi.fn(async ({ data }: any) => {
      const created = { id: `cli_${++ids}`, ...data };
      db.clients.push(created);
      return { id: created.id };
    }),
    update: vi.fn(),
  },
};

vi.mock("@/lib/prisma", () => ({ prisma: { $transaction: vi.fn() } }));
vi.mock("@/lib/rate-limit", () => ({
  getClientIp: vi.fn().mockReturnValue("10.0.0.1"),
  checkAndIncrement: vi.fn().mockResolvedValue({ limited: false }),
}));
vi.mock("@/lib/logger", () => ({ logger: { error: vi.fn(), info: vi.fn(), warn: vi.fn() } }));

const SECRET = "route-secret";

const article = (code: string, sku: string, cost: number) => ({
  code,
  description: formatArticleDescription({ category: "goggles", stockQty: 10, sku }, code),
  defaultCostPrice: cost,
  active: true,
});

const goggles = { id: "li_1", sku: "AQA-GOG", title: "Lunettes", variant: "Unique", quantity: 2, unit_price: 2500, list_unit_price: 2500 };
const suit = { id: "li_2", sku: "swimsuit/M", title: "Maillot", variant: "M", quantity: 1, unit_price: 2500, list_unit_price: 3000 };

/** An instant `minute` minutes after the order was placed. */
const at = (minute: number) => new Date(Date.UTC(2026, 11, 1, 10, minute)).toISOString();

function order(over: Record<string, unknown> = {}) {
  return {
    order_id: "order_9",
    number: 9,
    state: "placed",
    snapshot_at: at(0),
    placed_at: at(0),
    currency: "dzd",
    payment: { method: "cod" },
    customer: { first_name: "Amine", last_name: null, phone: "0550123456", email: null },
    delivery: { method: "home", wilaya: { number: 16, name: "Alger" }, commune: "Bab Ezzouar", address: "Cite 1" },
    note: "",
    tracking_number: null,
    items: [goggles],
    totals: { items: 5000, delivery: 600, total: 5600 },
    received: null,
    returned: null,
    member_discount: null,
    history: { confirmed_at: null, shipped_at: null, delivered_at: null, canceled_at: null },
    ...over,
  };
}

function signedRequest(body: unknown, secret = SECRET) {
  const raw = JSON.stringify(body);
  const ts = Math.floor(Date.now() / 1000);
  return new NextRequest("http://localhost:3000/api/integrations/store/events", {
    method: "POST",
    body: raw,
    headers: {
      "content-type": "application/json",
      "x-aqa-timestamp": String(ts),
      "x-aqa-signature": signStoreRequest(secret, ts, raw),
    },
  });
}

const message = (data: ReturnType<typeof order>, type?: string) => ({
  id: `${data.order_id}:${Date.parse(data.snapshot_at)}`,
  type: type ?? (data.received ? "order.paid" : `order.${data.state}`),
  created_at: data.snapshot_at,
  data,
});

async function send(over: Record<string, unknown> = {}, type?: string) {
  const res = await POST(signedRequest(message(order(over), type)));
  return { status: res.status, ...(await res.json()) };
}

const metas = () => db.sales.map((s) => parseSaleNotes(s.notes).meta);

describe("Store events API (/api/integrations/store/events)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.STORE_WEBHOOK_SECRET = SECRET;
    ids = 0;
    db = { sales: [], audit: [], clients: [], articles: [article("goggles", "AQA-GOG", 1200), article("swimsuit", "swimsuit", 900)] };
    vi.mocked(prisma.$transaction).mockImplementation(async (fn: any) => fn(tx));
  });

  afterEach(() => {
    delete process.env.STORE_WEBHOOK_SECRET;
  });

  it("returns 503 when the integration secret is not configured", async () => {
    delete process.env.STORE_WEBHOOK_SECRET;
    expect((await POST(signedRequest(message(order())))).status).toBe(503);
  });

  it("returns 401 for a wrong signature and writes nothing", async () => {
    expect((await POST(signedRequest(message(order()), "wrong"))).status).toBe(401);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("records a placed order as reserved sales on the order date, without touching stock", async () => {
    const result = await send();
    expect(result).toMatchObject({ status: 200, ok: true, duplicate: false, salesCreated: 1, unmatchedSkus: [] });
    expect(db.sales).toHaveLength(1);
    expect(db.sales[0]).toMatchObject({
      article: "goggles",
      quantity: 2,
      sellPrice: 2500,
      costPrice: 1200,
      clientName: "Amine",
      clientPhone: "0550123456",
      soldAt: new Date(at(0)),
    });
    expect(metas()[0]).toMatchObject({ bundleId: "store:order_9", saleStatus: "reserved", storeState: "placed", paymentMethod: "cash" });
    expect(parseSaleNotes(db.sales[0].notes).userNotes).toBe("AQA Store #9 - Alger (16) - Bab Ezzouar");
    expect(tx.swimEquipmentArticle.update).not.toHaveBeenCalled();
    expect(db.clients[0]).toMatchObject({ fullName: "Amine", phone: "0550123456", leadSource: "aqa_store" });
    expect(db.audit[0]).toMatchObject({ action: "STORE_EVENT", target: `order_9:${Date.parse(at(0))}`, userId: null });
    expect(prisma.$transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: "Serializable" });
  });

  it("reuses an existing CRM client with the same phone in another format", async () => {
    db.clients = [{ id: "cli_old", phone: "+213 550 12 34 56" }];
    expect((await send()).clientId).toBe("cli_old");
    expect(tx.client.create).not.toHaveBeenCalled();
  });

  it("keeps one client for all the messages of an order whose phone has spaces", async () => {
    const customer = { first_name: "Amine", last_name: null, phone: "05 50 12 34 56", email: null };
    const first = await send({ customer });
    const second = await send({ customer, snapshot_at: "2027-01-03T09:00:00.000Z" });
    expect(second.clientId).toBe(first.clientId);
    expect(db.clients).toHaveLength(1);
  });

  it("takes an order whose phone cannot be read", async () => {
    const result = await send({ customer: { first_name: "", last_name: null, phone: "demain", email: null } });
    expect(result).toMatchObject({ status: 200, clientId: null });
    expect(db.sales[0]).toMatchObject({ clientName: "Client AQA Store", clientPhone: "demain" });
  });

  it("takes every message type the store sends, and reads the state, not the type", async () => {
    const types = ["placed", "confirmed", "shipped", "delivered", "paid", "returned", "canceled"];
    for (const [i, type] of types.entries()) {
      const result = await send({ state: "shipped", snapshot_at: at(i) }, `order.${type}`);
      expect(result).toMatchObject({ status: 200, ok: true, duplicate: false });
    }
    expect(db.sales).toHaveLength(1);
    expect(metas()[0].storeState).toBe("shipped");
  });

  it("applies the same message twice with one set of rows", async () => {
    await send({ items: [goggles, suit] });
    expect((await send({ items: [goggles, suit] })).duplicate).toBe(true);
    expect(db.sales).toHaveLength(2);
    expect(db.audit).toHaveLength(1);
  });

  it("changes nothing for an older message that arrives after a newer one", async () => {
    await send({ state: "canceled", snapshot_at: at(5) });
    const kept = structuredClone(db.sales);
    expect((await send({ state: "placed", snapshot_at: at(1) })).duplicate).toBe(true);
    expect(db.sales).toEqual(kept);
  });

  it("leaves the rows reserved when delivered without money", async () => {
    await send();
    const result = await send({ state: "delivered", snapshot_at: at(2) });
    expect(result).toMatchObject({ salesCreated: 0, salesUpdated: 1 });
    expect(db.sales).toHaveLength(1);
    expect(metas()[0]).toMatchObject({ saleStatus: "reserved", storeState: "delivered" });
    expect(metas()[0].receivedDA).toBeUndefined();
  });

  it("splits the received money over the rows, and takes it back off when it is removed", async () => {
    const received = { amount: 4700, at: "2027-01-03T09:00:00.000Z" };
    await send({ items: [goggles, suit], state: "delivered", received });
    expect(metas().map((m) => m.receivedDA)).toEqual([3133, 1567]);
    expect(metas()[0]).toMatchObject({ saleStatus: "paid_delivered", receivedAt: received.at });
    expect(db.sales[1].sellPrice).toBe(2500); // what the customer pays, not the price before the discount

    await send({ items: [goggles, suit], state: "delivered", snapshot_at: at(9) });
    expect(db.sales).toHaveLength(2);
    expect(metas().map((m) => m.receivedDA)).toEqual([undefined, undefined]);
    expect(metas()[0].saleStatus).toBe("reserved");
  });

  it("keeps the cost recorded the first time", async () => {
    await send();
    db.articles = [article("goggles", "AQA-GOG", 9999)];
    await send({ state: "delivered", snapshot_at: at(2) });
    expect(db.sales.map((s) => s.costPrice)).toEqual([1200]);
  });

  it("keeps the row of an article switched off after the order", async () => {
    await send();
    db.articles = [{ ...article("goggles", "AQA-GOG", 1200), active: false }];
    expect((await send({ state: "shipped", snapshot_at: at(2) })).unmatchedSkus).toEqual([]);
    expect(db.sales).toHaveLength(1);
  });

  it("keeps the row and its cost when the article is deleted or renamed after the order", async () => {
    await send();
    db.articles = [];
    expect((await send({ state: "delivered", snapshot_at: at(2) })).unmatchedSkus).toEqual([]);
    expect(db.sales).toEqual([expect.objectContaining({ article: "goggles", costPrice: 1200 })]);
  });

  it("reports an item with no article, and counts it once the article exists and it is sent again", async () => {
    db.articles = [];
    expect((await send()).unmatchedSkus).toEqual(["AQA-GOG"]);
    expect(db.sales).toHaveLength(0);

    db.articles = [article("goggles", "AQA-GOG", 1200)];
    await send({ snapshot_at: at(3) });
    expect(db.sales).toHaveLength(1);
  });

  it("flags a canceled order's rows and leaves stock alone", async () => {
    await send();
    await send({ state: "canceled", snapshot_at: at(2) });
    expect(parseSaleNotes(db.sales[0].notes).userNotes.startsWith(STORE_CANCELED_NOTE)).toBe(true);
    expect(metas()[0]).toMatchObject({ storeState: "canceled", saleStatus: "reserved" });
    expect(tx.swimEquipmentArticle.update).not.toHaveBeenCalled();
  });

  it("puts the return fee on the first row of a returned order", async () => {
    const returned = { at: "2027-01-05T09:00:00.000Z", fee: 300 };
    await send({ items: [goggles, suit], state: "returned", returned });
    expect(metas()[0]).toMatchObject({ storeState: "returned", returnFeeDA: 300, returnedAt: returned.at });
    expect(metas()[1].returnFeeDA).toBeUndefined();
    expect(db.sales.every((s) => parseSaleNotes(s.notes).userNotes.startsWith(STORE_CANCELED_NOTE))).toBe(true);
  });

  it("only rewrites the rows of that order", async () => {
    await send({ order_id: "order_90", number: 90 });
    await send();
    await send({ snapshot_at: at(2) });
    expect(metas().map((m) => m.bundleId).sort()).toEqual(["store:order_9", "store:order_90"]);
  });

  it("does not refuse an order over a line brought down to 0 or a total it could not read", async () => {
    const result = await send({
      number: null,
      items: [{ ...goggles, quantity: 0 }, suit],
      totals: { items: null, delivery: null, total: null },
    });
    expect(result.status).toBe(200);
    expect(db.sales.map((s) => s.article)).toEqual(["swimsuit"]);
  });

  it("tries once more after a write conflict, and answers 500 so the store retries after two", async () => {
    const conflict = Object.assign(new Error("write conflict"), { code: "P2034" });
    vi.mocked(prisma.$transaction).mockRejectedValueOnce(conflict);
    expect((await send()).status).toBe(200);
    expect(db.sales).toHaveLength(1);

    vi.mocked(prisma.$transaction).mockRejectedValueOnce(conflict).mockRejectedValueOnce(conflict);
    expect((await send({ snapshot_at: at(2) })).status).toBe(500);
  });

  it("ignores event types it does not handle", async () => {
    expect((await send({}, "order.updated")).ignored).toBe(true);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("returns 400 for a malformed event", async () => {
    expect((await POST(signedRequest({ id: "x", type: "order.placed", data: { items: [] } }))).status).toBe(400);
    expect((await send({ state: "lost" })).status).toBe(400);
    expect((await send({ snapshot_at: "yesterday" })).status).toBe(400);
    expect((await send({ received: { amount: -5, at: at(1) } })).status).toBe(400);
    expect(db.sales).toHaveLength(0);
  });
});
