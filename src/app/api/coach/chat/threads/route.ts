import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { requireCoachSession } from "@/lib/coach-auth";
import { resolveCoachGroupIds } from "@/lib/coach-rbac";
import { chatThreadSelect, coachThreadsEnabled } from "@/lib/member-chat";
import type { ChatThreadSummary } from "@/lib/member-contract";

export const dynamic = "force-dynamic";

function isUnread(lastMessageAt: Date | null, reads: Array<{ lastReadAt: Date }>): boolean {
  if (!lastMessageAt) return false;
  const lastRead = reads[0]?.lastReadAt;
  return !lastRead || lastMessageAt > lastRead;
}

/** The coach's threads: the team thread of each group they coach now, and their family threads. */
export async function GET(req: NextRequest) {
  const { error, coach, role } = await requireCoachSession(req);
  if (error || !coach) return error;

  try {
    const groupIds = await resolveCoachGroupIds({ coachId: coach.id, role, coachName: coach.name });
    const threadSelect = {
      ...chatThreadSelect,
      lastMessageAt: true,
      reads: { where: { coachId: coach.id }, select: { lastReadAt: true } },
    };
    const [groups, groupThreads, directThreads] = await Promise.all([
      groupIds.length > 0
        ? prisma.swimGroup.findMany({ where: { id: { in: groupIds } }, select: { id: true, name: true } })
        : Promise.resolve([]),
      groupIds.length > 0
        ? prisma.chatThread.findMany({ where: { kind: "group", groupId: { in: groupIds } }, select: threadSelect })
        : Promise.resolve([]),
      coachThreadsEnabled()
        ? prisma.chatThread.findMany({
            where: { kind: "direct", coachId: coach.id },
            select: { ...threadSelect, member: { select: { id: true, fullName: true } } },
          })
        : Promise.resolve([]),
    ]);

    const threadByGroup = new Map(groupThreads.map((t) => [t.groupId, t]));
    const threads: ChatThreadSummary[] = groups.map((g) => {
      const thread = threadByGroup.get(g.id);
      return {
        key: `group:${g.id}`,
        threadId: thread?.id ?? null,
        kind: "group",
        title: g.name,
        swimmerId: null,
        swimmerFirstName: null,
        groupId: g.id,
        coachId: null,
        isLocked: thread?.isLocked ?? false,
        lastMessageAt: thread?.lastMessageAt?.toISOString() ?? null,
        unread: thread ? isUnread(thread.lastMessageAt, thread.reads) : false,
      };
    });
    for (const t of directThreads) {
      threads.push({
        key: `direct:${t.memberId}:${coach.id}`,
        threadId: t.id,
        kind: "direct",
        title: t.member?.fullName ?? "",
        swimmerId: t.memberId,
        swimmerFirstName: null,
        groupId: null,
        coachId: coach.id,
        isLocked: false,
        lastMessageAt: t.lastMessageAt?.toISOString() ?? null,
        unread: isUnread(t.lastMessageAt, t.reads),
      });
    }
    threads.sort((a, b) => (b.lastMessageAt ?? "").localeCompare(a.lastMessageAt ?? ""));
    return NextResponse.json({ threads });
  } catch (err) {
    logger.error("[coach/chat/threads] failed:", err);
    return NextResponse.json({ error: "Failed to load conversations." }, { status: 500 });
  }
}
