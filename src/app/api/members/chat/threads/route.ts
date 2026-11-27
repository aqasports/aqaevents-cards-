import type { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { extractFirstName } from "@/lib/swim-groups";
import {
  chatThreadSelect,
  coachThreadsEnabled,
  loadAccountSwimmers,
  swimmerGroupIds,
  type AccountSwimmer,
} from "@/lib/member-chat";
import type { ChatThreadSummary } from "@/lib/member-contract";
import { memberError, memberJson, requireMemberAuth } from "@/lib/member-auth";

export const dynamic = "force-dynamic";

function isUnread(lastMessageAt: Date | null, reads: Array<{ lastReadAt: Date }>): boolean {
  if (!lastMessageAt) return false;
  const lastRead = reads[0]?.lastReadAt;
  return !lastRead || lastMessageAt > lastRead;
}

/**
 * The threads this family can use: the team thread of each group of its swimmers and, when enabled,
 * one thread per swimmer and coach. Threads not opened yet come with threadId null.
 * Two round trips: the account's swimmers, then groups, threads, coaches and read markers in parallel.
 */
export async function GET(request: NextRequest) {
  const auth = requireMemberAuth(request);
  if (!auth.ok) return auth.response;

  try {
    const swimmers = await loadAccountSwimmers(auth.accountId);
    if (swimmers.length === 0) return memberJson({ threads: [] });

    const groupOwner = new Map<string, AccountSwimmer>();
    for (const s of swimmers) {
      for (const gid of swimmerGroupIds(s)) if (!groupOwner.has(gid)) groupOwner.set(gid, s);
    }
    const groupIds = Array.from(groupOwner.keys());
    const coachOn = coachThreadsEnabled();
    const threadSelect = {
      ...chatThreadSelect,
      lastMessageAt: true,
      reads: { where: { accountId: auth.accountId }, select: { lastReadAt: true } },
    };

    const [groups, groupThreads, staff, directThreads] = await Promise.all([
      groupIds.length > 0
        ? prisma.swimGroup.findMany({ where: { id: { in: groupIds } }, select: { id: true, name: true } })
        : Promise.resolve([]),
      groupIds.length > 0
        ? prisma.chatThread.findMany({ where: { kind: "group", groupId: { in: groupIds } }, select: threadSelect })
        : Promise.resolve([]),
      coachOn && groupIds.length > 0
        ? prisma.swimGroupStaff.findMany({
            where: { groupId: { in: groupIds }, endsOn: null, coach: { active: true } },
            select: { groupId: true, coach: { select: { id: true, name: true } } },
          })
        : Promise.resolve([]),
      coachOn
        ? prisma.chatThread.findMany({
            where: { kind: "direct", memberId: { in: swimmers.map((s) => s.memberId) } },
            select: threadSelect,
          })
        : Promise.resolve([]),
    ]);

    const groupName = new Map(groups.map((g) => [g.id, g.name]));
    const groupThreadById = new Map(groupThreads.map((t) => [t.groupId, t]));
    const threads: ChatThreadSummary[] = [];

    for (const [groupId, owner] of groupOwner) {
      if (!groupName.has(groupId)) continue;
      const thread = groupThreadById.get(groupId);
      threads.push({
        key: `group:${groupId}`,
        threadId: thread?.id ?? null,
        kind: "group",
        title: groupName.get(groupId) ?? "",
        swimmerId: owner.memberId,
        swimmerFirstName: extractFirstName(owner.fullName),
        groupId,
        coachId: null,
        isLocked: thread?.isLocked ?? false,
        lastMessageAt: thread?.lastMessageAt?.toISOString() ?? null,
        unread: thread ? isUnread(thread.lastMessageAt, thread.reads) : false,
      });
    }

    if (coachOn) {
      const directByPair = new Map(directThreads.map((t) => [`${t.memberId}:${t.coachId}`, t]));
      for (const swimmer of swimmers) {
        const ids = swimmerGroupIds(swimmer);
        const seen = new Set<string>();
        for (const row of staff) {
          if (!ids.includes(row.groupId) || seen.has(row.coach.id)) continue;
          seen.add(row.coach.id);
          const thread = directByPair.get(`${swimmer.memberId}:${row.coach.id}`);
          threads.push({
            key: `direct:${swimmer.memberId}:${row.coach.id}`,
            threadId: thread?.id ?? null,
            kind: "direct",
            title: row.coach.name,
            swimmerId: swimmer.memberId,
            swimmerFirstName: extractFirstName(swimmer.fullName),
            groupId: null,
            coachId: row.coach.id,
            isLocked: false,
            lastMessageAt: thread?.lastMessageAt?.toISOString() ?? null,
            unread: thread ? isUnread(thread.lastMessageAt, thread.reads) : false,
          });
        }
      }
    }

    // Most recent activity first; threads never used keep the group-then-coach order.
    threads.sort((a, b) => (b.lastMessageAt ?? "").localeCompare(a.lastMessageAt ?? ""));
    return memberJson({ threads });
  } catch (err) {
    logger.error("[members/chat/threads] failed:", err);
    return memberError("SERVER_ERROR", 500);
  }
}
