import { NextRequest, NextResponse } from "next/server";
import { requireAdminSession } from "@/lib/api-auth";
import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { buildMemberMoney, isMemberRequestApplied, memberRequestSelect, moneyMemberSelect } from "@/lib/member-money";
import { decodeMemberGroupIds } from "@/lib/swim-groups";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" } as const;

/**
 * Payments declared and longer plans asked for in the members app. `?status=pending` (default) or
 * `?status=all`. Each swimmer comes with what the ERP's payment window needs to open.
 */
export async function GET(request: NextRequest) {
  const { session, error } = await requireAdminSession();
  if (error || !session) return error;
  const status = request.nextUrl.searchParams.get("status") === "all" ? "all" : "pending";

  try {
    const rows = await prisma.swimMemberRequest.findMany({
      where: status === "pending" ? { status: "pending" } : {},
      orderBy: { createdAt: status === "pending" ? "asc" : "desc" },
      take: 100,
      select: { ...memberRequestSelect, account: { select: { phone: true } }, member: { select: moneyMemberSelect } },
    });
    const groupIds = new Set(rows.flatMap((r) => decodeMemberGroupIds(r.member.notes, r.member.groupId)));
    const groups =
      groupIds.size > 0
        ? await prisma.swimGroup.findMany({
            where: { id: { in: [...groupIds] } },
            select: { id: true, name: true, level: true, active: true },
          })
        : [];

    return NextResponse.json(
      {
        requests: rows.map(({ account, member, ...r }) => {
          const own = new Set(decodeMemberGroupIds(member.notes, member.groupId));
          return {
            ...r,
            requestedByPhone: account?.phone ?? null,
            leftDA: buildMemberMoney(member)?.leftDA ?? null,
            applied: isMemberRequestApplied(r, member),
            member: { ...member, groups: groups.filter((g) => own.has(g.id)) },
          };
        }),
      },
      { headers: NO_STORE }
    );
  } catch (err) {
    logger.error("[admin/member-requests] GET failed:", err);
    return NextResponse.json({ error: "Failed to load app requests" }, { status: 500, headers: NO_STORE });
  }
}
