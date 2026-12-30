import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { requireCoachSession } from "@/lib/coach-auth";
import { resolveCoachGroupIds } from "@/lib/coach-rbac";
import { checkAndIncrement } from "@/lib/rate-limit";
import { chatSendRequestSchema } from "@/lib/member-contract";
import {
  CHAT_RATE_LIMIT,
  chatThreadSelect,
  coachCanUseThread,
  coachThreadsEnabled,
  loadSenderDirectory,
  loadThreadMessages,
  markThreadRead,
  parseAfter,
  scheduleChatPush,
  storeChatMessage,
  toChatMessage,
} from "@/lib/member-chat";
import type { ChatThreadKind } from "@/lib/chat-contract";

export const dynamic = "force-dynamic";

const threadWithNames = {
  ...chatThreadSelect,
  group: { select: { name: true } },
  member: {
    select: {
      fullName: true,
      _count: { select: { appAccountLinks: { where: { account: { loginEnabled: true } } } } },
    },
  },
} as const;

type ThreadWithNames = {
  kind: string;
  groupId: string | null;
  coachId: string | null;
  coach2Id: string | null;
};

function canUse(thread: ThreadWithNames, coachId: string, groupIds: string[]): boolean {
  if (thread.kind === "direct" && !coachThreadsEnabled()) return false;
  return coachCanUseThread(thread, coachId, groupIds);
}

/** Latest 50 messages (or those after `?after=`) of a thread the coach can read; marks it read. */
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { error, coach, role } = await requireCoachSession(req);
  if (error || !coach) return error;
  const { id } = await params;
  const after = parseAfter(req.nextUrl.searchParams.get("after"));

  try {
    const [thread, groupIds] = await Promise.all([
      prisma.chatThread.findUnique({ where: { id }, select: threadWithNames }),
      resolveCoachGroupIds({ coachId: coach.id, role, coachName: coach.name }),
    ]);
    if (!thread || !canUse(thread, coach.id, groupIds)) {
      return NextResponse.json({ error: "Not found." }, { status: 404 });
    }
    const otherId = thread.kind === "coach_direct" ? (thread.coachId === coach.id ? thread.coach2Id : thread.coachId) : null;
    const [rows, , other] = await Promise.all([
      loadThreadMessages(thread.id, after),
      markThreadRead(thread.id, { coachId: coach.id }),
      otherId ? prisma.coach.findUnique({ where: { id: otherId }, select: { name: true } }) : null,
    ]);
    const title: Record<ChatThreadKind, string> = {
      group: thread.group?.name ?? "",
      direct: thread.member?.fullName ?? "",
      coach_direct: other?.name ?? "Coach",
      // The app writes the name of the room in the coach's language.
      coaches: "",
    };
    const kind = thread.kind as ChatThreadKind;
    const dir = await loadSenderDirectory(rows);
    return NextResponse.json({
      threadId: thread.id,
      kind,
      title: title[kind],
      isLocked: thread.isLocked,
      canWrite: true,
      ...(thread.kind === "direct" ? { familyLinked: (thread.member?._count.appAccountLinks ?? 0) > 0 } : {}),
      messages: rows.map((row) => toChatMessage(row, { kind: "coach", coachId: coach.id }, dir)),
    });
  } catch (err) {
    logger.error("[coach/chat/messages] GET failed:", err);
    return NextResponse.json({ error: "Failed to load messages." }, { status: 500 });
  }
}

/** Coach writes in a team thread they coach or in one of their family threads. */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { error, coach, role } = await requireCoachSession(req);
  if (error || !coach) return error;
  const { id } = await params;

  const parsed = chatSendRequestSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid message." }, { status: 400 });

  const { limited } = await checkAndIncrement(`coach_chat:${coach.id}`, CHAT_RATE_LIMIT);
  if (limited) return NextResponse.json({ error: "Too many messages." }, { status: 429 });

  try {
    const [thread, groupIds] = await Promise.all([
      prisma.chatThread.findUnique({ where: { id }, select: threadWithNames }),
      resolveCoachGroupIds({ coachId: coach.id, role, coachName: coach.name }),
    ]);
    if (!thread || !canUse(thread, coach.id, groupIds)) {
      return NextResponse.json({ error: "Not found." }, { status: 404 });
    }

    const { row, created } = await storeChatMessage({
      threadId: thread.id,
      senderKind: "coach",
      senderCoachId: coach.id,
      body: parsed.data.body,
      clientMutationId: parsed.data.clientMutationId,
    });
    if (created) {
      scheduleChatPush({
        thread,
        senderKind: "coach",
        senderCoachId: coach.id,
        senderName: coach.name,
        body: row.body,
        groupName: thread.group?.name,
      });
    }
    const dir = { members: new Map(), coaches: new Map([[coach.id, coach.name]]) };
    return NextResponse.json(
      { message: toChatMessage(row, { kind: "coach", coachId: coach.id }, dir) },
      { status: created ? 201 : 200 }
    );
  } catch (err) {
    logger.error("[coach/chat/messages] POST failed:", err);
    return NextResponse.json({ error: "Failed to send the message." }, { status: 500 });
  }
}
