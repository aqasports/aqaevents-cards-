import type { NextRequest } from "next/server";
import type { MemberStoreProduct } from "@/lib/member-contract";
import type { ShopProduct } from "@/components/admin/store/product-input";
import { storeConfigured, storeFetch } from "@/lib/store-api";
import { memberJson, requireMemberAuth } from "@/lib/member-auth";
import { logger } from "@/lib/logger";

export const dynamic = "force-dynamic";

/** The shop answers its admin list: only what a customer may see goes out, never stock or a draft. */
function toMemberProduct(p: ShopProduct): MemberStoreProduct {
  // A price of 0 means no size has one.
  const prices = p.colours.map((c) => c.price).filter((price) => price > 0);
  return {
    id: p.id,
    code: p.colours[0]?.code || null,
    title: p.texts.fr.title,
    titleAr: p.texts.ar?.title || null,
    titleEn: p.texts.en?.title || null,
    brand: p.brand || null,
    photoUrl: p.colours.flatMap((c) => c.photos).find((url) => url.startsWith("https://")) ?? null,
    priceFrom: prices.length ? Math.min(...prices) : null,
    isNew: p.is_new,
  };
}

/** Products on sale in the online shop, in the shop's own order. `available` false: the shop could not be read. */
export async function GET(request: NextRequest) {
  const auth = requireMemberAuth(request);
  if (!auth.ok) return auth.response;
  if (!storeConfigured()) return memberJson({ available: false, products: [] });

  try {
    const { products } = await storeFetch<{ products: ShopProduct[] }>("/admin/aqa/products");
    return memberJson({ available: true, products: products.filter((p) => p.published).map(toMemberProduct) });
  } catch (err) {
    logger.error("[members/store] failed:", err);
    return memberJson({ available: false, products: [] });
  }
}
