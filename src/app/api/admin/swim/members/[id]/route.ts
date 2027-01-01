import { NextRequest, NextResponse } from "next/server";
import { requireAdminSession } from "@/lib/api-auth";
import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { calculateSwimPrice, resolveMultiGroupFormula } from "@/lib/swim-pricing";
import { logAdminAction } from "@/lib/audit";
import { updateCallRecords } from "@/lib/swim-calls-server";
import {
  decodeMemberGroupIds,
  encodeMemberGroupIds,
  parseDebtFromNotes,
  encodeDebtInNotes,
  getMemberPaymentSituation,
} from "@/lib/swim-groups";
import {
  getEffectiveSubscriptionStart,
  getEffectiveSubscriptionEnd,
  computeSubscriptionEnd,
  subscriptionDaysLeft,
  getSubscriptionStatus,
  isStarterFormula,
  getMemberNextMonthInfo,
  paymentStatusFor,
} from "@/lib/swim-subscription";
import { formulaToLevels, keepSystemTags, swimPriceFor } from "@/lib/swim-billing";
import { withMemberLock } from "@/lib/swim-member-lock";
import { recordSwimmerGroupChangeNotification } from "@/lib/swim-coach-notifications";
import { addSecondaryCounts } from "@/lib/swim-group-directory";

export const dynamic = "force-dynamic";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { session, error } = await requireAdminSession();
  if (error || !session) return error;

  const { id } = await params;

  try {
    // Support lookup by swimId (SWM-XXXXXX), card.cardCode (SWM-XXXXXX), or internal DB id
    const upperId = id.trim().toUpperCase();
    const isSwimlId = upperId.startsWith("SWM-");
    const member = isSwimlId
      ? await prisma.swimMember.findFirst({
          where: {
            OR: [
              { swimId: { equals: upperId, mode: "insensitive" } },
              { card: { cardCode: { equals: upperId, mode: "insensitive" } } },
            ],
          },
          include: {
            group: true,
            card: true,
            payments: { orderBy: { paidAt: "desc" } },
          },
        })
      : await prisma.swimMember.findUnique({
          where: { id },
          include: {
            group: true,
            card: true,
            payments: { orderBy: { paidAt: "desc" } },
          },
        });

    if (!member) {
      return NextResponse.json({ error: "Member not found" }, { status: 404 });
    }

    // Decode all assigned groups for this member (multi-group support)
    const allGroupIds = decodeMemberGroupIds(member.notes, member.groupId);
    let allGroups: Array<{ id: string; active?: boolean; [key: string]: any }> = [];
    if (allGroupIds.length > 0) {
      allGroups = await prisma.swimGroup.findMany({
        where: { id: { in: allGroupIds } },
        include: {
          _count: { select: { swimmers: true } },
        },
      });
      allGroups.sort((a, b) => allGroupIds.indexOf(a.id) - allGroupIds.indexOf(b.id));
      allGroups = await addSecondaryCounts(allGroups as Array<{ id: string; _count: { swimmers: number } }>);
    } else if (member.group) {
      allGroups = [member.group];
    }

    const effectiveGroups = allGroups.filter((g) => g.active);
    const effectivelyUnassigned = effectiveGroups.length === 0;
    const effectiveGroup = effectiveGroups[0] || null;

    const subStart = member.subscriptionStart
      ? member.subscriptionStart
      : getEffectiveSubscriptionStart(member.dateOfStart);
    const subEnd = getEffectiveSubscriptionEnd(member);
    const daysLeft = subscriptionDaysLeft(subEnd);
    const subStatus = getSubscriptionStatus(subEnd);

    const paymentSituation = getMemberPaymentSituation({
      ...member,
      subscriptionEnd: subEnd,
      effectiveGroup,
      effectivelyUnassigned,
      groups: effectiveGroups,
    });

    const nextMonthInfo = getMemberNextMonthInfo({
      ...member,
      subscriptionEnd: subEnd,
    });

    return NextResponse.json({
      ...member,
      paymentStatus: paymentSituation.isAssigned
        ? paymentSituation.effectivePaymentStatus
        : member.paymentStatus,
      originalPaymentStatus: member.paymentStatus,
      effectivePaymentStatus: paymentSituation.effectivePaymentStatus,
      isAfterCutoff: paymentSituation.isAfterCutoff,
      isNextMonthPaid: paymentSituation.isNextMonthPaid,
      groups: allGroups,
      effectiveGroups,
      groupIds: allGroupIds,
      effectiveGroup,
      effectivelyUnassigned,
      paymentSituation,
      isAssigned: paymentSituation.isAssigned,
      isLinkedToPayment: paymentSituation.isLinkedToPayment,
      isDebtOnly: paymentSituation.isDebtOnly,
      debtDetails: paymentSituation.debtDetails,
      subscriptionStart: subStart,
      subscriptionEnd: subEnd,
      subscriptionDaysLeft: daysLeft,
      subscriptionStatus: subStatus,
      isStarter: nextMonthInfo.isStarter,
      nextMonthInfo,
    });
  } catch (err: unknown) {
    logger.error("GET admin swim member detail error:", err);
    return NextResponse.json({ error: "Failed to fetch member detail" }, { status: 500 });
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
    const {
      fullName,
      phone,
      email,
      photoUrl,
      dateOfStart,
      category,
      level,
      groupId,
      groupIds,
      formula,
      duration,
      priceDA,
      coachMessage,
      paymentStatus,
      groupStatus,
      rejectionReason,
      notes,
      whatsapp,
      subscriptionStart: rawSubscriptionStart,
      subscriptionEnd: rawSubscriptionEnd,
      debtAmount,
      debtReason,
      addDebt,
    } = body;

    // Everything is read and written under the swimmer's lock. No global prisma calls inside.
    const outcome = await withMemberLock(id, async (tx) => {
      const current = await tx.swimMember.findUnique({
        where: { id },
        include: { payments: true },
      });
      if (!current) {
        return { status: 404, error: "Swimmer not found" } as const;
      }
      const currentIds = decodeMemberGroupIds(current.notes, current.groupId);

      // Handle groupIds (multi-group array) or legacy groupId
      let effectivePrimaryGroupId: string | null | undefined = undefined;
      let targetMultiGroupIds: string[] | undefined = undefined;

      if (groupIds !== undefined) {
        targetMultiGroupIds = Array.isArray(groupIds)
          ? Array.from(new Set(groupIds.filter(Boolean) as string[]))
          : [];
      } else if (groupId !== undefined) {
        // Naming one of the swimmer's own groups keeps them all.
        targetMultiGroupIds = currentIds.includes(groupId) ? currentIds : groupId ? [groupId] : [];
      }

      // Validate target groups
      let targetGroupsList: { id: string; name: string; level: string; active: boolean; category: string }[] = [];
      if (targetMultiGroupIds && targetMultiGroupIds.length > 0) {
        const found = await tx.swimGroup.findMany({
          where: { id: { in: targetMultiGroupIds } },
          select: { id: true, name: true, level: true, active: true, category: true },
        });
        // Only newly added groups are checked: an archived one already held must not block edits.
        const added = targetMultiGroupIds.filter((gid) => !currentIds.includes(gid));
        const memberCategory = category || current.category;
        for (const gid of added) {
          const tg = found.find((g) => g.id === gid);
          if (!tg) {
            return { status: 404, error: "One or more target groups not found" } as const;
          }
          if (!tg.active) {
            return { status: 400, error: `Group "${tg.name}" is archived` } as const;
          }
          if (tg.category !== memberCategory) {
            return { status: 400, error: `Group "${tg.name}" category does not match member category` } as const;
          }
        }
        // Deleted groups fall away.
        targetGroupsList = targetMultiGroupIds.flatMap((gid) => found.filter((g) => g.id === gid));
        targetMultiGroupIds = targetGroupsList.map((g) => g.id);
      }
      if (targetMultiGroupIds !== undefined) {
        effectivePrimaryGroupId = targetMultiGroupIds[0] || null;
      }

      // Build notes with optional whatsapp and multi-group tag
      let updatedNotes: string | null | undefined = undefined;
      if (notes !== undefined || whatsapp !== undefined || targetMultiGroupIds !== undefined) {
        let currentNotesVal =
          notes !== undefined ? keepSystemTags(notes?.trim() || null, current.notes) : current.notes ?? null;
        if (whatsapp !== undefined) {
          const wa = whatsapp?.trim();
          if (wa) {
            if (!currentNotesVal) {
              currentNotesVal = `WhatsApp: ${wa}`;
            } else if (/(?:whatsapp|wa)\s*[:=]\s*[+0-9\s().-]+/i.test(currentNotesVal)) {
              currentNotesVal = currentNotesVal.replace(
                /(?:whatsapp|wa)\s*[:=]\s*[+0-9\s().-]+/i,
                `WhatsApp: ${wa}`
              );
            } else {
              currentNotesVal = `${currentNotesVal} | WhatsApp: ${wa}`;
            }
          }
        }
        updatedNotes = encodeMemberGroupIds(currentNotesVal, targetMultiGroupIds ?? currentIds);
      }

      // Auto-calculate formula and official AQA tariff when groups/duration change without explicit priceDA
      let finalFormula = formula;
      let finalDuration = duration;
      let finalPriceDA = priceDA !== undefined ? parseInt(priceDA, 10) : undefined;
      // Removing an old debt takes it out of the price, which goes back to the official one.
      const dropsDebtFromPrice =
        typeof updatedNotes !== "undefined" &&
        parseDebtFromNotes(current.notes).hasDebt &&
        !parseDebtFromNotes(updatedNotes).hasDebt &&
        !isStarterFormula(current.duration, current.formula);

      if (targetMultiGroupIds !== undefined && targetMultiGroupIds.length > 0) {
        const active = targetGroupsList.filter((g) => g.active);
        const groupLevels = (active.length ? active : targetGroupsList).map((g) => g.level);
        const resolved = resolveMultiGroupFormula(groupLevels);
        if (!finalFormula) {
          finalFormula = resolved.formula;
        }
        if (finalPriceDA === undefined) {
          finalPriceDA = calculateSwimPrice({
            category: category || current.category,
            groupTypes: groupLevels,
            duration: duration || current.duration || "3m",
          });
        }
      } else if (targetMultiGroupIds !== undefined) {
        // Swimmer was unassigned from all groups.
        // Rule: Non-assigned clients are NOT automatically linked to payment situation unless explicit debt is set.
        // Rule: Never give a formula or tier for non-assigned client (to a group).
        finalFormula = "";
        finalDuration = null;
        const parsedDebt = parseDebtFromNotes(current.notes);
        if (finalPriceDA === undefined && !parsedDebt.hasDebt) {
          finalPriceDA = 0;
        }
      } else if (finalPriceDA === undefined && (formula !== undefined || duration !== undefined || dropsDebtFromPrice)) {
        const held = currentIds.length
          ? await tx.swimGroup.findMany({
              where: { id: { in: currentIds } },
              select: { level: true, active: true },
            })
          : [];
        const levels = held.filter((g) => g.active).map((g) => g.level);
        // ONLY calculate autoPrice if the swimmer is assigned to a group!
        if (levels.length > 0) {
          const effFormula = formula || current.formula || "G10";
          const effDuration = duration || current.duration || "3m";
          const effCategory = category || current.category;
          let autoPrice: number;
          if (levels.length > 1) {
            const picked = formula && formula !== current.formula ? formulaToLevels(formula) : [];
            autoPrice = swimPriceFor({
              category: effCategory,
              levels: picked.length ? picked : levels,
              duration: effDuration,
              formula: effFormula,
            });
          } else {
            const freqMatch = effFormula.match(/^([123])x/i);
            autoPrice = calculateSwimPrice({
              category: effCategory,
              groupType: levels[0],
              duration: effDuration,
              frequency: freqMatch ? parseInt(freqMatch[1], 10) : 1,
            });
          }
          if (autoPrice > 0) {
            finalPriceDA = autoPrice;
          }
        }
      }

      // An old debt is added to what the swimmer already owes. It never replaces the price.
      const enteredDebt = parseInt(debtAmount ?? addDebt, 10);
      let recordedDebt: number | null = null;
      if (enteredDebt > 0) {
        recordedDebt = enteredDebt;
        const notesNow = updatedNotes !== undefined ? updatedNotes : current.notes;
        const known = parseDebtFromNotes(notesNow);
        const total = known.amount + enteredDebt;
        const reasons = new Set([known.reason, String(debtReason || "Ancien impaye").trim()].filter(Boolean));
        updatedNotes = encodeDebtInNotes(notesNow, total, [...reasons].join(" + "));

        if ((targetMultiGroupIds ?? currentIds).length === 0) {
          finalPriceDA = total;
        } else if (!isStarterFormula(finalDuration ?? current.duration, finalFormula ?? current.formula)) {
          finalPriceDA = (finalPriceDA ?? current.priceDA) + enteredDebt;
        }
        // Starter: the monthly price stays, getMemberPaymentSituation counts the debt on top of the months.
      }

      let autoPaymentStatus: string | undefined = undefined;
      if (finalPriceDA !== undefined && !paymentStatus) {
        autoPaymentStatus = paymentStatusFor({
          ...current,
          priceDA: finalPriceDA,
          formula: finalFormula ?? current.formula,
          duration: finalDuration !== undefined ? finalDuration : current.duration,
          notes: updatedNotes !== undefined ? updatedNotes : current.notes,
        });
      }

      // Recompute subscription dates if subscriptionStart, subscriptionEnd or duration changed
      let computedSubStart: Date | undefined = undefined;
      let computedSubEnd: Date | undefined = undefined;
      if (rawSubscriptionStart !== undefined || rawSubscriptionEnd !== undefined || duration !== undefined) {
        const baseStart = rawSubscriptionStart !== undefined
          ? (rawSubscriptionStart ? new Date(rawSubscriptionStart) : null)
          : (current.subscriptionStart ?? current.dateOfStart ?? new Date());
        const baseDuration = duration || current.duration || "3m";

        if (rawSubscriptionStart !== undefined) {
          computedSubStart = baseStart ? getEffectiveSubscriptionStart(baseStart) : undefined;
        }

        if (rawSubscriptionEnd !== undefined) {
          // Explicit manual override by admin
          computedSubEnd = rawSubscriptionEnd ? new Date(rawSubscriptionEnd) : undefined;
        } else if (computedSubStart !== undefined || duration !== undefined) {
          // System automatically calculates end date
          const effectiveStartForEnd = computedSubStart || getEffectiveSubscriptionStart(current.subscriptionStart ?? current.dateOfStart);
          computedSubEnd = computeSubscriptionEnd(
            effectiveStartForEnd,
            baseDuration,
            undefined,
            formula ?? current.formula
          );
        }
      }

      // Changing the groups of a confirmed swimmer does not ask the family to confirm again.
      const stays =
        current.groupStatus === "accepted" &&
        (targetMultiGroupIds?.some((gid) => currentIds.includes(gid)) ?? false);
      const nextGroupStatus = stays ? "accepted" : groupStatus;

      const updated = await tx.swimMember.update({
        where: { id },
        data: {
          ...(fullName && { fullName: fullName.trim() }),
          ...(phone !== undefined && { phone: phone?.trim() || "" }),
          ...(email !== undefined && { email: email?.trim() || null }),
          ...(photoUrl !== undefined && { photoUrl: photoUrl?.trim() || null }),
          ...(dateOfStart && { dateOfStart: new Date(dateOfStart) }),
          ...(category && { category }),
          ...(level && { level }),
          ...((effectivePrimaryGroupId !== undefined || groupId !== undefined) && {
            groupId: effectivePrimaryGroupId !== undefined ? effectivePrimaryGroupId : (groupId || null),
          }),
          ...(finalFormula !== undefined
            ? { formula: finalFormula }
            : formula !== undefined
            ? { formula: formula }
            : {}),
          ...(finalDuration !== undefined
            ? { duration: finalDuration || null }
            : duration !== undefined
            ? { duration: duration || null }
            : {}),
          ...(finalPriceDA !== undefined && { priceDA: finalPriceDA }),
          ...(coachMessage !== undefined && { coachMessage: coachMessage?.trim() || null }),
          ...((paymentStatus || autoPaymentStatus) && { paymentStatus: paymentStatus || autoPaymentStatus }),
          ...(nextGroupStatus && { groupStatus: nextGroupStatus }),
          ...(rejectionReason !== undefined && { rejectionReason }),
          ...(updatedNotes !== undefined && { notes: updatedNotes }),
          ...(computedSubStart !== undefined && { subscriptionStart: computedSubStart }),
          ...(computedSubEnd !== undefined && { subscriptionEnd: computedSubEnd }),
        },
        include: {
          group: true,
          card: true,
          payments: { orderBy: { paidAt: "desc" } },
        },
      });

      return { updated, previousGroupIds: currentIds, recordedDebt };
    });

    if ("error" in outcome) {
      return NextResponse.json({ error: outcome.error }, { status: outcome.status });
    }
    const { updated, previousGroupIds, recordedDebt } = outcome;

    if (recordedDebt !== null) {
      await logAdminAction(
        session.user?.id || null,
        "ADD_SWIM_DEBT",
        `Member ${id}`,
        `Recorded debt of ${recordedDebt} DA. Reason: ${debtReason || "Ancien impaye"}`
      );
    }

    const allGroupIds = decodeMemberGroupIds(updated.notes, updated.groupId);
    if (groupIds !== undefined || groupId !== undefined) {
      await recordSwimmerGroupChangeNotification({
        memberId: updated.id,
        memberName: updated.fullName,
        swimId: updated.swimId,
        previousGroupIds,
        nextGroupIds: allGroupIds,
        isNewlyCreatedMember: false,
        adminId: session.user?.id || null,
      });
    }
    let allGroups: Array<{ id: string; active?: boolean; [key: string]: any }> = [];
    if (allGroupIds.length > 0) {
      allGroups = await prisma.swimGroup.findMany({
        where: { id: { in: allGroupIds } },
        include: {
          _count: { select: { swimmers: true } },
        },
      });
      allGroups.sort((a, b) => allGroupIds.indexOf(a.id) - allGroupIds.indexOf(b.id));
      allGroups = await addSecondaryCounts(allGroups as Array<{ id: string; _count: { swimmers: number } }>);
    } else if (updated.group) {
      allGroups = [updated.group];
    }

    const effectiveGroups = allGroups.filter((g) => g.active);
    const effectivelyUnassigned = effectiveGroups.length === 0;
    const effectiveGroup = effectiveGroups[0] || null;

    const subStart = updated.subscriptionStart
      ? updated.subscriptionStart
      : getEffectiveSubscriptionStart(updated.dateOfStart);
    const subEnd = getEffectiveSubscriptionEnd(updated);
    const daysLeft = subscriptionDaysLeft(subEnd);
    const subStatus = getSubscriptionStatus(subEnd);

    const paymentSituation = getMemberPaymentSituation({
      ...updated,
      subscriptionEnd: subEnd,
      effectiveGroup,
      effectivelyUnassigned,
      groups: effectiveGroups,
    });

    return NextResponse.json({
      ...updated,
      paymentStatus: paymentSituation.isAssigned
        ? paymentSituation.effectivePaymentStatus
        : updated.paymentStatus,
      originalPaymentStatus: updated.paymentStatus,
      effectivePaymentStatus: paymentSituation.effectivePaymentStatus,
      isAfterCutoff: paymentSituation.isAfterCutoff,
      isNextMonthPaid: paymentSituation.isNextMonthPaid,
      groups: allGroups,
      effectiveGroups,
      groupIds: allGroupIds,
      effectiveGroup,
      effectivelyUnassigned,
      paymentSituation,
      isAssigned: paymentSituation.isAssigned,
      isLinkedToPayment: paymentSituation.isLinkedToPayment,
      isDebtOnly: paymentSituation.isDebtOnly,
      debtDetails: paymentSituation.debtDetails,
      subscriptionStart: subStart,
      subscriptionEnd: subEnd,
      subscriptionDaysLeft: daysLeft,
      subscriptionStatus: subStatus,
    });
  } catch (err: unknown) {
    logger.error("PATCH admin swim member error:", err);
    return NextResponse.json({ error: "Failed to update member" }, { status: 500 });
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
    const isSwimId = id.toUpperCase().startsWith("SWM-");
    const member = isSwimId
      ? await prisma.swimMember.findFirst({
          where: { swimId: id.toUpperCase() },
          select: { id: true, swimId: true, fullName: true },
        })
      : await prisma.swimMember.findUnique({
          where: { id },
          select: { id: true, swimId: true, fullName: true },
        });

    if (!member) {
      return NextResponse.json({ error: "Swimmer profile not found" }, { status: 404 });
    }

    // Deleting cascades to the payments, which are the club's accounts.
    if (await prisma.swimPayment.count({ where: { memberId: member.id } })) {
      return NextResponse.json(
        { error: "This swimmer has recorded payments, so the profile cannot be deleted." },
        { status: 409 }
      );
    }

    // Unlink any card associated with this member
    await prisma.swimCard.updateMany({
      where: { memberId: member.id },
      data: { memberId: null, status: "voided" },
    });

    // Delete member (SwimPayment has onDelete: Cascade in schema)
    await prisma.swimMember.delete({
      where: { id: member.id },
    });

    // Clean up stored call records for this member if present
    try {
      await updateCallRecords((stored) => {
        let changed = false;
        if (stored[member.id]) {
          delete stored[member.id];
          changed = true;
        }
        if (member.swimId && stored[member.swimId]) {
          delete stored[member.swimId];
          changed = true;
        }
        return changed;
      });
    } catch {
      // Non-blocking cleanup
    }

    await logAdminAction(
      session.user?.id || null,
      "DELETE_SWIM_MEMBER",
      `Swimmer ${member.fullName} (${member.swimId})`,
      `Deleted swimmer profile by admin.`
    );

    return NextResponse.json({ success: true, deletedId: member.id, swimId: member.swimId });
  } catch (err: unknown) {
    logger.error("DELETE admin swim member error:", err);
    return NextResponse.json({ error: "Failed to delete member" }, { status: 500 });
  }
}
