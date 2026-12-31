import { NextRequest, NextResponse } from "next/server";
import { requireAdminSession } from "@/lib/api-auth";
import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { extractFirstName } from "@/lib/swim-groups";
import { YELL_VISIBLE_MS } from "@/lib/feed-contract";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" } as const;

/**
 * What staff check in the ERP: comments (?view=reported by default, or ?view=all for the 100 newest)
 * and the YELLs now shown in the apps.
 */
export async function GET(request: NextRequest) {
  const { session, error } = await requireAdminSession();
  if (error || !session) return error;
  const all = request.nextUrl.searchParams.get("view") === "all";

  try {
    const [comments, yells, coaches] = await Promise.all([
      prisma.swimPostComment.findMany({
        where: { deletedAt: null, ...(all ? {} : { reports: { some: { status: "open" } } }) },
        orderBy: { createdAt: "desc" },
        take: 100,
        select: {
          id: true,
          body: true,
          memberId: true,
          coachId: true,
          hiddenAt: true,
          createdAt: true,
          post: { select: { id: true, title: true } },
          _count: { select: { reports: { where: { status: "open" } } } },
        },
      }),
      prisma.coachYell.findMany({
        where: { createdAt: { gt: new Date(Date.now() - YELL_VISIBLE_MS) } },
        orderBy: { createdAt: "desc" },
        take: 50,
      }),
      prisma.coach.findMany({ select: { id: true, name: true } }),
    ]);
    const memberIds = [...new Set(comments.map((c) => c.memberId).filter((v): v is string => Boolean(v)))];
    const members = memberIds.length
      ? await prisma.swimMember.findMany({ where: { id: { in: memberIds } }, select: { id: true, swimId: true, fullName: true } })
      : [];
    const coachName = new Map(coaches.map((c) => [c.id, c.name]));
    const member = new Map(members.map((m) => [m.id, m]));

    return NextResponse.json(
      {
        comments: comments.map((c) => {
          const swimmer = c.memberId ? member.get(c.memberId) : undefined;
          return {
            id: c.id,
            body: c.body,
            author: c.coachId
              ? `Coach ${coachName.get(c.coachId) ?? ""}`.trim()
              : `${extractFirstName(swimmer?.fullName) || "Swimmer"}${swimmer ? ` (${swimmer.swimId})` : ""}`,
            hidden: Boolean(c.hiddenAt),
            createdAt: c.createdAt,
            postTitle: c.post.title,
            reports: c._count.reports,
          };
        }),
        yells: yells.map((y) => ({
          id: y.id,
          coachName: coachName.get(y.coachId) ?? "Coach",
          audience: y.audience,
          body: y.body,
          hidden: Boolean(y.hiddenAt),
          /** The coach took it back: staff do not show it again. */
          withdrawn: Boolean(y.hiddenAt && !y.hiddenByAdminId),
          createdAt: y.createdAt,
        })),
      },
      { headers: NO_STORE }
    );
  } catch (err) {
    logger.error("[admin/news/moderation] failed:", err);
    return NextResponse.json({ error: "Failed to load comments" }, { status: 500, headers: NO_STORE });
  }
}
