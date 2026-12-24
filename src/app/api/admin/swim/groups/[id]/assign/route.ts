import { NextRequest, NextResponse } from "next/server";
import { requireAdminSession } from "@/lib/api-auth";
import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { calculateSwimPrice, resolveMultiGroupFormula } from "@/lib/swim-pricing";
import { decodeMemberGroupIds, encodeMemberGroupIds } from "@/lib/swim-groups";
import { formulaToLevels } from "@/lib/swim-billing";
import { paymentStatusFor } from "@/lib/swim-subscription";
import { withMemberLock } from "@/lib/swim-member-lock";
import { recordSwimmerGroupChangeNotification } from "@/lib/swim-coach-notifications";

export const dynamic = "force-dynamic";

/**
 * POST /api/admin/swim/groups/[id]/assign
 * Assign a swimmer to this group.
 * Body: { memberId: string, groupStatus?: "proposed" | "accepted" }
 *
 * DELETE /api/admin/swim/groups/[id]/assign?memberId=xxx
 * Remove a swimmer from this group.
 */

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { session, error } = await requireAdminSession();
  if (error || !session) return error;

  const { id: groupId } = await params;

  try {
    const body = await request.json();
    const { memberId, groupStatus = "proposed" } = body;

    if (!memberId) {
      return NextResponse.json({ error: "memberId is required" }, { status: 400 });
    }

    let notification: Parameters<typeof recordSwimmerGroupChangeNotification>[0] | null = null;
    const response = await withMemberLock(memberId, async (tx) => {
      // Fetch member
      const member = await tx.swimMember.findUnique({
        where: { id: memberId },
        include: { payments: true },
      });

      if (!member) {
        return NextResponse.json({ error: "Swimmer not found" }, { status: 404 });
      }

      // Fetch group
      const group = await tx.swimGroup.findUnique({
        where: { id: groupId },
        include: {
          _count: { select: { swimmers: true } },
        },
      });

      if (!group) {
        return NextResponse.json({ error: "Group not found" }, { status: 404 });
      }

      if (!group.active) {
        return NextResponse.json({ error: "Cannot assign to an archived group" }, { status: 400 });
      }

      // Validate category match
      if (group.category !== member.category) {
        return NextResponse.json(
          { error: `Group category (${group.category}) does not match swimmer category (${member.category})` },
          { status: 400 }
        );
      }

      const currentGroupIds = decodeMemberGroupIds(member.notes, member.groupId);

      // If already in this exact group, ensure notes and groupId are synced and return
      if (member.groupId === group.id || currentGroupIds.includes(group.id)) {
        const syncedIds = currentGroupIds.includes(group.id) ? currentGroupIds : [group.id];
        const syncedNotes = encodeMemberGroupIds(member.notes, syncedIds);
        if (member.notes !== syncedNotes || member.groupId !== syncedIds[0]) {
          const synced = await tx.swimMember.update({
            where: { id: memberId },
            data: {
              groupId: syncedIds[0],
              notes: syncedNotes,
            },
            include: {
              group: true,
              card: true,
              payments: { orderBy: { paidAt: "desc" } },
            },
          });
          return NextResponse.json(synced);
        }
        return NextResponse.json(member);
      }

      // Count both primary and valid secondary multi-group swimmers in this group
      const secondaryCandidates = await tx.swimMember.findMany({
        where: {
          groupId: { not: null },
          notes: { contains: "[GROUPS:" },
        },
        select: { id: true, groupId: true, notes: true },
      });
      const secondaryCount = secondaryCandidates.filter(
        (m) =>
          m.groupId !== group.id &&
          decodeMemberGroupIds(m.notes, m.groupId).includes(group.id)
      ).length;
      const totalEnrolled = (group._count?.swimmers ?? 0) + secondaryCount;

      if (totalEnrolled >= group.capacity) {
        return NextResponse.json(
          { error: `Group is at full capacity (${group.capacity})` },
          { status: 409 }
        );
      }

      // Ids of deleted groups do not hold a slot.
      const known = currentGroupIds.length
        ? await tx.swimGroup.findMany({ where: { id: { in: currentGroupIds } }, select: { id: true } })
        : [];
      const keptIds = currentGroupIds.filter((gid) => known.some((g) => g.id === gid));

      // One slot per group named in the formula: "2x G10 + MAX5" has three.
      const duration = member.duration || "3m";
      const frequency = formulaToLevels(member.formula).length || 1;

      let nextGroupIds: string[];
      if (keptIds.length > 0 && keptIds.length < frequency) {
        nextGroupIds = [...keptIds, group.id];
      } else if (keptIds.length > 1) {
        return NextResponse.json(
          {
            error: `Swimmer is in ${keptIds.length} groups with no free slot. Choose the groups to keep on the swimmer page`,
          },
          { status: 409 }
        );
      } else {
        nextGroupIds = [group.id];
      }

      let formula = group.level;
      let priceDA = 0;

      if (nextGroupIds.length > 1) {
        const assignedGroups = await tx.swimGroup.findMany({
          where: { id: { in: nextGroupIds } },
          select: { id: true, level: true },
        });
        const levelById = new Map(assignedGroups.map((g) => [g.id, g.level]));
        const groupLevels = nextGroupIds.map((gid) => levelById.get(gid) || group.level);
        const resolved = resolveMultiGroupFormula(groupLevels);
        formula = resolved.formula;
        priceDA = calculateSwimPrice({
          category: member.category,
          groupTypes: groupLevels,
          duration,
        });
      } else {
        formula = frequency > 1 ? `${frequency}x ${group.level}` : group.level;
        priceDA = calculateSwimPrice({
          category: member.category,
          groupType: group.level,
          duration,
          frequency,
        });
      }

      const updatedNotes = encodeMemberGroupIds(member.notes, nextGroupIds);
      const paymentStatus = paymentStatusFor({ ...member, formula, duration, priceDA, notes: updatedNotes });
      // Adding a group does not ask a confirmed family to confirm again.
      const stays = member.groupStatus === "accepted" && nextGroupIds.some((gid) => keptIds.includes(gid));

      // Perform assignment with synced groupId, [GROUPS:...] notes, tariff, and payment status
      const updated = await tx.swimMember.update({
        where: { id: memberId },
        data: {
          groupId: nextGroupIds[0],
          groupStatus: stays || groupStatus === "accepted" ? "accepted" : "proposed",
          formula,
          duration,
          priceDA,
          paymentStatus,
          notes: updatedNotes,
        },
        include: {
          group: true,
          card: true,
          payments: { orderBy: { paidAt: "desc" } },
        },
      });

      notification = {
        memberId: updated.id,
        memberName: updated.fullName,
        swimId: updated.swimId,
        previousGroupIds: currentGroupIds,
        nextGroupIds,
        isNewlyCreatedMember: false,
        adminId: session.user?.id || null,
      };

      return NextResponse.json(updated);
    });
    if (notification) await recordSwimmerGroupChangeNotification(notification);
    return response;
  } catch (err: unknown) {
    logger.error("POST assign swimmer to group error:", err);
    return NextResponse.json({ error: "Failed to assign swimmer to group" }, { status: 500 });
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { session, error } = await requireAdminSession();
  if (error || !session) return error;

  const { id: groupId } = await params;

  try {
    const { searchParams } = new URL(request.url);
    const memberId = searchParams.get("memberId");

    if (!memberId) {
      return NextResponse.json({ error: "memberId query param is required" }, { status: 400 });
    }

    return await withMemberLock(memberId, async (tx) => {
      const member = await tx.swimMember.findUnique({
        where: { id: memberId },
        include: { payments: true },
      });

      if (!member) {
        return NextResponse.json({ error: "Swimmer not found" }, { status: 404 });
      }

      const currentGroupIds = decodeMemberGroupIds(member.notes, member.groupId);
      const rawNotesGroupIds = decodeMemberGroupIds(member.notes);
      const isAssignedToThisGroup =
        member.groupId === groupId ||
        currentGroupIds.includes(groupId) ||
        rawNotesGroupIds.includes(groupId);

      if (!isAssignedToThisGroup) {
        return NextResponse.json(
          { error: "Swimmer is not assigned to this group" },
          { status: 400 }
        );
      }

      const otherIds = currentGroupIds.filter((id) => id !== groupId);
      const others = otherIds.length
        ? await tx.swimGroup.findMany({
            where: { id: { in: otherIds } },
            select: { id: true, level: true },
          })
        : [];
      const remaining = otherIds.flatMap((id) => others.filter((g) => g.id === id));
      const remainingGroupIds = remaining.map((g) => g.id);
      const cleanedNotes = encodeMemberGroupIds(member.notes, remainingGroupIds);

      // Groups left: price them. No group left: the swimmer waits for a new proposal.
      let repriced: { formula: string; priceDA: number; paymentStatus: string } | { groupStatus: string } = {
        groupStatus: "proposed",
      };
      if (remaining.length) {
        const levels = remaining.map((g) => g.level);
        const formula = resolveMultiGroupFormula(levels).formula;
        const priceDA = calculateSwimPrice({
          category: member.category,
          groupTypes: levels,
          duration: member.duration || "3m",
        });
        repriced = {
          formula,
          priceDA,
          paymentStatus: paymentStatusFor({ ...member, formula, priceDA, notes: cleanedNotes }),
        };
      }

      const updated = await tx.swimMember.update({
        where: { id: memberId },
        data: {
          groupId: remainingGroupIds[0] ?? null,
          notes: cleanedNotes,
          ...repriced,
        },
        include: {
          group: true,
          card: true,
          payments: { orderBy: { paidAt: "desc" } },
        },
      });

      return NextResponse.json(updated);
    });
  } catch (err: unknown) {
    logger.error("DELETE remove swimmer from group error:", err);
    return NextResponse.json({ error: "Failed to remove swimmer from group" }, { status: 500 });
  }
}
