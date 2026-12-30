import type { NextRequest } from "next/server";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { memberGroupStatus } from "@/lib/member-home";
import { countSecondaryByGroup, decodeMemberGroupIds } from "@/lib/swim-groups";
import { toGroupOption, toMemberGroupRequest } from "@/lib/swim-group-requests";
import { memberError, memberJson, requireMemberAuth } from "@/lib/member-auth";

export const dynamic = "force-dynamic";

const memberGroupSelect = {
  id: true,
  name: true,
  level: true,
  schedule: true,
  capacity: true,
  category: true,
  active: true,
  _count: { select: { swimmers: true } },
} satisfies Prisma.SwimGroupSelect;

/**
 * Current groups, open groups of the same category with places left, and recent requests.
 * One round trip: active groups are loaded alongside the swimmer (there are only a few dozen).
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = requireMemberAuth(request);
  if (!auth.ok) return auth.response;
  const { id } = await params;
  if (!id || id.length > 64) return memberError("NOT_FOUND", 404);

  try {
    const [member, activeGroups, requests, multiGroup] = await Promise.all([
      prisma.swimMember.findFirst({
        where: { id, appAccountLinks: { some: { accountId: auth.accountId } } },
        // notes is read only to find secondary groups; never returned.
        select: { id: true, category: true, groupId: true, notes: true, groupStatus: true },
      }),
      prisma.swimGroup.findMany({
        where: { active: true },
        orderBy: { name: "asc" },
        select: memberGroupSelect,
      }),
      prisma.swimGroupChangeRequest.findMany({
        where: { memberId: id },
        orderBy: { createdAt: "desc" },
        take: 10,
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
      }),
      prisma.swimMember.findMany({
        where: { groupId: { not: null }, notes: { contains: "[GROUPS:" } },
        select: { groupId: true, notes: true },
      }),
    ]);
    if (!member) return memberError("NOT_FOUND", 404);

    const currentIds = decodeMemberGroupIds(member.notes, member.groupId);
    const byId = new Map(activeGroups.map((g) => [g.id, g]));
    // An archived current group is not in the active list: fetch it only in that rare case.
    const missing = currentIds.filter((gid) => !byId.has(gid));
    if (missing.length > 0) {
      const archived = await prisma.swimGroup.findMany({
        where: { id: { in: missing } },
        select: memberGroupSelect,
      });
      for (const g of archived) byId.set(g.id, g);
    }

    const extra = countSecondaryByGroup(multiGroup);
    const toOption = (g: (typeof activeGroups)[number]) =>
      toGroupOption({ ...g, _count: { swimmers: g._count.swimmers + (extra[g.id] ?? 0) } });

    const current = currentIds
      .map((gid) => byId.get(gid))
      .filter((g): g is NonNullable<typeof g> => Boolean(g))
      .map(toOption);
    const options = activeGroups
      .filter((g) => g.category === member.category && !currentIds.includes(g.id))
      .map(toOption);
    const nameById = new Map(Array.from(byId.values()).map((g) => [g.id, g.name]));

    return memberJson({
      groupStatus: memberGroupStatus(member),
      current,
      options,
      requests: requests.map((r) => toMemberGroupRequest(r, nameById)),
      hasPendingRequest: requests.some((r) => r.status === "pending"),
    });
  } catch (err) {
    logger.error("[members/swimmers/groups] failed:", err);
    return memberError("SERVER_ERROR", 500);
  }
}
