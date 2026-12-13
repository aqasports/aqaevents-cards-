import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAdminSession } from "@/lib/api-auth";
import { logger } from "@/lib/logger";
import { storeConfigured, storeFetch, StoreRefused } from "@/lib/store-api";
import { sendPendingStock } from "@/lib/store-stock";

export const dynamic = "force-dynamic";

const CountSchema = z.object({
  sku: z.string().trim().min(1).max(200),
  count: z.number().int().min(0).max(1_000_000),
});

/** POST: staff type what is on the shelf for one size of the shop, promised units included. */
export async function POST(request: NextRequest) {
  const { session, error } = await requireAdminSession();
  if (error || !session) return error;
  if (!storeConfigured()) {
    return NextResponse.json({ error: "store not connected" }, { status: 503 });
  }

  const parsed = CountSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid count" }, { status: 400 });
  }

  // Pool sales still waiting happened before this count: sent after it, they would come off twice.
  await sendPendingStock();

  try {
    return NextResponse.json(
      await storeFetch("/admin/aqa/stock/count", {
        method: "POST",
        body: JSON.stringify(parsed.data),
      })
    );
  } catch (err: unknown) {
    // A refused key is not the signed-in person's fault: 401 here would read as signed out.
    if (err instanceof StoreRefused && err.status !== 401 && err.status !== 403) {
      return NextResponse.json({ error: err.code }, { status: err.status });
    }
    logger.error("POST store stock count error:", err);
    return NextResponse.json({ error: "store unavailable" }, { status: 502 });
  }
}
