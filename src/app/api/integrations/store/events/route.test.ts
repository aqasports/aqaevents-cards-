/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";
import { POST } from "./route";
import { prisma } from "@/lib/prisma";
import { signStoreRequest, storeBundleId, STORE_CANCELED_NOTE } from "@/lib/store-integration";
import {
  formatArticleDescription,
  formatSaleNotes,
  parseArticleDescription,
  parseSaleNotes,
} from "@/lib/swim-equipment-utils";

const tx = {
  auditLog: { findFirst: vi.fn(), create: vi.fn() },
  swimEquipmentArticle: { findMany: vi.fn(), update: vi.fn() },
  swimEquipmentSale: { findMany: vi.fn(), create: vi.fn(), update: vi.fn() },
  client: { findMany: vi.fn(), create: vi.fn(), update: vi.fn() },
};

vi.mock("@/lib/prisma", () => ({
  prisma: { $transaction: vi.fn() },
}));

vi.mock("@/lib/rate-limit", () => ({
  getClientIp: vi.fn().mockReturnValue("10.0.0.1"),
  checkAndIncrement: vi.fn().mockResolvedValue({ limited: false }),
}));

vi.mock("@/lib/logger", () => ({
  logger: { error: vi.fn(), info: vi.fn(), warn: vi.fn() },
}));

const SECRET = "route-secret";
const gogglesDescription = formatArticleDescription({ category: "goggles", stockQty: 10, sku: "AQA-GOG" }, "Lunettes");

function event(type: string, id = "radevt_1") {
  return {
    id,
    type,
    resource_id: "order_9",
    data: {
      order_id: "order_9",
      number: 9,
      currency: "dzd",
      payment: { method: "cod" },
      customer: { first_name: "Amine", last_name: "Test", phone: "0550123456", email: null },
      delivery: { wilaya: { name: "Alger", number: 16 }, commune: "Bab Ezzouar" },
      items: [{ id: "li_1", sku: "AQA-GOG", title: "Lunettes", variant: "Unique", quantity: 2, unit_price: 2500 }],
    },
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

describe("Store events API (/api/integrations/store/events)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.STORE_WEBHOOK_SECRET = SECRET;
    vi.mocked(prisma.$transaction).mockImplementation(async (fn: any) => fn(tx));
    tx.auditLog.findFirst.mockResolvedValue(null);
    tx.swimEquipmentSale.findMany.mockResolvedValue([]);
    tx.swimEquipmentArticle.findMany.mockResolvedValue([
      { id: "art_1", code: "goggles", description: gogglesDescription, defaultCostPrice: 1200, active: true },
    ]);
    tx.client.findMany.mockResolvedValue([]);
    tx.client.create.mockResolvedValue({ id: "cli_new" });
  });

  afterEach(() => {
    delete process.env.STORE_WEBHOOK_SECRET;
  });

  it("returns 503 when the integration secret is not configured", async () => {
    delete process.env.STORE_WEBHOOK_SECRET;
    const res = await POST(signedRequest(event("order.placed")));
    expect(res.status).toBe(503);
  });

  it("returns 401 for a wrong signature and writes nothing", async () => {
    const res = await POST(signedRequest(event("order.placed"), "wrong"));
    expect(res.status).toBe(401);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("records a placed order as reserved cash sales, lowers stock and adds the CRM client", async () => {
    const res = await POST(signedRequest(event("order.placed")));
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json).toMatchObject({ ok: true, duplicate: false, salesCreated: 1, clientId: "cli_new" });

    const sale = tx.swimEquipmentSale.create.mock.calls[0][0].data;
    expect(sale).toMatchObject({ article: "goggles", quantity: 2, sellPrice: 2500, costPrice: 1200, clientPhone: "0550123456" });
    expect(parseSaleNotes(sale.notes).meta).toMatchObject({
      paymentMethod: "cash",
      saleStatus: "reserved",
      bundleId: storeBundleId("order_9"),
    });

    const stockUpdate = tx.swimEquipmentArticle.update.mock.calls[0][0].data.description;
    expect(parseArticleDescription(stockUpdate, "goggles").meta.stockQty).toBe(8);

    expect(tx.client.create.mock.calls[0][0].data).toMatchObject({
      fullName: "Amine Test",
      phone: "0550123456",
      leadSource: "aqa_store",
    });
    expect(tx.auditLog.create.mock.calls[0][0].data).toMatchObject({ action: "STORE_EVENT", target: "radevt_1", userId: null });
  });

  it("reuses an existing CRM client with the same phone in another format", async () => {
    tx.client.findMany.mockResolvedValue([{ id: "cli_old", phone: "+213 550 12 34 56" }]);
    const res = await POST(signedRequest(event("order.placed")));
    expect((await res.json()).clientId).toBe("cli_old");
    expect(tx.client.create).not.toHaveBeenCalled();
    expect(tx.client.update).toHaveBeenCalled();
  });

  it("acknowledges a redelivered event without changing anything", async () => {
    tx.auditLog.findFirst.mockResolvedValue({ id: "log_1" });
    const res = await POST(signedRequest(event("order.placed")));
    expect((await res.json()).duplicate).toBe(true);
    expect(tx.swimEquipmentSale.create).not.toHaveBeenCalled();
    expect(tx.auditLog.create).not.toHaveBeenCalled();
  });

  it("marks the order's sales paid and delivered when it is completed", async () => {
    const notes = formatSaleNotes({ saleStatus: "reserved", bundleId: storeBundleId("order_9") }, "AQA Store #9");
    tx.swimEquipmentSale.findMany.mockResolvedValue([{ id: "sale_1", article: "goggles", quantity: 2, notes }]);

    const res = await POST(signedRequest(event("order.completed", "radevt_2")));
    expect((await res.json()).salesUpdated).toBe(1);
    const updated = tx.swimEquipmentSale.update.mock.calls[0][0].data.notes;
    expect(parseSaleNotes(updated).meta.saleStatus).toBe("paid_delivered");
    expect(parseSaleNotes(updated).userNotes).toBe("AQA Store #9");
  });

  it("flags canceled sales and puts the units back in stock", async () => {
    const notes = formatSaleNotes({ saleStatus: "reserved", bundleId: storeBundleId("order_9") }, "AQA Store #9");
    tx.swimEquipmentSale.findMany.mockResolvedValue([
      { id: "sale_1", article: "goggles", quantity: 2, notes },
      { id: "sale_x", article: "goggles", quantity: 5, notes: formatSaleNotes({ bundleId: "store:order_90" }, "") },
    ]);

    const res = await POST(signedRequest(event("order.canceled", "radevt_3")));
    expect((await res.json()).salesUpdated).toBe(1);
    const updated = tx.swimEquipmentSale.update.mock.calls[0][0].data.notes;
    expect(parseSaleNotes(updated).userNotes.startsWith(STORE_CANCELED_NOTE)).toBe(true);
    const stock = tx.swimEquipmentArticle.update.mock.calls[0][0].data.description;
    expect(parseArticleDescription(stock, "goggles").meta.stockQty).toBe(12);
  });

  it("ignores event types it does not handle", async () => {
    const res = await POST(signedRequest(event("order.updated", "radevt_4")));
    expect((await res.json()).ignored).toBe(true);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("returns 400 for a malformed event", async () => {
    const res = await POST(signedRequest({ id: "x", type: "order.placed", data: { items: [] } }));
    expect(res.status).toBe(400);
  });
});
