import { NextRequest, NextResponse } from "next/server";
import { requireAdminSession } from "@/lib/api-auth";
import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import {
  SwimCallEntry,
  SwimCallRecord,
} from "@/lib/swim-calls";
import {
  updateCallRecords,
} from "@/lib/swim-calls-server";
import { logAdminAction } from "@/lib/audit";
import { encodeMemberGroupIds, decodeMemberGroupIds, renewablePriceDA } from "@/lib/swim-groups";
import { formulaToLevels, swimPriceFor } from "@/lib/swim-billing";
import {
  computeSubscriptionEnd,
  paymentStatusFor,
  planRenewal,
  upgradeLevels,
} from "@/lib/swim-subscription";
import { withMemberLock } from "@/lib/swim-member-lock";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const { session, error } = await requireAdminSession();
  if (error || !session) return error;

  try {
    const body = await request.json();
    const {
      memberId,
      formula,
      duration,
      groupId,
      priceDA,
      dateOfStart,
      startDate,
      notes,
    } = body;

    if (!memberId) {
      return NextResponse.json({ error: "memberId is required" }, { status: 400 });
    }

    const callerName = session.user?.name || session.user?.email || "Staff";

    const outcome = await withMemberLock(memberId, async (tx) => {
      const member = await tx.swimMember.findUnique({
        where: { id: memberId },
        include: { payments: true },
      });

      if (!member) {
        return { status: 404, error: "Swimmer member not found" } as const;
      }

      const now = new Date();
      const chosenStart = dateOfStart || startDate;
      const newStart = chosenStart ? new Date(chosenStart) : now;
      const newFormula: string = formula || member.formula;
      const newDuration: string = duration || member.duration || "3m";

      const currentIds = decodeMemberGroupIds(member.notes, member.groupId);
      // Choosing one of the swimmer's own groups keeps them all.
      const targetGroupIds: string[] =
        groupId === undefined || currentIds.includes(groupId) ? currentIds : groupId ? [groupId] : [];

      const term = planRenewal(member, { start: newStart, duration: newDuration, formula: newFormula }, now);
      if ("error" in term) {
        return { status: 409, error: term.error } as const;
      }

      const unchanged =
        newFormula === member.formula &&
        newDuration === (member.duration || "3m") &&
        targetGroupIds.join() === currentIds.join();
      let newPrice = renewablePriceDA(member);
      const parsedPriceOverride =
        priceDA !== undefined && priceDA !== null && String(priceDA).trim() !== ""
          ? parseInt(String(priceDA), 10)
          : NaN;
      if (!isNaN(parsedPriceOverride) && parsedPriceOverride >= 0) {
        newPrice = parsedPriceOverride;
      } else if (!unchanged || newPrice <= 0) {
        const groups = targetGroupIds.length
          ? await tx.swimGroup.findMany({
              where: { id: { in: targetGroupIds } },
              select: { level: true, active: true },
            })
          : [];
        // A formula staff changed by hand wins over the groups.
        const picked = newFormula !== member.formula ? formulaToLevels(newFormula) : [];
        newPrice = swimPriceFor({
          category: member.category,
          levels: picked.length ? picked : upgradeLevels({ formula: newFormula, groups }),
          duration: newDuration,
          formula: newFormula,
        });
      }

      const dateFormatted = newStart.toLocaleDateString("en-GB");
      const reinscriptionNote = `[Reinscription Confirmed on ${dateFormatted} by ${callerName}]: Formula ${newFormula}, Duration ${newDuration}${notes ? ` | Note: ${notes}` : ""}`;
      const rawNotes = term.notes ? `${term.notes}\n${reinscriptionNote}` : reinscriptionNote;
      const updatedNotes = encodeMemberGroupIds(rawNotes, targetGroupIds);

      const stays =
        member.groupStatus === "accepted" && targetGroupIds.some((id) => currentIds.includes(id));

      const computedSubEnd = computeSubscriptionEnd(
        term.subscriptionStart,
        newDuration,
        undefined,
        newFormula
      );

      const updatedMember = await tx.swimMember.update({
        where: { id: memberId },
        data: {
          subscriptionStart: term.subscriptionStart,
          subscriptionEnd: computedSubEnd,
          formula: newFormula,
          duration: newDuration,
          priceDA: newPrice,
          groupId: targetGroupIds[0] ?? null,
          groupStatus: stays ? "accepted" : groupId ? "proposed" : member.groupStatus,
          paymentStatus: paymentStatusFor(
            {
              ...member,
              formula: newFormula,
              duration: newDuration,
              priceDA: newPrice,
              notes: updatedNotes,
              subscriptionStart: term.subscriptionStart,
            },
            now
          ),
          notes: updatedNotes,
        },
      });

      return { member, updatedMember, newStart: term.subscriptionStart, newEnd: computedSubEnd, newFormula, newDuration, newPrice };
    });

    if ("error" in outcome) {
      return NextResponse.json({ error: outcome.error }, { status: outcome.status });
    }
    const { member, updatedMember, newStart, newEnd, newFormula, newDuration, newPrice } = outcome;

    // The renewal is already saved: a problem with the call log must not report it as failed.
    let record: SwimCallRecord | undefined;
    try {
      const callEntry: SwimCallEntry = {
        id: `entry_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        callerName,
        outcome: "answered_reinscribed",
        observation: `Reinscription confirmed for formula ${newFormula} (${newDuration}).`,
        reinscriptionIntent: "high",
        callbackDate: null,
        calledAt: new Date().toISOString(),
      };

      await updateCallRecords((records) => {
        const current = records[memberId] || {
          id: member.id,
          entityType: "member",
          entityId: member.id,
          swimId: member.swimId,
          fullName: member.fullName,
          phone: member.phone,
          email: member.email,
          category: member.category,
          level: member.level,
          formula: newFormula,
          duration: newDuration,
          dateOfStart: newStart.toISOString(),
          expirationDate: newEnd.toISOString(),
          status: "reinscribed",
          reinscriptionIntent: "high",
          callHistory: [],
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };

        current.status = "reinscribed";
        current.formula = newFormula;
        current.duration = newDuration;
        current.dateOfStart = newStart.toISOString();
        current.expirationDate = newEnd.toISOString();
        current.lastOutcome = "answered_reinscribed";
        current.lastObservation = `Reinscription confirmed for formula ${newFormula} (${newDuration}).`;
        current.callbackDate = null;
        current.callHistory = [callEntry, ...(current.callHistory || [])];
        current.updatedAt = new Date().toISOString();
        records[memberId] = current;
        record = current;
      });
    } catch (err) {
      record = undefined;
      logger.error("Renewal saved, but its call record was not:", err);
    }

    await logAdminAction(
      session.user?.id || null,
      "SWIM_REINSCRIPTION_CONFIRMED",
      `Swimmer:${member.fullName} (${member.swimId})`,
      JSON.stringify({ formula: newFormula, duration: newDuration, priceDA: newPrice })
    );

    return NextResponse.json({ success: true, member: updatedMember, record });
  } catch (err: unknown) {
    logger.error("POST admin swim reinscribe error:", err);
    return NextResponse.json({ error: "Failed to confirm reinscription" }, { status: 500 });
  }
}
