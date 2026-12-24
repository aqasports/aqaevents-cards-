import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAdminSession } from "@/lib/api-auth";
import { withMemberLock } from "@/lib/swim-member-lock";
import { logAdminAction } from "@/lib/audit";
import { logger } from "@/lib/logger";
import {
  isStarterFormula,
  getNextMonthDate,
  getLastDayOfSameMonth,
  formatMonthKey,
  formatMonthLabel,
  encodeNextMonthPaidTag,
  getEffectiveMemberPaymentStatus,
  getStarterBillingCycles,
  parseSidePocketBalance,
  encodeSidePocketBalance,
  encodeLinkedEventCard,
  computeSubscriptionEnd,
  getEffectiveSubscriptionStart,
  upgradeCredit,
  upgradeLevels,
} from "@/lib/swim-subscription";
import { appendTermMarker, swimPriceFor, termPaid, usedSidePocket } from "@/lib/swim-billing";
import { resolveMultiGroupFormula } from "@/lib/swim-pricing";
import { decodeMemberGroupIds } from "@/lib/swim-groups";

export const dynamic = "force-dynamic";

const recordSwimPaymentSchema = z.object({
  memberId: z.string().min(1),
  amount: z.coerce.number().int().min(0).max(10_000_000),
  method: z.string().trim().min(1).max(60).optional().default("cash"),
  notes: z.string().trim().max(500).nullable().optional(),
  targetMonth: z.string().trim().regex(/^\d{4}-\d{2}$/).optional(),
  isNextMonth: z.boolean().optional().default(false),
  extendSubscription: z.boolean().optional().default(false),
  action: z.enum([
    "settle",
    "cover_month",
    "upgrade_formula",
    "side_pocket",
    "use_side_pocket",
    "link_event_card",
  ]).optional().default("settle"),
  targetDuration: z.enum(["1m", "3m", "6m", "9m"]).optional(),
  sidePocketAmount: z.coerce.number().int().min(0).max(10_000_000).optional(),
  eventCardCode: z.string().trim().max(100).optional(),
});

export async function POST(request: NextRequest) {
  const { session, error } = await requireAdminSession();
  if (error || !session) return error;

  try {
    const body = await request.json();
    const parsed = recordSwimPaymentSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid payment input (memberId and a positive integer amount are required)" },
        { status: 400 }
      );
    }

    const {
      memberId,
      amount: paymentAmount,
      method,
      notes,
      targetMonth,
      isNextMonth,
      extendSubscription,
      action = "settle",
      targetDuration,
      sidePocketAmount,
      eventCardCode,
    } = parsed.data;

    if (
      (action === "settle" || action === "cover_month") &&
      paymentAmount <= 0
    ) {
      return NextResponse.json(
        { error: "Payment amount must be greater than 0 for settle or cover_month actions" },
        { status: 400 }
      );
    }

    if (action === "side_pocket" && (sidePocketAmount ?? paymentAmount) <= 0) {
      return NextResponse.json(
        { error: "Side pocket deposit amount must be greater than 0" },
        { status: 400 }
      );
    }

    if (action === "use_side_pocket" && (sidePocketAmount ?? 0) <= 0) {
      return NextResponse.json(
        { error: "Side pocket amount to use must be greater than 0" },
        { status: 400 }
      );
    }

    if (action === "link_event_card" && !eventCardCode?.trim()) {
      return NextResponse.json(
        { error: "Event card code is required for link_event_card" },
        { status: 400 }
      );
    }

    const result = await withMemberLock(memberId, async (tx) => {
      const member = await tx.swimMember.findUnique({
        where: { id: memberId },
        include: { payments: true },
      });

      if (!member) {
        return null;
      }

      // Pocket money is not cash: its payment line carries the tag and an amount of 0.
      const pocketUse = action === "use_side_pocket" ? sidePocketAmount ?? 0 : 0;
      const cashAmount = action === "use_side_pocket" ? 0 : paymentAmount;
      const now = new Date();

      // Guard against accidental double-click within 5 seconds for an identical operation
      const fiveSecondsAgo = new Date(now.getTime() - 5000);
      const duplicate = member.payments.find(
        (p) =>
          p.amount === cashAmount &&
          p.method === (method || "cash") &&
          new Date(p.paidAt) >= fiveSecondsAgo &&
          usedSidePocket(p.notes) === pocketUse &&
          /\[SIDE_POCKET_DEPOSIT:/.test(p.notes || "") === (action === "side_pocket") &&
          /\[UPGRADE:/.test(p.notes || "") === (action === "upgrade_formula")
      );
      if (duplicate) {
        return { payment: duplicate, member, deduplicated: true };
      }

      const isStarter = isStarterFormula(member.duration, member.formula);
      const billing = isStarter ? getStarterBillingCycles(member, new Date()) : null;
      const effStatus = getEffectiveMemberPaymentStatus(member);

      let finalPaymentNotes = notes?.trim() || "";
      let newSubscriptionEnd: Date | undefined = undefined;
      let updatedMemberNotes: string = member.notes || "";
      let targetMonthKey: string | undefined = undefined;
      let updatedFormula: string | undefined = undefined;
      let updatedDuration: string | undefined = undefined;
      let updatedPriceDA: number | undefined = undefined;
      let newSubscriptionStart: Date | undefined = undefined;

      // Handle Smart Actions
      if (action === "upgrade_formula" && targetDuration && targetDuration !== "1m") {
        const groupIds = decodeMemberGroupIds(member.notes, member.groupId);
        const groups = groupIds.length
          ? await tx.swimGroup.findMany({
              where: { id: { in: groupIds } },
              select: { level: true, active: true },
            })
          : [];
        const levels = upgradeLevels({ formula: member.formula, groups });
        const plan = upgradeCredit(member, now);
        if (plan.owed.length) {
          const months = plan.owed.map((c) => `${c.monthKey} (${c.debtDA} DA)`).join(", ");
          return { refused: `Settle ${months} before upgrading, or move the subscription start date` };
        }

        const tier = { "3m": "Silver", "6m": "Gold", "9m": "Diamond" }[targetDuration];
        const base = /^(enfants|apnea|apnee)$/i.test(member.category)
          ? member.formula.replace(/starter|silver|gold|diamond|\([^)]*\)/gi, "").trim() || "G10"
          : resolveMultiGroupFormula(levels).formula;
        updatedDuration = targetDuration;
        updatedFormula = `${base} ${tier} (${targetDuration})`;
        updatedPriceDA = swimPriceFor({
          category: member.category,
          levels,
          duration: targetDuration,
          formula: member.formula,
        });
        newSubscriptionEnd = computeSubscriptionEnd(plan.start, targetDuration, undefined, updatedFormula);

        // A monthly swimmer opens a new term: earlier months keep their own money.
        if (isStarter) {
          newSubscriptionStart = plan.start;
          updatedMemberNotes = appendTermMarker(updatedMemberNotes, {
            start: plan.start.toISOString().slice(0, 10),
            priorDA: plan.priorDA,
            previousStart: getEffectiveSubscriptionStart(member.subscriptionStart ?? member.dateOfStart)
              .toISOString()
              .slice(0, 10),
            recordedAt: now.getTime(),
          });
        }

        const upgradeTag = `[UPGRADE:${targetDuration}]`;
        finalPaymentNotes = `${upgradeTag} ${finalPaymentNotes}`.trim();
      } else if (action === "side_pocket") {
        const deposit = sidePocketAmount ?? paymentAmount;
        const currentPocket = parseSidePocketBalance(member.notes);
        updatedMemberNotes = encodeSidePocketBalance(updatedMemberNotes, currentPocket + deposit);
        finalPaymentNotes = `[SIDE_POCKET_DEPOSIT:${deposit}] ${finalPaymentNotes}`.trim();
      } else if (action === "link_event_card" && eventCardCode) {
        updatedMemberNotes = encodeLinkedEventCard(updatedMemberNotes, eventCardCode, paymentAmount);
        finalPaymentNotes = `[AQA_EVENT_CARD:${eventCardCode}] ${finalPaymentNotes}`.trim();
      } else if (action === "cover_month" || isNextMonth || (!action && Boolean(targetMonth))) {
        const resolvedTargetMonth =
          targetMonth || billing?.nextUpcomingMonthKey || effStatus.nextMonthKey;
        const targetDate = new Date(`${resolvedTargetMonth}-01T00:00:00.000Z`);

        targetMonthKey = formatMonthKey(targetDate);
        const tag = `[NEXT_MONTH:${targetMonthKey}]`;
        const monthLabel = formatMonthLabel(targetDate, "fr");

        if (!finalPaymentNotes.includes(tag)) {
          finalPaymentNotes = `${tag} Paiement abonnement mois prochain (${monthLabel}) ${finalPaymentNotes}`.trim();
        }

        // Only a fully paid month (real recorded money for that month, including this
        // payment) may extend the Starter period or write the [NEXT_MONTH_PAID] marker.
        // A partial advance never marks the month as paid.
        if (extendSubscription && isStarter) {
          const monthTariff = member.priceDA > 0 ? member.priceDA : 0;
          const alreadyTaggedForMonth = member.payments.reduce((sum, p) => {
            const pNotes = p.notes || "";
            if (
              !pNotes.includes(`[NEXT_MONTH:${targetMonthKey}]`) &&
              !pNotes.includes(`[MONTH:${targetMonthKey}]`)
            ) {
              return sum;
            }
            const usedMatch = pNotes.match(/\[USED_SIDE_POCKET:([0-9]+)\]/);
            const usedPocket = usedMatch && usedMatch[1] ? parseInt(usedMatch[1], 10) || 0 : 0;
            return sum + p.amount + usedPocket;
          }, 0);
          const monthTotal = alreadyTaggedForMonth + paymentAmount;
          const isMonthFullyPaid = monthTariff > 0 ? monthTotal >= monthTariff : monthTotal > 0;

          if (isMonthFullyPaid) {
            const nextEnd = getLastDayOfSameMonth(targetDate);
            if (!member.subscriptionEnd || nextEnd > new Date(member.subscriptionEnd)) {
              newSubscriptionEnd = nextEnd;
            }
            updatedMemberNotes = encodeNextMonthPaidTag(updatedMemberNotes, targetMonthKey);
          }
        }
      } else {
        // Standard settlement (action === "settle" or "use_side_pocket")
        // Without an explicit targetMonth, settle the OLDEST active month that still has
        // debt. Never silently attribute a payment to next month while an earlier month
        // is unpaid. If nothing is owed, leave the payment untagged (it becomes credit).
        const oldestOwedCycle = billing?.activeCycles.find((c) => c.debtDA > 0);
        const dueKey = targetMonth || oldestOwedCycle?.monthKey;
        if (isStarter && billing && dueKey) {
          const dueDate = new Date(`${dueKey}-01T00:00:00.000Z`);
          const dueLabel = !isNaN(dueDate.getTime())
            ? formatMonthLabel(dueDate, "fr")
            : billing.currentDueMonthLabel;
          targetMonthKey = dueKey;
          const monthTag = `[MONTH:${dueKey}]`;
          if (!finalPaymentNotes.includes(monthTag)) {
            finalPaymentNotes = `${monthTag} Règlement ${dueLabel} ${finalPaymentNotes}`.trim();
          }
        }
      }

      // Handle Side Pocket deduction if specified
      if (action === "use_side_pocket" && sidePocketAmount && sidePocketAmount > 0) {
        const currentPocket = parseSidePocketBalance(member.notes);
        if (sidePocketAmount > currentPocket) {
          throw new Error(`INSUFFICIENT_SIDE_POCKET:${currentPocket}:${sidePocketAmount}`);
        }
        updatedMemberNotes = encodeSidePocketBalance(
          updatedMemberNotes,
          currentPocket - sidePocketAmount
        );
        finalPaymentNotes = `[USED_SIDE_POCKET:${sidePocketAmount}] ${finalPaymentNotes}`.trim();
      }

      // A line is saved whenever money moves, cash or pocket. Other actions only change the swimmer.
      const line = {
        memberId,
        amount: cashAmount,
        method: method || "cash",
        notes: finalPaymentNotes || null,
        paidAt: now,
        createdAt: now,
      };
      const moved = cashAmount > 0 || pocketUse > 0;
      const payment = moved ? await tx.swimPayment.create({ data: line }) : { id: `adj_${now.getTime()}`, ...line };

      const paidForTerm = termPaid([...member.payments, payment], updatedMemberNotes);
      const targetTariff = updatedPriceDA ?? member.priceDA;

      let newStatus = member.paymentStatus;
      if (action === "upgrade_formula") {
        newStatus = paidForTerm >= targetTariff ? "paid" : "partial";
      } else if (action === "side_pocket" || action === "link_event_card") {
        newStatus = member.paymentStatus;
      } else if (isStarter) {
        const updatedBilling = getStarterBillingCycles(
          {
            ...member,
            priceDA: targetTariff,
            notes: updatedMemberNotes,
            payments: [...member.payments, payment],
          },
          new Date()
        );
        newStatus = updatedBilling.effectiveStatus;
        for (const c of updatedBilling.cycles) {
          if (c.status === "paid") {
            const currentEnd =
              newSubscriptionEnd ?? (member.subscriptionEnd ? new Date(member.subscriptionEnd) : null);
            if (!currentEnd || c.lastDay.getTime() > currentEnd.getTime()) {
              newSubscriptionEnd = c.lastDay;
            }
          }
        }
      } else if (action === "cover_month" || isNextMonth || paidForTerm >= targetTariff) {
        newStatus = "paid";
      } else if (paidForTerm > 0) {
        newStatus = "partial";
      }

      const updatedMember = await tx.swimMember.update({
        where: { id: memberId },
        data: {
          paymentStatus: newStatus,
          ...(updatedDuration ? { duration: updatedDuration } : {}),
          ...(updatedFormula ? { formula: updatedFormula } : {}),
          ...(updatedPriceDA !== undefined ? { priceDA: updatedPriceDA } : {}),
          ...(newSubscriptionEnd ? { subscriptionEnd: newSubscriptionEnd } : {}),
          ...(newSubscriptionStart ? { subscriptionStart: newSubscriptionStart } : {}),
          notes: updatedMemberNotes,
        },
        include: { payments: { orderBy: { paidAt: "desc" } }, group: true },
      });

      return {
        payment,
        member: updatedMember,
        deduplicated: false,
        targetMonthKey,
        newSubscriptionEnd,
      };
    });

    if (!result) {
      return NextResponse.json({ error: "Swimmer not found" }, { status: 404 });
    }
    if ("refused" in result) {
      return NextResponse.json({ error: result.refused }, { status: 409 });
    }

    if (!result.deduplicated) {
      const detailSuffix = result.targetMonthKey
        ? ` (Advance payment for next month ${result.targetMonthKey}. Extended end: ${result.newSubscriptionEnd ? result.newSubscriptionEnd.toISOString().split("T")[0] : "unchanged"})`
        : "";
      await logAdminAction(
        session.user.id,
        "RECORD_SWIM_PAYMENT",
        `Swimmer ${result.member.swimId}`,
        `Recorded ${paymentAmount} DA (${method || "cash"}) for ${result.member.fullName}.${detailSuffix} Status: ${result.member.paymentStatus}.`
      ).catch((e) => logger.error("Audit log failed on swim payment:", e));
    }

    return NextResponse.json(
      { payment: result.payment, member: result.member },
      { status: 201 }
    );
  } catch (err: unknown) {
    logger.error("POST record swim payment error:", err);
    if (err instanceof Error && err.message.startsWith("INSUFFICIENT_SIDE_POCKET:")) {
      const [, available, requested] = err.message.split(":");
      return NextResponse.json(
        { error: `Insufficient side pocket balance (available: ${available} DA, requested: ${requested} DA)` },
        { status: 400 }
      );
    }
    return NextResponse.json({ error: "Failed to record swim payment" }, { status: 500 });
  }
}
