/**
 * What a gear sale row is worth in money reports.
 * A pool sale counts as it was recorded. An AQA Store order is cash on delivery: its rows count
 * nothing until the courier has paid, and nothing once the order is returned or canceled.
 * No emojis, Western Arabic numerals only.
 */

import { parseSaleNotes, STORE_CANCELED_NOTE, type ParsedSaleNotes } from "./swim-equipment-utils";

export interface MoneySale {
  sellPrice: number;
  costPrice: number;
  quantity: number;
  soldAt: Date | string;
  notes?: string | null;
}

export interface SaleMoney {
  revenueDA: number;
  costDA: number;
  units: number;
  date: Date | string;
}

/** True for a row written from an AQA Store order. */
export function isStoreOrderSale(notes: string | null | undefined): boolean {
  return Boolean(parseSaleNotes(notes).meta.bundleId?.startsWith("store:"));
}

/** True once the order of these notes was returned or canceled. */
export function isStoreOrderOver({ meta, userNotes }: ParsedSaleNotes): boolean {
  return (
    meta.storeState === "returned" || meta.storeState === "canceled" || userNotes.startsWith(STORE_CANCELED_NOTE)
  );
}

/** Null when the sale counts no money (yet). */
export function saleMoney(sale: MoneySale): SaleMoney | null {
  const parsed = parseSaleNotes(sale.notes);
  const costDA = sale.costPrice * sale.quantity;
  if (!isStoreOrderSale(sale.notes)) {
    return { revenueDA: sale.sellPrice * sale.quantity, costDA, units: sale.quantity, date: sale.soldAt };
  }
  const { receivedDA, receivedAt } = parsed.meta;
  if (isStoreOrderOver(parsed) || receivedDA === undefined || !receivedAt) return null;
  return { revenueDA: receivedDA, costDA, units: sale.quantity, date: receivedAt };
}

/** The date a period report puts the sale on. Without money it stays on the sale (order) date. */
export function saleMoneyDate(sale: Pick<MoneySale, "soldAt" | "notes">): Date | string {
  return saleMoney({ sellPrice: 0, costPrice: 0, quantity: 0, ...sale })?.date ?? sale.soldAt;
}

/**
 * For sums that multiply price by quantity: a pool sale as it is, an online order row as one line
 * holding what was received, on the day it arrived. Null: count nothing.
 */
export function countedSale<T extends MoneySale>(sale: T): T | null {
  if (!isStoreOrderSale(sale.notes)) return sale;
  const money = saleMoney(sale);
  if (!money) return null;
  return { ...sale, sellPrice: money.revenueDA, costPrice: money.costDA, quantity: 1, soldAt: money.date };
}

/** Splits whole dinars by weight: each share rounded down, the rest on the last one. */
export function shareAmount(total: number, weights: number[]): number[] {
  const sum = weights.reduce((s, w) => s + w, 0);
  let left = total;
  return weights.map((weight, i) => {
    const share = i === weights.length - 1 ? left : sum > 0 ? Math.floor((total * weight) / sum) : 0;
    left -= share;
    return share;
  });
}
