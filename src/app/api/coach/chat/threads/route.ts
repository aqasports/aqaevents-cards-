import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { requireCoachSession } from "@/lib/coach-auth";
import { resolveCoachGroupIds } from "@/lib/coach-rbac";
import { chatThreadSelect, coachThreadScopes, coachThreadsEnabled } from "@/lib/member-chat";
import { coachPhotoUrl } from "@/lib/media-host";
import type { ChatThreadSummary } from "@/lib/member-contract";

export const dynamic = "force-dynamic";

function isUnread(lastMessageAt: Date | null, reads: Array<{ lastReadAt: Date }>): boolean {
  if (!lastMessageAt) return false;
  const lastRead = reads[0]?.lastReadAt;
  return !lastRead || lastMessageAt > lastRead;
}

/**
 * The coach's threads: the team thread of each group they coach now and their family threads.
 * With ?v=2 also the room of all coaches and their conversations with other coaches; app version 7
 * and older do not ask, and would refuse the whole list if it held a kind they do not know.
 */
export async function GET(req: NextRequest) {
  const { error, coach, role } = await requireCoachSession(req);
  if (error || !coach) return error;

  const withCoachThreads = req.nextUrl.searchParams.get("v") === "2";

  try {
    const groupIds = await resolveCoachGroupIds({ coachId: coach.id, role, coachName: coach.name });
    const threadSelect = {
      ...chatThreadSelect,
      lastMessageAt: true,
      reads: { where: { coachId: coach.id }, select: { lastReadAt: true } },
    };
    const [groups, groupThreads, directThreads, coachThreads, coaches] = await Promise.all([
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
      withCoachThreads
        ? prisma.chatThread.findMany({ where: { OR: coachThreadScopes(coach.id) }, select: threadSelect })
        : Promise.resolve([]),
      withCoachThreads
        ? prisma.coach.findMany({ select: { id: true, name: true, photoPublicId: true, photoVersion: true } })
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
    if (withCoachThreads) {
      const byId = new Map(coaches.map((c) => [c.id, c]));
      const room = coachThreads.find((t) => t.kind === "coaches");
      const base = { swimmerId: null, swimmerFirstName: null, groupId: null, isLocked: false };
      threads.push({
        ...base,
        key: "coaches",
        threadId: room?.id ?? null,
        kind: "coaches",
        // The app writes the name of the room in the coach's language.
        title: "",
        coachId: null,
        lastMessageAt: room?.lastMessageAt?.toISOString() ?? null,
        unread: room ? isUnread(room.lastMessageAt, room.reads) : false,
      });
      for (const t of coachThreads) {
        // Opened but nothing written yet: not a conversation.
        if (t.kind !== "coach_direct" || !t.lastMessageAt) continue;
        const otherId = (t.coachId === coach.id ? t.coach2Id : t.coachId) ?? "";
        const other = byId.get(otherId);
        threads.push({
          ...base,
          key: `coach:${otherId || t.id}`,
          threadId: t.id,
          kind: "coach_direct",
          title: other?.name ?? "Coach",
          coachId: otherId || null,
          lastMessageAt: t.lastMessageAt.toISOString(),
          unread: isUnread(t.lastMessageAt, t.reads),
          photoUrl: coachPhotoUrl(other),
        });
      }
    }
    threads.sort((a, b) => (b.lastMessageAt ?? "").localeCompare(a.lastMessageAt ?? ""));
    return NextResponse.json({ threads });
  } catch (err) {
    logger.error("[coach/chat/threads] failed:", err);
    return NextResponse.json({ error: "Failed to load conversations." }, { status: 500 });
  }
}
