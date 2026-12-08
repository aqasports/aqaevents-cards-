import { prisma } from "@/lib/prisma";
import { storeConfigured } from "@/lib/store-api";
import { saleStock, type HoldLine, type SaleRow } from "@/lib/store-stock";
import { resolveSoldAtDate, type SaleInput } from "@/lib/swim-equipment-validation";

export interface PreparedSaleWrite {
  article: string;
  clientName: string;
  clientPhone: string;
  leadId: string | null;
  sellPrice: number;
  costPrice: number;
  quantity: number;
  notes: string | null;
  soldAt: Date;
}

export type PrepareSaleResult =
  | { ok: true; data: PreparedSaleWrite; lines: HoldLine[] | null }
  | { ok: false; status: number; error: string };

/**
 * Validates the relations of a sale (article in the catalog, lead exists) and builds the
 * Prisma payload. Shared by the create and update routes.
 * `lines` is what to tell the online shop once the sale is written, or null.
 *
 * `before` is the sale being edited. It may keep a legacy or since-deactivated article code
 * unchanged.
 */
export async function prepareSaleWrite(
  input: SaleInput,
  { before = null }: { before?: SaleRow | null } = {}
): Promise<PrepareSaleResult> {
  const keepsCurrentArticle = before?.article === input.article;
  const article =
    !keepsCurrentArticle || storeConfigured()
      ? await prisma.swimEquipmentArticle.findUnique({
          where: { code: input.article },
          select: { code: true, active: true, description: true },
        })
      : null;

  if (!keepsCurrentArticle) {
    if (!article) {
      return { ok: false, status: 400, error: "This article does not exist in the catalog" };
    }
    if (!article.active) {
      return { ok: false, status: 400, error: "This article is inactive in the catalog" };
    }
  }

  if (input.leadId) {
    const lead = await prisma.swimLead.findUnique({
      where: { id: input.leadId },
      select: { id: true },
    });
    if (!lead) {
      return { ok: false, status: 400, error: "The linked request no longer exists" };
    }
  }

  const data: PreparedSaleWrite = {
    article: input.article,
    clientName: input.clientName,
    clientPhone: input.clientPhone ?? "",
    leadId: input.leadId ?? null,
    sellPrice: input.sellPrice,
    costPrice: input.costPrice,
    quantity: input.quantity,
    notes: input.notes ?? null,
    soldAt: resolveSoldAtDate(input.soldAt) ?? new Date(),
  };
  const stock = saleStock(before, data, article);
  if (!stock.ok) return { ok: false, status: 400, error: stock.error };

  return { ok: true, data: { ...data, notes: stock.notes }, lines: stock.lines };
}
