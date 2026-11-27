import type { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { chatOpenRequestSchema } from "@/lib/member-contract";
import { coachThreadsEnabled, loadAccountSwimmers, swimmerGroupIds } from "@/lib/member-chat";
import { memberError, memberJson, readJsonBody, requireMemberAuth } from "@/lib/member-auth";

export const dynamic = "force-dynamic";

/** Returns the thread id for a group, or for a swimmer and one of the swimmer's coaches, creating it once. */
export async function POST(request: NextRequest) {
  const auth = requireMemberAuth(request);
  if (!auth.ok) return auth.response;

  const parsed = chatOpenRequestSchema.safeParse(await readJsonBody(request));
  if (!parsed.success) return memberError("INVALID_REQUEST", 400);
  const body = parsed.data;

  try {
    const swimmers = await loadAccountSwimmers(auth.accountId);

    if ("groupId" in body) {
      if (!swimmers.some((s) => swimmerGroupIds(s).includes(body.groupId))) return memberError("NOT_FOUND", 404);
      const thread = await prisma.chatThread.upsert({
        where: { groupId: body.groupId },
        create: { kind: "group", groupId: body.groupId },
        update: {},
        select: { id: true },
      });
      return memberJson({ threadId: thread.id });
    }

    if (!coachThreadsEnabled()) return memberError("NOT_FOUND", 404);
    const swimmer = swimmers.find((s) => s.memberId === body.swimmerId);
    if (!swimmer) return memberError("NOT_FOUND", 404);
    // Only a coach who currently coaches one of this swimmer's groups.
    const coaching = await prisma.swimGroupStaff.count({
      where: {
        coachId: body.coachId,
        groupId: { in: swimmerGroupIds(swimmer) },
        endsOn: null,
        coach: { active: true },
      },
    });
    if (coaching === 0) return memberError("NOT_FOUND", 404);

    const thread = await prisma.chatThread.upsert({
      where: { memberId_coachId: { memberId: swimmer.memberId, coachId: body.coachId } },
      create: { kind: "direct", memberId: swimmer.memberId, coachId: body.coachId },
      update: {},
      select: { id: true },
    });
    return memberJson({ threadId: thread.id });
  } catch (err) {
    logger.error("[members/chat/threads/open] failed:", err);
    return memberError("SERVER_ERROR", 500);
  }
}
