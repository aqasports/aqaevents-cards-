import type { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { checkAndIncrement } from "@/lib/rate-limit";
import { chatReportRequestSchema } from "@/lib/member-contract";
import { chatThreadSelect, familySwimmerForThread, loadAccountSwimmers } from "@/lib/member-chat";
import { memberError, memberJson, readJsonBody, requireMemberAuth } from "@/lib/member-auth";

export const dynamic = "force-dynamic";

/** Reports a message in a thread this family can read. Staff review it in the ERP. */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = requireMemberAuth(request);
  if (!auth.ok) return auth.response;
  const { id } = await params;
  if (!id || id.length > 64) return memberError("NOT_FOUND", 404);

  const parsed = chatReportRequestSchema.safeParse((await readJsonBody(request)) ?? {});
  if (!parsed.success) return memberError("INVALID_REQUEST", 400);

  const { limited } = await checkAndIncrement(`member_chat_report:${auth.accountId}`, {
    windowMs: 24 * 60 * 60_000,
    max: 20,
  });
  if (limited) return memberError("RATE_LIMITED", 429);

  try {
    const [message, swimmers] = await Promise.all([
      prisma.chatMessage.findUnique({ where: { id }, select: { id: true, thread: { select: chatThreadSelect } } }),
      loadAccountSwimmers(auth.accountId),
    ]);
    if (!message || !familySwimmerForThread(message.thread, swimmers)) return memberError("NOT_FOUND", 404);

    await prisma.chatReport.create({
      data: { messageId: message.id, reporterAccountId: auth.accountId, reason: parsed.data.reason || null },
    });
    return memberJson({ ok: true }, 201);
  } catch (err) {
    logger.error("[members/chat/report] failed:", err);
    return memberError("SERVER_ERROR", 500);
  }
}
