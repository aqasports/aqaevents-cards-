import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAdminSession } from "@/lib/api-auth";
import { logAdminAction } from "@/lib/audit";
import { logger } from "@/lib/logger";
import { getClientIp } from "@/lib/rate-limit";
import {
  STORE_ID,
  STORE_SLOW_TIMEOUT_MS,
  storeConfigured,
  storeFailure,
  storeFetch,
  storeNotConnected,
} from "@/lib/store-api";
import { StoreOrderSchema } from "@/lib/store-integration";
import { applyStoreOrder } from "@/lib/store-integration-server";

export const dynamic = "force-dynamic";

const ActionSchema = z.object({
  // "record" is "send again": the order is read again and written in the ERP.
  action: z.enum(["confirm", "cancel", "ship", "deliver", "return", "discount", "track", "record"]),
  tracking_number: z.string().trim().max(100).optional(),
  courier: z.enum(["zr", "yalidine"]).optional(),
  commune: z.string().trim().max(100).optional(),
  fee: z.number().int().min(0).max(2_147_483_647).optional(),
});

/** POST: staff act on one online order. The store does it first, then the ERP writes its answer. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { session, error } = await requireAdminSession();
  if (error || !session) return error;
  if (!storeConfigured()) return storeNotConnected();

  const parsed = ActionSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid action" }, { status: 400 });
  const { id } = await params;
  if (!STORE_ID.test(id)) return NextResponse.json({ error: "not_found" }, { status: 404 });

  const { action } = parsed.data;
  const tracking_number = action === "ship" ? parsed.data.tracking_number || undefined : undefined;
  const fee = action === "return" ? parsed.data.fee : undefined;
  const courier = action === "ship" ? parsed.data.courier : undefined;
  const commune = courier ? parsed.data.commune || undefined : undefined;
  const sent = { tracking_number, fee, courier, commune };

  let order: { state?: string } | undefined;
  try {
    const path = `/admin/aqa/orders/${id}`;
    ({ order } =
      action === "record"
        ? await storeFetch<{ order: { state?: string } }>(path)
        : await storeFetch<{ order: { state?: string } }>(`${path}/${action}`, {
            method: "POST",
            body: JSON.stringify(sent),
            // The store asks the courier before it answers.
            ...((courier || action === "track") && { signal: AbortSignal.timeout(STORE_SLOW_TIMEOUT_MS) }),
          }));
  } catch (err: unknown) {
    return storeFailure(err, `POST store order ${action}`);
  }

  const ip = getClientIp(request);
  await logAdminAction(
    session.user.id,
    `STORE_ORDER_${action.toUpperCase()}`,
    id,
    JSON.stringify(sent),
    ip
  );

  let recorded = true;
  try {
    // The store sends no message for every action, so its answer is what gets written.
    await applyStoreOrder(StoreOrderSchema.parse(order), ip);
  } catch (err: unknown) {
    logger.error(`Store order ${id} not written in the ERP:`, err);
    recorded = false;
  }
  // 200 either way: the store has done it, and this must not read as "nothing happened".
  return NextResponse.json({ recorded, state: order?.state });
}
