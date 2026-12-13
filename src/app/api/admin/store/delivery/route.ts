import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAdminSession, requireSuperAdminSession } from "@/lib/api-auth";
import { logAdminAction } from "@/lib/audit";
import { getClientIp } from "@/lib/rate-limit";
import { storeConfigured, storeFailure, storeFetch, storeNotConnected } from "@/lib/store-api";

export const dynamic = "force-dynamic";

const PATH = "/admin/aqa/delivery/rates";

const price = z.number().int().min(0).max(2_147_483_647).nullable();

// The store takes exactly these five fields: the id and dates its list carries are dropped here.
const Rates = z.object({
  rates: z
    .array(
      z.object({
        wilaya_code: z.number().int().min(1).max(99),
        wilaya_name: z.string().trim().min(1),
        home_price: price,
        desk_price: price,
        active: z.boolean(),
      })
    )
    .min(1),
});

/** GET: the delivery price of each wilaya. */
export async function GET() {
  const { session, error } = await requireAdminSession();
  if (error || !session) return error;
  if (!storeConfigured()) return storeNotConnected();

  try {
    return NextResponse.json(await storeFetch(PATH));
  } catch (err: unknown) {
    return storeFailure(err, "GET store delivery");
  }
}

/** POST: the wilayas that changed or are new (super admin). */
export async function POST(request: NextRequest) {
  const { session, error } = await requireSuperAdminSession();
  if (error || !session) return error;
  if (!storeConfigured()) return storeNotConnected();

  const parsed = Rates.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });

  try {
    const saved = await storeFetch(PATH, { method: "POST", body: JSON.stringify(parsed.data) });
    await logAdminAction(
      session.user.id,
      "STORE_DELIVERY_SAVE",
      "store",
      JSON.stringify(parsed.data.rates),
      getClientIp(request)
    );
    return NextResponse.json(saved);
  } catch (err: unknown) {
    return storeFailure(err, "POST store delivery");
  }
}
