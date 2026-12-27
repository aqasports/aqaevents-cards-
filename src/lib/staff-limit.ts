import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCreditRate } from "@/lib/settings";

export const STAFF_CREDIT_LIMIT = 50;

/** A 403 when anyone but a super admin moves more than the limit, in either direction. */
export function overStaffLimit(role: string | undefined, credits: number) {
  if (role === "super_admin" || !(Math.abs(credits) > STAFF_CREDIT_LIMIT)) return null;
  return NextResponse.json(
    { error: `Only a super admin can move more than ${STAFF_CREDIT_LIMIT} credits.` },
    { status: 403 }
  );
}

const parse = (notes: string | null | undefined) => {
  try {
    const value = JSON.parse(notes ?? "");
    return value && typeof value === "object" ? value : null;
  } catch {
    return null;
  }
};

/** Invoice notes are either free text or data that decides how many credits the invoice moves. */
export const isNotesData = (notes: string | null | undefined) => parse(notes) !== null;

/** Credits an invoice's notes would move on a status change. A real package's own size is not counted. */
export async function notedMove(invoice: { notes: string | null; amount: number }): Promise<number> {
  const data = parse(invoice.notes);
  if (data?.type === "sale" && data.paymentMethod === "card") {
    return Number(data.creditsDeducted ?? invoice.amount / (await getCreditRate()));
  }
  const credits = Number(data?.type === "package" || data?.type === "custom" ? data.credits : 0) || 0;
  if (credits > STAFF_CREDIT_LIMIT && data.packageId) {
    const pack = await prisma.package.findUnique({ where: { id: data.packageId } });
    if (pack && credits <= pack.creditAmount + pack.bonusCredits) return 0;
  }
  return credits;
}
