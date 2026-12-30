import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAdminSession } from "@/lib/api-auth";
import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { logAdminAction } from "@/lib/audit";
import { getClientIp } from "@/lib/rate-limit";
import { FeedError, mediaRows, staffPostData, staffPostSchema, type StaffPost } from "@/lib/feed";
import { announcePost } from "@/lib/feed-push";
import type { UploadedMedia } from "@/lib/feed-contract";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" } as const;

const patchSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("save"), post: staffPostSchema }),
  z.object({ action: z.literal("publish"), post: staffPostSchema, notify: z.boolean().default(true) }),
  z.object({ action: z.literal("archive") }),
]);

function fail(message: string, status: number) {
  return NextResponse.json({ error: message }, { status, headers: NO_STORE });
}

/** Text and files as the form lists them, in that order: kept files move, missing ones go, new ones are checked. */
function postChanges(post: StaffPost, stored: Array<{ id: string; kind: string }>) {
  if (!post.media) return staffPostData(post, stored);
  const kindOf = new Map(stored.map((m) => [m.id, m.kind]));
  const files = post.media.filter((m) => "publicId" in m || kindOf.has(m.id));
  const kept = files.flatMap((m, position) => ("id" in m ? [{ id: m.id, position }] : []));
  const added = files.flatMap((m, position) => ("publicId" in m ? [{ m, position }] : []));
  const rows = mediaRows(added.map(({ m }) => m as UploadedMedia)).map((row, i) => ({ ...row, position: added[i].position }));
  return {
    ...staffPostData(post, files.map((m) => ({ kind: "publicId" in m ? m.kind : kindOf.get(m.id) ?? "image" }))),
    media: {
      deleteMany: { id: { notIn: kept.map((m) => m.id) } },
      update: kept.map(({ id, position }) => ({ where: { id }, data: { position } })),
      create: rows,
    },
  };
}

/**
 * save: edit text and files (a published post stays published and is not notified again).
 * publish: publish a draft or an archived post; the push is sent only the first time.
 * archive: remove from the app.
 * The audience never changes here: an older post for one group must not become public by an edit.
 */
export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { session, error } = await requireAdminSession();
  if (error || !session) return error;
  const { id } = await params;

  const parsed = patchSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return fail(parsed.error.issues[0]?.message || "Invalid request", 400);
  const body = parsed.data;

  try {
    const existing = await prisma.swimNewsPost.findUnique({
      where: { id },
      select: {
        id: true,
        status: true,
        publishedAt: true,
        notifiedAt: true,
        media: { select: { id: true, kind: true } },
      },
    });
    if (!existing) return fail("Post not found", 404);

    const now = new Date();
    let shouldNotify = false;
    let data: Record<string, unknown>;
    if (body.action === "archive") {
      data = { status: "archived" };
    } else if (body.action === "publish") {
      shouldNotify = body.notify && !existing.notifiedAt;
      data = {
        ...postChanges(body.post, existing.media),
        status: "published",
        publishedAt: existing.publishedAt ?? now,
        ...(shouldNotify ? { notifiedAt: now } : {}),
      };
    } else {
      data = postChanges(body.post, existing.media);
    }

    const updated = await prisma.swimNewsPost.update({ where: { id }, data });

    await logAdminAction(
      session.user?.id || null,
      body.action === "archive" ? "NEWS_POST_ARCHIVED" : body.action === "publish" ? "NEWS_POST_PUBLISHED" : "NEWS_POST_UPDATED",
      updated.id,
      updated.title,
      getClientIp(request)
    );
    if (shouldNotify) announcePost(updated, null);

    return NextResponse.json({ post: updated, notified: shouldNotify }, { headers: NO_STORE });
  } catch (err) {
    if (err instanceof FeedError) return fail("A file could not be checked. Upload it again.", err.status);
    logger.error("[admin/news/id] PATCH failed:", err);
    return fail("Failed to update the post", 500);
  }
}

/** Deletes a draft. Published or archived posts are kept (archive them instead). */
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { session, error } = await requireAdminSession();
  if (error || !session) return error;
  const { id } = await params;

  try {
    const deleted = await prisma.swimNewsPost.deleteMany({ where: { id, status: "draft" } });
    if (deleted.count !== 1) return fail("Only drafts can be deleted. Archive a published post instead.", 409);
    await logAdminAction(session.user?.id || null, "NEWS_POST_DELETED", id, "Draft deleted", getClientIp(request));
    return NextResponse.json({ deleted: true }, { headers: NO_STORE });
  } catch (err) {
    logger.error("[admin/news/id] DELETE failed:", err);
    return fail("Failed to delete the post", 500);
  }
}
