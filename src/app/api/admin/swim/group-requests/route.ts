import { NextRequest, NextResponse } from "next/server";
import { requireAdminSession } from "@/lib/api-auth";
import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { calculateGroupRemainingPlaces, decodeMemberGroupIds } from "@/lib/swim-groups";
import { addSecondaryCounts } from "@/lib/swim-group-directory";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" } as const;

/** Group change requests from the members app. `?status=pending` (default) or `?status=all`. */
export async function GET(request: NextRequest) {
  const { session, error } = await requireAdminSession();
  if (error || !session) return error;

  const status = request.nextUrl.searchParams.get("status") === "all" ? "all" : "pending";

  try {
    const rows = await prisma.swimGroupChangeRequest.findMany({
      where: status === "pending" ? { status: "pending" } : {},
      orderBy: { createdAt: status === "pending" ? "asc" : "desc" },
      take: 100,
      select: {
        id: true,
        kind: true,
        fromGroupId: true,
        toGroupId: true,
        status: true,
        note: true,
        decisionNote: true,
        createdAt: true,
        decidedAt: true,
        account: { select: { phone: true } },
        member: { select: { id: true, swimId: true, fullName: true, category: true, groupId: true, notes: true } },
        toGroup: {
          select: { id: true, name: true, capacity: true, active: true, _count: { select: { swimmers: true } } },
        },
      },
    });

    const currentByRequest = new Map(
      rows.map((r) => [r.id, decodeMemberGroupIds(r.member.notes, r.member.groupId)])
    );
    const groupIds = new Set<string>();
    for (const r of rows) {
      for (const gid of currentByRequest.get(r.id) ?? []) groupIds.add(gid);
      if (r.fromGroupId) groupIds.add(r.fromGroupId);
    }
    const groups =
      groupIds.size > 0
        ? await prisma.swimGroup.findMany({ where: { id: { in: Array.from(groupIds) } }, select: { id: true, name: true } })
        : [];
    const nameById = new Map(groups.map((g) => [g.id, g.name]));

    const targets = await addSecondaryCounts(rows.map((r) => r.toGroup));
    const takenById = new Map(targets.map((g) => [g.id, g._count.swimmers]));

    return NextResponse.json(
      {
        requests: rows.map((r) => ({
          id: r.id,
          kind: r.kind,
          status: r.status,
          note: r.note,
          decisionNote: r.decisionNote,
          createdAt: r.createdAt,
          decidedAt: r.decidedAt,
          requestedByPhone: r.account?.phone ?? null,
          member: { id: r.member.id, swimId: r.member.swimId, fullName: r.member.fullName, category: r.member.category },
          currentGroups: (currentByRequest.get(r.id) ?? []).map((gid) => ({ id: gid, name: nameById.get(gid) ?? gid })),
          fromGroup: r.fromGroupId ? { id: r.fromGroupId, name: nameById.get(r.fromGroupId) ?? r.fromGroupId } : null,
          toGroup: {
            id: r.toGroup.id,
            name: r.toGroup.name,
            active: r.toGroup.active,
            placesLeft: calculateGroupRemainingPlaces(r.toGroup.capacity, takenById.get(r.toGroup.id) ?? 0),
          },
        })),
      },
      { headers: NO_STORE }
    );
  } catch (err) {
    logger.error("[admin/group-requests] GET failed:", err);
    return NextResponse.json({ error: "Failed to load group requests" }, { status: 500, headers: NO_STORE });
  }
}
