import type { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { selectFamilyNews } from "@/lib/swim-news";
import { memberError, memberJson, requireMemberAuth } from "@/lib/member-auth";

export const dynamic = "force-dynamic";

/**
 * The 30 latest AQA posts for this family: "everyone", plus the categories and groups of the
 * swimmers linked to the account. One round trip (3 parallel queries, matched in code).
 */
export async function GET(request: NextRequest) {
  const auth = requireMemberAuth(request);
  if (!auth.ok) return auth.response;

  try {
    const [links, posts, coaches] = await Promise.all([
      prisma.memberAccountLink.findMany({
        where: { accountId: auth.accountId, account: { loginEnabled: true } },
        // notes is read only to find secondary groups; never returned.
        select: { member: { select: { category: true, groupId: true, notes: true } } },
      }),
      prisma.swimNewsPost.findMany({
        where: { status: "published" },
        orderBy: [{ pinned: "desc" }, { publishedAt: "desc" }],
        // shortcut: the newest 200 posts of the whole club, filter in SQL if groups post more than that a month.
        take: 200,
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
          authorCoachId: true,
        },
      }),
      prisma.coach.findMany({ select: { id: true, name: true } }),
    ]);

    const coachName = new Map(coaches.map((c) => [c.id, c.name]));
    const signed = posts.map((p) => ({ ...p, authorName: coachName.get(p.authorCoachId ?? "") ?? null }));
    return memberJson({ posts: selectFamilyNews(signed, links.map((l) => l.member)) });
  } catch (err) {
    logger.error("[members/news] failed:", err);
    return memberError("SERVER_ERROR", 500);
  }
}
