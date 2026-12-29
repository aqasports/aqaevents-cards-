import { NextRequest, NextResponse } from "next/server";
import { requireSuperAdminSession } from "@/lib/api-auth";
import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";

export const dynamic = "force-dynamic";

/**
 * Super admins only: proposals hold personal data. There is no POST on purpose. Proposals are written by
 * src/lib/mcp/proposals.ts, which words their effect from the records, so the approver can trust it.
 */
export async function GET(request: NextRequest) {
  const { session, error } = await requireSuperAdminSession();
  if (error || !session) return error;

  const status = new URL(request.url).searchParams.get("status");

  try {
    const items = await prisma.aiActionQueue.findMany({
      where: status && status !== "all" ? { status } : {},
      orderBy: { createdAt: "desc" },
    });

    return NextResponse.json(items);
  } catch (err: unknown) {
    logger.error("GET ai queue error:", err);
    return NextResponse.json(
      { error: "Failed to fetch AI action queue items" },
      { status: 500 }
    );
  }
}
