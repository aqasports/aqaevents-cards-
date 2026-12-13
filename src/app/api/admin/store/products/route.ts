import { NextRequest, NextResponse } from "next/server";
import type { ShopProduct } from "@/components/admin/store/product-input";
import { requireAdminSession } from "@/lib/api-auth";
import { logger } from "@/lib/logger";
import { storeConfigured, storeFailure, storeFetch, storeNotConnected } from "@/lib/store-api";
import { erpArticles, productSaveRoute } from "@/lib/store-products";

export const dynamic = "force-dynamic";

/** GET: the shop's products and the ERP articles they are followed by. Writes nothing. */
export async function GET() {
  const { session, error } = await requireAdminSession();
  if (error || !session) return error;
  if (!storeConfigured()) return storeNotConnected();

  let products: ShopProduct[];
  try {
    ({ products } = await storeFetch<{ products: ShopProduct[] }>("/admin/aqa/products"));
  } catch (err: unknown) {
    return storeFailure(err, "GET store products");
  }

  try {
    return NextResponse.json({ products, articles: await erpArticles() });
  } catch (err: unknown) {
    logger.error("GET store products error:", err);
    return NextResponse.json({ error: "erp_failed" }, { status: 500 });
  }
}

/** POST: a new product (super admin). */
export async function POST(request: NextRequest) {
  return productSaveRoute(request);
}
