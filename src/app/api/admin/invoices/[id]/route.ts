import { NextRequest, NextResponse } from "next/server";
import { requireAdminSession, requireSuperAdminSession } from "@/lib/api-auth";
import { BillingService } from "@/modules/invoices/service";
import { updateInvoiceSchema } from "@/modules/invoices/validators";
import { logger } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { isNotesData, notedMove, overStaffLimit } from "@/lib/staff-limit";

const billingService = new BillingService();

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { error } = await requireAdminSession();
  if (error) return error;

  const { id } = await params;

  try {
    const invoice = await billingService.getInvoice(id);
    if (!invoice) {
      return NextResponse.json({ error: "Invoice not found" }, { status: 404 });
    }
    return NextResponse.json(invoice);
  } catch (err: unknown) {
    logger.error("GET invoice API error:", err);
    return NextResponse.json({ error: "Failed to fetch invoice" }, { status: 500 });
  }
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { session, error } = await requireAdminSession();
  if (error || !session) return error;

  const { id } = await params;
  const body = await request.json();
  const parsed = updateInvoiceSchema.safeParse(body);

  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid input" }, { status: 400 });
  }

  try {
    const { status, notes } = parsed.data;
    if (session.user.role !== "super_admin" && (status || notes)) {
      const current = await prisma.invoice.findUnique({
        where: { id },
        select: { status: true, notes: true, amount: true },
      });
      // The service only replaces stored notes that are not data, so only then could new data take over.
      const storedIsData = !!current?.notes?.startsWith("{") && current.notes.endsWith("}") && isNotesData(current.notes);
      if (notes && isNotesData(notes) && !storedIsData) {
        return NextResponse.json({ error: "Only a super admin can write credit data into invoice notes." }, { status: 403 });
      }
      if (current && status && status !== current.status) {
        const refused = overStaffLimit(session.user.role, await notedMove(current));
        if (refused) return refused;
      }
    }

    const result = await billingService.updateInvoiceWithCredits(id, parsed.data, session.user.id);
    return NextResponse.json(result);
  } catch (err: unknown) {
    logger.error("PATCH invoice API error:", err);
    const message = err instanceof Error ? err.message : "";
    if (message === "Invoice not found") {
      return NextResponse.json({ error: message }, { status: 404 });
    }
    if (message.includes("Insufficient credit balance") || message.includes("Invalid credits")) {
      return NextResponse.json({ error: message }, { status: 400 });
    }
    return NextResponse.json({ error: "Failed to update invoice" }, { status: 500 });
  }
}

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { session, error } = await requireSuperAdminSession();
  if (error || !session) return error;

  const { id } = await params;

  try {
    const result = await billingService.deleteInvoice(id, session.user.id);
    return NextResponse.json(result);
  } catch (err: unknown) {
    logger.error("DELETE invoice API error:", err);
    const message = err instanceof Error ? err.message : "";
    if (message === "Invoice not found") {
      return NextResponse.json({ error: message }, { status: 404 });
    }
    if (message.includes("Invalid credits")) {
      return NextResponse.json({ error: message }, { status: 400 });
    }
    return NextResponse.json({ error: "Failed to delete invoice" }, { status: 500 });
  }
}
