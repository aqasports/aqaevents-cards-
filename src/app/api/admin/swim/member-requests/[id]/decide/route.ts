import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAdminSession } from "@/lib/api-auth";
import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { logAdminAction } from "@/lib/audit";
import { getClientIp } from "@/lib/rate-limit";
import { isMemberRequestApplied, moneyMemberSelect } from "@/lib/member-money";
import { scheduleMemberRequestPush } from "@/lib/member-push";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" } as const;

const decideSchema = z.object({
  decision: z.enum(["approved", "rejected"]),
  note: z.string().trim().max(500).optional(),
});

function fail(message: string, status: number) {
  return NextResponse.json({ error: message }, { status, headers: NO_STORE });
}

/**
 * Records staff's answer. It moves no money: "approved" is accepted only once the payment or the
 * longer plan is really recorded in the ERP. The swimmer gets a notification.
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { session, error } = await requireAdminSession();
  if (error || !session) return error;
  const { id } = await params;

  const parsed = decideSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return fail("Invalid decision", 400);
  const { decision, note } = parsed.data;

  try {
    const row = await prisma.swimMemberRequest.findUnique({
      where: { id },
      select: {
        id: true,
        kind: true,
        amountDA: true,
        targetDuration: true,
        status: true,
        createdAt: true,
        member: { select: moneyMemberSelect },
      },
    });
    if (!row) return fail("Request not found", 404);
    if (row.status !== "pending") return fail("This request is no longer pending", 409);
    if (decision === "approved" && !isMemberRequestApplied(row, row.member)) {
      return fail(
        row.kind === "upgrade" ? "Record the plan change first, then approve." : "Record the payment first, then approve.",
        409
      );
    }

    const adminId = session.user?.id || null;
    const updated = await prisma.swimMemberRequest.updateMany({
      where: { id: row.id, status: "pending" },
      data: { status: decision, decisionNote: note || null, decidedByAdminId: adminId, decidedAt: new Date() },
    });
    if (updated.count !== 1) return fail("This request is no longer pending", 409);

    await logAdminAction(
      adminId,
      decision === "approved" ? "MEMBER_APP_REQUEST_APPROVED" : "MEMBER_APP_REQUEST_REJECTED",
      row.member.id,
      `${row.kind}${row.targetDuration ? ` to ${row.targetDuration}` : ""}, ${row.amountDA} DA, for ${row.member.swimId}`,
      getClientIp(request)
    );
    scheduleMemberRequestPush(row.member.id, row.kind === "upgrade" ? "upgrade" : "payment", decision);
    return NextResponse.json({ ok: true, status: decision }, { headers: NO_STORE });
  } catch (err) {
    logger.error("[admin/member-requests/decide] failed:", err);
    return fail("Failed to record the decision", 500);
  }
}
