import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAdminSession } from "@/lib/api-auth";
import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { logAdminAction } from "@/lib/audit";
import { getClientIp } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" } as const;
const patchSchema = z.object({ kind: z.enum(["comment", "yell"]), hidden: z.boolean() });

/** Takes a comment or a YELL out of the apps, or shows it again. Either answer closes the open reports. */
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { session, error } = await requireAdminSession();
  if (error || !session) return error;
  const { id } = await params;

  const parsed = patchSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request" }, { status: 400, headers: NO_STORE });
  const { kind, hidden } = parsed.data;
  const adminId = session.user?.id || null;
  const now = new Date();
  const data = hidden ? { hiddenAt: now, hiddenByAdminId: adminId ?? "staff" } : { hiddenAt: null, hiddenByAdminId: null };

  try {
    const { count } =
      kind === "comment"
        ? await prisma.swimPostComment.updateMany({ where: { id, deletedAt: null }, data })
        : await prisma.coachYell.updateMany({
            // Shown again only when staff hid it, never when the coach took it back.
            where: { id, ...(hidden ? { hiddenAt: null } : { hiddenByAdminId: { not: null } }) },
            data,
          });
    if (count !== 1) return NextResponse.json({ error: "Not found" }, { status: 404, headers: NO_STORE });
    if (kind === "comment") {
      await prisma.swimCommentReport.updateMany({
        where: { commentId: id, status: "open" },
        data: { status: "resolved", resolvedByAdminId: adminId, resolvedAt: now },
      });
    }
    await logAdminAction(
      adminId,
      `${kind === "comment" ? "FEED_COMMENT" : "COACH_YELL"}_${hidden ? "HIDDEN" : "SHOWN"}`,
      id,
      null,
      getClientIp(request)
    );
    return NextResponse.json({ ok: true, hidden }, { headers: NO_STORE });
  } catch (err) {
    logger.error("[admin/news/moderation] PATCH failed:", err);
    return NextResponse.json({ error: "Failed to update" }, { status: 500, headers: NO_STORE });
  }
}
