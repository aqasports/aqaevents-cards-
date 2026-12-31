import type { NextRequest } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { checkAndIncrement } from "@/lib/rate-limit";
import { decodeMemberGroupIds } from "@/lib/swim-groups";
import { memberRequestCreateSchema } from "@/lib/member-contract";
import {
  buildMemberMoney,
  buildMemberUpgrade,
  memberRequestSelect,
  moneyMemberSelect,
  toMemberRequest,
} from "@/lib/member-money";
import { memberError, memberJson, readJsonBody, requireMemberAuth } from "@/lib/member-auth";

export const dynamic = "force-dynamic";

/** "I have paid" or "I want this longer plan". Changes no money and no plan: staff do, in the ERP. */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = requireMemberAuth(request);
  if (!auth.ok) return auth.response;
  const { id } = await params;
  if (!id || id.length > 64) return memberError("NOT_FOUND", 404);

  const parsed = memberRequestCreateSchema.safeParse(await readJsonBody(request));
  if (!parsed.success) return memberError("INVALID_REQUEST", 400);
  const draft = parsed.data;

  const { limited } = await checkAndIncrement(`member_request:${auth.accountId}`, {
    windowMs: 24 * 60 * 60_000,
    max: 10,
  });
  if (limited) return memberError("RATE_LIMITED", 429);

  try {
    const [member, pendingCount] = await Promise.all([
      prisma.swimMember.findFirst({
        where: { id, appAccountLinks: { some: { accountId: auth.accountId } } },
        select: moneyMemberSelect,
      }),
      prisma.swimMemberRequest.count({ where: { memberId: id, kind: draft.kind, status: "pending" } }),
    ]);
    if (!member) return memberError("NOT_FOUND", 404);
    if (pendingCount > 0) return memberError("REQUEST_PENDING", 409);

    let amountDA: number;
    if (draft.kind === "payment") {
      const left = buildMemberMoney(member)?.leftDA ?? 0;
      if (left <= 0) return memberError("NOTHING_DUE", 409);
      if (draft.amountDA > left) return memberError("INVALID_REQUEST", 400);
      amountDA = draft.amountDA;
    } else {
      const groups = await prisma.swimGroup.findMany({
        where: { id: { in: decodeMemberGroupIds(member.notes, member.groupId) } },
        select: { id: true, level: true, active: true },
      });
      const upgrade = buildMemberUpgrade({ ...member, groups });
      const option = upgrade.options.find((o) => o.duration === draft.duration);
      if (!option) return memberError("INVALID_REQUEST", 400);
      if (upgrade.settleFirst.length > 0) return memberError("SETTLE_FIRST", 409);
      amountDA = option.leftDA;
    }

    const created = await prisma.swimMemberRequest.create({
      data: {
        memberId: member.id,
        accountId: auth.accountId,
        kind: draft.kind,
        method: draft.method,
        amountDA,
        targetDuration: draft.kind === "upgrade" ? draft.duration : null,
        note: draft.note || null,
      },
      select: memberRequestSelect,
    });
    return memberJson({ request: toMemberRequest(created) }, 201);
  } catch (err) {
    // Two taps at once: the database allows one pending request of each kind.
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      return memberError("REQUEST_PENDING", 409);
    }
    logger.error("[members/swimmers/requests] failed:", err);
    return memberError("SERVER_ERROR", 500);
  }
}
