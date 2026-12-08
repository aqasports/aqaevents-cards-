/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest, NextResponse } from "next/server";
import { GET as LIST } from "./route";
import { POST as ACT } from "./[id]/route";
import { POST as MONEY } from "./money/route";
import { requireAdminSession } from "@/lib/api-auth";
import { applyStoreOrder } from "@/lib/store-integration-server";
import { buildStoreSaleRows } from "@/lib/store-integration";
import { prisma } from "@/lib/prisma";

vi.mock("@/lib/api-auth", () => ({ requireAdminSession: vi.fn() }));
vi.mock("@/lib/logger", () => ({ logger: { error: vi.fn(), info: vi.fn(), warn: vi.fn() } }));
vi.mock("@/lib/store-integration-server", () => ({ applyStoreOrder: vi.fn() }));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    auditLog: { create: vi.fn() },
    swimEquipmentSale: { findMany: vi.fn() },
    swimEquipmentArticle: { findMany: vi.fn() },
    swimMember: { findMany: vi.fn() },
  },
}));

const snapshot = (id: string, number: number, items: number, over: Record<string, unknown> = {}) => ({
  order_id: id,
  number,
  state: "delivered",
  snapshot_at: "2026-12-08T10:00:00.000Z",
  placed_at: "2026-12-01T10:00:00.000Z",
  currency: "dzd",
  payment: { method: "cod" },
  customer: { first_name: "TEST", last_name: null, phone: "0550123456", email: null },
  delivery: { method: "home", wilaya: { number: 16, name: "Alger" }, commune: "Hydra", address: "TEST" },
  note: "",
  tracking_number: null,
  items: [{ id: `${id}_1`, sku: "test-jammer/M", title: "TEST", variant: "M", quantity: 1, unit_price: items, list_unit_price: items }],
  totals: { items, delivery: 800, total: items + 800 },
  received: null,
  returned: null,
  member_discount: null,
  history: { confirmed_at: null, shipped_at: null, delivered_at: null, canceled_at: null },
  actions: ["return", "money"],
  ...over,
});

const a = snapshot("order_a", 11, 2500);
const b = snapshot("order_b", 12, 7500);
const article = { code: "test-jammer", description: null, defaultCostPrice: 1000 };
const at = "2026-12-08T12:00:00+01:00";

const shop = vi.fn();
const request = (body: unknown) => new NextRequest("http://localhost/x", { method: "POST", body: JSON.stringify(body) });
const act = (body: unknown, id = "order_a") => ACT(request(body), { params: Promise.resolve({ id }) });
const money = (body: unknown) => MONEY(request(body));
const answer = async (res: Response) => [res.status, await res.json()];
const calls = () => shop.mock.calls.map(([url, init]) => `${init.method ?? "GET"} ${url.replace("http://shop.test:9000", "")}`);

/** A shop with the two orders: the list, one order, and the money route, which answers newest first. */
function runningShop(orders: any[] = [b, a]) {
  shop.mockImplementation(async (url: string, init: RequestInit) => {
    const path = url.replace("http://shop.test:9000", "");
    if (path === "/admin/aqa/orders") return Response.json({ orders });
    if (path === "/admin/aqa/orders/money") {
      const sent = JSON.parse(init.body as string).orders;
      return Response.json({ orders: orders.filter((o) => sent.some((s: any) => s.id === o.order_id)) });
    }
    const found = orders.find((o) => path.startsWith(`/admin/aqa/orders/${o.order_id}`));
    return found ? Response.json({ order: found }) : Response.json({ message: "not_found" }, { status: 404 });
  });
}

const nothingWritten = () => {
  expect(applyStoreOrder).not.toHaveBeenCalled();
  expect(prisma.auditLog.create).not.toHaveBeenCalled();
};

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(requireAdminSession).mockResolvedValue({ session: { user: { id: "u1", role: "staff" } } as any, error: null });
  vi.mocked(applyStoreOrder).mockResolvedValue({ duplicate: false } as any);
  vi.mocked(prisma.swimEquipmentSale.findMany).mockResolvedValue([]);
  vi.mocked(prisma.swimEquipmentArticle.findMany).mockResolvedValue([article] as any);
  vi.mocked(prisma.swimMember.findMany).mockResolvedValue([]);
  vi.stubGlobal("fetch", shop);
  vi.stubEnv("STORE_API_URL", "http://shop.test:9000");
  vi.stubEnv("STORE_API_KEY", "sk_test");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("who may use the order routes", () => {
  const all = () => [LIST(), act({ action: "confirm" }), money({ at, amount: 1, ids: ["order_a"] })];

  it("asks for a sign-in first", async () => {
    vi.mocked(requireAdminSession).mockResolvedValue({
      session: null,
      error: NextResponse.json({ error: "Unauthorized" }, { status: 401 }),
    } as any);
    for (const res of await Promise.all(all())) expect(res.status).toBe(401);
    expect(shop).not.toHaveBeenCalled();
  });

  it("answers 503 when the store is not connected", async () => {
    vi.stubEnv("STORE_API_KEY", "");
    for (const res of await Promise.all(all())) {
      expect(await answer(res)).toEqual([503, { error: "store not connected" }]);
    }
    expect(shop).not.toHaveBeenCalled();
    nothingWritten();
  });
});

describe("GET /api/admin/store/orders", () => {
  it("adds what the ERP knows to each order, and sends no member data", async () => {
    runningShop([
      { ...b, warnings: ["repeat"] },
      snapshot("order_c", 13, 900, { state: "returned", items: [{ ...a.items[0], id: "c1", sku: "test-unknown/M" }] }),
    ]);
    vi.mocked(prisma.swimEquipmentSale.findMany).mockResolvedValue(
      buildStoreSaleRows(b as any, [article]).rows as any
    );
    vi.mocked(prisma.swimMember.findMany).mockResolvedValue([
      { phone: "0550123456", duration: "3m", formula: "G10", paymentStatus: "paid", subscriptionEnd: new Date("2999-01-01") },
    ] as any);

    const res = await LIST();
    const { orders } = await res.json();

    expect(res.status).toBe(200);
    expect(orders[0]).toMatchObject({
      order_id: "order_b",
      actions: ["return", "money"],
      warnings: ["repeat"],
      member: true,
      sync: null,
      unmatched: [],
      noRows: false,
    });
    expect(orders[1]).toMatchObject({ sync: "unknown_article", unmatched: ["test-unknown/M"], noRows: true });
    expect(Object.keys(orders[0])).not.toContain("members");
    expect(JSON.stringify(orders)).not.toContain("G10");
  });

  it("answers 502 when the store is off", async () => {
    shop.mockRejectedValue(new TypeError("fetch failed"));
    expect(await answer(await LIST())).toEqual([502, { error: "store unavailable" }]);
  });
});

describe("POST /api/admin/store/orders/[id]", () => {
  it("writes the answered order in the ERP, without the store's buttons and warnings", async () => {
    runningShop([{ ...a, warnings: ["repeat"] }]);
    expect(await answer(await act({ action: "confirm" }))).toEqual([200, { recorded: true, state: "delivered" }]);
    expect(calls()).toEqual(["POST /admin/aqa/orders/order_a/confirm"]);
    const [written] = vi.mocked(applyStoreOrder).mock.calls[0];
    expect(written.order_id).toBe("order_a");
    expect(written).not.toHaveProperty("actions");
    expect(written).not.toHaveProperty("warnings");
    expect(vi.mocked(prisma.auditLog.create).mock.calls[0][0].data).toMatchObject({
      userId: "u1",
      action: "STORE_ORDER_CONFIRM",
      target: "order_a",
    });
  });

  it("sends the tracking number only with ship and the fee only with return", async () => {
    runningShop([a]);
    await act({ action: "ship", tracking_number: " TEST-1 ", fee: 5 });
    await act({ action: "ship", tracking_number: "" });
    await act({ action: "return", fee: 0, tracking_number: "x" });
    expect(shop.mock.calls.map(([, init]) => JSON.parse(init.body))).toEqual([
      { tracking_number: "TEST-1" },
      {},
      { fee: 0 },
    ]);
  });

  it("writes nothing when the store refuses, and passes its word on", async () => {
    for (const [code, status] of [["not_allowed", 400], ["out_of_stock", 400], ["nothing_to_discount", 400], ["not_found", 404]] as const) {
      shop.mockResolvedValueOnce(Response.json({ message: code }, { status }));
      expect(await answer(await act({ action: "discount" }))).toEqual([status, { error: code }]);
    }
    shop.mockRejectedValueOnce(new TypeError("fetch failed"));
    expect(await answer(await act({ action: "ship" }))).toEqual([502, { error: "store unavailable" }]);
    shop.mockResolvedValueOnce(Response.json({ message: "Unauthorized" }, { status: 401 }));
    expect(await answer(await act({ action: "ship" }))).toEqual([502, { error: "store unavailable" }]);
    nothingWritten();
  });

  it("re-reads the order for send again, and a snapshot already recorded is not an error", async () => {
    runningShop([a]);
    vi.mocked(applyStoreOrder).mockResolvedValue({ duplicate: true } as any);
    expect(await answer(await act({ action: "record" }))).toEqual([200, { recorded: true, state: "delivered" }]);
    expect(calls()).toEqual(["GET /admin/aqa/orders/order_a"]);
    expect(applyStoreOrder).toHaveBeenCalledTimes(1);
  });

  it("says so when the store did it but the ERP could not write it", async () => {
    runningShop([a]);
    vi.mocked(applyStoreOrder).mockRejectedValue(new Error("database is down"));
    expect(await answer(await act({ action: "deliver" }))).toEqual([200, { recorded: false, state: "delivered" }]);
  });

  it("refuses an action or a number it does not know, and an id that is not one", async () => {
    runningShop([a]);
    for (const body of [{ action: "money" }, {}, { action: "return", fee: -1 }, { action: "return", fee: 1.5 }, { action: "return", fee: "3" }]) {
      expect((await act(body)).status).toBe(400);
    }
    for (const id of ["..", "a/b", "a?x=1", ""]) {
      expect((await act({ action: "confirm" }, id)).status).toBe(404);
    }
    expect(shop).not.toHaveBeenCalled();
    nothingWritten();
  });
});

describe("POST /api/admin/store/orders/money", () => {
  const sent = () => JSON.parse(shop.mock.calls.find(([, init]) => init.method === "POST")![1].body);

  it("shares what was typed by the items of each order and writes each answer, one at a time", async () => {
    runningShop();
    const steps: string[] = [];
    vi.mocked(applyStoreOrder).mockImplementation(async (order) => {
      steps.push(`start ${order.order_id}`);
      await Promise.resolve();
      await Promise.resolve();
      steps.push(`end ${order.order_id}`);
      return { duplicate: false } as any;
    });

    expect(await answer(await money({ at, amount: 10000, ids: ["order_a", "order_b"] }))).toEqual([200, { notRecorded: [] }]);

    expect(sent()).toEqual({ at, orders: [{ id: "order_a", amount: 2500 }, { id: "order_b", amount: 7500 }] });
    expect(steps).toEqual(["start order_a", "end order_a", "start order_b", "end order_b"]);
    expect(vi.mocked(prisma.auditLog.create).mock.calls[0][0].data).toMatchObject({ action: "STORE_ORDER_MONEY" });
  });

  it("sends exactly the typed total, and null takes the money off", async () => {
    runningShop();
    await money({ at, amount: 101, ids: ["order_a", "order_b"] });
    expect(sent().orders.reduce((s: number, o: any) => s + o.amount, 0)).toBe(101);
    shop.mockClear();
    await money({ at, amount: null, ids: ["order_a", "order_b"] });
    expect(sent().orders).toEqual([{ id: "order_a", amount: null }, { id: "order_b", amount: null }]);
  });

  it("reads an order that is too old for the list on its own", async () => {
    runningShop([b]);
    const listed = shop.getMockImplementation()!;
    shop.mockImplementation(async (url: string, init: RequestInit) =>
      url.endsWith("/admin/aqa/orders/order_a") ? Response.json({ order: a }) : listed(url, init)
    );
    await money({ at, amount: 1000, ids: ["order_a", "order_b"] });
    expect(sent().orders).toEqual([{ id: "order_a", amount: 250 }, { id: "order_b", amount: 750 }]);
  });

  it("writes nothing when an order is unknown, has no item total, or the store refuses", async () => {
    runningShop();
    expect(await answer(await money({ at, amount: 5, ids: ["order_x"] }))).toEqual([404, { error: "not_found" }]);
    expect(shop.mock.calls.some(([, init]) => init.method === "POST")).toBe(false);

    runningShop([a, { ...b, totals: { items: null, delivery: 0, total: 0 } }]);
    expect(await answer(await money({ at, amount: 5, ids: ["order_a", "order_b"] }))).toEqual([422, { error: "no_total" }]);

    shop.mockResolvedValueOnce(Response.json({ orders: [a, b] }));
    shop.mockResolvedValueOnce(Response.json({ message: "not_allowed" }, { status: 400 }));
    expect(await answer(await money({ at, amount: 5, ids: ["order_a", "order_b"] }))).toEqual([400, { error: "not_allowed" }]);
    nothingWritten();
  });

  it("names the orders the ERP could not write, and still writes the others", async () => {
    runningShop();
    vi.mocked(applyStoreOrder).mockRejectedValueOnce(new Error("busy"));
    expect(await answer(await money({ at, amount: 10, ids: ["order_a", "order_b"] }))).toEqual([200, { notRecorded: [11] }]);
    expect(applyStoreOrder).toHaveBeenCalledTimes(2);
  });

  it("refuses anything but whole dinars, a date with its zone and orders named once", async () => {
    runningShop();
    for (const body of [
      { at, amount: -1, ids: ["order_a"] },
      { at, amount: 1.5, ids: ["order_a"] },
      { at, amount: "10", ids: ["order_a"] },
      { at, ids: ["order_a"] },
      { at: "2026-12-08", amount: 1, ids: ["order_a"] },
      { at: "2026-12-08T12:00:00", amount: 1, ids: ["order_a"] },
      { at, amount: 1, ids: [] },
      { at, amount: 1, ids: ["order_a", "order_a"] },
      { at, amount: 1, ids: [".."] },
    ]) {
      expect((await money(body)).status).toBe(400);
    }
    expect(shop).not.toHaveBeenCalled();
  });
});
