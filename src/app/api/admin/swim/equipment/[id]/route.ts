import { NextRequest, NextResponse } from "next/server";
import { requireAdminSession } from "@/lib/api-auth";
import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { isStoreOrderSale } from "@/lib/sale-money";
import { holdAfterSave, queueStockHold, sendAfterSave } from "@/lib/store-stock";
import { prepareSaleWrite } from "@/lib/swim-equipment-server";
import { firstValidationMessage, SaleInputSchema } from "@/lib/swim-equipment-validation";

export const dynamic = "force-dynamic";

// These rows are written again from each store message, so a change made here would not last.
const STORE_ROW_ERROR = "This sale comes from an AQA Store order. It can only change in the store.";

/** PATCH: edit a recorded sale (all editable fields are sent, same rules as creation). */
export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { session, error } = await requireAdminSession();
  if (error || !session) return error;

  const { id } = await params;

  if (!id) {
    return NextResponse.json({ error: "Sale ID is required" }, { status: 400 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }

  const parsed = SaleInputSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: firstValidationMessage(parsed.error), details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  try {
    const existing = await prisma.swimEquipmentSale.findUnique({
      where: { id },
      select: { id: true, article: true, quantity: true, notes: true },
    });

    if (!existing) {
      return NextResponse.json({ error: "Sale not found" }, { status: 404 });
    }
    if (isStoreOrderSale(existing.notes)) {
      return NextResponse.json({ error: STORE_ROW_ERROR }, { status: 409 });
    }

    const prepared = await prepareSaleWrite(parsed.data, { before: existing });
    if (!prepared.ok) {
      return NextResponse.json({ error: prepared.error }, { status: prepared.status });
    }

    const { data, lines } = prepared;
    const sale = lines
      ? await prisma.$transaction(async (tx) => {
          const updated = await tx.swimEquipmentSale.update({ where: { id }, data });
          await queueStockHold(tx, id, lines);
          return updated;
        })
      : await prisma.swimEquipmentSale.update({ where: { id }, data });

    return NextResponse.json({ ...sale, ...(await sendAfterSave(lines)) });
  } catch (err: unknown) {
    logger.error("PATCH swim equipment sale error:", err);
    return NextResponse.json(
      { error: "Failed to update equipment sale" },
      { status: 500 }
    );
  }
}

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { session, error } = await requireAdminSession();
  if (error || !session) return error;

  const { id } = await params;

  if (!id) {
    return NextResponse.json({ error: "Sale ID is required" }, { status: 400 });
  }

  try {
    const existing = await prisma.swimEquipmentSale.findUnique({
      where: { id },
    });

    if (!existing) {
      return NextResponse.json({ error: "Sale not found" }, { status: 404 });
    }
    if (isStoreOrderSale(existing.notes)) {
      return NextResponse.json({ error: STORE_ROW_ERROR }, { status: 409 });
    }

    const lines = holdAfterSave(existing, null, null);
    if (lines) {
      await prisma.$transaction(async (tx) => {
        await tx.swimEquipmentSale.delete({ where: { id } });
        await queueStockHold(tx, id, lines);
      });
    } else {
      await prisma.swimEquipmentSale.delete({ where: { id } });
    }

    return NextResponse.json({ success: true, ...(await sendAfterSave(lines)) });
  } catch (err: unknown) {
    logger.error("DELETE swim equipment sale error:", err);
    return NextResponse.json(
      { error: "Failed to delete equipment sale" },
      { status: 500 }
    );
  }
}
