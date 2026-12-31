import type { NextRequest } from "next/server";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { algiersToday, buildMemberCard, memberGroupStatus, upcomingSessions } from "@/lib/member-home";
import { buildMemberMoney, memberRequestSelect, moneyStatus, toMemberRequest } from "@/lib/member-money";
import { decodeMemberGroupIds } from "@/lib/swim-groups";
import { buildMemberProgress } from "@/lib/swim-member-progress";
import { getEffectiveSubscriptionEnd, getEffectiveSubscriptionStart } from "@/lib/swim-subscription";
import { memberError, memberJson, requireMemberAuth } from "@/lib/member-auth";

export const dynamic = "force-dynamic";

const groupSelect = {
  id: true,
  name: true,
  level: true,
  schedule: true,
  active: true,
  coachName: true,
  staff: { where: { endsOn: null }, select: { coachId: true, role: true } },
} satisfies Prisma.SwimGroupSelect;

const cancelledSelect = { groupId: true, sessionDate: true, startTime: true } satisfies Prisma.SwimSessionSelect;

const progressMemberSelect = {
  id: true,
  swimId: true,
  fullName: true,
  category: true,
  level: true,
  photoUrl: true,
  groupId: true,
  groupStatus: true,
  // Read only for secondary groups ([GROUPS:...] tag), the card's plan and the payment rules; never returned.
  notes: true,
  formula: true,
  duration: true,
  priceDA: true,
  paymentStatus: true,
  dateOfStart: true,
  subscriptionStart: true,
  subscriptionEnd: true,
  group: { select: groupSelect },
  apneaPacks: { select: { sessionsTotal: true, priceDA: true, withFins: true } },
  attendances: {
    take: 12,
    orderBy: [{ session: { sessionDate: "desc" } }, { session: { startTime: "desc" } }],
    select: {
      status: true,
      session: { select: { sessionDate: true, startTime: true, group: { select: { name: true } } } },
    },
  },
  // The coach's private text (strengths, improvements, nextGoals) is not even read.
  techReviews: {
    where: { status: { not: "draft" } },
    orderBy: { createdAt: "desc" },
    select: { skills: true, metrics: true, recommendedLevel: true, createdAt: true, coachId: true },
  },
} satisfies Prisma.SwimMemberSelect;

/**
 * Read-only progress of one swimmer linked to the signed-in account, with the sessions to come and
 * the AQA card and what is paid and left to pay, so Home, Suivi and Cartes share one request.
 * One database round trip (9 parallel queries), plus one for swimmers in several groups.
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
    const cancelledWhere = { status: "cancelled", sessionDate: { gte: algiersToday() } };
    const [
      member,
      attendanceCounts,
      apneaPresenceCounts,
      apneaRecordMax,
      card,
      payments,
      cancelled,
      coaches,
      pendingRequests,
    ] = await Promise.all([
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
      prisma.swimCard.findUnique({ where: { memberId: id }, select: { publicToken: true, status: true } }),
      prisma.swimPayment.findMany({
        where: { memberId: id },
        orderBy: { paidAt: "desc" },
        select: { id: true, amount: true, method: true, notes: true, paidAt: true },
      }),
      prisma.swimSession.findMany({
        where: { ...cancelledWhere, group: { swimmers: { some: { id } } } },
        select: cancelledSelect,
      }),
      prisma.coach.findMany({ where: { active: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
      prisma.swimMemberRequest.findMany({
        where: { memberId: id, status: "pending" },
        select: memberRequestSelect,
      }),
    ]);

    if (!member) return memberError("NOT_FOUND", 404);

    const groupIds = decodeMemberGroupIds(member.notes, member.groupId);
    const extraIds = groupIds.filter((groupId) => groupId !== member.group?.id);
    const [extraGroups, extraCancelled] =
      extraIds.length > 0
        ? await Promise.all([
            prisma.swimGroup.findMany({ where: { id: { in: extraIds } }, select: groupSelect }),
            prisma.swimSession.findMany({
              where: { ...cancelledWhere, groupId: { in: extraIds } },
              select: cancelledSelect,
            }),
          ])
        : [[], []];
    extraGroups.sort((a, b) => extraIds.indexOf(a.id) - extraIds.indexOf(b.id));
    const groups = [...(member.group ? [member.group] : []), ...extraGroups];

    const groupStatus = memberGroupStatus(member);
    const money = buildMemberMoney({ ...member, payments });
    const memberCard = await buildMemberCard({ ...member, payments }, card);
    // Freediving is paid by pack, which the card's own rule does not know.
    if (money && member.apneaPacks.length > 0) memberCard.paymentStatus = moneyStatus(money);
    return memberJson({
      ...buildMemberProgress({
        member,
        groups,
        attendanceCounts,
        apneaPresenceCounts,
        apneaRecordMax,
        coaches,
      }),
      groupStatus,
      // A family that declined its group is no longer expected at its sessions.
      upcoming:
        groupStatus === "rejected"
          ? []
          : upcomingSessions({ groups, cancelled: [...cancelled, ...extraCancelled], coaches }),
      card: memberCard,
      money,
      subscription: memberCard.validUntil
        ? {
            start: (member.subscriptionStart ?? getEffectiveSubscriptionStart(member.dateOfStart)).toISOString().slice(0, 10),
            end: getEffectiveSubscriptionEnd(member).toISOString().slice(0, 10),
          }
        : null,
      pendingRequests: pendingRequests.map(toMemberRequest),
    });
  } catch (err) {
    logger.error("[members/swimmers/progress] failed:", err);
    return memberError("SERVER_ERROR", 500);
  }
}
