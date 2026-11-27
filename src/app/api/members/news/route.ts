import type { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { selectFamilyNews } from "@/lib/swim-news";
import { memberError, memberJson, requireMemberAuth } from "@/lib/member-auth";

export const dynamic = "force-dynamic";

/**
 * The 30 latest AQA posts for this family: "everyone", plus the categories and groups of the
 * swimmers linked to the account. One round trip (2 parallel queries, matched in code).
 */
export async function GET(request: NextRequest) {
  const auth = requireMemberAuth(request);
  if (!auth.ok) return auth.response;

  try {
    const [links, posts] = await Promise.all([
      prisma.memberAccountLink.findMany({
        where: { accountId: auth.accountId, account: { loginEnabled: true } },
        // notes is read only to find secondary groups; never returned.
        select: { member: { select: { category: true, groupId: true, notes: true } } },
      }),
      prisma.swimNewsPost.findMany({
        where: { status: "published" },
        orderBy: [{ pinned: "desc" }, { publishedAt: "desc" }],
        take: 60,
        select: {
          id: true,
          title: true,
          body: true,
          titleAr: true,
          bodyAr: true,
          imageUrl: true,
          audience: true,
          audienceValue: true,
          pinned: true,
          publishedAt: true,
        },
      }),
    ]);

    return memberJson({ posts: selectFamilyNews(posts, links.map((l) => l.member)) });
  } catch (err) {
    logger.error("[members/news] failed:", err);
    return memberError("SERVER_ERROR", 500);
  }
}
