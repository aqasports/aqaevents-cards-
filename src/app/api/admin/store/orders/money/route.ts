import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAdminSession } from "@/lib/api-auth";
import { logAdminAction } from "@/lib/audit";
import { logger } from "@/lib/logger";
import { getClientIp } from "@/lib/rate-limit";
import { shareAmount } from "@/lib/sale-money";
import { STORE_ID, storeConfigured, storeFailure, storeFetch, storeNotConnected } from "@/lib/store-api";
import { StoreOrderSchema } from "@/lib/store-integration";
import { applyStoreOrder } from "@/lib/store-integration-server";
import type { ListedStoreOrder } from "@/lib/store-orders";

export const dynamic = "force-dynamic";

const MoneySchema = z.object({
  // The day staff picked, with its zone.
  at: z.string().datetime({ offset: true }),
  // One amount for all the ticked orders. null takes the recorded money off.
  amount: z.number().int().min(0).max(2_147_483_647).nullable(),
  ids: z
    .array(z.string().regex(STORE_ID))
    .min(1)
    .max(500)
    .refine((ids) => new Set(ids).size === ids.length),
});

/** POST: the courier's money for one or several orders. The store sets amounts, so a resend adds nothing. */
export async function POST(request: NextRequest) {
  const { session, error } = await requireAdminSession();
  if (error || !session) return error;
  if (!storeConfigured()) return storeNotConnected();

  const parsed = MoneySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid money" }, { status: 400 });
  const { at, amount, ids } = parsed.data;

  let sent: Array<{ id: string; amount: number | null }>;
  let answered: ListedStoreOrder[];
  try {
    let shares: Array<number | null> = ids.map(() => null);
    if (amount !== null) {
      const { orders } = await storeFetch<{ orders: ListedStoreOrder[] }>("/admin/aqa/orders");
      const listed = new Map(orders.map((order) => [order.order_id, order]));
      const weights: number[] = [];
      for (const id of ids) {
        // The list holds the newest orders only.
        const order = listed.get(id) ?? (await storeFetch<{ order: ListedStoreOrder }>(`/admin/aqa/orders/${id}`)).order;
        if (order.totals.items === null) return NextResponse.json({ error: "no_total" }, { status: 422 });
        weights.push(order.totals.items);
      }
      shares = shareAmount(amount, weights);
    }
    sent = ids.map((id, i) => ({ id, amount: shares[i] }));
    ({ orders: answered } = await storeFetch<{ orders: ListedStoreOrder[] }>("/admin/aqa/orders/money", {
      method: "POST",
      body: JSON.stringify({ at, orders: sent }),
    }));
  } catch (err: unknown) {
    return storeFailure(err, "POST store order money");
  }

  const ip = getClientIp(request);
  await logAdminAction(session.user.id, "STORE_ORDER_MONEY", ids.join(","), JSON.stringify({ at, amount, orders: sent }), ip);

  const notRecorded: Array<number | string> = [];
  // One at a time: two writes at once can block each other. The answer is not in the order that was sent.
  for (const id of ids) {
    const order = answered.find((o) => o.order_id === id);
    try {
      await applyStoreOrder(StoreOrderSchema.parse(order), ip);
    } catch (err: unknown) {
      logger.error(`Store order ${id} not written in the ERP:`, err);
      notRecorded.push(order?.number ?? id);
    }
  }
  return NextResponse.json({ notRecorded });
}
