import { NextResponse } from "next/server";
import { requireAdminSession } from "@/lib/api-auth";
import { storeConfigured } from "@/lib/store-api";
import { sendPendingStock } from "@/lib/store-stock";

export const dynamic = "force-dynamic";

/** POST: "send again" for the pool sales the online shop has not taken yet. */
export async function POST() {
  const { session, error } = await requireAdminSession();
  if (error || !session) return error;
  if (!storeConfigured()) {
    return NextResponse.json({ error: "store not connected" }, { status: 503 });
  }
  return NextResponse.json(await sendPendingStock());
}
