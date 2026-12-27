import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireCoachSession } from "@/lib/coach-auth";
import { canManageTechReview, resolveCoachGroupIds } from "@/lib/coach-rbac";
import {
  AQA_BIOMECHANICAL_DOMAINS,
  AQA_HONOR_BADGES,
  AQA_STROKE_BAR_DEFS,
  AQA_SUIVI_BADGES,
  AQA_SUIVI_STAGES,
  getSkillsForCategory,
  SWIM_SKILLS_CATALOG_V1,
} from "@/lib/swim-skills";
import {
  buildSkillLabelLookup,
  shapeTechReview,
  summarizeTechReviews,
} from "@/lib/swim-member-progress";
import { getCurrentHonorLockStatus } from "@/lib/swim-honors";
import { decodeMemberGroupIds } from "@/lib/swim-groups";
import {
  computeIsNewClientSwimmer,
  getMovedSwimmerIds,
  getNewClientSwimmerIds,
} from "@/lib/swim-coach-notifications";
import { logger } from "@/lib/logger";
import { withGroupNames } from "@/lib/swim-group-directory";

export const dynamic = "force-dynamic";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Requested-With, Accept",
};

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: corsHeaders });
}

function normalizeBinaryAttendanceStatus(rawStatus: string): "PRESENT" | "ABSENT" {
  const norm = (rawStatus || "").trim().toLowerCase();
  if (norm === "present" || norm === "late") {
    return "PRESENT";
  }
  return "ABSENT";
}

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { error, coach, role } = await requireCoachSession(req);
  if (error || !coach) return error;

  const { id: memberId } = await params;

  try {
    const [member, honorLockStatus, editAuth, movedMemberIds, newClientMemberIds, attendanceCounts] =
      await Promise.all([
        prisma.swimMember.findUnique({
          where: { id: memberId },
          include: {
            card: { select: { cardCode: true, status: true } },
            group: { select: { id: true, name: true, category: true, level: true } },
            attendances: {
              take: 50,
              orderBy: { markedAt: "desc" },
              include: {
                session: {
                  select: { sessionDate: true, startTime: true },
                },
              },
            },
            techReviews: {
              orderBy: { createdAt: "desc" },
              include: {
                coach: { select: { id: true, name: true } },
              },
            },
          },
        }),
        getCurrentHonorLockStatus(),
        canManageTechReview(
          { coachId: coach.id, role, coachName: coach.name },
          memberId
        ),
        getMovedSwimmerIds([memberId]),
        getNewClientSwimmerIds([memberId]),
        // Counts cover the whole history, as in the members app; the list above stops at 50.
        prisma.swimAttendance.groupBy({ by: ["status"], where: { memberId }, _count: { _all: true } }),
      ]);

    if (!member) {
      return NextResponse.json(
        { error: "Swimmer not found." },
        { status: 404, headers: corsHeaders }
      );
    }

    // Coaches and assistants open only swimmers of their own groups.
    if (role !== "head_coach") {
      const groupIds = await resolveCoachGroupIds({ coachId: coach.id, role, coachName: coach.name });
      if (!decodeMemberGroupIds(member.notes, member.groupId).some((gid) => groupIds.includes(gid))) {
        return NextResponse.json(
          { error: "Swimmer is not enrolled in your training groups." },
          { status: 403, headers: corsHeaders }
        );
      }
    }

    const canEdit = editAuth.allowed;

    const skillLabelMap = buildSkillLabelLookup(member.category);

    // Strictly Binary Attendance (PRESENT vs ABSENT only)
    const binaryAttendances = member.attendances.map((a) => {
      const binaryStatus = normalizeBinaryAttendanceStatus(a.status);
      return {
        id: a.id,
        date: a.session.sessionDate.toISOString().split("T")[0],
        time: a.session.startTime,
        status: binaryStatus,
        rawStatus: binaryStatus.toLowerCase(),
        method: a.method,
        note: a.note,
      };
    });

    let presentCount = 0;
    let absentCount = 0;
    for (const row of attendanceCounts) {
      if (normalizeBinaryAttendanceStatus(row.status) === "PRESENT") presentCount += row._count._all;
      else absentCount += row._count._all;
    }
    const totalAtt = presentCount + absentCount;
    const attendanceRate =
      totalAtt > 0 ? Math.round((presentCount / totalAtt) * 100) : 100;

    const shapedReviews = member.techReviews.map((r) =>
      shapeTechReview(r, { skillLabelMap, memberLevel: member.level })
    );

    const { progression, cumulativeBilan, unlockedBadges, earnedBadges } =
      summarizeTechReviews(shapedReviews);

    const latestRecommendedLevel =
      progression.meta.recommendedLevel ||
      shapedReviews[0]?.recommendedLevel ||
      member.level;

    const mergedLatestMeta = {
      ...progression.meta,
      bars: cumulativeBilan.bars,
      lastTouchedBar: cumulativeBilan.lastTouchedBar,
      totalDistanceMeters: cumulativeBilan.totalDistanceMeters,
      lastSessionVolumeMeters: cumulativeBilan.lastSessionVolumeMeters,
      record50m: cumulativeBilan.record50m,
      recordApnea: cumulativeBilan.recordApnea,
      weightKg: cumulativeBilan.weightKg,
      heightCm: cumulativeBilan.heightCm,
      wordFromCoach: cumulativeBilan.wordFromCoach,
      observation: cumulativeBilan.latestObservation,
    };
    const assignedGroupIds = decodeMemberGroupIds(member.notes, member.groupId);
    const isMultiGroup = assignedGroupIds.length > 1;
    const isNewClient = computeIsNewClientSwimmer({
      memberId: member.id,
      level: member.level,
      totalAttendances: totalAtt,
      isMultiGroup,
      movedMemberIds,
      newClientMemberIds,
    });

    return NextResponse.json(
      {
        member: {
          id: member.id,
          swimId: member.swimId,
          fullName: member.fullName,
          phone: role === "assistant" ? null : member.phone,
          category: member.category,
          level: latestRecommendedLevel,
          baseLevel: member.level,
          formula: member.formula,
          duration: member.duration,
          cardCode: member.card?.cardCode ?? null,
          groupId: member.group?.id ?? member.groupId ?? null,
          groupName: (await withGroupNames([member]))[0].groupNames ?? "Non assigne",
          subscriptionStart: member.subscriptionStart,
          subscriptionEnd: member.subscriptionEnd,
          paymentStatus: member.paymentStatus,
          isNewClient,
          isMultiGroup,
          totalPresences: presentCount,
          totalAbsences: absentCount,
          attendanceRate,
          reviewCount: shapedReviews.length,
          avgSkillScore: progression.avgSkillScore,
          categoryAverages: progression.categoryAverages,
          bars: cumulativeBilan.bars,
          lastTouchedBar: cumulativeBilan.lastTouchedBar,
          totalDistanceMeters: cumulativeBilan.totalDistanceMeters,
          lastSessionVolumeMeters: cumulativeBilan.lastSessionVolumeMeters,
          record50m: cumulativeBilan.record50m,
          recordApnea: cumulativeBilan.recordApnea,
          weightKg: cumulativeBilan.weightKg,
          heightCm: cumulativeBilan.heightCm,
          wordFromCoach: cumulativeBilan.wordFromCoach,
          latestObservation: cumulativeBilan.latestObservation,
          badgeKey: progression.badgeKey,
          badgeLabel: progression.badgeLabel,
          badgeLabelEn: progression.badgeLabelEn,
          badgeLabelAr: progression.badgeLabelAr,
          badgeAsset: progression.badgeAsset,
          stageKey: progression.stageKey,
          stageLabel: progression.stageLabel,
          stageLabelEn: progression.stageLabelEn,
          stageLabelAr: progression.stageLabelAr,
          stageAsset: progression.stageAsset,
          unlockedBadges,
          latestMeta: mergedLatestMeta,
        },
        bars: cumulativeBilan.bars,
        lastTouchedBar: cumulativeBilan.lastTouchedBar,
        totalDistanceMeters: cumulativeBilan.totalDistanceMeters,
        bilan: cumulativeBilan,
        honorLockStatus,
        honorBadges: AQA_HONOR_BADGES,
        strokeBarDefs: AQA_STROKE_BAR_DEFS,
        stageKey: progression.stageKey,
        stageLabel: progression.stageLabel,
        stageAsset: progression.stageAsset,
        badgeKey: progression.badgeKey,
        badgeLabel: progression.badgeLabel,
        badgeAsset: progression.badgeAsset,
        unlockedBadges,
        categoryAverages: progression.categoryAverages,
        latestMeta: mergedLatestMeta,
        currentGroup: member.group
          ? {
              id: member.group.id,
              name: member.group.name,
              category: member.group.category,
              level: member.group.level,
            }
          : null,
        canEdit,
        isViewOnly: !canEdit,
        allStages: AQA_SUIVI_STAGES,
        allBadges: AQA_SUIVI_BADGES,
        progressionBadges: AQA_SUIVI_BADGES,
        earnedBadges,
        biomechanicalDomains: AQA_BIOMECHANICAL_DOMAINS,
        skillsCatalog: SWIM_SKILLS_CATALOG_V1,
        categorySkillsCatalog: getSkillsForCategory(member.category),
        attendanceSummary: {
          present: presentCount,
          absent: absentCount,
          total: totalAtt,
          attendanceRate,
        },
        recentAttendances: binaryAttendances,
        techReviews: shapedReviews,
        reviews: shapedReviews,
      },
      { headers: corsHeaders }
    );
  } catch (err) {
    logger.error("GET /api/coach/members/[id] error:", err);
    return NextResponse.json(
      { error: "Failed to load swimmer profile." },
      { status: 500, headers: corsHeaders }
    );
  }
}
