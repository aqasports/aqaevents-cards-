import { NextRequest, NextResponse } from "next/server";
import { requireSuperAdminSession } from "@/lib/api-auth";
import { prisma } from "@/lib/prisma";
import { logAdminAction } from "@/lib/audit";
import { logger } from "@/lib/logger";
import { CUSTOMER_SEGMENTS, leadStatusPayload, moveSwimmerPayload } from "@/lib/ai-actions";
import { decodeMemberGroupIds } from "@/lib/swim-groups";
import { isSwimAction } from "@/lib/mcp/swim-actions";
import { approveSwimBatch } from "./swim-batch";
import { POST as assignSwimmer } from "@/app/api/admin/swim/groups/[id]/assign/route";

export const dynamic = "force-dynamic";

const CHANGED = "This record changed since the proposal was made. Reject it and ask for a new one.";

/** Thrown inside the transaction so that the approval is undone too. */
class RecordChanged extends Error {}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { session, error } = await requireSuperAdminSession();
  if (error || !session) return error;

  const { id } = await params;

  try {
    const waiting = await prisma.aiActionQueue.findUnique({ where: { id } });
    if (waiting && isSwimAction(waiting.actionType)) {
      return await approveSwimBatch(waiting, waiting.actionType, session.user.id);
    }

    const txOutcome = await prisma.$transaction(async (tx) => {
      const queueItem = await tx.aiActionQueue.findUnique({
        where: { id },
      });

      if (!queueItem) {
        return { ok: false as const, status: 404, error: "AI action queue item not found" };
      }

      if (queueItem.status !== "pending") {
        return { ok: false as const, status: 400, error: `Item is already ${queueItem.status}` };
      }

      let payload: Record<string, unknown>;
      try {
        payload = JSON.parse(queueItem.proposedPayload || "{}");
        if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
          return { ok: false as const, status: 400, error: "Invalid proposed payload object" };
        }
      } catch {
        return { ok: false as const, status: 400, error: "Malformed JSON in proposed payload" };
      }

      if (queueItem.actionType === "UPDATE_CLIENT_SEGMENT") {
        const clientId = typeof payload.clientId === "string" ? payload.clientId.trim() : "";
        const segment = typeof payload.customerSegment === "string" ? payload.customerSegment : "";
        if (
          !clientId ||
          !CUSTOMER_SEGMENTS.includes(segment as (typeof CUSTOMER_SEGMENTS)[number])
        ) {
          return {
            ok: false as const,
            status: 400,
            error: "Invalid UPDATE_CLIENT_SEGMENT payload: valid clientId and customerSegment are required",
          };
        }
      } else if (queueItem.actionType === "PROVISION_CREDITS") {
        const clientId = typeof payload.clientId === "string" ? payload.clientId.trim() : "";
        const amount = Number(payload.amount);
        if (!clientId || !Number.isFinite(amount) || amount <= 0 || amount > 500) {
          return {
            ok: false as const,
            status: 400,
            error: "Invalid PROVISION_CREDITS payload: clientId and positive amount <= 500 are required",
          };
        }
      } else if (queueItem.actionType === "UPDATE_LEAD_STATUS") {
        if (!leadStatusPayload.safeParse(payload).success) {
          return { ok: false as const, status: 400, error: "Invalid UPDATE_LEAD_STATUS payload" };
        }
      } else if (queueItem.actionType === "MOVE_SWIMMER_GROUP") {
        const move = moveSwimmerPayload.safeParse(payload);
        if (!move.success) {
          return { ok: false as const, status: 400, error: "Invalid MOVE_SWIMMER_GROUP payload" };
        }
        const member = await tx.swimMember.findUnique({
          where: { id: move.data.memberId },
          select: { groupId: true, notes: true },
        });
        const groupIds = member ? decodeMemberGroupIds(member.notes, member.groupId) : null;
        if (groupIds?.join() !== move.data.fromGroupIds.join()) {
          return { ok: false as const, status: 409, error: CHANGED };
        }
      } else {
        return {
          ok: false as const,
          status: 400,
          error: `Unsupported AI action type: ${queueItem.actionType}`,
        };
      }

      const now = new Date();
      const claimed = await tx.aiActionQueue.updateMany({
        where: { id, status: "pending" },
        data: {
          status: "approved",
          reviewedBy: session.user.id,
          reviewedAt: now,
          // A group move runs after this transaction, and is marked done only once it worked.
          executedAt: queueItem.actionType === "MOVE_SWIMMER_GROUP" ? null : now,
        },
      });

      if (claimed.count === 0) {
        return { ok: false as const, status: 400, error: "Item has already been processed" };
      }

      if (queueItem.actionType === "UPDATE_CLIENT_SEGMENT") {
        await tx.client.update({
          where: { id: (payload.clientId as string).trim() },
          data: { customerSegment: payload.customerSegment as string },
        });
      } else if (queueItem.actionType === "PROVISION_CREDITS") {
        await tx.ledgerEntry.create({
          data: {
            clientId: (payload.clientId as string).trim(),
            type: "CREDIT",
            delta: Number(payload.amount),
            reason:
              typeof payload.description === "string" && payload.description.trim()
                ? payload.description.trim()
                : "AI Proposed Credit Provisioning",
            createdById: session.user.id,
          },
        });
      } else if (queueItem.actionType === "UPDATE_LEAD_STATUS") {
        const { leadId, status, fromStatus } = leadStatusPayload.parse(payload);
        const changed = await tx.swimLead.updateMany({ where: { id: leadId, status: fromStatus }, data: { status } });
        if (changed.count === 0) throw new RecordChanged();
      }

      const updated = await tx.aiActionQueue.findUnique({ where: { id } });

      return {
        ok: true as const,
        actionType: queueItem.actionType,
        payload,
        queueItem: updated ?? {
          ...queueItem,
          status: "approved",
          reviewedBy: session.user.id,
          reviewedAt: now,
          executedAt: now,
        },
      };
    });

    if (!txOutcome.ok) {
      return NextResponse.json({ error: txOutcome.error }, { status: txOutcome.status });
    }

    if (txOutcome.actionType === "MOVE_SWIMMER_GROUP") {
      // The group page's own route: same capacity, price and notification rules, as this super admin.
      const { memberId, toGroupId } = moveSwimmerPayload.parse(txOutcome.payload);
      const moved = await assignSwimmer(
        new NextRequest(new URL(`/api/admin/swim/groups/${toGroupId}/assign`, request.url), {
          method: "POST",
          body: JSON.stringify({ memberId }),
        }),
        { params: Promise.resolve({ id: toGroupId }) }
      );
      if (!moved?.ok) {
        await prisma.aiActionQueue.updateMany({
          where: { id, status: "approved", executedAt: null },
          data: { status: "pending", reviewedBy: null, reviewedAt: null },
        });
        const reply = await moved?.json().catch(() => null);
        return NextResponse.json(
          { error: reply?.error ?? "The swimmer could not be moved." },
          { status: moved?.status ?? 500 }
        );
      }
      txOutcome.queueItem = await prisma.aiActionQueue.update({ where: { id }, data: { executedAt: new Date() } });
    }

    await logAdminAction(
      session.user.id,
      "APPROVE_AI_ACTION",
      `Approved AI action ${txOutcome.actionType} (Queue ID: ${id})`
    );

    return NextResponse.json({
      success: true,
      message: "AI action approved and executed successfully",
      queueItem: txOutcome.queueItem,
    });
  } catch (err: unknown) {
    if (err instanceof RecordChanged) return NextResponse.json({ error: CHANGED }, { status: 409 });
    logger.error("POST approve AI action error:", err);
    const details = err instanceof Error ? err.message : String(err);
    return NextResponse.json(
      { error: `Failed to approve AI action: ${details}` },
      { status: 500 }
    );
  }
}
