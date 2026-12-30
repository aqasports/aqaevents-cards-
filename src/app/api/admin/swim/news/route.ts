import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAdminSession } from "@/lib/api-auth";
import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { logAdminAction } from "@/lib/audit";
import { getClientIp } from "@/lib/rate-limit";
import { newsPostInputSchema, toNewsPostData } from "@/lib/swim-news";
import { scheduleNewsPush } from "@/lib/member-push";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" } as const;

const createSchema = z.object({
  post: newsPostInputSchema,
  action: z.enum(["save", "publish"]).default("save"),
  notify: z.boolean().default(true),
});

function fail(message: string, status: number) {
  return NextResponse.json({ error: message }, { status, headers: NO_STORE });
}

/** Posts for the ERP list (100 most recently changed) and the groups for the audience picker. */
export async function GET() {
  const { session, error } = await requireAdminSession();
  if (error || !session) return error;

  try {
    const [posts, groups, coaches] = await Promise.all([
      prisma.swimNewsPost.findMany({ orderBy: { updatedAt: "desc" }, take: 100 }),
      prisma.swimGroup.findMany({
        where: { active: true },
        orderBy: { name: "asc" },
        select: { id: true, name: true, category: true },
      }),
      prisma.coach.findMany({ select: { id: true, name: true } }),
    ]);
    const coachName = new Map(coaches.map((c) => [c.id, c.name]));
    const signed = posts.map((p) => ({ ...p, authorName: coachName.get(p.authorCoachId ?? "") ?? null }));
    return NextResponse.json({ posts: signed, groups }, { headers: NO_STORE });
  } catch (err) {
    logger.error("[admin/news] GET failed:", err);
    return fail("Failed to load news", 500);
  }
}

/** Creates a draft, or creates and publishes (with an optional push, sent once). */
export async function POST(request: NextRequest) {
  const { session, error } = await requireAdminSession();
  if (error || !session) return error;

  const parsed = createSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return fail(parsed.error.issues[0]?.message || "Invalid post", 400);
  }
  const { post, action, notify } = parsed.data;
  const adminId = session.user?.id || null;
  const now = new Date();
  const publish = action === "publish";

  try {
    const created = await prisma.swimNewsPost.create({
      data: {
        ...toNewsPostData(post),
        status: publish ? "published" : "draft",
        publishedAt: publish ? now : null,
        notifiedAt: publish && notify ? now : null,
        authorAdminId: adminId,
      },
    });

    await logAdminAction(
      adminId,
      publish ? "NEWS_POST_PUBLISHED" : "NEWS_POST_CREATED",
      created.id,
      `${created.title} (${created.audience}${created.audienceValue ? `: ${created.audienceValue}` : ""})`,
      getClientIp(request)
    );
    if (publish && notify) scheduleNewsPush(created);

    return NextResponse.json({ post: created }, { status: 201, headers: NO_STORE });
  } catch (err) {
    logger.error("[admin/news] POST failed:", err);
    return fail("Failed to save the post", 500);
  }
}
