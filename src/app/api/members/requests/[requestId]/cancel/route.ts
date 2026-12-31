import type { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { memberError, memberJson, requireMemberAuth } from "@/lib/member-auth";

export const dynamic = "force-dynamic";

/** Cancels a pending payment or plan request of a swimmer linked to this account. One write. */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ requestId: string }> }
) {
  const auth = requireMemberAuth(request);
  if (!auth.ok) return auth.response;
  const { requestId } = await params;
  if (!requestId || requestId.length > 64) return memberError("NOT_FOUND", 404);

  try {
    const cancelled = await prisma.swimMemberRequest.updateMany({
      where: {
        id: requestId,
        status: "pending",
        member: { appAccountLinks: { some: { accountId: auth.accountId } } },
      },
      data: { status: "cancelled", decidedAt: new Date() },
    });
    if (cancelled.count !== 1) return memberError("NOT_FOUND", 404);
    return memberJson({ ok: true });
  } catch (err) {
    logger.error("[members/requests/cancel] failed:", err);
    return memberError("SERVER_ERROR", 500);
  }
}
