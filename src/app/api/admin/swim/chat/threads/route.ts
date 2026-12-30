import { NextResponse } from "next/server";
import { requireAdminSession } from "@/lib/api-auth";
import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" } as const;

/**
 * Conversations by latest activity (100), with the number of messages that have an open report.
 * Conversations between coaches are private and never listed: their reported messages are in the reports.
 */
export async function GET() {
  const { session, error } = await requireAdminSession();
  if (error || !session) return error;

  try {
    const threads = await prisma.chatThread.findMany({
      where: { kind: { in: ["group", "direct"] } },
      orderBy: [{ lastMessageAt: { sort: "desc", nulls: "last" } }],
      take: 100,
      select: {
        id: true,
        kind: true,
        isLocked: true,
        lastMessageAt: true,
        group: { select: { id: true, name: true } },
        member: { select: { id: true, swimId: true, fullName: true } },
        coach: { select: { id: true, name: true } },
        _count: {
          select: {
            messages: { where: { reports: { some: { status: "open" } } } },
          },
        },
      },
    });

    return NextResponse.json(
      {
        threads: threads.map((t) => ({
          id: t.id,
          kind: t.kind,
          isLocked: t.isLocked,
          lastMessageAt: t.lastMessageAt,
          title:
            t.kind === "group"
              ? t.group?.name ?? "Group"
              : `${t.member?.fullName ?? "Swimmer"} - ${t.coach?.name ?? "former coach"}`,
          group: t.group,
          member: t.member,
          coach: t.coach,
          reportedMessages: t._count.messages,
        })),
      },
      { headers: NO_STORE }
    );
  } catch (err) {
    logger.error("[admin/chat/threads] failed:", err);
    return NextResponse.json({ error: "Failed to load conversations" }, { status: 500, headers: NO_STORE });
  }
}
