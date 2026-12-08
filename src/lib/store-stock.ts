/**
 * One stock count with the online shop. For an article the shop counts (`inStore`), a pool sale
 * moves the shop's stock, never the ERP's own number.
 * Each such sale tells the shop "this sale holds these now" (a hold). The hold is written with the
 * sale and sent afterwards, so a shop that is off loses nothing. A sale whose units the shop counts
 * carries `storeStock: true` in its notes.
 * Server code only. No emojis, Western Arabic numerals only.
 */

import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { isStoreOrderSale } from "@/lib/sale-money";
import { storeConfigured, storeFetch, STORE_TIMEOUT_MS } from "@/lib/store-api";
import {
  formatSaleNotes,
  parseArticleDescription,
  parseSaleNotes,
  type StockLevel,
} from "@/lib/swim-equipment-utils";

export interface SaleRow {
  article: string;
  quantity: number;
  notes: string | null;
}

export interface ShopArticle {
  code: string;
  description: string | null;
}

export interface HoldLine {
  sku: string;
  quantity: number;
}

export interface StockSend {
  pending: number;
  /** "short:<sku>": fewer on the shelf than promised online. "unknown:<sku>": not in the shop. */
  warnings: string[];
}

const PENDING = "store_stock_pending:";
const WAITING = { key: { startsWith: PENDING } };
/** The store refuses a longer list. */
const HOLDS_PER_CALL = 500;

const articleMeta = (article: ShopArticle | null) =>
  article ? parseArticleDescription(article.description, article.code).meta : null;
const isCounted = (sale: SaleRow) => parseSaleNotes(sale.notes).meta.storeStock === true;
const skuOf = (sale: SaleRow) => `${sale.article}/${parseSaleNotes(sale.notes).meta.size}`;

/**
 * Why the shop counts the sale once saved: it already did ("kept"), or the sale is new to a shop
 * item ("new"). A sale recorded before its article joined the shop stays out.
 */
function countedAfter(before: SaleRow | null, after: SaleRow, article: ShopArticle | null) {
  if (isStoreOrderSale(after.notes)) return null; // The shop reserved those units itself.
  if (before && before.article === after.article) return isCounted(before) ? "kept" : null;
  return articleMeta(article)?.inStore ? "new" : null;
}

/**
 * What to tell the shop after a sale is created (`before` null), edited or deleted (`after` null).
 * Null: nothing to tell. `article` is the article of `after`.
 */
export function holdAfterSave(
  before: SaleRow | null,
  after: SaleRow | null,
  article: ShopArticle | null
): HoldLine[] | null {
  if (!storeConfigured()) return null;
  const held = before && isCounted(before) ? skuOf(before) : null;
  const sku = after && countedAfter(before, after, article) ? skuOf(after) : null;
  if (!held && !sku) return null;
  if (held === sku && before!.quantity === after!.quantity) return null;
  return [
    ...(held && held !== sku ? [{ sku: held, quantity: 0 }] : []),
    ...(sku ? [{ sku, quantity: after!.quantity }] : []),
  ];
}

/** For a sale about to be saved: its notes, with the shop mark, and what to tell the shop. */
export function saleStock(
  before: SaleRow | null,
  after: SaleRow,
  article: ShopArticle | null
): { ok: true; notes: string | null; lines: HoldLine[] | null } | { ok: false; error: string } {
  const connected = storeConfigured();
  const { meta, userNotes } = parseSaleNotes(after.notes);
  const why = countedAfter(before, after, article);
  const counted = why === "kept" || (connected && why === "new");
  let size = meta.size ?? null;

  if (connected && counted) {
    const sizes = articleMeta(article)?.sizes ?? [];
    size ||= sizes.length === 1 ? sizes[0] : null;
    const unchanged = why === "kept" && size === parseSaleNotes(before!.notes).meta.size;
    // A deleted article has no sizes left to compare with.
    if (!size || (article && !unchanged && !sizes.includes(size))) {
      return { ok: false, error: "Choose a size of this article: the online shop counts it by size" };
    }
  }

  // The mark is set here, whatever the browser sent.
  const storeStock = counted ? true : undefined;
  const notes =
    size === (meta.size ?? null) && storeStock === meta.storeStock
      ? after.notes
      : formatSaleNotes({ ...meta, size, storeStock }, userNotes);
  return { ok: true, notes, lines: holdAfterSave(before, { ...after, notes }, article) };
}

/** Call it in the transaction that writes the sale, after that write. */
export async function queueStockHold(
  tx: Pick<typeof prisma, "platformSetting">,
  saleId: string,
  lines: HoldLine[]
) {
  const key = PENDING + saleId;
  // `at`: when the sale was saved like this. The store ignores a hold older than the one it has.
  const value = JSON.stringify({ at: new Date().toISOString(), lines });
  await tx.platformSetting.upsert({ where: { key }, create: { key, value }, update: { value } });
}

/** Sends every waiting hold. Never throws: the sales are already saved. */
export async function sendPendingStock(): Promise<StockSend> {
  const warnings = new Set<string>();
  try {
    const rows = await prisma.platformSetting.findMany({ where: WAITING });
    const signal = AbortSignal.timeout(STORE_TIMEOUT_MS); // One limit for the whole send.
    for (let from = 0; from < rows.length; from += HOLDS_PER_CALL) {
      const batch = rows.slice(from, from + HOLDS_PER_CALL);
      const holds = batch.map(({ key, value }) => ({
        ref: `erp-sale:${key.slice(PENDING.length)}`,
        ...JSON.parse(value),
      }));
      const answer = await storeFetch<{
        results: Array<{ ok: boolean; unknown_skus: string[] }>;
        stock: StockLevel[];
      }>("/admin/aqa/stock/holds", { method: "POST", body: JSON.stringify({ holds }), signal });

      // Results come in the order of the holds. A value rewritten meanwhile is newer: it stays.
      for (const [i, { ok, unknown_skus }] of answer.results.entries()) {
        const { key, value } = batch[i];
        if (ok === true) await prisma.platformSetting.deleteMany({ where: { key, value } });
        else for (const sku of unknown_skus) warnings.add(`unknown:${sku}`);
      }
      for (const { sku, available } of answer.stock) if (available < 0) warnings.add(`short:${sku}`);
    }
  } catch (err: unknown) {
    logger.error("Stock was not sent to the store:", err);
  }
  const pending = await prisma.platformSetting.count({ where: WAITING }).catch(() => 0);
  return { pending, warnings: Array.from(warnings) };
}

/** The answer's `storeSend` part: sends only when this save queued something. */
export async function sendAfterSave(
  ...queued: Array<HoldLine[] | null>
): Promise<{ storeSend?: StockSend }> {
  return queued.some(Boolean) ? { storeSend: await sendPendingStock() } : {};
}

/** The desk's view of the shop: its counts (null when it cannot be reached) and what is waiting. */
export async function shopStock(articles: ShopArticle[]) {
  const codes = articles.filter((a) => articleMeta(a)?.inStore).map((a) => a.code);
  const query = new URLSearchParams(codes.map((code) => ["code", code]));
  const [storeStock, stockPending] = await Promise.all([
    codes.length === 0
      ? ([] as StockLevel[])
      : storeFetch<{ stock: StockLevel[] }>(`/admin/aqa/stock?${query}`)
          .then((answer) => answer.stock)
          .catch(() => null),
    prisma.platformSetting.count({ where: WAITING }),
  ]);
  return { storeStock, stockPending };
}
