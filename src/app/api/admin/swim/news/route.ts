import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAdminSession } from "@/lib/api-auth";
import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { logAdminAction } from "@/lib/audit";
import { getClientIp } from "@/lib/rate-limit";
import { FeedError, mediaRows, ownTitle, staffPostData, staffPostSchema } from "@/lib/feed";
import { announcePost } from "@/lib/feed-push";
import { mediaReady, mediaUrls } from "@/lib/media-host";
import type { UploadedMedia } from "@/lib/feed-contract";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" } as const;

const createSchema = z.object({
  post: staffPostSchema,
  action: z.enum(["save", "publish"]).default("save"),
  notify: z.boolean().default(true),
});

function fail(message: string, status: number) {
  return NextResponse.json({ error: message }, { status, headers: NO_STORE });
}

/** Posts for the ERP list (100 most recently changed), with their files, likes and comments. */
export async function GET() {
  const { session, error } = await requireAdminSession();
  if (error || !session) return error;

  try {
    const [posts, coaches] = await Promise.all([
      prisma.swimNewsPost.findMany({
        orderBy: { updatedAt: "desc" },
        take: 100,
        include: {
          media: { orderBy: { position: "asc" } },
          _count: { select: { likes: true, comments: { where: { deletedAt: null } } } },
        },
      }),
      prisma.coach.findMany({ select: { id: true, name: true } }),
    ]);
    const coachName = new Map(coaches.map((c) => [c.id, c.name]));
    const signed = posts.map(({ _count, media, ...p }) => ({
      ...p,
      authorName: coachName.get(p.authorCoachId ?? "") ?? null,
      // For the form: null when the title only repeats the text, so an edited text gets a new one.
      ownTitle: ownTitle(p.title, p.body),
      ownTitleAr: ownTitle(p.titleAr, p.bodyAr),
      media: media.map((m) => ({ id: m.id, kind: m.kind, ...mediaUrls(m) })),
      likes: _count.likes,
      comments: _count.comments,
    }));
    return NextResponse.json({ posts: signed, mediaReady: mediaReady() }, { headers: NO_STORE });
  } catch (err) {
    logger.error("[admin/news] GET failed:", err);
    return fail("Failed to load news", 500);
  }
}

/** Creates a draft, or creates and publishes for everyone (with an optional push, sent once). */
export async function POST(request: NextRequest) {
  const { session, error } = await requireAdminSession();
  if (error || !session) return error;

  const parsed = createSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return fail(parsed.error.issues[0]?.message || "Invalid post", 400);
  }
  const { post, action, notify } = parsed.data;
  if (!post.body && !post.media?.length) return fail("Write something or add a photo or a video", 400);
  const adminId = session.user?.id || null;
  const now = new Date();
  const publish = action === "publish";

  try {
    // A new post has only new files: an id here would belong to another post.
    const files = (post.media ?? []).filter((m): m is UploadedMedia => "publicId" in m);
    const media = mediaRows(files);
    const created = await prisma.swimNewsPost.create({
      data: {
        ...staffPostData(post, files),
        audience: "all",
        media: { create: media },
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
      created.title,
      getClientIp(request)
    );
    if (publish && notify) announcePost(created, null);

    return NextResponse.json({ post: created }, { status: 201, headers: NO_STORE });
  } catch (err) {
    if (err instanceof FeedError) return fail("A file could not be checked. Upload it again.", err.status);
    logger.error("[admin/news] POST failed:", err);
    return fail("Failed to save the post", 500);
  }
}
