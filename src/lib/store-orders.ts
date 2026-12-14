/**
 * What the ERP knows about an AQA Store order: are its sales right, and is the customer a member.
 * Server code: the browser may import the types only (store-integration needs "crypto").
 * No emojis, Western Arabic numerals only.
 */

import {
  buildStoreSaleRows,
  phoneMatchKey,
  type CatalogArticleLite,
  type OrderSnapshot,
} from "./store-integration";
import { parseSaleNotes } from "./swim-equipment-utils";
import {
  formatMonthKey,
  getEffectiveSubscriptionEnd,
  isMemberNextMonthPaid,
  isStarterFormula,
} from "./swim-subscription";

export type StoreAction = "confirm" | "cancel" | "ship" | "deliver" | "return" | "discount" | "track";

/** An order as the store lists it: it says itself which buttons are allowed. */
export type ListedStoreOrder = OrderSnapshot & {
  actions: Array<StoreAction | "money">;
  warnings?: Array<"repeat" | "past_returns">;
};

export type ErpSync = "unknown_article" | "missing" | "outdated" | null;

/** An order as the orders screen reads it. */
export type StoreOrderView = ListedStoreOrder & {
  member: boolean;
  sync: ErpSync;
  /** Items with no ERP article. */
  unmatched: string[];
  noRows: boolean;
};

export interface OrderSaleRow {
  article: string;
  sellPrice: number;
  costPrice: number;
  quantity: number;
  notes: string | null;
}

// What the reports read from an order's rows.
function figures(rows: Array<Pick<OrderSaleRow, "sellPrice" | "quantity" | "notes">>): string {
  const metas = rows.map((row) => parseSaleNotes(row.notes).meta);
  // Null when no row has the value: nothing received is not the same as 0 received.
  const sum = (values: Array<number | undefined>) =>
    values.every((v) => v === undefined) ? null : values.reduce<number>((s, v) => s + (v ?? 0), 0);
  return JSON.stringify([
    metas.map((m) => m.storeState).sort(),
    rows.reduce((s, row) => s + row.sellPrice * row.quantity, 0),
    sum(metas.map((m) => m.receivedDA)),
    metas.map((m) => m.receivedAt).sort(),
    sum(metas.map((m) => m.returnFeeDA)),
  ]);
}

/** `rows` are this order's own sales. Compared with what writing the order now would give. */
export function erpSync(order: OrderSnapshot, rows: OrderSaleRow[], articles: CatalogArticleLite[]): ErpSync {
  const expected = buildStoreSaleRows(order, articles, rows);
  if (expected.unmatched.length > 0) return "unknown_article";
  if (rows.length === 0) return expected.rows.length > 0 ? "missing" : null;
  return figures(rows) === figures(expected.rows) ? null : "outdated";
}

export type MemberLite = NonNullable<Parameters<typeof getEffectiveSubscriptionEnd>[0]> & { phone: string };

/** A member for the shop discount: the subscription has not ended, and it is paid or partly paid. */
export function isStoreMember(phone: string, members: MemberLite[], now: Date): boolean {
  const key = phoneMatchKey(phone);
  if (!key) return false;
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  return members.some((member) => {
    if (phoneMatchKey(member.phone) !== key) return false;
    // The end date is the last day of the subscription.
    if (getEffectiveSubscriptionEnd(member).getTime() < today) return false;
    if (member.paymentStatus === "paid" || member.paymentStatus === "partial") return true;
    // From the 25th a Starter's stored status speaks of next month: this month's money still counts.
    return (
      isStarterFormula(member.duration, member.formula) &&
      isMemberNextMonthPaid(member, formatMonthKey(now)).amount > 0
    );
  });
}
