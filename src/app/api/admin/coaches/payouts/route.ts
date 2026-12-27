import { NextRequest, NextResponse } from "next/server";
import { requireAdminSession, requireSuperAdminSession } from "@/lib/api-auth";
import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { logAdminAction } from "@/lib/audit";

export const dynamic = "force-dynamic";

export interface CoachPayoutSession {
  sessionId: string;
  activityName: string;
  sessionDate: string;
  location: string;
  attendees: number;
  baseRate: number;
  bonusPerAttendee: number;
  totalPay: number;
}

export interface CoachPayout {
  id: string;
  coachId: string;
  coachName: string;
  coachEmail: string;
  coachPhone: string;
  invoiceCode: string;
  startDate: string;
  endDate: string;
  sessions: CoachPayoutSession[];
  totalAmount: number;
  status: "paid" | "unpaid";
  notes?: string;
  createdAt: string;
  paidAt?: string;
}

export async function GET() {
  const { session, error } = await requireAdminSession();
  if (error || !session) return error;

  try {
    const logs = await prisma.auditLog.findMany({
      where: { action: "COACH_PAYOUT_INVOICE" },
      orderBy: { createdAt: "desc" },
    });

    const payouts: CoachPayout[] = [];
    for (const log of logs) {
      if (log.details) {
        try {
          const parsed = JSON.parse(log.details);
          if (parsed && parsed.id && parsed.invoiceCode) {
            payouts.push(parsed);
          }
        } catch {
          // ignore corrupted logs
        }
      }
    }

    return NextResponse.json(payouts);
  } catch (err: unknown) {
    logger.error("GET coach payouts error:", err);
    return NextResponse.json({ error: "Failed to fetch coach payouts" }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  const { session, error } = await requireAdminSession();
  if (error || !session) return error;

  try {
    const body = await request.json();
    const inputPayouts: CoachPayout[] = Array.isArray(body) ? body : [body];

    const isSuperAdmin = session.user.role === "super_admin";
    const saves: { payout: CoachPayout; logId?: string }[] = [];

    // Check the whole batch before writing any of it.
    for (const payout of inputPayouts) {
      if (!payout.invoiceCode || !payout.coachId) continue;

      const existing = await prisma.auditLog.findFirst({
        where: {
          action: "COACH_PAYOUT_INVOICE",
          target: payout.invoiceCode,
        },
      });

      if (!existing) {
        saves.push({ payout: isSuperAdmin ? payout : { ...payout, status: "unpaid", paidAt: undefined } });
        continue;
      }
      if (JSON.parse(existing.details || "{}").status === "paid") {
        return NextResponse.json(
          { error: `Payout ${payout.invoiceCode} is already paid and cannot be overwritten.` },
          { status: 409 }
        );
      }
      if (!isSuperAdmin) {
        return NextResponse.json({ error: "Only a super admin can change a payout." }, { status: 403 });
      }
      saves.push({ payout, logId: existing.id });
    }

    for (const { payout, logId } of saves) {
      const details = JSON.stringify(payout);
      if (logId) {
        await prisma.auditLog.update({ where: { id: logId }, data: { details } });
      } else {
        await prisma.auditLog.create({
          data: { userId: session.user.id, action: "COACH_PAYOUT_INVOICE", target: payout.invoiceCode, details },
        });
      }
    }

    return NextResponse.json({ success: true, count: saves.length }, { status: 201 });
  } catch (err: unknown) {
    logger.error("POST coach payouts error:", err);
    return NextResponse.json({ error: "Failed to save coach payouts" }, { status: 500 });
  }
}

export async function PATCH(request: NextRequest) {
  const { session, error } = await requireSuperAdminSession();
  if (error || !session) return error;

  try {
    const body = await request.json();
    const { id, invoiceCode, status, paidAt } = body;

    if (!id && !invoiceCode) {
      return NextResponse.json({ error: "Invoice ID or code required" }, { status: 400 });
    }

    const logs = await prisma.auditLog.findMany({
      where: { action: "COACH_PAYOUT_INVOICE" },
    });

    let targetLog = null;
    let targetPayout: CoachPayout | null = null;

    for (const log of logs) {
      if (log.target === invoiceCode) {
        targetLog = log;
        try { targetPayout = JSON.parse(log.details || "{}"); } catch {}
        break;
      }
      if (log.details) {
        try {
          const parsed = JSON.parse(log.details);
          if (parsed.id === id) {
            targetLog = log;
            targetPayout = parsed;
            break;
          }
        } catch {}
      }
    }

    if (!targetLog || !targetPayout) {
      return NextResponse.json({ error: "Payout invoice not found" }, { status: 404 });
    }

    const updatedPayout: CoachPayout = {
      ...targetPayout,
      status: status || targetPayout.status,
      paidAt: paidAt !== undefined ? paidAt : targetPayout.paidAt,
    };

    await prisma.auditLog.update({
      where: { id: targetLog.id },
      data: {
        details: JSON.stringify(updatedPayout),
      },
    });

    await logAdminAction(session.user.id, "UPDATE_COACH_PAYOUT", targetLog.target ?? targetLog.id, `Status: ${updatedPayout.status}.`);

    return NextResponse.json(updatedPayout);
  } catch (err: unknown) {
    logger.error("PATCH coach payouts error:", err);
    return NextResponse.json({ error: "Failed to update coach payout" }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest) {
  const { session, error } = await requireSuperAdminSession();
  if (error || !session) return error;

  const invoiceId = request.nextUrl.searchParams.get("id");
  const invoiceCode = request.nextUrl.searchParams.get("code");

  if (!invoiceId && !invoiceCode) {
    return NextResponse.json({ error: "Invoice ID or code required" }, { status: 400 });
  }

  try {
    const logs = await prisma.auditLog.findMany({
      where: { action: "COACH_PAYOUT_INVOICE" },
    });

    let targetLogId = null;

    for (const log of logs) {
      if (invoiceCode && log.target === invoiceCode) {
        targetLogId = log.id;
        break;
      }
      if (log.details) {
        try {
          const parsed = JSON.parse(log.details);
          if (parsed.id === invoiceId) {
            targetLogId = log.id;
            break;
          }
        } catch {}
      }
    }

    if (targetLogId) {
      await prisma.auditLog.delete({ where: { id: targetLogId } });
      await logAdminAction(session.user.id, "DELETE_COACH_PAYOUT", invoiceCode ?? invoiceId ?? targetLogId, "Deleted a coach payout.");
    }

    return NextResponse.json({ success: true });
  } catch (err: unknown) {
    logger.error("DELETE coach payout error:", err);
    return NextResponse.json({ error: "Failed to delete coach payout" }, { status: 500 });
  }
}
