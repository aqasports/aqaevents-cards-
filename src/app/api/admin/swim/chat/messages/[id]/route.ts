import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAdminSession } from "@/lib/api-auth";
import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { logAdminAction } from "@/lib/audit";
import { getClientIp } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" } as const;
const patchSchema = z.object({
  hidden: z.boolean(),
  reason: z.string().trim().max(500).optional(),
});

/** Hide a message from families and coaches (text kept for staff), or show it again. */
export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { session, error } = await requireAdminSession();
  if (error || !session) return error;
  const { id } = await params;

  const parsed = patchSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request" }, { status: 400, headers: NO_STORE });
  const adminId = session.user?.id || null;

  try {
    const updated = await prisma.chatMessage.updateMany({
      // Between coaches, staff act only on messages someone reported.
      where: { id, OR: [{ thread: { kind: { in: ["group", "direct"] } } }, { reports: { some: {} } }] },
      data: parsed.data.hidden
        ? { hiddenAt: new Date(), hiddenByAdminId: adminId, hiddenReason: parsed.data.reason || null }
        : { hiddenAt: null, hiddenByAdminId: null, hiddenReason: null },
    });
    if (updated.count !== 1) return NextResponse.json({ error: "Message not found" }, { status: 404, headers: NO_STORE });

    await logAdminAction(
      adminId,
      parsed.data.hidden ? "CHAT_MESSAGE_HIDDEN" : "CHAT_MESSAGE_SHOWN",
      id,
      parsed.data.reason || null,
      getClientIp(request)
    );
    return NextResponse.json({ ok: true, hidden: parsed.data.hidden }, { headers: NO_STORE });
  } catch (err) {
    logger.error("[admin/chat/message] PATCH failed:", err);
    return NextResponse.json({ error: "Failed to update the message" }, { status: 500, headers: NO_STORE });
  }
}
