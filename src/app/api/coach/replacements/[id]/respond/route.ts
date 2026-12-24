import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireCoachSession } from "@/lib/coach-auth";
import { logAdminAction } from "@/lib/audit";
import { sendCoachPushNotification } from "@/lib/coach-push";
import { logger } from "@/lib/logger";

export const dynamic = "force-dynamic";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Requested-With, Accept",
};

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: corsHeaders });
}

const respondSchema = z.object({
  accept: z.boolean(),
});

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { error, coach, role } = await requireCoachSession(req);
  if (error || !coach) return error;

  const { id: replacementId } = await params;

  try {
    const replacement = await prisma.swimReplacement.findUnique({
      where: { id: replacementId },
      include: { session: true },
    });

    if (!replacement) {
      return NextResponse.json(
        { error: "Replacement request not found." },
        { status: 404, headers: corsHeaders }
      );
    }

    if (
      replacement.substituteCoachId &&
      replacement.substituteCoachId !== coach.id &&
      role !== "head_coach"
    ) {
      return NextResponse.json(
        { error: "Forbidden: This request was not addressed to you." },
        { status: 403, headers: corsHeaders }
      );
    }

    if (replacement.originalCoachId === coach.id) {
      return NextResponse.json(
        { error: "You cannot substitute for yourself." },
        { status: 403, headers: corsHeaders }
      );
    }

    const body = await req.json();
    const parsed = respondSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid response format." },
        { status: 400, headers: corsHeaders }
      );
    }

    const isAccepted = parsed.data.accept;

    const answered = await prisma.$transaction(async (tx) => {
      // Only a pending request can be answered; the condition makes a second answer lose.
      const changed = await tx.swimReplacement.updateMany({
        where: { id: replacementId, status: "proposed" },
        data: {
          substituteCoachId: coach.id,
          status: isAccepted ? "accepted" : "declined",
          respondedAt: new Date(),
        },
      });

      if (!changed.count) return false;

      if (isAccepted) {
        await tx.swimSession.update({
          where: { id: replacement.sessionId },
          data: {
            actualCoachId: coach.id,
          },
        });
      }
      return true;
    });

    if (!answered) {
      return NextResponse.json(
        { error: "This request has already been answered." },
        { status: 409, headers: corsHeaders }
      );
    }

    if (replacement.originalCoachId) {
      await sendCoachPushNotification({
        coachIds: [replacement.originalCoachId],
        title: isAccepted ? "Remplacement accepte" : "Remplacement refuse",
        body: isAccepted
          ? `${coach.name} a accepte votre demande de remplacement.`
          : `${coach.name} n'est pas disponible pour ce remplacement.`,
        data: {
          type: "replacement_responded",
          replacementId,
          status: isAccepted ? "accepted" : "declined",
        },
      });
    }

    await logAdminAction(
      null,
      isAccepted ? "COACH_REPLACEMENT_ACCEPTED" : "COACH_REPLACEMENT_DECLINED",
      replacementId,
      JSON.stringify({ coachId: coach.id, sessionId: replacement.sessionId })
    );

    return NextResponse.json(
      {
        success: true,
        status: isAccepted ? "accepted" : "declined",
      },
      { headers: corsHeaders }
    );
  } catch (err) {
    logger.error("POST /api/coach/replacements/[id]/respond error:", err);
    return NextResponse.json(
      { error: "Failed to process replacement response." },
      { status: 500, headers: corsHeaders }
    );
  }
}

