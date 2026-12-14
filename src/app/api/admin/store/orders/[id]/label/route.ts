import { NextRequest, NextResponse } from "next/server";
import { requireAdminSession } from "@/lib/api-auth";
import {
  STORE_ID,
  STORE_SLOW_TIMEOUT_MS,
  storeConfigured,
  storeFailure,
  storeFetch,
  storeNotConnected,
} from "@/lib/store-api";

export const dynamic = "force-dynamic";

/** GET: sends the browser on to the courier's label. A link, so no popup is blocked. */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { session, error } = await requireAdminSession();
  if (error || !session) return error;
  if (!storeConfigured()) return storeNotConnected();
  const { id } = await params;
  if (!STORE_ID.test(id)) return NextResponse.json({ error: "not_found" }, { status: 404 });

  try {
    const { url } = await storeFetch<{ url: string }>(`/admin/aqa/orders/${id}/label`, {
      signal: AbortSignal.timeout(STORE_SLOW_TIMEOUT_MS),
    });
    if (!url.startsWith("https://")) throw new Error("label address refused");
    return NextResponse.redirect(url);
  } catch (err: unknown) {
    return storeFailure(err, "GET store label");
  }
}
