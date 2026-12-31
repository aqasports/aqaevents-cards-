import { NextRequest, NextResponse } from "next/server";
import { termPaid } from "@/lib/swim-billing";
import { requireAdminSession } from "@/lib/api-auth";
import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { logAdminAction } from "@/lib/audit";
import { withMemberLock } from "@/lib/swim-member-lock";
import {
  getEffectiveSubscriptionStart,
  getEffectiveSubscriptionEnd,
  computeSubscriptionEnd,
  subscriptionDaysLeft,
  getSubscriptionStatus,
  isSubscriptionExpiringSoon,
  paymentStatusFor,
} from "@/lib/swim-subscription";
import { getMemberPaymentSituation } from "@/lib/swim-groups";
import { z } from "zod";
import { withGroupNames } from "@/lib/swim-group-directory";

export const dynamic = "force-dynamic";

// ─── GET /api/admin/swim/subscriptions ───────────────────────────────────────
// Returns all members enriched with payment and subscription summary data.

export async function GET(request: NextRequest) {
  const { session, error } = await requireAdminSession();
  if (error || !session) return error;

  const { searchParams } = new URL(request.url);
  const paymentFilter = searchParams.get("paymentStatus");
  const expiringOnly = searchParams.get("expiring") === "true";
  const q = searchParams.get("q")?.trim();

  try {
    const where: Record<string, unknown> = {};
    if (q) {
      where.OR = [
        { fullName: { contains: q, mode: "insensitive" } },
        { phone: { contains: q } },
        { swimId: { contains: q, mode: "insensitive" } },
      ];
    }
    const members = await prisma.swimMember.findMany({
      where,
      orderBy: { createdAt: "desc" },
      include: {
        payments: { orderBy: { paidAt: "desc" } },
        group: { select: { id: true, name: true, coachName: true, schedule: true } },
      },
    });

    const enriched = (await withGroupNames(members)).map((m) => {
      // Compute subscription dates on the fly if not stored
      const subStart = m.subscriptionStart
        ? m.subscriptionStart
        : getEffectiveSubscriptionStart(m.dateOfStart);
      const subEnd = getEffectiveSubscriptionEnd(m);

      const situation = getMemberPaymentSituation({
        ...m,
        subscriptionEnd: subEnd,
      });
      const totalPaid = situation.totalPaid;
      const debt = situation.debt;
      const effectivePaymentStatus = situation.isAssigned
        ? situation.effectivePaymentStatus
        : m.paymentStatus;

      const daysLeft = subscriptionDaysLeft(subEnd);
      const subStatus = getSubscriptionStatus(subEnd);
      const expiringSoon = isSubscriptionExpiringSoon(subEnd, 14);

      return {
        ...m,
        paymentStatus: effectivePaymentStatus,
        originalPaymentStatus: m.paymentStatus,
        effectivePaymentStatus: situation.effectivePaymentStatus,
        isAfterCutoff: situation.isAfterCutoff,
        isNextMonthPaid: situation.isNextMonthPaid,
        priceDA: situation.effectivePriceDA,
        totalPaid,
        debt,
        isAssigned: situation.isAssigned,
        isLinkedToPayment: situation.isLinkedToPayment,
        isDebtOnly: situation.isDebtOnly,
        debtDetails: situation.debtDetails,
        subscriptionStart: subStart,
        subscriptionEnd: subEnd,
        daysLeft,
        subStatus,
        expiringSoon,
      };
    });

    const byPayment =
      paymentFilter && paymentFilter !== "all"
        ? enriched.filter((m) => m.paymentStatus === paymentFilter)
        : enriched;

    const filtered = expiringOnly
      ? byPayment.filter((m) => m.expiringSoon)
      : byPayment;

    return NextResponse.json(filtered);
  } catch (err: unknown) {
    logger.error("GET admin swim subscriptions error:", err);
    return NextResponse.json({ error: "Failed to fetch subscriptions" }, { status: 500 });
  }
}

// ─── PATCH /api/admin/swim/subscriptions ─────────────────────────────────────
// Allows admin to override subscriptionStart for a member (recomputes subscriptionEnd).

const PatchSchema = z.object({
  memberId: z.string().min(1),
  subscriptionStart: z.string().min(1), // ISO date string
  subscriptionEnd: z.string().optional(),
});

export async function PATCH(request: NextRequest) {
  const { session, error } = await requireAdminSession();
  if (error || !session) return error;

  try {
    const body = await request.json();
    const parsed = PatchSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "memberId and subscriptionStart (ISO date) are required" },
        { status: 400 }
      );
    }

    const { memberId, subscriptionStart: rawStart, subscriptionEnd: rawEnd } = parsed.data;

    const outcome = await withMemberLock(memberId, async (tx) => {
      const member = await tx.swimMember.findUnique({
        where: { id: memberId },
        include: { payments: true },
      });
      if (!member) return null;

      const effectiveStart = getEffectiveSubscriptionStart(new Date(rawStart));
      const effectiveEnd = rawEnd
        ? new Date(rawEnd)
        : computeSubscriptionEnd(effectiveStart, member.duration, undefined, member.formula);

      const nextStatus = paymentStatusFor({
        ...member,
        subscriptionStart: effectiveStart,
        subscriptionEnd: effectiveEnd,
      });

      const updated = await tx.swimMember.update({
        where: { id: memberId },
        data: {
          subscriptionStart: effectiveStart,
          subscriptionEnd: effectiveEnd,
          paymentStatus: nextStatus,
        },
        include: {
          payments: { orderBy: { paidAt: "desc" } },
          group: { select: { id: true, name: true, coachName: true, schedule: true } },
        },
      });

      return { updated, effectiveStart, effectiveEnd };
    });

    if (!outcome) {
      return NextResponse.json({ error: "Member not found" }, { status: 404 });
    }

    const { updated, effectiveStart, effectiveEnd } = outcome;

    await logAdminAction(
      session.user.id,
      "UPDATE_SWIM_SUBSCRIPTION_DATES",
      `Swimmer ${updated.swimId}`,
      `Updated subscription period for ${updated.fullName}: ${effectiveStart.toISOString().slice(0, 10)} -> ${effectiveEnd.toISOString().slice(0, 10)}.`
    ).catch((e) => logger.error("Audit log failed on subscription date update:", e));

    const totalPaid = termPaid(updated.payments, updated.notes);
    const debt = Math.max(0, updated.priceDA - totalPaid);
    const daysLeft = subscriptionDaysLeft(effectiveEnd);
    const subStatus = getSubscriptionStatus(effectiveEnd);

    return NextResponse.json({
      ...updated,
      totalPaid,
      debt,
      subscriptionStart: effectiveStart,
      subscriptionEnd: effectiveEnd,
      daysLeft,
      subStatus,
    });
  } catch (err: unknown) {
    logger.error("PATCH admin swim subscriptions error:", err);
    return NextResponse.json({ error: "Failed to update subscription start" }, { status: 500 });
  }
}
