import type { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { checkAndIncrement } from "@/lib/rate-limit";
import { decodeMemberGroupIds } from "@/lib/swim-groups";
import { memberGroupRequestCreateSchema } from "@/lib/member-contract";
import {
  resolveFromGroupId,
  toMemberGroupRequest,
  validateGroupRequest,
} from "@/lib/swim-group-requests";
import { memberError, memberJson, readJsonBody, requireMemberAuth } from "@/lib/member-auth";

export const dynamic = "force-dynamic";

/** A family asks to move to another group, or to add one. Staff decide in the ERP. */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = requireMemberAuth(request);
  if (!auth.ok) return auth.response;
  const { id } = await params;
  if (!id || id.length > 64) return memberError("NOT_FOUND", 404);

  const parsed = memberGroupRequestCreateSchema.safeParse(await readJsonBody(request));
  if (!parsed.success) return memberError("INVALID_REQUEST", 400);
  const draft = parsed.data;

  const { limited } = await checkAndIncrement(`member_group_request:${auth.accountId}`, {
    windowMs: 24 * 60 * 60_000,
    max: 10,
  });
  if (limited) return memberError("RATE_LIMITED", 429);

  try {
    const [member, target, pendingCount] = await Promise.all([
      prisma.swimMember.findFirst({
        where: { id, appAccountLinks: { some: { accountId: auth.accountId } } },
        select: { id: true, category: true, groupId: true, notes: true },
      }),
      prisma.swimGroup.findUnique({
        where: { id: draft.toGroupId },
        select: { id: true, name: true, active: true, category: true },
      }),
      prisma.swimGroupChangeRequest.count({ where: { memberId: id, status: "pending" } }),
    ]);
    if (!member) return memberError("NOT_FOUND", 404);

    const currentGroupIds = decodeMemberGroupIds(member.notes, member.groupId);
    const ruleError = validateGroupRequest({
      draft,
      currentGroupIds,
      memberCategory: member.category,
      target,
      hasPendingRequest: pendingCount > 0,
    });
    if (ruleError) {
      return memberError(ruleError, ruleError === "REQUEST_PENDING" ? 409 : 400);
    }

    const fromGroupId = resolveFromGroupId(draft, currentGroupIds);
    const created = await prisma.swimGroupChangeRequest.create({
      data: {
        memberId: member.id,
        accountId: auth.accountId,
        kind: draft.kind,
        fromGroupId,
        toGroupId: draft.toGroupId,
        note: draft.note || null,
      },
      select: {
        id: true,
        kind: true,
        fromGroupId: true,
        status: true,
        note: true,
        decisionNote: true,
        createdAt: true,
        decidedAt: true,
        toGroupId: true,
        toGroup: { select: { name: true } },
      },
    });

    // The group being left is a current group, so its name is already known to the app; the
    // reply only needs the target name, which the created row carries.
    return memberJson({ request: toMemberGroupRequest(created, new Map()) }, 201);
  } catch (err) {
    logger.error("[members/swimmers/group-requests] failed:", err);
    return memberError("SERVER_ERROR", 500);
  }
}
