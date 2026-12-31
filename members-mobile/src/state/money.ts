import type { MemberProgressResponse } from "../contract";

type Translate = (key: string, params?: Record<string, string | number>) => string;
type MoneyProgress = Pick<MemberProgressResponse, "money" | "pendingRequests" | "groupStatus">;

/**
 * What to show about money. "none": nothing to show (no price in the ERP, no payment expected, or the
 * group is not accepted yet). "pending": the member said it paid and staff has not answered.
 */
export type MoneyState = "none" | "paid" | "pending" | "due";

export function moneyState(progress: MoneyProgress): MoneyState {
  if (!progress.money || progress.groupStatus === "proposed" || progress.groupStatus === "rejected") return "none";
  if (progress.money.leftDA <= 0) return "paid";
  return progress.pendingRequests?.some((r) => r.kind === "payment") ? "pending" : "due";
}

/** "2027-01" -> "janvier 2027", and "octobre 2026 - janvier 2027" for several months. */
export function formatMonths(t: Translate, months: { from: string; to: string }): string {
  const one = (key: string) => `${t(`months.${Number(key.slice(5))}`)} ${key.slice(0, 4)}`;
  return months.from === months.to ? one(months.from) : `${one(months.from)} - ${one(months.to)}`;
}
