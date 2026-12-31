import { NextRequest, NextResponse } from "next/server";
import { requireAdminSession } from "@/lib/api-auth";
import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { storeFetch } from "@/lib/store-api";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const { session, error } = await requireAdminSession();
  if (error || !session) return error;

  const { searchParams } = new URL(request.url);
  const sinceStr = searchParams.get("since");
  let validSinceDate: Date | null = null;

  if (sinceStr) {
    const parsedDate = new Date(sinceStr);
    if (!isNaN(parsedDate.getTime())) {
      validSinceDate = parsedDate;
    }
  }

  try {
    const [
      unpaidInvoices,
      demandsCount,
      proposalsCount,
      checkInsCount,
      swimCount,
      swimFormationsCount,
      memberRequestsCount,
      groupRequestsCount,
      storeCount,
    ] = await Promise.all([
      prisma.invoice.findMany({
        where: {
          status: "unpaid",
          notes: {
            startsWith: "{",
            endsWith: "}",
          },
        },
        select: {
          notes: true,
        },
      }),
      prisma.cardDemand.count({
        where: { status: "pending" },
      }),
      prisma.activityProposal.count({
        where: { status: "pending" },
      }),
      validSinceDate
        ? prisma.checkIn.count({
            where: {
              status: "SUCCESS",
              scannedAt: {
                gt: validSinceDate,
              },
            },
          })
        : Promise.resolve(0),
      prisma.swimLead.count({
        where: { status: "pending" },
      }),
      prisma.swimLead.count({
        where: { status: "pending", category: "formation" },
      }),
      prisma.swimMemberRequest.count({
        where: { status: "pending" },
      }),
      prisma.swimGroupChangeRequest.count({
        where: { status: "pending" },
      }),
      // New online orders. 0 when the shop is not connected, off or slow: the menu must not wait for it.
      storeFetch<{ count: number }>("/admin/aqa/orders/new-count", { signal: AbortSignal.timeout(2000) })
        .then(({ count }) => Number(count) || 0)
        .catch(() => 0),
    ]);

    let pendingInvoicesCount = 0;
    for (const inv of unpaidInvoices) {
      if (inv.notes) {
        try {
          const parsed = JSON.parse(inv.notes);
          if (parsed && (parsed.type === "package" || parsed.type === "custom")) {
            pendingInvoicesCount++;
          }
        } catch {
          // Ignore malformed JSON notes
        }
      }
    }

    return NextResponse.json({
      invoices: pendingInvoicesCount,
      demands: demandsCount,
      proposals: proposalsCount,
      checkIns: checkInsCount,
      swim: swimCount,
      swimFormations: swimFormationsCount,
      appRequests: memberRequestsCount + groupRequestsCount,
      store: storeCount,
    });
  } catch (err: unknown) {
    logger.error("GET admin nav-counts API error:", err);
    return NextResponse.json(
      { error: "Failed to fetch navigation counts" },
      { status: 500 }
    );
  }
}
