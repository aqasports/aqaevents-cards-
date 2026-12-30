import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { requireCoachSession } from "@/lib/coach-auth";
import { resolveCoachGroupIds } from "@/lib/coach-rbac";
import { decodeMemberGroupIds } from "@/lib/swim-groups";
import { COACHES_ROOM_KEY, coachPairKey, coachThreadsEnabled } from "@/lib/member-chat";
import { coachChatOpenRequestSchema } from "@/lib/chat-contract";

export const dynamic = "force-dynamic";

/** Thread id for a group the coach coaches, a swimmer of one of those groups, another coach, or all coaches (created once). */
export async function POST(req: NextRequest) {
  const { error, coach, role } = await requireCoachSession(req);
  if (error || !coach) return error;

  const parsed = coachChatOpenRequestSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  const body = parsed.data;

  try {
    if ("room" in body) {
      const thread = await prisma.chatThread.upsert({
        where: { key: COACHES_ROOM_KEY },
        create: { kind: "coaches", key: COACHES_ROOM_KEY },
        update: {},
        select: { id: true },
      });
      return NextResponse.json({ threadId: thread.id });
    }

    if ("coachId" in body) {
      const other =
        body.coachId === coach.id
          ? null
          : await prisma.coach.findFirst({ where: { id: body.coachId, active: true }, select: { id: true } });
      if (!other) return NextResponse.json({ error: "Not found." }, { status: 404 });
      const key = coachPairKey(coach.id, other.id);
      const thread = await prisma.chatThread.upsert({
        where: { key },
        create: { kind: "coach_direct", key, coachId: coach.id, coach2Id: other.id },
        update: {},
        select: { id: true },
      });
      return NextResponse.json({ threadId: thread.id });
    }

    const groupIds = await resolveCoachGroupIds({ coachId: coach.id, role, coachName: coach.name });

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
