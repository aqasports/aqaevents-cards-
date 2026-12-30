import type { NextRequest } from "next/server";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { latestFamilyNewsAt } from "@/lib/swim-news";
import { coachThreadsEnabled, swimmerGroupIds } from "@/lib/member-chat";
import {
  buildMemberAccountProfile,
  memberAccountProfileSelect,
  memberError,
  memberJson,
  requireMemberAuth,
} from "@/lib/member-auth";

export const dynamic = "force-dynamic";

// Same as the profile select, plus what news audience matching needs (never returned).
const meSelect = {
  ...memberAccountProfileSelect,
  links: {
    orderBy: { createdAt: "asc" },
    select: {
      relation: true,
      member: {
        select: {
          id: true,
          swimId: true,
          fullName: true,
          category: true,
          photoUrl: true,
          groupId: true,
          notes: true,
        },
      },
    },
  },
} satisfies Prisma.MemberAccountSelect;

/**
 * The signed-in account, its linked swimmers, the newest news date and the chat unread flag for the
 * tab dots. One round trip (3 parallel queries), so the app needs no separate badge request.
 */
export async function GET(request: NextRequest) {
  const auth = requireMemberAuth(request);
  if (!auth.ok) return auth.response;

  try {
    const linkedToMe = { appAccountLinks: { some: { accountId: auth.accountId } } };
    const [account, recentPosts, activeThreads] = await Promise.all([
      prisma.memberAccount.findUnique({ where: { id: auth.accountId }, select: meSelect }),
      prisma.swimNewsPost.findMany({
        where: { status: "published" },
        orderBy: { publishedAt: "desc" },
        take: 200,
        select: { audience: true, audienceValue: true, publishedAt: true },
      }),
      // Chat dot: group threads (narrowed below to the swimmers' groups, second ones included, which
      // are only in notes) and their family-coach threads. There is one thread per group, a few dozen.
      prisma.chatThread.findMany({
        where: {
          lastMessageAt: { not: null },
          OR: [
            { kind: "group" },
            ...(coachThreadsEnabled() ? [{ kind: "direct", member: linkedToMe }] : []),
          ],
        },
        orderBy: { lastMessageAt: "desc" },
        take: 200,
        select: { kind: true, groupId: true, lastMessageAt: true, reads: { where: { accountId: auth.accountId }, select: { lastReadAt: true } } },
      }),
    ]);
    if (!account) return memberError("UNAUTHORIZED", 401);
    if (!account.loginEnabled) return memberError("ACCOUNT_DISABLED", 403);

    const myGroupIds = new Set(account.links.flatMap((l) => swimmerGroupIds(l.member)));
    const chatUnread = activeThreads.some((t) => {
      if (t.kind === "group" && !myGroupIds.has(t.groupId ?? "")) return false;
      const lastRead = t.reads[0]?.lastReadAt;
      return Boolean(t.lastMessageAt && (!lastRead || t.lastMessageAt > lastRead));
    });

    return memberJson({
      account: buildMemberAccountProfile(account),
      newsLatestAt: latestFamilyNewsAt(
        recentPosts,
        account.links.map((l) => l.member)
      ),
      chatUnread,
    });
  } catch (err) {
    logger.error("[members/me] failed:", err);
    return memberError("SERVER_ERROR", 500);
  }
}
