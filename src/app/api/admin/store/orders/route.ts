import { NextResponse } from "next/server";
import { requireAdminSession } from "@/lib/api-auth";
import { logger } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { storeConfigured, storeFailure, storeFetch, storeNotConnected } from "@/lib/store-api";
import { buildStoreSaleRows, storeBundleId, StoreOrderSchema } from "@/lib/store-integration";
import {
  erpSync,
  isStoreMember,
  type ListedStoreOrder,
  type OrderSaleRow,
  type StoreOrderView,
} from "@/lib/store-orders";
import { parseSaleNotes } from "@/lib/swim-equipment-utils";

export const dynamic = "force-dynamic";

/** GET: the shop's orders, each with what the ERP knows about it. Writes nothing. */
export async function GET() {
  const { session, error } = await requireAdminSession();
  if (error || !session) return error;
  if (!storeConfigured()) return storeNotConnected();

  let listed: ListedStoreOrder[];
  try {
    ({ orders: listed } = await storeFetch<{ orders: ListedStoreOrder[] }>("/admin/aqa/orders"));
  } catch (err: unknown) {
    return storeFailure(err, "GET store orders");
  }

  try {
    const [sales, articles, members] = await Promise.all([
      prisma.swimEquipmentSale.findMany({
        where: { notes: { contains: "store:" } },
        select: { article: true, sellPrice: true, costPrice: true, quantity: true, notes: true },
      }),
      prisma.swimEquipmentArticle.findMany({
        select: { code: true, description: true, defaultCostPrice: true },
      }),
      prisma.swimMember.findMany({
        select: {
          phone: true,
          duration: true,
          formula: true,
          priceDA: true,
          paymentStatus: true,
          notes: true,
          dateOfStart: true,
          subscriptionStart: true,
          subscriptionEnd: true,
          payments: { select: { amount: true, notes: true, paidAt: true } },
        },
      }),
    ]);

    const rowsByBundle = new Map<string, OrderSaleRow[]>();
    for (const sale of sales) {
      const bundle = parseSaleNotes(sale.notes).meta.bundleId;
      if (bundle) rowsByBundle.set(bundle, [...(rowsByBundle.get(bundle) ?? []), sale]);
    }

    const now = new Date();
    const orders: StoreOrderView[] = listed.map((order) => {
      const rows = rowsByBundle.get(storeBundleId(order.order_id)) ?? [];
      const parsed = StoreOrderSchema.safeParse(order);
      return {
        ...order,
        member: isStoreMember(order.customer.phone, members, now),
        // An order the ERP cannot read cannot be written either.
        sync: parsed.success ? erpSync(parsed.data, rows, articles) : rows.length ? "outdated" : "missing",
        unmatched: parsed.success ? buildStoreSaleRows(parsed.data, articles, rows).unmatched : [],
        noRows: rows.length === 0,
      };
    });
    return NextResponse.json({ orders });
  } catch (err: unknown) {
    logger.error("GET store orders error:", err);
    return NextResponse.json({ error: "Failed to read the ERP sales" }, { status: 500 });
  }
}
