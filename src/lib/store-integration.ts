import crypto from "crypto";
import { z } from "zod";
import {
  formatSaleNotes,
  parseArticleDescription,
  parseSaleNotes,
  STORE_CANCELED_NOTE,
  STORE_ORDER_STATES,
  type EquipmentCategory,
} from "@/lib/swim-equipment-utils";
import { shareAmount } from "@/lib/sale-money";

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
export { STORE_CANCELED_NOTE };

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

// The whole order as the store sees it. Strict where money or ordering depends on it; elsewhere
// loose, because a refused message is not sent again.
const instant = z.string().refine((value) => !Number.isNaN(Date.parse(value)), "Invalid date");
const amount = z.number().nonnegative();
// JSON writes null for a number the store could not read.
const unreadable = z.number().nullable();
const text = z.string().nullable();

export const StoreOrderSchema = z.object({
  order_id: z.string().min(1),
  number: unreadable,
  state: z.enum(STORE_ORDER_STATES),
  snapshot_at: instant,
  placed_at: instant,
  currency: z.string(),
  payment: z.object({ method: z.string() }),
  // The phone is passed on as staff typed it.
  customer: z.object({ first_name: z.string(), last_name: text, phone: z.string(), email: text }),
  delivery: z.object({
    method: text,
    wilaya: z.object({ number: z.number(), name: z.string() }).nullable(),
    commune: z.string(),
    address: z.string(),
    // The pickup office the customer chose. Optional here and below: an older store sends neither.
    office: z.object({ id: z.string(), name: z.string() }).nullable().optional(),
  }),
  // The courier's parcel: what it last said.
  courier: z.object({ id: z.string(), status: text, status_text: z.string() }).nullable().optional(),
  note: z.string(),
  tracking_number: text,
  items: z.array(
    z.object({
      id: z.string(),
      sku: z.string(),
      title: z.string(),
      variant: z.string(),
      quantity: z.number().int().nonnegative(),
      unit_price: amount, // what the customer pays
      list_unit_price: unreadable, // before any member discount
    })
  ),
  totals: z.object({ items: unreadable, delivery: unreadable, total: unreadable }),
  received: z.object({ amount, at: instant }).nullable(),
  returned: z.object({ at: instant, fee: amount }).nullable(),
  member_discount: unreadable,
  history: z.object({ confirmed_at: text, shipped_at: text, delivered_at: text, canceled_at: text }),
});
export type OrderSnapshot = z.infer<typeof StoreOrderSchema>;

export const STORE_EVENT_TYPES = [
  "order.placed",
  "order.confirmed",
  "order.shipped",
  "order.delivered",
  "order.paid",
  "order.returned",
  "order.canceled",
] as const;

export const StoreEventSchema = z.object({
  id: z.string().min(1).max(100),
  type: z.string().min(1).max(60),
  created_at: z.string().optional(),
  data: StoreOrderSchema,
});

export function isHandledStoreEventType(type: string): boolean {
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
}

/** Store SKU key: the part before "/" (store variants per size use "<code>/<size>"). */
export function storeSkuKey(sku: string | null | undefined): string {
  return (sku || "").split("/")[0].trim().toLowerCase();
}

/** Size or colour from a store SKU: "swimsuit/M" gives "M" (the ERP size label). */
export function storeSkuSize(sku: string | null | undefined): string | null {
  const parts = (sku || "").split("/");
  return parts.length > 1 && parts[1].trim() ? parts.slice(1).join("/").trim() : null;
}

/** The article with that code, else the one whose SKU field says it: the shop is linked by code. */
export function findArticleForSku<T extends CatalogArticleLite>(
  articles: T[],
  sku: string | null | undefined
): T | null {
  const key = storeSkuKey(sku);
  if (!key) return null;
  return (
    articles.find((a) => a.code.toLowerCase() === key) ||
    articles.find((a) => parseArticleDescription(a.description, a.code).meta.sku?.toLowerCase() === key) ||
    null
  );
}

export function storeCustomerName(order: OrderSnapshot): string {
  const name = [order.customer.first_name, order.customer.last_name]
    .map((v) => (v || "").trim())
    .filter(Boolean)
    .join(" ");
  return name || "Client AQA Store";
}

export function storeOrderLabel(order: OrderSnapshot): string {
  const parts = [`AQA Store #${order.number ?? order.order_id}`];
  const { wilaya, commune } = order.delivery;
  if (wilaya?.name) {
    parts.push(wilaya.number ? `${wilaya.name} (${String(wilaya.number).padStart(2, "0")})` : wilaya.name);
  }
  if (commune) parts.push(commune);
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

/**
 * Turns a store order, as it is now, into swim-shop sale rows. `earlier` are the order's rows
 * already recorded: their cost stays. Items with no catalog article are returned apart.
 * Switched-off articles count, or rewriting an order would erase what it sold.
 */
export function buildStoreSaleRows(
  order: OrderSnapshot,
  articles: CatalogArticleLite[],
  earlier: Array<{ article: string; costPrice: number; notes: string | null }> = []
): { rows: StoreSaleRow[]; unmatched: string[] } {
  const over = order.state === "returned" || order.state === "canceled";
  const received = over ? null : order.received;
  const before = earlier.map((row) => ({ ...row, meta: parseSaleNotes(row.notes).meta }));
  const unmatched: string[] = [];

  const lines = order.items.flatMap((item) => {
    if (item.quantity === 0) return [];
    const article = findArticleForSku(articles, item.sku);
    // The same order line first, so a deleted or renamed article keeps its row.
    const kept =
      before.find((row) => row.meta.storeItemId === item.id) ?? before.find((row) => row.article === article?.code);
    const code = kept?.article ?? article?.code;
    if (!code) {
      unmatched.push(item.sku || item.title || "unknown");
      return [];
    }
    return [
      {
        item,
        code,
        costPrice: kept?.costPrice ?? article!.defaultCostPrice,
        category: (kept?.meta.category ??
          (article && parseArticleDescription(article.description, code).meta.category)) as
          | EquipmentCategory
          | null
          | undefined,
      },
    ];
  });

  const shares = shareAmount(
    Math.round(received?.amount ?? 0),
    lines.map(({ item }) => item.unit_price * item.quantity)
  );
  const label = storeOrderLabel(order);

  const rows = lines.map(({ item, code, costPrice, category }, i): StoreSaleRow => ({
    article: code,
    clientName: storeCustomerName(order),
    clientPhone: order.customer.phone.trim(),
    leadId: null,
    sellPrice: Math.round(item.unit_price),
    costPrice,
    quantity: item.quantity,
    notes: formatSaleNotes(
      {
        size: storeSkuSize(item.sku) || item.variant || null,
        paymentMethod: "cash",
        saleStatus: received ? "paid_delivered" : "reserved",
        category: category || null,
        bundleId: storeBundleId(order.order_id),
        storeState: order.state,
        storeItemId: item.id,
        ...(received && { receivedDA: shares[i], receivedAt: received.at }),
        // The fee is of the order, so it sits on one row only.
        ...(i === 0 &&
          order.state === "returned" &&
          order.returned && { returnFeeDA: order.returned.fee, returnedAt: order.returned.at }),
      },
      over ? `${STORE_CANCELED_NOTE}\n${label}` : label
    ),
    soldAt: new Date(order.placed_at),
  }));
  return { rows, unmatched };
}

/** Last 9 digits of a phone number: matches 0550123456, +213550123456 and 213 550 12 34 56. */
export function phoneMatchKey(phone: string | null | undefined): string {
  const digits = (phone || "").replace(/\D/g, "");
  return digits.length >= 9 ? digits.slice(-9) : "";
}
