import type { prisma } from "@/lib/prisma";
import { storeConfigured } from "@/lib/store-api";
import {
  formatArticleDescription,
  parseArticleDescription,
} from "@/lib/swim-equipment-utils";

type ArticleStockClient = Pick<typeof prisma, "swimEquipmentArticle">;

/**
 * Applies stock movements to catalog articles that track stock (`stockQty` in the article
 * metadata). Articles without tracked stock are left untouched, and stock never goes below 0.
 * Used for pool sales. AQA Store orders do not move this stock: the store holds its own.
 * An article the connected online shop counts is left untouched too (see store-stock.ts).
 */
export async function adjustArticleStocks(
  tx: ArticleStockClient,
  items: Array<{ article: string; quantity: number }>,
  direction: "decrement" | "increment"
) {
  const qtyByCode = new Map<string, number>();
  for (const item of items) {
    qtyByCode.set(item.article, (qtyByCode.get(item.article) || 0) + item.quantity);
  }
  const codes = Array.from(qtyByCode.keys());
  if (codes.length === 0) return;

  const articles = await tx.swimEquipmentArticle.findMany({
    where: { code: { in: codes } },
    select: { id: true, code: true, description: true },
  });

  for (const art of articles) {
    const movedQty = qtyByCode.get(art.code) || 0;
    if (movedQty <= 0) continue;
    const parsed = parseArticleDescription(art.description, art.code);
    if (parsed.meta.stockQty === null || parsed.meta.stockQty === undefined) continue;
    if (parsed.meta.inStore && storeConfigured()) continue;

    const nextStock =
      direction === "decrement"
        ? Math.max(0, parsed.meta.stockQty - movedQty)
        : parsed.meta.stockQty + movedQty;
    const nextDesc = formatArticleDescription(
      { ...parsed.meta, stockQty: nextStock },
      parsed.cleanDescription
    );
    await tx.swimEquipmentArticle.update({
      where: { id: art.id },
      data: { description: nextDesc },
    });
  }
}

/** Lowers stock for sold items. */
export function decrementArticleStocks(
  tx: ArticleStockClient,
  items: Array<{ article: string; quantity: number }>
) {
  return adjustArticleStocks(tx, items, "decrement");
}
