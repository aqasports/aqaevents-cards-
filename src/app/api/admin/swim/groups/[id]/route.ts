import { NextRequest, NextResponse } from "next/server";
import { requireAdminSession } from "@/lib/api-auth";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { decodeSolidNotes, encodeSolidNotes, decodeMemberGroupIds } from "@/lib/swim-groups";
import { getEffectiveMemberPaymentStatus } from "@/lib/swim-subscription";

export const dynamic = "force-dynamic";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { session, error } = await requireAdminSession();
  if (error || !session) return error;

  const { id } = await params;

  try {
    const group = await prisma.swimGroup.findUnique({
      where: { id },
      include: {
        swimmers: {
          include: {
            card: true,
            payments: {
              select: {
                id: true,
                amount: true,
                notes: true,
                paidAt: true,
              },
              orderBy: { paidAt: "desc" },
            },
          },
          orderBy: { createdAt: "desc" },
        },
      },
    });

    if (!group) {
      return NextResponse.json({ error: "Swim group not found" }, { status: 404 });
    }

    // Find any secondary swimmers whose notes contain [GROUPS:...,id,...]
    const secondarySwimmers = await prisma.swimMember.findMany({
      where: {
        groupId: { not: null },
        notes: { contains: "[GROUPS:" },
      },
      include: {
        card: true,
        payments: {
          select: {
            id: true,
            amount: true,
            notes: true,
            paidAt: true,
          },
          orderBy: { paidAt: "desc" },
        },
      },
      orderBy: { createdAt: "desc" },
    });

    const primaryIds = new Set(group.swimmers.map((s) => s.id));
    const matchingSecondary = secondarySwimmers.filter(
      (m) =>
        !primaryIds.has(m.id) &&
        decodeMemberGroupIds(m.notes, m.groupId).includes(id)
    );

    const allSwimmers = [...group.swimmers, ...matchingSecondary];

    // Compute effective payment status (Starter 25th cut-off rule)
    const now = new Date();
    const swimmersWithEffectiveStatus = allSwimmers.map((s) => {
      const statusInfo = getEffectiveMemberPaymentStatus(s, now);
      return {
        ...s,
        effectivePaymentStatus: statusInfo.effectiveStatus,
        isNextMonthPaid: statusInfo.isNextMonthPaid,
        isAfterCutoff: statusInfo.isAfterCutoff,
      };
    });

    const { isSolid, cleanNotes } = decodeSolidNotes(group.notes);

    let cleanSchedule = group.schedule;
    if (cleanSchedule && /Bassin\s+Olympique|Piscine\s+Olympique/i.test(cleanSchedule)) {
      cleanSchedule = cleanSchedule.replace(/Bassin\s+Olympique|Piscine\s+Olympique/gi, "Azal");
      await prisma.swimGroup.update({
        where: { id },
        data: { schedule: cleanSchedule },
      }).catch(() => {});
    }

    return NextResponse.json({
      ...group,
      schedule: cleanSchedule,
      swimmers: swimmersWithEffectiveStatus,
      isSolid,
      cleanNotes,
    });
  } catch (err: unknown) {
    logger.error("GET admin swim group detail error:", err);
    return NextResponse.json({ error: "Failed to fetch swim group" }, { status: 500 });
  }
}

/** The coach app reads the lead from SwimGroupStaff, which wins over SwimGroup.coachName. */
async function setGroupLead(tx: Prisma.TransactionClient, groupId: string, coachName: string | null) {
  const wanted = coachName?.toLowerCase();
  const coach = wanted
    ? (await tx.coach.findMany({ where: { active: true }, select: { id: true, name: true } })).find(
        (c) => c.name.trim().toLowerCase() === wanted
      )
    : undefined;
  const now = new Date();
  await tx.swimGroupStaff.updateMany({
    where: { groupId, endsOn: null, OR: [{ role: "lead" }, ...(coach ? [{ coachId: coach.id }] : [])] },
    data: { endsOn: now },
  });
  if (coach) {
    await tx.swimGroupStaff.create({ data: { groupId, coachId: coach.id, role: "lead", startsOn: now } });
  }
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { session, error } = await requireAdminSession();
  if (error || !session) return error;

  const { id } = await params;

  try {
    const body = await request.json();
    const { name, category, level, coachName, schedule, capacity, active, notes, isSolid } = body;

    let updatedNotes: string | null | undefined = undefined;
    if (isSolid !== undefined || notes !== undefined) {
      const existing = await prisma.swimGroup.findUnique({
        where: { id },
        select: { notes: true },
      });
      const currentDecoded = decodeSolidNotes(existing?.notes);
      const targetSolid = isSolid !== undefined ? Boolean(isSolid) : currentDecoded.isSolid;
      const targetNotes = notes !== undefined ? notes : currentDecoded.cleanNotes;
      updatedNotes = encodeSolidNotes(targetNotes, targetSolid);
    }

    const newCoachName: string | null | undefined =
      coachName === undefined ? undefined : coachName?.trim() || null;

    const updated = await prisma.$transaction(async (tx) => {
      // The form sends the coach on every save: the staff list only follows a real change.
      if (newCoachName !== undefined) {
        const before = await tx.swimGroup.findUnique({ where: { id }, select: { coachName: true } });
        if (before && (before.coachName?.trim() || null) !== newCoachName) {
          await setGroupLead(tx, id, newCoachName);
        }
      }

      return tx.swimGroup.update({
        where: { id },
        data: {
          ...(name && { name: name.trim() }),
          ...(category && { category }),
          ...(level && { level }),
          ...(newCoachName !== undefined && { coachName: newCoachName }),
          ...(schedule !== undefined && {
            schedule:
              typeof schedule === "string"
                ? schedule.replace(/Bassin\s+Olympique|Piscine\s+Olympique/gi, "Azal")
                : JSON.stringify(schedule).replace(/Bassin\s+Olympique|Piscine\s+Olympique/gi, "Azal"),
          }),
          ...(capacity !== undefined && { capacity: parseInt(capacity, 10) }),
          ...(active !== undefined && { active: Boolean(active) }),
          ...(updatedNotes !== undefined && { notes: updatedNotes }),
        },
      });
    });

    const { isSolid: decodedSolid, cleanNotes } = decodeSolidNotes(updated.notes);

    return NextResponse.json({
      ...updated,
      isSolid: decodedSolid,
      cleanNotes,
    });
  } catch (err: unknown) {
    logger.error("PATCH admin swim group error:", err);
    return NextResponse.json({ error: "Failed to update swim group" }, { status: 500 });
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { session, error } = await requireAdminSession();
  if (error || !session) return error;

  const { id } = await params;

  try {
    // Swimmers who hold this group as a second one only name it in their notes.
    const memberCount = await prisma.swimMember.count({
      where: { OR: [{ groupId: id }, { notes: { contains: id } }] },
    });

    if (memberCount > 0) {
      // Soft-archive if has members
      await prisma.swimGroup.update({
        where: { id },
        data: { active: false },
      });
      return NextResponse.json({ success: true, archived: true });
    }

    await prisma.swimGroup.delete({ where: { id } });
    return NextResponse.json({ success: true, deleted: true });
  } catch (err: unknown) {
    logger.error("DELETE admin swim group error:", err);
    return NextResponse.json({ error: "Failed to delete swim group" }, { status: 500 });
  }
}
