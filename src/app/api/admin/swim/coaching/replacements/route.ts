import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireAdminSession } from "@/lib/api-auth";
import { logAdminAction } from "@/lib/audit";
import { logger } from "@/lib/logger";
import { sendCoachPushNotification } from "@/lib/coach-push";

export const dynamic = "force-dynamic";

const replacementSchema = z.object({
  sessionId: z.string(),
  substituteCoachId: z.string(),
  absenceId: z.string().optional(),
  note: z.string().optional(),
  status: z.enum(["proposed", "assigned"]).default("assigned"),
});

export async function POST(req: NextRequest) {
  const { session, error } = await requireAdminSession();
  if (error || !session) return error;

  try {
    const body = await req.json();
    const parsed = replacementSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid replacement data format." },
        { status: 400 }
      );
    }

    const { sessionId, substituteCoachId, absenceId, note, status } = parsed.data;

    const swimSession = await prisma.swimSession.findUnique({
      where: { id: sessionId },
      include: { group: { select: { name: true } } },
    });

    if (!swimSession) {
      return NextResponse.json(
        { error: "Session not found." },
        { status: 404 }
      );
    }

    const replacement = await prisma.$transaction(async (tx) => {
      // One live replacement per session: the new choice takes the place of the earlier ones. A new
      // request leaves a coach who already accepted in charge until it is answered.
      await tx.swimReplacement.updateMany({
        where: {
          sessionId,
          status: { in: status === "assigned" ? ["proposed", "accepted", "assigned"] : ["proposed"] },
        },
        data: { status: "cancelled" },
      });

      const rec = await tx.swimReplacement.create({
        data: {
          sessionId,
          substituteCoachId,
          absenceId: absenceId || null,
          originalCoachId: swimSession.actualCoachId || swimSession.plannedCoachId,
          status,
          note: note || null,
          requestedByAdminId: session.user.id,
          respondedAt: status === "assigned" ? new Date() : null,
        },
      });

      if (status === "assigned") {
        await tx.swimSession.update({
          where: { id: sessionId },
          data: {
            actualCoachId: substituteCoachId,
          },
        });
      }

      return rec;
    });

    const when = `${swimSession.group.name}, ${swimSession.sessionDate.toISOString().split("T")[0]} a ${swimSession.startTime}`;
    await sendCoachPushNotification({
      coachIds: [substituteCoachId],
      title: status === "assigned" ? "Remplacement AQA" : "Demande de remplacement AQA",
      body: status === "assigned" ? `Vous assurez la seance : ${when}.` : `Pouvez-vous assurer la seance : ${when} ?`,
      data: { type: "replacement_requested", replacementId: replacement.id },
    });

    await logAdminAction(
      session.user.id,
      "ADMIN_REPLACEMENT_CREATED",
      sessionId,
      JSON.stringify({ substituteCoachId, status })
    );

    return NextResponse.json({ success: true, replacement });
  } catch (err) {
    logger.error("POST /api/admin/swim/coaching/replacements error:", err);
    return NextResponse.json(
      { error: "Failed to create replacement." },
      { status: 500 }
    );
  }
}
