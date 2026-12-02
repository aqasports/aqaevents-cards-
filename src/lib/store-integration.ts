import crypto from "crypto";
import { z } from "zod";
import {
  formatSaleNotes,
  parseArticleDescription,
  type EquipmentCategory,
  type SalePaymentMethod,
  type SaleFulfillmentStatus,
} from "@/lib/swim-equipment-utils";

/**
 * AQA Store (Medusa e-commerce) integration: pure helpers.
 * Requests between the store and the ERP are signed with STORE_WEBHOOK_SECRET:
 *   X-AQA-Timestamp: unix seconds
 *   X-AQA-Signature: sha256=<hex HMAC-SHA256 of "<timestamp>.<raw body>">
 * No emojis, Western Arabic numerals only.
 */

export const STORE_SIGNATURE_MAX_SKEW_SECONDS = 300;
export const STORE_EVENT_AUDIT_ACTION = "STORE_EVENT";
export const STORE_LEAD_SOURCE = "aqa_store";
export const STORE_CANCELED_NOTE = "ANNULE (commande AQA Store annulee)";

export function signStoreRequest(secret: string, timestamp: number, body: string): string {
  const hex = crypto.createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex");
  return `sha256=${hex}`;
}

export function verifyStoreSignature(
  secret: string,
  timestamp: string | null,
  signature: string | null,
  body: string,
  nowSeconds: number = Math.floor(Date.now() / 1000)
): boolean {
  if (!secret || !timestamp || !signature) return false;
  const ts = Number(timestamp);
  if (!Number.isFinite(ts)) return false;
  if (Math.abs(nowSeconds - ts) > STORE_SIGNATURE_MAX_SKEW_SECONDS) return false;
  const expected = Buffer.from(signStoreRequest(secret, ts, body), "utf8");
  const given = Buffer.from(signature, "utf8");
  return expected.length === given.length && crypto.timingSafeEqual(expected, given);
}

const nullableString = z.string().nullable().optional();

export const StoreOrderSchema = z.object({
  order_id: z.string().min(1),
  number: z.number().int().nullable().optional(),
  currency: z.string().optional(),
  totals: z
    .object({ total: z.number().nullable().optional() })
    .partial()
    .optional(),
  payment: z
    .object({ method: z.string().nullable().optional() })
    .partial()
    .optional(),
  customer: z
    .object({
      first_name: nullableString,
      last_name: nullableString,
      phone: nullableString,
      email: nullableString,
    })
    .partial()
    .optional(),
  delivery: z
    .object({
      method: nullableString,
      wilaya: z
        .object({ name: z.string().optional(), number: z.number().optional() })
        .nullable()
        .optional(),
      commune: nullableString,
    })
    .partial()
    .optional(),
  items: z
    .array(
      z.object({
        id: z.string().optional(),
        sku: nullableString,
        title: z.string().optional(),
        variant: nullableString,
        quantity: z.number().int().positive(),
        unit_price: z.number().nonnegative(),
      })
    )
    .default([]),
});
export type StoreOrder = z.infer<typeof StoreOrderSchema>;

export const STORE_EVENT_TYPES = [
  "order.placed",
  "order.shipped",
  "order.completed",
  "order.canceled",
] as const;
export type StoreEventType = (typeof STORE_EVENT_TYPES)[number];

export const StoreEventSchema = z.object({
  id: z.string().min(1).max(100),
  type: z.string().min(1).max(60),
  resource_id: z.string().optional(),
  created_at: z.string().optional(),
  data: StoreOrderSchema,
});
export type StoreEvent = z.infer<typeof StoreEventSchema>;

export function isHandledStoreEventType(type: string): type is StoreEventType {
  return (STORE_EVENT_TYPES as readonly string[]).includes(type);
}

/** Links every swim-shop sale created for a store order (stored as `bundleId` in the sale metadata). */
export function storeBundleId(orderId: string): string {
  return `store:${orderId}`;
}

export interface CatalogArticleLite {
  code: string;
  description: string | null;
  defaultCostPrice: number;
  active: boolean;
}

/** Store SKU key: the part before "/" (store variants per size use "<code>/<size>"). */
export function storeSkuKey(sku: string | null | undefined): string {
  return (sku || "").split("/")[0].trim().toLowerCase();
}

/** Catalog key used by the store: the article SKU when set, otherwise its code. */
/** Size or colour from a store SKU: "swimsuit/M" gives "M" (the ERP size label). */
export function storeSkuSize(sku: string | null | undefined): string | null {
  const parts = (sku || "").split("/");
  return parts.length > 1 && parts[1].trim() ? parts.slice(1).join("/").trim() : null;
}

export function articleStoreKey(article: Pick<CatalogArticleLite, "code" | "description">): string {
  const meta = parseArticleDescription(article.description, article.code).meta;
  return (meta.sku || article.code).trim().toLowerCase();
}

export function findArticleForSku<T extends CatalogArticleLite>(
  articles: T[],
  sku: string | null | undefined
): T | null {
  const key = storeSkuKey(sku);
  if (!key) return null;
  return (
    articles.find((a) => articleStoreKey(a) === key) ||
    articles.find((a) => a.code.toLowerCase() === key) ||
    null
  );
}

export function storePaymentToSale(method: string | null | undefined): {
  paymentMethod: SalePaymentMethod;
  saleStatus: SaleFulfillmentStatus;
} {
  if (method === "chargily") return { paymentMethod: "card", saleStatus: "paid_pending" };
  return { paymentMethod: "cash", saleStatus: "reserved" };
}

export function storeCustomerName(order: StoreOrder): string {
  const name = [order.customer?.first_name, order.customer?.last_name]
    .map((v) => (v || "").trim())
    .filter(Boolean)
    .join(" ");
  return name || "Client AQA Store";
}

export function storeOrderLabel(order: StoreOrder): string {
  const parts = [`AQA Store #${order.number ?? order.order_id}`];
  const wilaya = order.delivery?.wilaya;
  if (wilaya?.name) {
    parts.push(wilaya.number ? `${wilaya.name} (${String(wilaya.number).padStart(2, "0")})` : wilaya.name);
  }
  if (order.delivery?.commune) parts.push(order.delivery.commune);
  return parts.join(" - ");
}

export interface StoreSaleRow {
  article: string;
  clientName: string;
  clientPhone: string;
  leadId: null;
  sellPrice: number;
  costPrice: number;
  quantity: number;
  notes: string | null;
  soldAt: Date;
}

/** Turns a store order into swim-shop sale rows. Items whose SKU is not in the catalog are returned apart. */
export function buildStoreSaleRows(
  order: StoreOrder,
  articles: CatalogArticleLite[],
  soldAt: Date
): { rows: StoreSaleRow[]; unmatched: Array<{ sku: string | null; title: string | undefined }> } {
  const rows: StoreSaleRow[] = [];
  const unmatched: Array<{ sku: string | null; title: string | undefined }> = [];
  const { paymentMethod, saleStatus } = storePaymentToSale(order.payment?.method);
  const label = storeOrderLabel(order);

  for (const item of order.items) {
    const article = findArticleForSku(
      articles.filter((a) => a.active),
      item.sku
    );
    if (!article) {
      unmatched.push({ sku: item.sku ?? null, title: item.title });
      continue;
    }
    const category = parseArticleDescription(article.description, article.code).meta
      .category as EquipmentCategory | undefined;
    rows.push({
      article: article.code,
      clientName: storeCustomerName(order),
      clientPhone: (order.customer?.phone || "").trim(),
      leadId: null,
      sellPrice: Math.round(item.unit_price),
      costPrice: article.defaultCostPrice,
      quantity: item.quantity,
      notes: formatSaleNotes(
        {
          size: storeSkuSize(item.sku) || item.variant || null,
          paymentMethod,
          saleStatus,
          category: category || null,
          bundleId: storeBundleId(order.order_id),
        },
        label
      ),
      soldAt,
    });
  }
  return { rows, unmatched };
}

/** Last 9 digits of a phone number: matches 0550123456, +213550123456 and 213 550 12 34 56. */
export function phoneMatchKey(phone: string | null | undefined): string {
  const digits = (phone || "").replace(/\D/g, "");
  return digits.length >= 9 ? digits.slice(-9) : "";
}
