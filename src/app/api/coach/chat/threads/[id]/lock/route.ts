import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { requireCoachSession } from "@/lib/coach-auth";
import { logAdminAction } from "@/lib/audit";
import { loadCoachGroupIds } from "@/lib/member-chat";

export const dynamic = "force-dynamic";

const lockSchema = z.object({ locked: z.boolean() });

/** A coach makes the team thread of a group they coach read-only for families (or opens it again). */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { error, coach } = await requireCoachSession(req);
  if (error || !coach) return error;
  const { id } = await params;

  const parsed = lockSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request." }, { status: 400 });

  try {
    const [thread, groupIds] = await Promise.all([
      prisma.chatThread.findUnique({ where: { id }, select: { id: true, kind: true, groupId: true } }),
      loadCoachGroupIds(coach.id),
    ]);
    if (!thread || thread.kind !== "group" || !thread.groupId || !groupIds.includes(thread.groupId)) {
      return NextResponse.json({ error: "Not found." }, { status: 404 });
    }
    await prisma.chatThread.update({ where: { id: thread.id }, data: { isLocked: parsed.data.locked } });
    await logAdminAction(
      null,
      parsed.data.locked ? "CHAT_THREAD_LOCKED_BY_COACH" : "CHAT_THREAD_UNLOCKED_BY_COACH",
      thread.id,
      `Coach ${coach.id}`
    );
    return NextResponse.json({ ok: true, isLocked: parsed.data.locked });
  } catch (err) {
    logger.error("[coach/chat/lock] failed:", err);
    return NextResponse.json({ error: "Failed to update the conversation." }, { status: 500 });
  }
}
