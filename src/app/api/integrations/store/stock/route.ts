import { NextRequest, NextResponse } from "next/server";
import { logger } from "@/lib/logger";
import { verifyStoreSignature } from "@/lib/store-integration";
import { listStoreStock } from "@/lib/store-integration-server";

export const dynamic = "force-dynamic";

/**
 * GET /api/integrations/store/stock
 * Swim catalog stock for AQA Store, keyed by SKU (or article code). Signed like the events
 * route, over an empty body. Only articles that track stock are listed.
 */
export async function GET(request: NextRequest) {
  const secret = process.env.STORE_WEBHOOK_SECRET || "";
  if (!secret) {
    return NextResponse.json({ error: "Store integration is not configured" }, { status: 503 });
  }

  const valid = verifyStoreSignature(
    secret,
    request.headers.get("x-aqa-timestamp"),
    request.headers.get("x-aqa-signature"),
    ""
  );
  if (!valid) {
    return NextResponse.json({ error: "Invalid signature" }, { status: 401 });
  }

  try {
    return NextResponse.json({ items: await listStoreStock() });
  } catch (err: unknown) {
    logger.error("Store stock listing failed:", err);
    return NextResponse.json({ error: "Failed to list stock" }, { status: 500 });
  }
}
