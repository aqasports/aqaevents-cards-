import { NextRequest, NextResponse } from "next/server";
import { requireAdminSession, requireSuperAdminSession } from "@/lib/api-auth";
import { logAdminAction } from "@/lib/audit";
import { getClientIp } from "@/lib/rate-limit";
import {
  STORE_SLOW_TIMEOUT_MS,
  storeConfigured,
  storeFailure,
  storeFetch,
  storeNotConnected,
} from "@/lib/store-api";

export const dynamic = "force-dynamic";

/** GET: which couriers have keys on the store server, and which is the main one. Never the keys. */
export async function GET() {
  const { session, error } = await requireAdminSession();
  if (error || !session) return error;
  if (!storeConfigured()) return storeNotConnected();

  try {
    return NextResponse.json(await storeFetch("/admin/aqa/couriers"));
  } catch (err: unknown) {
    return storeFailure(err, "GET store couriers");
  }
}

/** POST: fetch the main courier's communes and offices into the store (super admin). */
export async function POST(request: NextRequest) {
  const { session, error } = await requireSuperAdminSession();
  if (error || !session) return error;
  if (!storeConfigured()) return storeNotConnected();

  try {
    const done = await storeFetch("/admin/aqa/delivery/places", {
      method: "POST",
      body: "{}",
      signal: AbortSignal.timeout(STORE_SLOW_TIMEOUT_MS * 2),
    });
    await logAdminAction(session.user.id, "STORE_COURIER_LISTS", "store", JSON.stringify(done), getClientIp(request));
    return NextResponse.json(done);
  } catch (err: unknown) {
    return storeFailure(err, "POST store courier lists");
  }
}
