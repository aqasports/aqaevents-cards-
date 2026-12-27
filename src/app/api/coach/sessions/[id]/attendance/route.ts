import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireCoachSession } from "@/lib/coach-auth";
import { canEditAttendance } from "@/lib/coach-rbac";
import { logAdminAction } from "@/lib/audit";
import {
  aggregateSwimmerCumulativeBilan,
  mergeStrokeBars,
  resolveReviewBadge,
  StrokeBarKey,
  SwimmerStrokeBars,
} from "@/lib/swim-skills";
import {
  HonorBadgeType,
  submitSwimmerHonorNomination,
} from "@/lib/swim-honors";
import { logger } from "@/lib/logger";
import { scheduleMemberProgressPush } from "@/lib/member-push";
import { strokeBarsInputSchema } from "@/lib/coach-contract";

export const dynamic = "force-dynamic";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Requested-With, Accept",
};

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: corsHeaders });
}

const attendanceRecordSchema = z.object({
  memberId: z.string(),
  status: z
    .string()
    .transform((v) => (v.trim().toLowerCase() === "absent" ? "absent" : "present"))
    .pipe(z.enum(["present", "absent"])),
  method: z
    .string()
    .optional()
    .transform((v) => (v?.toLowerCase() === "qr" ? "qr" : "manual")),
  isGuest: z.boolean().default(false),
  guestName: z.string().optional().nullable(),
  note: z.string().optional().nullable(),
  notes: z.string().optional().nullable(),
  clientMutationId: z.string().optional().nullable(),
});

const sessionRatingSchema = z.object({
  rating: z.number().int().min(1).max(5).default(5),
  intensity: z.string().optional().nullable(),
  focus: z.string().optional().nullable(),
  discipline: z.number().int().min(1).max(5).optional().nullable(),
  waterTempC: z.number().optional().nullable(),
  summary: z.string().optional().nullable(),
});

const quickEvolutionSchema = z.object({
  memberId: z.string(),
  bars: strokeBarsInputSchema.optional().nullable(),
  lastTouchedBar: z
    .enum(["basics", "crawl", "backstroke", "breaststroke", "butterfly"])
    .optional()
    .nullable(),
  sessionVolumeMeters: z.number().min(0).max(50000).optional().nullable(),
  volume: z.number().min(0).max(50000).optional().nullable(),
  observation: z.string().optional().nullable(),
  record50m: z.number().min(0).max(1000).optional().nullable(),
  recordApnea: z.number().min(0).max(1000).optional().nullable(),
  weightKg: z.number().min(0).max(300).optional().nullable(),
  heightCm: z.number().min(0).max(260).optional().nullable(),
  wordFromCoach: z.string().optional().nullable(),
  badgeKey: z.string().optional().nullable(),
  honorRequestType: z
    .enum(["swimmer_of_the_month", "swimmer_of_the_year"])
    .optional()
    .nullable(),
  recommendedLevel: z.string().optional().nullable(),
  starScore: z.number().int().min(1).max(5).optional().nullable(),
  note: z.string().optional().nullable(),
});

const attendancePayloadSchema = z.object({
  clientMutationId: z.string().optional().nullable(),
  records: z.array(attendanceRecordSchema),
  closeSession: z.boolean().default(true),
  sessionRating: sessionRatingSchema.optional().nullable(),
  quickEvolutions: z.array(quickEvolutionSchema).optional().nullable(),
});

export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { error, coach, role } = await requireCoachSession(req);
  if (error || !coach) return error;

  const { id: sessionId } = await params;

  try {
    const session = await prisma.swimSession.findUnique({
      where: { id: sessionId },
    });

    if (!session) {
      return NextResponse.json(
        { error: "Session not found." },
        { status: 404, headers: corsHeaders }
      );
    }

    const authCheck = await canEditAttendance(
      { coachId: coach.id, role, coachName: coach.name },
      session
    );

    if (!authCheck.allowed) {
      return NextResponse.json(
        { error: authCheck.reason || "Forbidden" },
        { status: 403, headers: corsHeaders }
      );
    }

    // Never accept evaluating future sessions or sessions before at least 1 hour after session start time
    if (role !== "head_coach") {
      const sessionDateStr = session.sessionDate.toISOString().split("T")[0];
      const [startH, startM] = session.startTime.split(":").map(Number);
      // startTime is Algeria local time (UTC+1, no daylight saving). Build the instant explicitly
      // so the result does not depend on the server time zone (Netlify runs in UTC).
      const hh = String(startH || 0).padStart(2, "0");
      const mm = String(startM || 0).padStart(2, "0");
      const sessionStart = new Date(`${sessionDateStr}T${hh}:${mm}:00+01:00`);
      const oneHourAfterStart = new Date(sessionStart.getTime() + 60 * 60 * 1000);
      const now = new Date();

      if (now < oneHourAfterStart) {
        return NextResponse.json(
          {
            error:
              "L'evaluation de la seance n'est autorisee qu'au moins 1 heure apres le debut de la seance.",
            code: "SESSION_NOT_READY_FOR_EVALUATION",
            unlocksAt: oneHourAfterStart.toISOString(),
          },
          { status: 400, headers: corsHeaders }
        );
      }
    }

    const body = await req.json();
    const parsed = attendancePayloadSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid attendance payload format." },
        { status: 400, headers: corsHeaders }
      );
    }

    // Also protects coaches on an older app, which could close a session whose roster failed to load.
    if (parsed.data.closeSession && parsed.data.records.length === 0) {
      return NextResponse.json(
        { error: "La liste des nageurs est vide : la seance ne peut pas etre cloturee.", code: "EMPTY_ATTENDANCE" },
        { status: 400, headers: corsHeaders }
      );
    }

    const allRecords = parsed.data.records;
    const walkInGuests = allRecords
      .filter((r) => r.memberId.startsWith("guest-"))
      .map((r) => ({
        tempId: r.memberId,
        name: r.guestName || r.note || r.notes || "Nageur Invite",
        status: r.status,
      }));

    // Filter to valid DB member candidates (non-walk-in fake IDs)
    const dbRecords = allRecords.filter((r) => !r.memberId.startsWith("guest-"));
    const candidateMemberIds = Array.from(new Set(dbRecords.map((r) => r.memberId)));
    const existingMembers =
      candidateMemberIds.length > 0
        ? await prisma.swimMember.findMany({
            where: { id: { in: candidateMemberIds } },
            select: { id: true },
          })
        : [];
    const validMemberIdSet = new Set(existingMembers.map((m) => m.id));
    const validRecords = dbRecords.filter((r) => validMemberIdSet.has(r.memberId));

    // A queued save that is sent again must not add the evaluation (and its distance) a second time.
    const batchId = parsed.data.clientMutationId;
    const reviewKey = (memberId: string) => (batchId ? `${batchId}-${memberId}` : null);
    const candidates = (parsed.data.quickEvolutions || []).filter((e) => validMemberIdSet.has(e.memberId));
    const saved =
      batchId && candidates.length > 0
        ? await prisma.swimTechReview.findMany({
            where: { clientMutationId: { in: candidates.map((e) => `${batchId}-${e.memberId}`) } },
            select: { clientMutationId: true },
          })
        : [];
    const savedKeys = new Set(saved.map((r) => r.clientMutationId));
    const quickEvolutions = candidates.filter((e) => !savedKeys.has(reviewKey(e.memberId)));

    // Fetch existing reviews for quickEvolutions members to carry forward stored records & bars
    const evoMemberIds = Array.from(new Set(quickEvolutions.map((e) => e.memberId)));
    const existingEvoReviews =
      evoMemberIds.length > 0
        ? await prisma.swimTechReview.findMany({
            where: { memberId: { in: evoMemberIds } },
            orderBy: { createdAt: "desc" },
            select: {
              memberId: true,
              skills: true,
              metrics: true,
              strengths: true,
            },
          })
        : [];

    const reviewsByMember = new Map<
      string,
      Array<{ skills: string | null; metrics: string | null; strengths: string | null }>
    >();
    for (const r of existingEvoReviews) {
      const list = reviewsByMember.get(r.memberId) || [];
      list.push(r);
      reviewsByMember.set(r.memberId, list);
    }

    // Honor nominations are sent once the session is saved: a refused one must not lose the attendance.
    const honorRequestsToSubmit: Array<{
      honorType: HonorBadgeType;
      memberId: string;
      bars: SwimmerStrokeBars;
      totalDistanceMeters: number;
      record50m: number | null;
      recordApnea: number | null;
      weightKg: number | null;
      heightCm: number | null;
      wordFromCoach: string | null;
      observation: string | null;
    }> = [];

    for (const evo of quickEvolutions) {
      // Only an explicit request counts: badgeKey also carries the badge the swimmer already has.
      const honorType: HonorBadgeType | null = evo.honorRequestType ?? null;

      if (honorType) {
        const cumulative = aggregateSwimmerCumulativeBilan(
          reviewsByMember.get(evo.memberId) || []
        );
        const bars = mergeStrokeBars(cumulative.bars, evo.bars);
        const lastTouchedBar: StrokeBarKey =
          evo.lastTouchedBar || cumulative.lastTouchedBar || "basics";
        const canHaveVolume =
          bars.basics >= 1 &&
          (lastTouchedBar !== "basics" ||
            bars.crawl > 0 ||
            bars.backstroke > 0 ||
            bars.breaststroke > 0 ||
            bars.butterfly > 0);
        const rawVol = evo.sessionVolumeMeters ?? evo.volume ?? null;
        const vol =
          canHaveVolume && rawVol !== null && rawVol > 0 ? Math.round(rawVol) : 0;

        honorRequestsToSubmit.push({
          honorType,
          memberId: evo.memberId,
          bars,
          totalDistanceMeters: cumulative.totalDistanceMeters + vol,
          record50m: evo.record50m ?? cumulative.record50m,
          recordApnea: evo.recordApnea ?? cumulative.recordApnea,
          weightKg: evo.weightKg ?? cumulative.weightKg,
          heightCm: evo.heightCm ?? cumulative.heightCm,
          wordFromCoach:
            evo.wordFromCoach !== undefined
              ? evo.wordFromCoach?.trim() || null
              : cumulative.wordFromCoach,
          observation: evo.observation?.trim() || evo.note?.trim() || null,
        });
      }
    }

    const reviewedMemberIds: string[] = [];

    // Perform upsert inside a single transaction
    await prisma.$transaction(async (tx) => {
      // New rows go in one query; only rows already saved are rewritten one by one.
      const already = new Set(
        (await tx.swimAttendance.findMany({ where: { sessionId }, select: { memberId: true } })).map((a) => a.memberId)
      );
      const rows = new Map(validRecords.map((r) => [r.memberId, r]));
      const fresh = [...rows.values()].filter((r) => !already.has(r.memberId));
      if (fresh.length > 0) {
        await tx.swimAttendance.createMany({
          data: fresh.map((rec) => ({
            sessionId,
            memberId: rec.memberId,
            status: rec.status,
            method: rec.method || "manual",
            isGuest: rec.isGuest,
            note: rec.note ?? rec.notes ?? null,
            clientMutationId: rec.clientMutationId || null,
            markedByCoachId: coach.id,
          })),
        });
      }

      for (const rec of [...rows.values()].filter((r) => already.has(r.memberId))) {
        const finalNote = rec.note ?? rec.notes ?? null;
        await tx.swimAttendance.update({
          where: { sessionId_memberId: { sessionId, memberId: rec.memberId } },
          data: {
            status: rec.status,
            method: rec.method || "manual",
            isGuest: rec.isGuest,
            note: finalNote,
            markedByCoachId: coach.id,
            clientMutationId: rec.clientMutationId || undefined,
          },
        });
      }

      for (const evo of quickEvolutions) {
        const cumulative = aggregateSwimmerCumulativeBilan(
          reviewsByMember.get(evo.memberId) || []
        );
        const bars = mergeStrokeBars(cumulative.bars, evo.bars);

        // A bar brought back to 0 is a change too; all zeros for a new swimmer is not.
        const hasBars =
          Object.values(evo.bars ?? {}).some((v) => (v ?? 0) > 0) ||
          (Object.keys(bars) as StrokeBarKey[]).some((k) => bars[k] !== cumulative.bars[k]);
        const hasBilanData =
          hasBars ||
          (evo.sessionVolumeMeters && evo.sessionVolumeMeters > 0) ||
          (evo.volume && evo.volume > 0) ||
          (evo.observation && evo.observation.trim().length > 0) ||
          (evo.note && evo.note.trim().length > 0) ||
          evo.record50m != null ||
          evo.recordApnea != null ||
          evo.weightKg != null ||
          evo.heightCm != null ||
          (evo.wordFromCoach && evo.wordFromCoach.trim().length > 0) ||
          (evo.badgeKey && evo.badgeKey.trim().length > 0) ||
          evo.honorRequestType != null ||
          (evo.recommendedLevel && evo.recommendedLevel.trim().length > 0) ||
          (evo.starScore && evo.starScore > 0);

        if (!hasBilanData) {
          continue;
        }

        const lastTouchedBar: StrokeBarKey =
          evo.lastTouchedBar || cumulative.lastTouchedBar || "basics";

        const canHaveVolume =
          bars.basics >= 1 &&
          (lastTouchedBar !== "basics" ||
            bars.crawl > 0 ||
            bars.backstroke > 0 ||
            bars.breaststroke > 0 ||
            bars.butterfly > 0);

        const rawVol = evo.sessionVolumeMeters ?? evo.volume ?? null;
        const sessionVolumeMeters =
          canHaveVolume && rawVol !== null && rawVol > 0
            ? Math.round(rawVol)
            : null;

        const record50m = evo.record50m ?? cumulative.record50m ?? null;
        const recordApnea = evo.recordApnea ?? cumulative.recordApnea ?? null;
        const weightKg = evo.weightKg ?? cumulative.weightKg ?? null;
        const heightCm = evo.heightCm ?? cumulative.heightCm ?? null;
        const wordFromCoach =
          evo.wordFromCoach !== undefined
            ? evo.wordFromCoach?.trim() || null
            : cumulative.wordFromCoach;
        const observation =
          evo.observation?.trim() || evo.note?.trim() || null;

        // Stored under its one standard name, whatever language the phone uses.
        const badge = resolveReviewBadge(evo.badgeKey, reviewsByMember.get(evo.memberId) || []);
        const recommendedLevel =
          (evo.badgeKey?.trim() ? null : evo.recommendedLevel?.trim()) || badge?.label || null;

        const totalDistanceMeters =
          cumulative.totalDistanceMeters + (sessionVolumeMeters || 0);

        const skillsPayload = JSON.stringify({
          bars,
          lastTouchedBar,
          ...(evo.starScore ? { water_comfort_immersion: evo.starScore } : {}),
          _meta: {
            bars,
            lastTouchedBar,
            sessionVolumeMeters,
            totalDistanceMeters,
            observation,
            record50m,
            recordApnea,
            weightKg,
            heightCm,
            wordFromCoach,
            awardedBadgeKey: badge?.key ?? null,
            honorRequestType: evo.honorRequestType ?? null,
            recommendedLevel,
            chrono50mFreestyle: record50m,
            maxDistanceMeters: sessionVolumeMeters,
          },
        });

        await tx.swimTechReview.create({
          data: {
            memberId: evo.memberId,
            coachId: coach.id,
            sessionId,
            clientMutationId: reviewKey(evo.memberId),
            kind: "observation",
            skills: skillsPayload,
            strengths: observation || wordFromCoach || null,
            nextGoals: wordFromCoach || null,
            recommendedLevel,
            status: "final",
          },
        });
        reviewedMemberIds.push(evo.memberId);
      }

      if (parsed.data.closeSession) {
        await tx.swimSession.update({
          where: { id: sessionId },
          data: {
            status: "held",
            closedAt: new Date(),
            actualCoachId: coach.id,
          },
        });
      }
    }, { maxWait: 10_000, timeout: 30_000 });

    // The session is saved from here on: a refused or failed nomination must not report a failure.
    let honorRefusedReason: string | null = null;
    for (const hReq of honorRequestsToSubmit) {
      try {
        const res = await submitSwimmerHonorNomination({
          ...hReq,
          coachId: coach.id,
          coachName: coach.name,
        });
        if (!res.allowed) {
          honorRefusedReason =
            res.reason || "Ce badge honorifique est verrouille pour la periode en cours.";
        }
      } catch (err) {
        logger.error("Honor nomination failed after the session was saved:", err);
        honorRefusedReason = "La nomination n'a pas pu etre envoyee.";
      }
    }

    // Tell the families in the members app, after this response is sent.
    for (const memberId of reviewedMemberIds) scheduleMemberProgressPush(memberId);

    if (parsed.data.sessionRating) {
      await logAdminAction(
        null,
        "COACH_SESSION_RATING",
        sessionId,
        JSON.stringify({
          ...parsed.data.sessionRating,
          coachId: coach.id,
          coachName: coach.name,
          walkInGuests,
          ratedAt: new Date().toISOString(),
        })
      );
    }

    await logAdminAction(
      null,
      "COACH_ATTENDANCE_SUBMITTED",
      sessionId,
      JSON.stringify({
        coachId: coach.id,
        recordsCount: validRecords.length,
        walkInGuestsCount: walkInGuests.length,
        quickEvolutionsCount: quickEvolutions.length,
        honorNominationsCount: honorRequestsToSubmit.length,
        hasRating: Boolean(parsed.data.sessionRating),
        sessionId,
      })
    );

    return NextResponse.json(
      {
        success: true,
        recordsCount: validRecords.length,
        walkInGuestsCount: walkInGuests.length,
        quickEvolutionsCount: quickEvolutions.length,
        honorNominationsCount: honorRequestsToSubmit.length,
        honorRefusedReason,
        closed: parsed.data.closeSession,
      },
      { headers: corsHeaders }
    );
  } catch (err) {
    logger.error("PUT /api/coach/sessions/[id]/attendance error:", err);
    return NextResponse.json(
      { error: "Failed to record attendance." },
      { status: 500, headers: corsHeaders }
    );
  }
}
