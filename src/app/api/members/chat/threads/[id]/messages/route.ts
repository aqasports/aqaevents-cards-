import type { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { checkAndIncrement } from "@/lib/rate-limit";
import { chatSendRequestSchema } from "@/lib/member-contract";
import {
  CHAT_RATE_LIMIT,
  chatThreadSelect,
  familySwimmerForThread,
  loadAccountSwimmers,
  loadSenderDirectory,
  loadThreadMessages,
  markThreadRead,
  parseAfter,
  scheduleChatPush,
  storeChatMessage,
  toChatMessage,
} from "@/lib/member-chat";
import { memberError, memberJson, readJsonBody, requireMemberAuth } from "@/lib/member-auth";

export const dynamic = "force-dynamic";

const threadWithNames = {
  ...chatThreadSelect,
  group: { select: { name: true } },
  coach: { select: { name: true } },
} as const;

/** Latest 50 messages (or those after `?after=`), and marks the thread read for this account. */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = requireMemberAuth(request);
  if (!auth.ok) return auth.response;
  const { id } = await params;
  if (!id || id.length > 64) return memberError("NOT_FOUND", 404);
  const after = parseAfter(request.nextUrl.searchParams.get("after"));

  try {
    const [thread, swimmers] = await Promise.all([
      prisma.chatThread.findUnique({ where: { id }, select: threadWithNames }),
      loadAccountSwimmers(auth.accountId),
    ]);
    if (!thread || !familySwimmerForThread(thread, swimmers)) return memberError("NOT_FOUND", 404);

    const [rows] = await Promise.all([
      loadThreadMessages(thread.id, after),
      markThreadRead(thread.id, { accountId: auth.accountId }),
    ]);
    const dir = await loadSenderDirectory(rows);
    const viewer = { kind: "member" as const, accountId: auth.accountId };

    return memberJson({
      threadId: thread.id,
      kind: thread.kind === "direct" ? "direct" : "group",
      title: thread.kind === "group" ? thread.group?.name ?? "" : thread.coach?.name ?? "Coach",
      isLocked: thread.isLocked,
      canWrite: !(thread.kind === "group" && thread.isLocked),
      messages: rows.map((row) => toChatMessage(row, viewer, dir)),
    });
  } catch (err) {
    logger.error("[members/chat/messages] GET failed:", err);
    return memberError("SERVER_ERROR", 500);
  }
}

/** Sends a message. The same clientMutationId sent twice stores one message. */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = requireMemberAuth(request);
  if (!auth.ok) return auth.response;
  const { id } = await params;
  if (!id || id.length > 64) return memberError("NOT_FOUND", 404);

  const parsed = chatSendRequestSchema.safeParse(await readJsonBody(request));
  if (!parsed.success) return memberError("INVALID_REQUEST", 400);

  const { limited } = await checkAndIncrement(`member_chat:${auth.accountId}`, CHAT_RATE_LIMIT);
  if (limited) return memberError("RATE_LIMITED", 429);

  try {
    const [thread, swimmers] = await Promise.all([
      prisma.chatThread.findUnique({ where: { id }, select: threadWithNames }),
      loadAccountSwimmers(auth.accountId),
    ]);
    const actor = thread ? familySwimmerForThread(thread, swimmers, parsed.data.swimmerId) : null;
    if (!thread || !actor) return memberError("NOT_FOUND", 404);
    if (thread.kind === "group" && thread.isLocked) return memberError("THREAD_LOCKED", 403);

    const { row, created } = await storeChatMessage({
      threadId: thread.id,
      senderKind: "member",
      senderAccountId: auth.accountId,
      senderMemberId: actor.memberId,
      body: parsed.data.body,
      clientMutationId: parsed.data.clientMutationId,
    });

    if (created) {
      const isParent = actor.category === "enfants";
      scheduleChatPush({
        thread,
        senderKind: "member",
        senderName: `${actor.fullName}${isParent ? " (parent)" : ""}`,
        body: row.body,
        groupName: thread.group?.name,
      });
    }

    const dir = {
      members: new Map([[actor.memberId, { fullName: actor.fullName, category: actor.category }]]),
      coaches: new Map<string, string>(),
    };
    return memberJson(
      { message: toChatMessage(row, { kind: "member", accountId: auth.accountId }, dir) },
      created ? 201 : 200
    );
  } catch (err) {
    logger.error("[members/chat/messages] POST failed:", err);
    return memberError("SERVER_ERROR", 500);
  }
}
