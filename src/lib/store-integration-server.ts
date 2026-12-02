import { prisma } from "@/lib/prisma";
import { adjustArticleStocks } from "@/lib/swim-equipment-stock";
import {
  formatSaleNotes,
  parseArticleDescription,
  parseSaleNotes,
} from "@/lib/swim-equipment-utils";
import {
  STORE_CANCELED_NOTE,
  STORE_EVENT_AUDIT_ACTION,
  STORE_LEAD_SOURCE,
  articleStoreKey,
  buildStoreSaleRows,
  phoneMatchKey,
  storeBundleId,
  storeCustomerName,
  type StoreEvent,
  type StoreEventType,
  type StoreOrder,
} from "@/lib/store-integration";

type Tx = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];

export interface StoreEventResult {
  duplicate: boolean;
  salesCreated: number;
  salesUpdated: number;
  unmatchedSkus: string[];
  clientId: string | null;
}

/** Finds a CRM client by phone (last 9 digits) or creates one with source "aqa_store". */
async function upsertStoreClient(tx: Tx, order: StoreOrder, now: Date): Promise<string | null> {
  const phone = (order.customer?.phone || "").trim();
  const key = phoneMatchKey(phone);
  if (!key) return null;

  const candidates = await tx.client.findMany({
    where: { phone: { contains: key.slice(-6) } },
    select: { id: true, phone: true },
    take: 50,
  });
  const existing = candidates.find((c) => phoneMatchKey(c.phone) === key);
  if (existing) {
    await tx.client.update({
      where: { id: existing.id },
      data: { lastActivityDate: now },
    });
    return existing.id;
  }

  const created = await tx.client.create({
    data: {
      fullName: storeCustomerName(order),
      phone,
      email: order.customer?.email || null,
      leadSource: STORE_LEAD_SOURCE,
      lastActivityDate: now,
    },
    select: { id: true },
  });
  return created.id;
}

async function findOrderSales(tx: Tx, orderId: string) {
  const bundle = storeBundleId(orderId);
  const sales = await tx.swimEquipmentSale.findMany({
    where: { notes: { contains: bundle } },
    select: { id: true, article: true, quantity: true, notes: true },
  });
  return sales.filter((s) => parseSaleNotes(s.notes).meta.bundleId === bundle);
}

async function handlePlaced(tx: Tx, event: StoreEvent, now: Date, result: StoreEventResult) {
  const already = await findOrderSales(tx, event.data.order_id);
  if (already.length > 0) return;

  const articles = await tx.swimEquipmentArticle.findMany({
    select: { code: true, description: true, defaultCostPrice: true, active: true },
  });
  const { rows, unmatched } = buildStoreSaleRows(event.data, articles, now);
  result.unmatchedSkus = unmatched.map((u) => u.sku || u.title || "unknown");

  for (const row of rows) {
    await tx.swimEquipmentSale.create({ data: row });
  }
  result.salesCreated = rows.length;
  await adjustArticleStocks(tx, rows, "decrement");
  result.clientId = await upsertStoreClient(tx, event.data, now);
}

async function handleCompleted(tx: Tx, event: StoreEvent, result: StoreEventResult) {
  for (const sale of await findOrderSales(tx, event.data.order_id)) {
    const parsed = parseSaleNotes(sale.notes);
    if (parsed.meta.saleStatus === "paid_delivered") continue;
    await tx.swimEquipmentSale.update({
      where: { id: sale.id },
      data: {
        notes: formatSaleNotes({ ...parsed.meta, saleStatus: "paid_delivered" }, parsed.userNotes),
      },
    });
    result.salesUpdated++;
  }
}

async function handleCanceled(tx: Tx, event: StoreEvent, result: StoreEventResult) {
  const restock: Array<{ article: string; quantity: number }> = [];
  for (const sale of await findOrderSales(tx, event.data.order_id)) {
    const parsed = parseSaleNotes(sale.notes);
    if (parsed.userNotes.startsWith(STORE_CANCELED_NOTE)) continue;
    await tx.swimEquipmentSale.update({
      where: { id: sale.id },
      data: {
        notes: formatSaleNotes(
          parsed.meta,
          [STORE_CANCELED_NOTE, parsed.userNotes].filter(Boolean).join("\n")
        ),
      },
    });
    restock.push({ article: sale.article, quantity: sale.quantity });
    result.salesUpdated++;
  }
  await adjustArticleStocks(tx, restock, "increment");
}

/**
 * Applies one store event inside a single transaction. Each event id is recorded once in the
 * audit log, so a redelivered event changes nothing.
 */
export async function processStoreEvent(
  event: StoreEvent & { type: StoreEventType },
  ipAddress: string | null,
  now: Date = new Date()
): Promise<StoreEventResult> {
  return prisma.$transaction(async (tx) => {
    const result: StoreEventResult = {
      duplicate: false,
      salesCreated: 0,
      salesUpdated: 0,
      unmatchedSkus: [],
      clientId: null,
    };

    const seen = await tx.auditLog.findFirst({
      where: { action: STORE_EVENT_AUDIT_ACTION, target: event.id },
      select: { id: true },
    });
    if (seen) {
      result.duplicate = true;
      return result;
    }

    if (event.type === "order.placed") await handlePlaced(tx, event, now, result);
    if (event.type === "order.completed") await handleCompleted(tx, event, result);
    if (event.type === "order.canceled") await handleCanceled(tx, event, result);

    await tx.auditLog.create({
      data: {
        userId: null,
        action: STORE_EVENT_AUDIT_ACTION,
        target: event.id,
        details: JSON.stringify({
          type: event.type,
          orderId: event.data.order_id,
          orderNumber: event.data.number ?? null,
          salesCreated: result.salesCreated,
          salesUpdated: result.salesUpdated,
          unmatchedSkus: result.unmatchedSkus,
        }),
        ipAddress,
      },
    });
    return result;
  });
}

/** Stock the store should show: tracked-stock articles only, keyed by SKU (or code). */
export async function listStoreStock() {
  const articles = await prisma.swimEquipmentArticle.findMany({
    where: { active: true },
    select: { code: true, description: true },
    orderBy: { code: "asc" },
  });
  return articles
    .map((a) => ({
      sku: articleStoreKey(a),
      code: a.code,
      quantity: parseArticleDescription(a.description, a.code).meta.stockQty,
    }))
    .filter((a): a is { sku: string; code: string; quantity: number } => typeof a.quantity === "number");
}
