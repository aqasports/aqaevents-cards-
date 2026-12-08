import { prisma } from "@/lib/prisma";
import { parseSaleNotes } from "@/lib/swim-equipment-utils";
import {
  STORE_EVENT_AUDIT_ACTION,
  STORE_LEAD_SOURCE,
  buildStoreSaleRows,
  phoneMatchKey,
  storeBundleId,
  storeCustomerName,
  type OrderSnapshot,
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
async function upsertStoreClient(tx: Tx, order: OrderSnapshot, now: Date): Promise<string | null> {
  const phone = order.customer.phone.trim();
  const key = phoneMatchKey(phone);
  if (!key) return null;

  // Stored phones have spaces in them, so ask the database for the last 2 digits only (typed
  // together in the usual formats) and compare all the digits here.
  const candidates = await tx.client.findMany({
    where: { phone: { contains: key.slice(-2) } },
    select: { id: true, phone: true },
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
      email: order.customer.email || null,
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
    select: { id: true, article: true, costPrice: true, notes: true },
  });
  return sales.filter((s) => parseSaleNotes(s.notes).meta.bundleId === bundle);
}

async function writeStoreOrder(tx: Tx, order: OrderSnapshot, ipAddress: string | null): Promise<StoreEventResult> {
  const result: StoreEventResult = {
    duplicate: false,
    salesCreated: 0,
    salesUpdated: 0,
    unmatchedSkus: [],
    clientId: null,
  };

  // Messages can arrive late or twice: only a snapshot newer than the last one recorded counts.
  const taken = Date.parse(order.snapshot_at);
  const prefix = `${order.order_id}:`;
  const seen = await tx.auditLog.findMany({
    where: { action: STORE_EVENT_AUDIT_ACTION, target: { startsWith: prefix } },
    select: { target: true },
  });
  if (seen.some((log) => Number(log.target.slice(prefix.length)) >= taken)) {
    result.duplicate = true;
    return result;
  }

  const earlier = await findOrderSales(tx, order.order_id);
  const articles = await tx.swimEquipmentArticle.findMany({
    select: { code: true, description: true, defaultCostPrice: true },
  });
  const { rows, unmatched } = buildStoreSaleRows(order, articles, earlier);

  // Article stock is not touched here: the store holds the stock of its own orders.
  if (earlier.length > 0) {
    await tx.swimEquipmentSale.deleteMany({ where: { id: { in: earlier.map((s) => s.id) } } });
  }
  for (const row of rows) {
    await tx.swimEquipmentSale.create({ data: row });
  }
  result.unmatchedSkus = unmatched;
  result.salesCreated = earlier.length > 0 ? 0 : rows.length;
  result.salesUpdated = earlier.length > 0 ? rows.length : 0;
  result.clientId = await upsertStoreClient(tx, order, new Date());

  await tx.auditLog.create({
    data: {
      userId: null,
      action: STORE_EVENT_AUDIT_ACTION,
      target: `${prefix}${taken}`,
      details: JSON.stringify({
        state: order.state,
        orderId: order.order_id,
        orderNumber: order.number,
        received: order.received?.amount ?? null,
        salesCreated: result.salesCreated,
        salesUpdated: result.salesUpdated,
        unmatchedSkus: result.unmatchedSkus,
      }),
      ipAddress,
    },
  });
  return result;
}

/**
 * Records one store order snapshot: the order's rows are written again from it, all or nothing.
 * The newest snapshot wins; one that is not newer changes nothing.
 */
export async function applyStoreOrder(order: OrderSnapshot, ip: string | null): Promise<StoreEventResult> {
  const apply = () =>
    prisma.$transaction((tx) => writeStoreOrder(tx, order, ip), { isolationLevel: "Serializable" });
  try {
    return await apply();
  } catch (err: unknown) {
    // P2034: another message of the same moment wrote first. Read again and decide again.
    if ((err as { code?: string }).code !== "P2034") throw err;
    return apply();
  }
}
