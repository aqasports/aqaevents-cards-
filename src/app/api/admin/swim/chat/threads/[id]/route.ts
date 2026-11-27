import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAdminSession } from "@/lib/api-auth";
import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { logAdminAction } from "@/lib/audit";
import { getClientIp } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" } as const;
const patchSchema = z.object({ locked: z.boolean() });

/** Lock (read-only for families) or unlock a team thread. */
export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { session, error } = await requireAdminSession();
  if (error || !session) return error;
  const { id } = await params;

  const parsed = patchSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request" }, { status: 400, headers: NO_STORE });

  try {
    const updated = await prisma.chatThread.updateMany({
      where: { id, kind: "group" },
      data: { isLocked: parsed.data.locked },
    });
    if (updated.count !== 1) {
      return NextResponse.json({ error: "Only team threads can be locked" }, { status: 404, headers: NO_STORE });
    }
    await logAdminAction(
      session.user?.id || null,
      parsed.data.locked ? "CHAT_THREAD_LOCKED" : "CHAT_THREAD_UNLOCKED",
      id,
      null,
      getClientIp(request)
    );
    return NextResponse.json({ ok: true, isLocked: parsed.data.locked }, { headers: NO_STORE });
  } catch (err) {
    logger.error("[admin/chat/thread] PATCH failed:", err);
    return NextResponse.json({ error: "Failed to update the conversation" }, { status: 500, headers: NO_STORE });
  }
}
