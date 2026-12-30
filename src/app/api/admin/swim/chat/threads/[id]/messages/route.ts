import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import crypto from "crypto";
import { requireAdminSession } from "@/lib/api-auth";
import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { logAdminAction } from "@/lib/audit";
import { getClientIp } from "@/lib/rate-limit";
import { CHAT_MESSAGE_MAX } from "@/lib/member-contract";
import {
  chatMessageSelect,
  chatThreadSelect,
  isCoachOnlyThread,
  loadSenderDirectory,
  scheduleChatPush,
  storeChatMessage,
  toChatMessage,
} from "@/lib/member-chat";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" } as const;
const postSchema = z.object({ body: z.string().trim().min(1).max(CHAT_MESSAGE_MAX) });

/**
 * Staff view of a conversation: 200 latest messages, hidden ones with their text, and reports.
 * Between coaches: only the messages someone reported.
 */
export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { session, error } = await requireAdminSession();
  if (error || !session) return error;
  const { id } = await params;

  try {
    const [thread, rowsDesc] = await Promise.all([
      prisma.chatThread.findUnique({
        where: { id },
        select: {
          ...chatThreadSelect,
          group: { select: { name: true } },
          member: { select: { fullName: true, swimId: true } },
          coach: { select: { name: true } },
        },
      }),
      prisma.chatMessage.findMany({
        where: {
          threadId: id,
          OR: [{ thread: { kind: { in: ["group", "direct"] } } }, { reports: { some: {} } }],
        },
        orderBy: { createdAt: "desc" },
        take: 200,
        select: {
          ...chatMessageSelect,
          hiddenByAdminId: true,
          reports: {
            orderBy: { createdAt: "asc" },
            select: { id: true, reason: true, status: true, createdAt: true, reporterAccountId: true, reporterCoachId: true },
          },
        },
      }),
    ]);
    if (!thread) return NextResponse.json({ error: "Conversation not found" }, { status: 404, headers: NO_STORE });

    const coachOnly = isCoachOnlyThread(thread.kind);
    const rows = rowsDesc.reverse();
    const dir = await loadSenderDirectory(rows);
    return NextResponse.json(
      {
        thread: {
          id: thread.id,
          kind: thread.kind,
          isLocked: thread.isLocked,
          title: coachOnly
            ? "Coaches only: reported messages"
            : thread.kind === "group"
              ? thread.group?.name ?? "Group"
              : `${thread.member?.fullName ?? "Swimmer"} (${thread.member?.swimId ?? "-"}) - ${thread.coach?.name ?? "former coach"}`,
        },
        messages: rows.map((row) => ({
          ...toChatMessage(row, { kind: "staff" }, dir),
          // Staff see the text of hidden messages and why they were hidden.
          body: row.body,
          hiddenReason: row.hiddenReason,
          reports: row.reports.map((r) => ({
            id: r.id,
            reason: r.reason,
            status: r.status,
            createdAt: r.createdAt,
            by: r.reporterCoachId ? "coach" : "family",
          })),
        })),
      },
      { headers: NO_STORE }
    );
  } catch (err) {
    logger.error("[admin/chat/messages] GET failed:", err);
    return NextResponse.json({ error: "Failed to load messages" }, { status: 500, headers: NO_STORE });
  }
}

/** Staff reply as "AQA". Families are notified (group: everyone in the group; family thread: the family). */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { session, error } = await requireAdminSession();
  if (error || !session) return error;
  const { id } = await params;

  const parsed = postSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Write a message (2000 characters max)" }, { status: 400, headers: NO_STORE });

  try {
    const thread = await prisma.chatThread.findUnique({
      where: { id },
      select: { ...chatThreadSelect, group: { select: { name: true } } },
    });
    if (!thread || isCoachOnlyThread(thread.kind)) {
      return NextResponse.json({ error: "Conversation not found" }, { status: 404, headers: NO_STORE });
    }

    const adminId = session.user?.id || null;
    const { row } = await storeChatMessage({
      threadId: thread.id,
      senderKind: "staff",
      senderAdminId: adminId,
      body: parsed.data.body,
      clientMutationId: `staff-${crypto.randomUUID()}`,
    });
    await logAdminAction(adminId, "CHAT_STAFF_MESSAGE", thread.id, null, getClientIp(request));
    scheduleChatPush({ thread, senderKind: "staff", senderName: "AQA", body: row.body, groupName: thread.group?.name });

    return NextResponse.json(
      { message: { ...toChatMessage(row, { kind: "staff" }, { members: new Map(), coaches: new Map() }), body: row.body } },
      { status: 201, headers: NO_STORE }
    );
  } catch (err) {
    logger.error("[admin/chat/messages] POST failed:", err);
    return NextResponse.json({ error: "Failed to send the message" }, { status: 500, headers: NO_STORE });
  }
}
