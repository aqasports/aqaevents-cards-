import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { requireCoachSession } from "@/lib/coach-auth";
import { decodeMemberGroupIds } from "@/lib/swim-groups";
import { coachThreadsEnabled, loadCoachGroupIds } from "@/lib/member-chat";

export const dynamic = "force-dynamic";

const openSchema = z.union([
  z.object({ groupId: z.string().min(1).max(64) }),
  z.object({ swimmerId: z.string().min(1).max(64) }),
]);

/** Thread id for a group the coach coaches, or for a swimmer of one of those groups (created once). */
export async function POST(req: NextRequest) {
  const { error, coach } = await requireCoachSession(req);
  if (error || !coach) return error;

  const parsed = openSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  const body = parsed.data;

  try {
    const groupIds = await loadCoachGroupIds(coach.id);

    if ("groupId" in body) {
      if (!groupIds.includes(body.groupId)) return NextResponse.json({ error: "Not found." }, { status: 404 });
      const thread = await prisma.chatThread.upsert({
        where: { groupId: body.groupId },
        create: { kind: "group", groupId: body.groupId },
        update: {},
        select: { id: true },
      });
      return NextResponse.json({ threadId: thread.id });
    }

    if (!coachThreadsEnabled()) return NextResponse.json({ error: "Not found." }, { status: 404 });
    const swimmer = await prisma.swimMember.findUnique({
      where: { id: body.swimmerId },
      select: { id: true, groupId: true, notes: true },
    });
    const swimmerGroups = swimmer ? decodeMemberGroupIds(swimmer.notes, swimmer.groupId) : [];
    if (!swimmer || !swimmerGroups.some((g) => groupIds.includes(g))) {
      return NextResponse.json({ error: "Not found." }, { status: 404 });
    }
    const thread = await prisma.chatThread.upsert({
      where: { memberId_coachId: { memberId: swimmer.id, coachId: coach.id } },
      create: { kind: "direct", memberId: swimmer.id, coachId: coach.id },
      update: {},
      select: { id: true },
    });
    return NextResponse.json({ threadId: thread.id });
  } catch (err) {
    logger.error("[coach/chat/open] failed:", err);
    return NextResponse.json({ error: "Failed to open the conversation." }, { status: 500 });
  }
}
