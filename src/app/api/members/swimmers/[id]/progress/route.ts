import type { NextRequest } from "next/server";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { decodeMemberGroupIds } from "@/lib/swim-groups";
import { buildMemberProgress } from "@/lib/swim-member-progress";
import { memberError, memberJson, requireMemberAuth } from "@/lib/member-auth";

export const dynamic = "force-dynamic";

const groupSelect = { id: true, name: true, level: true, schedule: true } satisfies Prisma.SwimGroupSelect;

const progressMemberSelect = {
  id: true,
  swimId: true,
  fullName: true,
  category: true,
  level: true,
  photoUrl: true,
  groupId: true,
  // Read only to find secondary groups ([GROUPS:...] tag); never returned.
  notes: true,
  group: { select: groupSelect },
  attendances: {
    take: 10,
    orderBy: { markedAt: "desc" },
    select: {
      status: true,
      session: { select: { sessionDate: true, startTime: true, group: { select: { name: true } } } },
    },
  },
  // Coach free text (strengths, improvements, nextGoals) is not even read.
  techReviews: {
    where: { status: { not: "draft" } },
    orderBy: { createdAt: "desc" },
    select: { skills: true, metrics: true, recommendedLevel: true, createdAt: true },
  },
} satisfies Prisma.SwimMemberSelect;

/**
 * Read-only progress of one swimmer linked to the signed-in account.
 * One database round trip (4 parallel queries), plus one for swimmers in several groups.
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
    // The aggregates start with the access check to save a round trip. If the swimmer is not
    // linked to this account, their results are dropped and nothing is returned.
    const [member, attendanceCounts, apneaPresenceCounts, apneaRecordMax] = await Promise.all([
      prisma.swimMember.findFirst({
        where: { id, appAccountLinks: { some: { accountId: auth.accountId } } },
        select: progressMemberSelect,
      }),
      prisma.swimAttendance.groupBy({
        by: ["status"],
        where: { memberId: id },
        _count: { _all: true },
      }),
      prisma.swimApneaPresence.groupBy({
        by: ["status"],
        where: { memberId: id },
        _count: { _all: true },
      }),
      prisma.swimApneaRecord.groupBy({
        by: ["kind"],
        where: { memberId: id },
        _max: { value: true },
      }),
    ]);

    if (!member) return memberError("NOT_FOUND", 404);

    const groupIds = decodeMemberGroupIds(member.notes, member.groupId);
    const extraIds = groupIds.filter((groupId) => groupId !== member.group?.id);
    const extraGroups =
      extraIds.length > 0
        ? await prisma.swimGroup.findMany({ where: { id: { in: extraIds } }, select: groupSelect })
        : [];
    extraGroups.sort((a, b) => extraIds.indexOf(a.id) - extraIds.indexOf(b.id));
    const groups = [...(member.group ? [member.group] : []), ...extraGroups];

    return memberJson(
      buildMemberProgress({
        member,
        groups,
        attendanceCounts,
        apneaPresenceCounts,
        apneaRecordMax,
      })
    );
  } catch (err) {
    logger.error("[members/swimmers/progress] failed:", err);
    return memberError("SERVER_ERROR", 500);
  }
}
