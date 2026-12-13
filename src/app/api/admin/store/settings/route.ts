import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAdminSession, requireSuperAdminSession } from "@/lib/api-auth";
import { logAdminAction } from "@/lib/audit";
import { getClientIp } from "@/lib/rate-limit";
import { storeConfigured, storeFailure, storeFetch, storeNotConnected } from "@/lib/store-api";

export const dynamic = "force-dynamic";

const PATH = "/admin/aqa/settings";

/** What may be sent. The store checks every value and names the keys it cannot take. */
const Changes = z
  .object({ settings: z.record(z.string(), z.string()), featured_product_ids: z.array(z.string()) })
  .partial()
  .refine((body) => Object.keys(body).length > 0);

/** GET: the shop's settings and its home page products. */
export async function GET() {
  const { session, error } = await requireAdminSession();
  if (error || !session) return error;
  if (!storeConfigured()) return storeNotConnected();

  try {
    return NextResponse.json(await storeFetch(PATH));
  } catch (err: unknown) {
    return storeFailure(err, "GET store settings");
  }
}

/** POST: the keys that changed (super admin). */
export async function POST(request: NextRequest) {
  const { session, error } = await requireSuperAdminSession();
  if (error || !session) return error;
  if (!storeConfigured()) return storeNotConnected();

  const parsed = Changes.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });

  try {
    const saved = await storeFetch(PATH, { method: "POST", body: JSON.stringify(parsed.data) });
    await logAdminAction(session.user.id, "STORE_SETTINGS_SAVE", "store", JSON.stringify(parsed.data), getClientIp(request));
    return NextResponse.json(saved);
  } catch (err: unknown) {
    return storeFailure(err, "POST store settings");
  }
}
