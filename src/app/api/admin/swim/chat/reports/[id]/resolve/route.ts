import { NextRequest, NextResponse } from "next/server";
import { requireAdminSession } from "@/lib/api-auth";
import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { logAdminAction } from "@/lib/audit";
import { getClientIp } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" } as const;

/** Marks a report as handled (hiding the message, if needed, is a separate action). */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { session, error } = await requireAdminSession();
  if (error || !session) return error;
  const { id } = await params;
  const adminId = session.user?.id || null;

  try {
    const updated = await prisma.chatReport.updateMany({
      where: { id, status: "open" },
      data: { status: "resolved", resolvedByAdminId: adminId, resolvedAt: new Date() },
    });
    if (updated.count !== 1) {
      return NextResponse.json({ error: "Report not found or already resolved" }, { status: 404, headers: NO_STORE });
    }
    await logAdminAction(adminId, "CHAT_REPORT_RESOLVED", id, null, getClientIp(request));
    return NextResponse.json({ ok: true }, { headers: NO_STORE });
  } catch (err) {
    logger.error("[admin/chat/report/resolve] failed:", err);
    return NextResponse.json({ error: "Failed to resolve the report" }, { status: 500, headers: NO_STORE });
  }
}
