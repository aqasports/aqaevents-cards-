import { NextRequest, NextResponse } from "next/server";
import { logger } from "@/lib/logger";
import { checkAndIncrement, getClientIp } from "@/lib/rate-limit";
import {
  StoreEventSchema,
  isHandledStoreEventType,
  verifyStoreSignature,
} from "@/lib/store-integration";
import { processStoreEvent } from "@/lib/store-integration-server";

export const dynamic = "force-dynamic";

/**
 * POST /api/integrations/store/events
 * Order events pushed by AQA Store (order.placed, order.shipped, order.completed,
 * order.canceled), signed with STORE_WEBHOOK_SECRET. Answers 2xx once applied, so the store
 * stops retrying. A redelivered event id is acknowledged without changes.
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
    const result = await processStoreEvent({ ...event, type: event.type }, ip);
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
