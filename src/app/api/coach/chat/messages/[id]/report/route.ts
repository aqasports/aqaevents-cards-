import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { requireCoachSession } from "@/lib/coach-auth";
import { resolveCoachGroupIds } from "@/lib/coach-rbac";
import { chatReportRequestSchema } from "@/lib/member-contract";
import { chatThreadSelect, coachCanUseThread } from "@/lib/member-chat";

export const dynamic = "force-dynamic";

/** A coach reports a message in a thread they can read. Staff review it in the ERP. */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { error, coach, role } = await requireCoachSession(req);
  if (error || !coach) return error;
  const { id } = await params;

  const parsed = chatReportRequestSchema.safeParse((await req.json().catch(() => ({}))) ?? {});
  if (!parsed.success) return NextResponse.json({ error: "Invalid request." }, { status: 400 });

  try {
    const [message, groupIds] = await Promise.all([
      prisma.chatMessage.findUnique({ where: { id }, select: { id: true, thread: { select: chatThreadSelect } } }),
      resolveCoachGroupIds({ coachId: coach.id, role, coachName: coach.name }),
    ]);
    if (!message || !coachCanUseThread(message.thread, coach.id, groupIds)) {
      return NextResponse.json({ error: "Not found." }, { status: 404 });
    }
    await prisma.chatReport.create({
      data: { messageId: message.id, reporterCoachId: coach.id, reason: parsed.data.reason || null },
    });
    return NextResponse.json({ ok: true }, { status: 201 });
  } catch (err) {
    logger.error("[coach/chat/report] failed:", err);
    return NextResponse.json({ error: "Failed to report the message." }, { status: 500 });
  }
}
