import { NextRequest, NextResponse } from "next/server";
import { requireAdminSession } from "@/lib/api-auth";
import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { generateSwimId, generateSwimToken, generateSwimCardCode } from "@/lib/swim-id";
import {
  calculateSwimPrice,
  resolveMultiGroupFormula,
  SwimCategory,
  SwimDuration,
  SwimFrequency,
} from "@/lib/swim-pricing";
import { parseSwimLeadNotes } from "@/lib/swim-lead-details";
import { decodeMemberGroupIds, encodeMemberGroupIds, encodeDebtInNotes } from "@/lib/swim-groups";
import { recordSwimmerGroupChangeNotification } from "@/lib/swim-coach-notifications";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const { session, error } = await requireAdminSession();
  if (error || !session) return error;

  // Puts the lead back if the swimmer could not be saved.
  let release: (() => Promise<unknown>) | null = null;
  try {
    const body = await request.json();
    const {
      leadId,
      groupId,
      groupIds,
      coachMessage,
      priceDA,
      issueCard,
      cardCode,
      notes,
    } = body;

    if (!leadId) {
      return NextResponse.json({ error: "leadId is required" }, { status: 400 });
    }

    const lead = await prisma.swimLead.findUnique({
      where: { id: leadId },
    });

    if (!lead) {
      return NextResponse.json({ error: "Lead not found" }, { status: 404 });
    }

    const leadDetails = parseSwimLeadNotes(lead.notes);

    // Resolve target group IDs from body or lead demographics
    let targetGroupIds: string[] = [];
    if (Array.isArray(groupIds) && groupIds.length > 0) {
      targetGroupIds = Array.from(
        new Set(groupIds.map((g: unknown) => String(g).trim()).filter(Boolean))
      );
    } else if (groupId && String(groupId).trim()) {
      targetGroupIds = [String(groupId).trim()];
    } else if ((leadDetails.demographics.selectedGroupIds?.length ?? 0) > 0) {
      targetGroupIds = leadDetails.demographics.selectedGroupIds || [];
    }

    const targetGroups =
      targetGroupIds.length > 0
        ? await prisma.swimGroup.findMany({
            where: { id: { in: targetGroupIds } },
          })
        : [];

    // Preserve selection order
    const orderedTargetGroups = targetGroupIds
      .map((id) => targetGroups.find((g) => g.id === id))
      .filter((g): g is NonNullable<typeof g> => Boolean(g));

    const validTargetGroupIds = orderedTargetGroups.map((g) => g.id);

    const category = (lead.category || "homme") as SwimCategory;
    const duration = (lead.duration || "3m") as SwimDuration;

    let formula = lead.formula || "G10";
    if (orderedTargetGroups.length > 0) {
      const resolved = resolveMultiGroupFormula(
        orderedTargetGroups.map((g) => g.level)
      );
      formula = resolved.formula;
    }

    const isAssigned = orderedTargetGroups.length > 0;
    // A price stored on the lead may have come from the website: only an admin's own figure or the tariff.
    const finalPrice =
      priceDA !== undefined && priceDA !== null
        ? parseInt(String(priceDA), 10)
        : isAssigned
        ? calculateSwimPrice({
            category,
            groupTypes: orderedTargetGroups.map((g) => g.level),
            duration,
          })
        : 0;

    // Check if this lead belongs to an existing SwimMember (Old Member flow)
    let existingMember = null;
    if (leadDetails.demographics.memberId) {
      existingMember = await prisma.swimMember.findUnique({
        where: { id: leadDetails.demographics.memberId },
        include: { card: true },
      });
    }
    if (!existingMember && leadDetails.demographics.personalId) {
      const cleanUpper = leadDetails.demographics.personalId.trim().toUpperCase();
      existingMember = await prisma.swimMember.findFirst({
        where: { swimId: { equals: cleanUpper, mode: "insensitive" } },
        include: { card: true },
      });
    }

    // Claim the lead first, so a double click cannot create the swimmer twice.
    const claimed = await prisma.swimLead.updateMany({
      where: { id: leadId, status: { not: "confirmed" } },
      data: { status: "confirmed" },
    });
    if (claimed.count === 0) {
      return NextResponse.json({ error: "This request was already confirmed." }, { status: 409 });
    }
    release = async () => prisma.swimLead.update({ where: { id: leadId }, data: { status: lead.status } });

    if (existingMember) {
      const primaryGroupId =
        validTargetGroupIds[0] || existingMember.groupId || null;
      const updatedNotes =
        validTargetGroupIds.length > 0
          ? encodeMemberGroupIds(existingMember.notes, validTargetGroupIds)
          : existingMember.notes;

      const updatedMember = await prisma.swimMember.update({
        where: { id: existingMember.id },
        data: {
          groupId: primaryGroupId,
          notes: updatedNotes,
          // With no group chosen there is nothing new to bill: keep what the swimmer has.
          ...(validTargetGroupIds.length > 0 ? { formula, duration, priceDA: finalPrice } : {}),
          groupStatus:
            validTargetGroupIds.length > 0
              ? "accepted"
              : existingMember.groupStatus,
          ...(coachMessage !== undefined
            ? { coachMessage: coachMessage || null }
            : {}),
        },
      });

      release = null;

      const prevExistingGroupIds = decodeMemberGroupIds(
        existingMember.notes,
        existingMember.groupId
      );
      const nextExistingGroupIds = decodeMemberGroupIds(
        updatedMember.notes,
        updatedMember.groupId
      );
      if (nextExistingGroupIds.length > 0) {
        await recordSwimmerGroupChangeNotification({
          memberId: updatedMember.id,
          memberName: updatedMember.fullName,
          swimId: updatedMember.swimId,
          previousGroupIds: prevExistingGroupIds,
          nextGroupIds: nextExistingGroupIds,
          isNewlyCreatedMember: false,
          adminId: session.user?.id || null,
        });
      }

      if (issueCard && !existingMember.card) {
        const token = generateSwimToken();
        const code = cardCode?.trim()
          ? cardCode.trim().toUpperCase()
          : generateSwimCardCode();

        await prisma.swimCard.create({
          data: {
            memberId: updatedMember.id,
            publicToken: token,
            cardCode: code,
            status: "active",
          },
        });
      }

      return NextResponse.json(
        {
          member: updatedMember,
          swimId: updatedMember.swimId,
          updatedExisting: true,
        },
        { status: 200 }
      );
    }

    // Generate unique swimId for new member
    let swimId = generateSwimId();
    let collisionCheck = await prisma.swimMember.findUnique({ where: { swimId } });
    while (collisionCheck) {
      swimId = generateSwimId();
      collisionCheck = await prisma.swimMember.findUnique({ where: { swimId } });
    }

    const baseNotes = notes !== undefined ? notes : lead.notes || null;
    let finalNotes =
      validTargetGroupIds.length > 0
        ? encodeMemberGroupIds(baseNotes, validTargetGroupIds)
        : baseNotes;

    if (!isAssigned && finalPrice > 0) {
      finalNotes = encodeDebtInNotes(finalNotes, finalPrice, "Ancien impaye");
    }

    // Create member
    const member = await prisma.swimMember.create({
      data: {
        swimId,
        fullName: lead.fullName,
        phone: lead.phone,
        email: lead.email,
        dateOfStart: new Date(),
        category,
        level: lead.level || "beginner",
        groupId: validTargetGroupIds[0] || null,
        formula,
        duration,
        priceDA: finalPrice,
        coachMessage: coachMessage || null,
        paymentStatus: "unpaid",
        groupStatus: validTargetGroupIds.length > 0 ? "accepted" : "proposed",
        notes: finalNotes,
      },
    });

    release = null;

    if (validTargetGroupIds.length > 0) {
      await recordSwimmerGroupChangeNotification({
        memberId: member.id,
        memberName: member.fullName,
        swimId: member.swimId,
        previousGroupIds: [],
        nextGroupIds: validTargetGroupIds,
        isNewlyCreatedMember: true,
        adminId: session.user?.id || null,
      });
    }

    // Optionally link or create card
    if (issueCard) {
      const token = generateSwimToken();
      const code = cardCode?.trim() ? cardCode.trim().toUpperCase() : generateSwimCardCode();

      await prisma.swimCard.create({
        data: {
          memberId: member.id,
          publicToken: token,
          cardCode: code,
          status: "active",
        },
      });
    }

    return NextResponse.json({ member, swimId, updatedExisting: false }, { status: 201 });
  } catch (err: unknown) {
    await release?.().catch((releaseError) => logger.error("Could not reopen the swim lead:", releaseError));
    logger.error("POST promote swim lead error:", err);
    return NextResponse.json({ error: "Failed to promote lead to member" }, { status: 500 });
  }
}
