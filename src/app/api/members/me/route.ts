import type { NextRequest } from "next/server";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { latestFamilyPost } from "@/lib/swim-news";
import { coachThreadsEnabled, swimmerGroupIds } from "@/lib/member-chat";
import { loadYells } from "@/lib/yell";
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
 * The signed-in account, its linked swimmers, the newest news post and the chat unread flag for the
 * tab dots and Home, and the YELL banner. One round trip (parallel queries), so the app needs no separate badge request.
 */
export async function GET(request: NextRequest) {
  const auth = requireMemberAuth(request);
  if (!auth.ok) return auth.response;

  try {
    const linkedToMe = { appAccountLinks: { some: { accountId: auth.accountId } } };
    const [account, recentPosts, activeThreads, { yells }] = await Promise.all([
      prisma.memberAccount.findUnique({ where: { id: auth.accountId }, select: meSelect }),
      prisma.swimNewsPost.findMany({
        // The feed: posts of one group or category are not in it.
        where: { status: "published", audience: "all" },
        orderBy: { publishedAt: "desc" },
        take: 200,
        select: { id: true, title: true, titleAr: true, audience: true, audienceValue: true, publishedAt: true },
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
      // A problem with the banner must not stop the app from opening.
      loadYells({ kind: "family", accountId: auth.accountId }).catch((err) => {
        logger.warn("[members/me] YELL load failed:", err);
        return { yells: [] };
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

    const latest = latestFamilyPost(
      recentPosts,
      account.links.map((l) => l.member)
    );
    const publishedAt = latest?.publishedAt.toISOString() ?? null;
    return memberJson({
      account: buildMemberAccountProfile(account),
      newsLatestAt: publishedAt,
      latestPost: latest && publishedAt ? { id: latest.id, title: latest.title, titleAr: latest.titleAr, publishedAt } : null,
      chatUnread,
      yells,
    });
  } catch (err) {
    logger.error("[members/me] failed:", err);
    return memberError("SERVER_ERROR", 500);
  }
}
