import { NextRequest, NextResponse } from "next/server";
import { logger } from "@/lib/logger";
import { checkAndIncrement, getClientIp } from "@/lib/rate-limit";
import {
  StoreEventSchema,
  isHandledStoreEventType,
  verifyStoreSignature,
} from "@/lib/store-integration";
import { applyStoreOrder } from "@/lib/store-integration-server";

export const dynamic = "force-dynamic";

/**
 * POST /api/integrations/store/events
 * Order messages pushed by AQA Store, signed with STORE_WEBHOOK_SECRET. Each one carries the
 * whole order as it is now, so its `data.state` is read, not its type. Answers 2xx once applied,
 * so the store stops retrying. A message not newer than the last one applied changes nothing.
 */
export async function POST(request: NextRequest) {
  const secret = process.env.STORE_WEBHOOK_SECRET || "";
  if (!secret) {
    return NextResponse.json({ error: "Store integration is not configured" }, { status: 503 });
  }

  const ip = getClientIp(request);
  const { limited } = await checkAndIncrement(`store-events:${ip}`, { windowMs: 60_000, max: 120 });
  if (limited) {
    return NextResponse.json({ error: "Too many requests" }, { status: 429 });
  }

  const raw = await request.text();
  const valid = verifyStoreSignature(
    secret,
    request.headers.get("x-aqa-timestamp"),
    request.headers.get("x-aqa-signature"),
    raw
  );
  if (!valid) {
    return NextResponse.json({ error: "Invalid signature" }, { status: 401 });
  }

  let parsed;
  try {
    parsed = StoreEventSchema.safeParse(JSON.parse(raw));
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid event" },
      { status: 400 }
    );
  }

  const event = parsed.data;
  if (!isHandledStoreEventType(event.type)) {
    return NextResponse.json({ ignored: true, type: event.type });
  }

  try {
    const result = await applyStoreOrder(event.data, ip);
    if (result.unmatchedSkus.length > 0) {
      logger.warn(
        `Store order ${event.data.order_id}: SKUs not in the swim catalog: ${result.unmatchedSkus.join(", ")}`
      );
    }
    return NextResponse.json({ ok: true, ...result });
  } catch (err: unknown) {
    logger.error("Store event processing failed:", err);
    return NextResponse.json({ error: "Failed to process store event" }, { status: 500 });
  }
}
