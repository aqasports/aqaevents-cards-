import { NextRequest, NextResponse } from "next/server";
import { requireAdminSession } from "@/lib/api-auth";
import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { isCoachOnlyThread } from "@/lib/member-chat";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" } as const;

/** Reported messages: `?status=open` (default) or `?status=all`. */
export async function GET(request: NextRequest) {
  const { session, error } = await requireAdminSession();
  if (error || !session) return error;
  const status = request.nextUrl.searchParams.get("status") === "all" ? "all" : "open";

  try {
    const reports = await prisma.chatReport.findMany({
      where: status === "open" ? { status: "open" } : {},
      orderBy: { createdAt: status === "open" ? "asc" : "desc" },
      take: 100,
      select: {
        id: true,
        reason: true,
        status: true,
        createdAt: true,
        resolvedAt: true,
        reporterCoachId: true,
        message: {
          select: {
            id: true,
            body: true,
            senderKind: true,
            hiddenAt: true,
            createdAt: true,
            thread: {
              select: {
                id: true,
                kind: true,
                group: { select: { name: true } },
                member: { select: { fullName: true } },
                coach: { select: { name: true } },
              },
            },
          },
        },
      },
    });

    return NextResponse.json(
      {
        reports: reports.map((r) => ({
          id: r.id,
          reason: r.reason,
          status: r.status,
          createdAt: r.createdAt,
          resolvedAt: r.resolvedAt,
          by: r.reporterCoachId ? "coach" : "family",
          message: {
            id: r.message.id,
            body: r.message.body,
            senderKind: r.message.senderKind,
            hidden: Boolean(r.message.hiddenAt),
            createdAt: r.message.createdAt,
          },
          thread: {
            id: r.message.thread.id,
            title: isCoachOnlyThread(r.message.thread.kind)
              ? "Between coaches"
              : r.message.thread.kind === "group"
                ? r.message.thread.group?.name ?? "Group"
                : `${r.message.thread.member?.fullName ?? "Swimmer"} - ${r.message.thread.coach?.name ?? "former coach"}`,
          },
        })),
      },
      { headers: NO_STORE }
    );
  } catch (err) {
    logger.error("[admin/chat/reports] failed:", err);
    return NextResponse.json({ error: "Failed to load reports" }, { status: 500, headers: NO_STORE });
  }
}
