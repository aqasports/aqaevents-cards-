import { NextRequest, NextResponse } from "next/server";
import { requireAdminSession } from "@/lib/api-auth";
import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { logAdminAction } from "@/lib/audit";
import { getClientIp } from "@/lib/rate-limit";
import { sendMemberTestPush } from "@/lib/member-push";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" } as const;

/** Sends a test notification to the phones linked to this swimmer and says how many received it. */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { session, error } = await requireAdminSession();
  if (error || !session) return error;
  const { id } = await params;

  try {
    const member = await prisma.swimMember.findUnique({ where: { id }, select: { id: true, swimId: true } });
    if (!member) {
      return NextResponse.json({ error: "Swimmer not found" }, { status: 404, headers: NO_STORE });
    }

    const devices = await sendMemberTestPush(member.id);
    await logAdminAction(
      session.user?.id || null,
      "MEMBER_APP_TEST_PUSH",
      member.id,
      `Test notification for ${member.swimId}: ${devices} phone(s)`,
      getClientIp(request)
    );
    return NextResponse.json({ devices }, { headers: NO_STORE });
  } catch (err) {
    logger.error("[admin/app-access/test-push] failed:", err);
    return NextResponse.json({ error: "Failed to send the test notification" }, { status: 500, headers: NO_STORE });
  }
}
