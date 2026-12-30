import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { requireCoachSession } from "@/lib/coach-auth";
import { logAdminAction } from "@/lib/audit";

export const dynamic = "force-dynamic";

/** A coach takes their own post out of the members app. It stays archived in the ERP. */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { error, coach } = await requireCoachSession(req);
  if (error || !coach) return error;
  const { id } = await params;

  try {
    const { count } = await prisma.swimNewsPost.updateMany({
      where: { id, authorCoachId: coach.id, status: "published" },
      data: { status: "archived" },
    });
    if (count === 0) return NextResponse.json({ error: "Not found." }, { status: 404 });
    await logAdminAction(null, "NEWS_POST_ARCHIVED_BY_COACH", id, `Coach ${coach.id}`);
    return NextResponse.json({ ok: true });
  } catch (err) {
    logger.error("[coach/posts/archive] failed:", err);
    return NextResponse.json({ error: "Failed to remove the post." }, { status: 500 });
  }
}
