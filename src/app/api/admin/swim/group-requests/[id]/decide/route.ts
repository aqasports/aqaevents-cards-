import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAdminSession } from "@/lib/api-auth";
import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { logAdminAction } from "@/lib/audit";
import { getClientIp } from "@/lib/rate-limit";
import { decodeMemberGroupIds } from "@/lib/swim-groups";
import { isRequestApplied } from "@/lib/swim-group-requests";
import { scheduleGroupDecisionPush } from "@/lib/member-push";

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
 * Records staff's answer. "approved" is accepted only once the swimmer's groups really include the
 * change (staff apply it on the swimmer page, with the price check). The family gets a push.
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
    const row = await prisma.swimGroupChangeRequest.findUnique({
      where: { id },
      select: {
        id: true,
        kind: true,
        fromGroupId: true,
        toGroupId: true,
        status: true,
        member: { select: { id: true, swimId: true, groupId: true, notes: true } },
        toGroup: { select: { name: true } },
      },
    });
    if (!row) return fail("Request not found", 404);
    if (row.status !== "pending") return fail("This request is no longer pending", 409);

    if (decision === "approved") {
      const currentGroupIds = decodeMemberGroupIds(row.member.notes, row.member.groupId);
      if (!isRequestApplied(row, currentGroupIds)) {
        return fail("Apply the group change on the swimmer page first, then approve.", 409);
      }
    }

    const adminId = session.user?.id || null;
    const updated = await prisma.swimGroupChangeRequest.updateMany({
      where: { id: row.id, status: "pending" },
      data: { status: decision, decisionNote: note || null, decidedByAdminId: adminId, decidedAt: new Date() },
    });
    if (updated.count !== 1) return fail("This request is no longer pending", 409);

    await logAdminAction(
      adminId,
      decision === "approved" ? "MEMBER_GROUP_REQUEST_APPROVED" : "MEMBER_GROUP_REQUEST_REJECTED",
      row.member.id,
      `${row.kind} to ${row.toGroup.name} for ${row.member.swimId}`,
      getClientIp(request)
    );

    scheduleGroupDecisionPush(row.member.id, decision, row.toGroup.name);
    return NextResponse.json({ ok: true, status: decision }, { headers: NO_STORE });
  } catch (err) {
    logger.error("[admin/group-requests/decide] failed:", err);
    return fail("Failed to record the decision", 500);
  }
}
