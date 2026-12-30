import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { requireCoachSession } from "@/lib/coach-auth";
import { resolveCoachGroupIds } from "@/lib/coach-rbac";
import { coachPostRequestSchema, type CoachPost } from "@/lib/coach-contract";
import { checkAndIncrement } from "@/lib/rate-limit";
import { logAdminAction } from "@/lib/audit";
import { scheduleNewsPush } from "@/lib/member-push";

export const dynamic = "force-dynamic";

const POST_RATE_LIMIT = { windowMs: 60 * 60_000, max: 10 };

type StoredPost = {
  id: string;
  title: string;
  body: string;
  audience: string;
  audienceValue: string | null;
  publishedAt: Date | null;
  createdAt: Date;
};

function shape(post: StoredPost, groupName: Map<string, string>): CoachPost {
  return {
    id: post.id,
    title: post.title,
    body: post.body,
    audience: post.audience,
    audienceName: post.audienceValue ? groupName.get(post.audienceValue) ?? post.audienceValue : null,
    publishedAt: (post.publishedAt ?? post.createdAt).toISOString(),
  };
}

function groupNames(posts: StoredPost[]) {
  const ids = posts.filter((p) => p.audience === "group").map((p) => p.audienceValue ?? "");
  return prisma.swimGroup
    .findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })
    .then((rows) => new Map(rows.map((g) => [g.id, g.name])));
}

/** The coach's own posts now visible in the members app, newest first. */
export async function GET(req: NextRequest) {
  const { error, coach } = await requireCoachSession(req);
  if (error || !coach) return error;

  try {
    const posts = await prisma.swimNewsPost.findMany({
      where: { authorCoachId: coach.id, status: "published" },
      orderBy: { publishedAt: "desc" },
      take: 50,
    });
    const names = await groupNames(posts);
    return NextResponse.json({ posts: posts.map((p) => shape(p, names)) });
  } catch (err) {
    logger.error("[coach/posts] GET failed:", err);
    return NextResponse.json({ error: "Failed to load posts." }, { status: 500 });
  }
}

/**
 * Publishes a post at once in the members app and notifies the families it is for.
 * A coach posts to a group they coach; only the head coach posts to every family.
 */
export async function POST(req: NextRequest) {
  const { error, coach, role } = await requireCoachSession(req);
  if (error || !coach) return error;
  if (role === "assistant") {
    return NextResponse.json({ error: "Assistants cannot publish posts." }, { status: 403 });
  }

  const parsed = coachPostRequestSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid post." }, { status: 400 });
  const { id, title, body, groupId } = parsed.data;

  try {
    const allowed = groupId
      ? (await resolveCoachGroupIds({ coachId: coach.id, role, coachName: coach.name })).includes(groupId)
      : role === "head_coach";
    if (!allowed) return NextResponse.json({ error: "You do not coach this group." }, { status: 403 });

    const { limited } = await checkAndIncrement(`coach_post:${coach.id}`, POST_RATE_LIMIT);
    if (limited) return NextResponse.json({ error: "Too many posts." }, { status: 429 });

    const now = new Date();
    let post: StoredPost;
    try {
      const created = await prisma.swimNewsPost.create({
        data: {
          id,
          title,
          body,
          audience: groupId ? "group" : "all",
          audienceValue: groupId,
          status: "published",
          publishedAt: now,
          notifiedAt: now,
          authorCoachId: coach.id,
        },
      });
      post = created;
      await logAdminAction(
        null,
        "NEWS_POST_PUBLISHED_BY_COACH",
        id,
        `${title} (${groupId ? `group: ${groupId}` : "all"}), coach ${coach.id}`
      );
      scheduleNewsPush(created);
    } catch (err) {
      // The phone sent it again after a lost answer: the first one is already published.
      if (!(err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002")) throw err;
      const existing = await prisma.swimNewsPost.findUnique({ where: { id } });
      if (!existing || existing.authorCoachId !== coach.id) {
        return NextResponse.json({ error: "Invalid post." }, { status: 409 });
      }
      post = existing;
    }
    return NextResponse.json({ post: shape(post, await groupNames([post])) }, { status: 201 });
  } catch (err) {
    logger.error("[coach/posts] POST failed:", err);
    return NextResponse.json({ error: "Failed to publish the post." }, { status: 500 });
  }
}
