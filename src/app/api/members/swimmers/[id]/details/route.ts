import type { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import type { MemberDetails } from "@/lib/member-contract";
import { buildMemberUpgrade, memberRequestSelect, moneyMemberSelect, toMemberRequest } from "@/lib/member-money";
import { loadApneaProfile } from "@/lib/swim-apnea-profile";
import { decodeMemberGroupIds, extractFirstName, isOldSwimMember } from "@/lib/swim-groups";
import { loadPublicKidsPhysicalProfile } from "@/lib/swim-kids-physical-server";
import { AQA_SWIM_WHATSAPP } from "@/lib/swim-whatsapp";
import { memberError, memberJson, requireMemberAuth } from "@/lib/member-auth";

export const dynamic = "force-dynamic";

/** First names of the swimmer's groups, for existing members only: same rule as the client page. */
async function loadTeammates(
  member: { id: string; level: string },
  groupIds: string[],
  groups: Array<{ id: string; name: string }>
): Promise<MemberDetails["teammates"]> {
  if (!isOldSwimMember(member.level) || groups.length === 0) return [];
  const swimmers = await prisma.swimMember.findMany({
    where: {
      id: { not: member.id },
      OR: [{ groupId: { in: groupIds } }, ...groupIds.map((id) => ({ notes: { contains: id } }))],
    },
    orderBy: { fullName: "asc" },
    select: { fullName: true, groupId: true, notes: true },
  });
  return groups.map((g) => ({
    groupId: g.id,
    groupName: g.name,
    names: swimmers
      .filter((s) => decodeMemberGroupIds(s.notes, s.groupId).includes(g.id))
      .map((s) => extractFirstName(s.fullName))
      .filter(Boolean),
  }));
}

/**
 * The rest of the client page for one linked swimmer: ways to pay, longer plans, requests,
 * teammates, freediving and the child's physical check. Loaded when one of those screens opens.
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
    // Alone and first: a child's health data is not read before access is known.
    const member = await prisma.swimMember.findFirst({
      where: { id, appAccountLinks: { some: { accountId: auth.accountId } } },
      select: moneyMemberSelect,
    });
    if (!member) return memberError("NOT_FOUND", 404);

    const groupIds = decodeMemberGroupIds(member.notes, member.groupId);
    const [groups, rip, requests, apnea, kids] = await Promise.all([
      prisma.swimGroup.findMany({
        where: { id: { in: groupIds } },
        select: { id: true, name: true, level: true, active: true },
      }),
      prisma.platformSetting.findUnique({ where: { key: "swim_baridimob_rip" }, select: { value: true } }),
      prisma.swimMemberRequest.findMany({
        where: { memberId: id },
        orderBy: { createdAt: "desc" },
        take: 10,
        select: memberRequestSelect,
      }),
      loadApneaProfile(id, member.category),
      loadPublicKidsPhysicalProfile(id, member.category),
    ]);
    groups.sort((a, b) => groupIds.indexOf(a.id) - groupIds.indexOf(b.id));

    const latest = kids?.latest ?? null;
    const heights = kids?.evolution.height ?? [];
    const details: MemberDetails = {
      rip: rip?.value.trim() || null,
      whatsapp: AQA_SWIM_WHATSAPP,
      upgrade: buildMemberUpgrade({ ...member, groups }),
      requests: requests.map(toMemberRequest),
      teammates: await loadTeammates(member, groupIds, groups.filter((g) => g.active)),
      freediving: apnea
        ? {
            sessionsTotal: apnea.sessionsTotal,
            sessionsAttended: apnea.sessionsAttended,
            sessionsRemaining: apnea.sessionsRemaining,
            hasFins: apnea.hasFins,
            staticSeconds: apnea.bestStaticSeconds,
            staticGoalSeconds: apnea.staticGoalSeconds,
            staticGoalPercent: apnea.staticGoalPercent,
            dynamicMeters: apnea.bestDynamicMeters,
          }
        : null,
      physical: latest
        ? {
            date: latest.assessment.assessedAt,
            score: latest.evaluation.overallScore,
            heightCm: latest.assessment.heightCm,
            weightKg: latest.assessment.weightKg,
            grownCm:
              heights.length > 1 ? Math.round((heights[heights.length - 1]!.value - heights[0]!.value) * 10) / 10 : null,
            balanceSec: latest.assessment.singleLegBalanceSec,
            coreSec: latest.assessment.coreEnduranceSec,
            advice: latest.assessment.parentAdvice?.trim() || null,
            nextCheckupDate: latest.assessment.nextCheckupDate,
          }
        : null,
    };
    return memberJson(details);
  } catch (err) {
    logger.error("[members/swimmers/details] failed:", err);
    return memberError("SERVER_ERROR", 500);
  }
}
