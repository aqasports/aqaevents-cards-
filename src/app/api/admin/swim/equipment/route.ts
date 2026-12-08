import { NextRequest, NextResponse } from "next/server";
import { requireAdminSession } from "@/lib/api-auth";
import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { saleMoneyDate } from "@/lib/sale-money";
import { storeConfigured } from "@/lib/store-api";
import { queueStockHold, sendAfterSave, shopStock } from "@/lib/store-stock";
import { aggregateSalesStats } from "@/lib/swim-equipment";
import { prepareSaleWrite, type PrepareSaleResult } from "@/lib/swim-equipment-server";
import { decrementArticleStocks } from "@/lib/swim-equipment-stock";
import {
  BatchSaleInputSchema,
  firstValidationMessage,
  SaleInputSchema,
} from "@/lib/swim-equipment-validation";

export const dynamic = "force-dynamic";

const DATE_ONLY_REGEX = /^\d{4}-\d{2}-\d{2}$/;

/** Parses a from/to query value (YYYY-MM-DD or ISO). `to` date-only values include the whole day. */
function parseRangeBound(value: string | null, endOfDay: boolean): Date | null | "invalid" {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  const candidate = DATE_ONLY_REGEX.test(trimmed)
    ? new Date(`${trimmed}T${endOfDay ? "23:59:59.999" : "00:00:00.000"}Z`)
    : new Date(trimmed);
  return Number.isNaN(candidate.getTime()) ? "invalid" : candidate;
}

/**
 * GET: list sales (newest first) with aggregated profit stats.
 * Pass `include=articles` to receive the catalog in the same response, so the desk loads
 * with a single request instead of two. With the online shop connected it also carries the
 * shop's counts (`storeStock`) and how many sales still wait to be sent (`stockPending`).
 */
export async function GET(request: NextRequest) {
  const { session, error } = await requireAdminSession();
  if (error || !session) return error;

  const { searchParams } = new URL(request.url);
  const article = searchParams.get("article");
  const from = parseRangeBound(searchParams.get("from"), false);
  const to = parseRangeBound(searchParams.get("to"), true);
  const includeArticles = searchParams.get("include") === "articles";

  if (from === "invalid" || to === "invalid") {
    return NextResponse.json({ error: "Invalid date range" }, { status: 400 });
  }

  try {
    const where: Record<string, unknown> = {};
    if (article && article !== "all") {
      where.article = article;
    }

    const [recorded, articles] = await Promise.all([
      prisma.swimEquipmentSale.findMany({
        where,
        orderBy: [{ soldAt: "desc" }, { createdAt: "desc" }],
      }),
      includeArticles
        ? prisma.swimEquipmentArticle.findMany({ orderBy: { name: "asc" } })
        : Promise.resolve(undefined),
    ]);

    // A period holds the sales whose money falls in it. An online order is paid after it was
    // placed, and that date sits in the notes, so the database cannot filter on it.
    // shortcut: reads every sale, move the money date to a column if the table grows large.
    const sales =
      from || to
        ? recorded.filter((sale) => {
            const at = new Date(saleMoneyDate(sale)).getTime();
            return (!from || at >= from.getTime()) && (!to || at <= to.getTime());
          })
        : recorded;
    const stats = aggregateSalesStats(sales);

    return NextResponse.json({
      sales,
      stats,
      ...(articles ? { articles } : {}),
      ...(articles && storeConfigured() ? await shopStock(articles) : {}),
    });
  } catch (err: unknown) {
    logger.error("GET swim equipment sales error:", err);
    return NextResponse.json(
      { error: "Failed to fetch equipment sales" },
      { status: 500 }
    );
  }
}

/** POST: record a single sale or a batch of sales. The client phone is optional. */
export async function POST(request: NextRequest) {
  const { session, error } = await requireAdminSession();
  if (error || !session) return error;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }

  const isBatch =
    typeof body === "object" &&
    body !== null &&
    Array.isArray((body as Record<string, unknown>).items);

  if (isBatch) {
    const parsed = BatchSaleInputSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: firstValidationMessage(parsed.error), details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    try {
      const preparedItems: Extract<PrepareSaleResult, { ok: true }>[] = [];
      for (const item of parsed.data.items) {
        const prepared = await prepareSaleWrite(item);
        if (!prepared.ok) {
          return NextResponse.json({ error: prepared.error }, { status: prepared.status });
        }
        preparedItems.push(prepared);
      }

      const createdSales = await prisma.$transaction(async (tx) => {
        const rows = [];
        for (const { data, lines } of preparedItems) {
          const row = await tx.swimEquipmentSale.create({ data });
          if (lines) await queueStockHold(tx, row.id, lines);
          rows.push(row);
        }
        if (parsed.data.decrementStock) {
          await decrementArticleStocks(tx, preparedItems.map((item) => item.data));
        }
        return rows;
      });

      const sent = await sendAfterSave(...preparedItems.map((item) => item.lines));
      return NextResponse.json(
        { sales: createdSales, count: createdSales.length, ...sent },
        { status: 201 }
      );
    } catch (err: unknown) {
      logger.error("POST batch swim equipment sales error:", err);
      return NextResponse.json(
        { error: "Failed to record equipment sales" },
        { status: 500 }
      );
    }
  }

  const parsed = SaleInputSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: firstValidationMessage(parsed.error), details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const shouldDecrementStock =
    typeof body === "object" &&
    body !== null &&
    (body as Record<string, unknown>).decrementStock === true;

  try {
    const prepared = await prepareSaleWrite(parsed.data);
    if (!prepared.ok) {
      return NextResponse.json({ error: prepared.error }, { status: prepared.status });
    }

    const { data, lines } = prepared;
    const sale =
      shouldDecrementStock || lines
        ? await prisma.$transaction(async (tx) => {
            const created = await tx.swimEquipmentSale.create({ data });
            if (shouldDecrementStock) await decrementArticleStocks(tx, [data]);
            if (lines) await queueStockHold(tx, created.id, lines);
            return created;
          })
        : await prisma.swimEquipmentSale.create({ data });

    return NextResponse.json({ ...sale, ...(await sendAfterSave(lines)) }, { status: 201 });
  } catch (err: unknown) {
    logger.error("POST swim equipment sale error:", err);
    return NextResponse.json(
      { error: "Failed to record equipment sale" },
      { status: 500 }
    );
  }
}
