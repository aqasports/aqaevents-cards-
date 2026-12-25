/* eslint-disable @typescript-eslint/no-explicit-any */

const parse = (notes: string | null | undefined): any => {
  try {
    return JSON.parse(notes ?? "");
  } catch {
    return null;
  }
};

/**
 * Marks the paid invoice of a cancelled walk-in as refunded. Invoices made before the booking id was
 * stored are matched on name, activity, amount and creation time. Returns false when a paid walk-in
 * has no matching invoice, so the caller can say so; nothing is changed then.
 */
export async function refundWalkInInvoice(tx: any, redemption: any): Promise<boolean> {
  const booking = parse(redemption.notes);
  if (!booking || !(booking.paidAmount > 0)) return true;

  const invoices: any[] = await tx.invoice.findMany({
    where: { clientId: redemption.clientId, category: "adhoc", status: "paid" },
    select: { id: true, notes: true, createdAt: true },
  });
  const walkins = invoices
    .map((invoice) => ({ invoice, notes: parse(invoice.notes) }))
    .filter((w) => w.notes?.type === "walkin");

  const made = new Date(redemption.redeemedAt).getTime();
  const age = (w: (typeof walkins)[number]) => Math.abs(new Date(w.invoice.createdAt).getTime() - made);
  const match =
    walkins.find((w) => w.notes.redemptionId === redemption.id) ??
    walkins
      .filter(
        (w) =>
          !w.notes.redemptionId &&
          w.notes.walkinName === booking.walkinName &&
          w.notes.activityName === redemption.activity?.name &&
          w.notes.paidAmount === booking.paidAmount &&
          age(w) < 60_000
      )
      .sort((a, b) => age(a) - age(b))[0];

  if (!match) return false;
  await tx.invoice.update({ where: { id: match.invoice.id }, data: { status: "refunded" } });
  return true;
}
