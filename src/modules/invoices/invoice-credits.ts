/** Pure reading of a client's ledger rows: what an entry, a booking or an invoice really holds. */

export type CreditRow = {
  id: string;
  delta: number;
  reason: string | null;
  redemptionId?: string | null;
};

const round = (n: number) => Math.round(n * 100) / 100;
const TOOK_BACK = /^(Refund|Unpaid): /;

/** The seed rows plus every later correction of them, each counted once. */
export function withCorrections(rows: CreditRow[], seeds: CreditRow[]): CreditRow[] {
  const found = new Map(seeds.map((row) => [row.id, row]));
  for (const row of found.values()) {
    const tags = [`[ADJUSTMENT of ${row.id}]`, `[REVERSAL of ${row.id}]`];
    for (const other of rows) {
      if (!found.has(other.id) && tags.some((tag) => other.reason?.startsWith(tag))) found.set(other.id, other);
    }
  }
  return [...found.values()];
}

export const netOf = (rows: CreditRow[]) => round(rows.reduce((sum, row) => sum + row.delta, 0));

/**
 * Credits an invoice has on the client's balance now. Older purchases never wrote the invoice code on
 * the grant: that is assumed only for a paid invoice with no linked row, or when the first linked row
 * took credits back. `notedCredits` is the amount stored in the invoice notes.
 */
export function invoiceHeld(
  rows: CreditRow[], // oldest first
  invoiceCode: string,
  status: string,
  notedCredits: number
): number {
  const coded = rows.filter((row) => row.reason?.includes(invoiceCode));
  if (coded.length === 0) return status === "paid" ? notedCredits : 0;
  const unlinkedGrant = TOOK_BACK.test(coded[0].reason ?? "") ? notedCredits : 0;
  return round(unlinkedGrant + netOf(withCorrections(rows, coded)));
}

/** What the latest refund or "unpaid" change took from this invoice, or 0 if there was none. */
export function lastTakenBack(rows: CreditRow[], invoiceCode: string): number {
  const last = rows.filter((row) => TOOK_BACK.test(row.reason ?? "") && row.reason!.includes(invoiceCode)).pop();
  return last && last.delta < 0 ? -last.delta : 0;
}

export function notedCredits(notes: string | null | undefined): number {
  try {
    const parsed = JSON.parse(notes ?? "");
    const credits = parsed?.type === "package" || parsed?.type === "custom" ? parsed.credits : 0;
    return typeof credits === "number" && Number.isFinite(credits) && credits > 0 ? credits : 0;
  } catch {
    return 0;
  }
}
