import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import {
  decodeSolidNotes,
  decodeMemberGroupIds,
  visibleGroups,
  isOldSwimMember,
  extractFirstName,
  parseDebtFromNotes,
  getMemberPaymentSituation,
} from "@/lib/swim-groups";
import { calculateSwimPrice } from "@/lib/swim-pricing";
import { termPaid } from "@/lib/swim-billing";
import { checkAndIncrement, getClientIp } from "@/lib/rate-limit";
import { generateSwimCardCode, generateSwimToken } from "@/lib/swim-id";

import { loadApneaProfile } from "@/lib/swim-apnea-profile";
import { loadPublicKidsPhysicalProfile } from "@/lib/swim-kids-physical-server";
import {
  getEffectiveSubscriptionStart,
  getEffectiveSubscriptionEnd,
  computeSubscriptionEnd,
  subscriptionDaysLeft,
  getSubscriptionStatus,
} from "@/lib/swim-subscription";

export const dynamic = "force-dynamic";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

function maskPhone(phone: string | null | undefined): string {
  if (!phone) return "";
  const trimmed = phone.trim();
  if (trimmed.length <= 4) return "****";
  return `${trimmed.slice(0, 3)}****${trimmed.slice(-2)}`;
}

// Public responses carry no staff text and no internal ids of other swimmers.
function publicPayments(payments: Array<{ id: string; amount: number; method: string; paidAt: Date }>) {
  return payments
    .filter((p) => p.amount > 0)
    .map(({ id, amount, method, paidAt }) => ({ id, amount, method, paidAt }));
}

async function enrichMemberGroups(member: any) {
  const isOldMember = isOldSwimMember(member.level);
  const allGroupIds = decodeMemberGroupIds(member.notes, member.groupId);
  if (allGroupIds.length === 0 && member.groupId) {
    allGroupIds.push(member.groupId);
  }

  let allGroups: any[] = [];
  if (allGroupIds.length > 0) {
    const foundGroups = await prisma.swimGroup.findMany({
      where: { id: { in: allGroupIds } },
      include: {
        swimmers: {
          select: {
            id: true,
            swimId: true,
            fullName: true,
            groupStatus: true,
          },
        },
      },
    });

    const dbGroups = visibleGroups(foundGroups);
    // Sort dbGroups strictly according to allGroupIds order
    dbGroups.sort((a, b) => allGroupIds.indexOf(a.id) - allGroupIds.indexOf(b.id));

    // Find secondary swimmers assigned to any of these groups via notes
    const secondarySwimmers = await prisma.swimMember.findMany({
      where: {
        notes: { contains: "[GROUPS:" },
      },
      select: {
        id: true,
        swimId: true,
        fullName: true,
        groupStatus: true,
        groupId: true,
        notes: true,
      },
    });

    for (let groupIdx = 0; groupIdx < dbGroups.length; groupIdx++) {
      const g = dbGroups[groupIdx];
      const primarySwimmers = g.swimmers || [];
      const extraSwimmers = secondarySwimmers.filter((m) =>
        decodeMemberGroupIds(m.notes, m.groupId).includes(g.id)
      );

      const seenIds = new Set<string>();
      const combinedSwimmers: Array<{ id: string; swimId: string; fullName: string; groupStatus: string }> = [];
      for (const s of [...primarySwimmers, ...extraSwimmers]) {
        if (!seenIds.has(s.id)) {
          seenIds.add(s.id);
          combinedSwimmers.push({
            id: s.id,
            swimId: s.swimId,
            fullName: s.fullName,
            groupStatus: s.groupStatus,
          });
        }
      }

      // Guarantee the current member is present in every assigned group table
      if (!seenIds.has(member.id)) {
        seenIds.add(member.id);
        combinedSwimmers.push({
          id: member.id,
          swimId: member.swimId,
          fullName: member.fullName,
          groupStatus: member.groupStatus || "proposed",
        });
      }

      // Rule: In all assigned group tables, show the client name with (YOU) badge
      // Rule: Group tables should only show the first name (prénom) which is the first word before SPACE (for more privacy)
      // Rule: In all the platform only old members can see group table (names), and do not show/leak swimmer IDs
      const groupMembers = isOldMember
        ? combinedSwimmers.map((s, idx) => ({
            num: idx + 1,
            swimId: s.swimId === member.swimId ? s.swimId : undefined,
            fullName: extractFirstName(s.fullName),
            groupStatus: s.groupStatus,
            isCurrentMember: s.swimId === member.swimId,
          }))
        : [];

      const teammates = isOldMember
        ? combinedSwimmers
            .filter((s) => s.swimId !== member.swimId)
            .map((s) => extractFirstName(s.fullName))
            .filter(Boolean)
        : [];

      const { isSolid } = decodeSolidNotes(g.notes);
      // Do not spread raw `swimmers` or `notes` onto the public group payload
      const { swimmers: _rawSwimmers, notes: _rawNotes, ...safeGroup } = g;
      void _rawSwimmers;
      void _rawNotes;

      allGroups.push({
        ...safeGroup,
        isSolid,
        groupMembers,
        teammates,
      });
    }
  } else if (member.group) {
    const primarySwimmers = member.group.swimmers || [];
    const groupMembers = isOldMember
      ? primarySwimmers.map((s: any, idx: number) => ({
          num: idx + 1,
          swimId: s.swimId === member.swimId ? s.swimId : undefined,
          fullName: extractFirstName(s.fullName),
          groupStatus: s.groupStatus,
          isCurrentMember: s.swimId === member.swimId,
        }))
      : [];
    const teammates = isOldMember
      ? primarySwimmers
          .filter((s: any) => s.swimId !== member.swimId)
          .map((s: any) => extractFirstName(s.fullName))
          .filter(Boolean)
      : [];
    const { isSolid } = decodeSolidNotes(member.group.notes);
    const { swimmers: _rawSwimmers, notes: _rawNotes, ...safeGroup } = member.group;
    void _rawSwimmers;
    void _rawNotes;

    allGroups = [
      {
        ...safeGroup,
        isSolid,
        groupMembers,
        teammates,
      },
    ];
  }

  const primaryGroup = allGroups[0] || member.group || null;
  const isSolid = primaryGroup?.isSolid ?? (primaryGroup ? decodeSolidNotes(primaryGroup.notes).isSolid : false);
  const rootGroupMembers = primaryGroup?.groupMembers || [];
  const rootTeammates = primaryGroup?.teammates || [];

  const isAssigned = allGroups.length > 0;
  const debtDetails = parseDebtFromNotes(member.notes);
  let effectivePriceDA = 0;

  if (isAssigned) {
    effectivePriceDA = member.priceDA || 0;
    if (effectivePriceDA <= 0) {
      const groupLevels = allGroups.map((g: any) => g.level);
      const computed = calculateSwimPrice({
        category: member.category,
        groupTypes: groupLevels.length > 0 ? groupLevels : [member.formula || "G10"],
        duration: member.duration || "3m",
      });
      if (computed > 0) {
        effectivePriceDA = computed;
      }
    }
  } else if (debtDetails.hasDebt) {
    // Non-assigned client with explicit debt (ancien unsettled payment)
    effectivePriceDA = debtDetails.amount > 0 ? debtDetails.amount : (member.priceDA || 0);
  } else {
    // Non-assigned client without explicit debt -> NOT linked to payment situation!
    effectivePriceDA = 0;
  }

  return {
    allGroups,
    isOldMember,
    isSolid,
    groupMembers: rootGroupMembers,
    teammates: rootTeammates,
    effectivePriceDA,
    isAssigned,
    isDebtOnly: !isAssigned && debtDetails.hasDebt,
    debtDetails: { hasDebt: debtDetails.hasDebt, amount: debtDetails.amount },
  };
}

export async function OPTIONS() {
  return NextResponse.json({}, { headers: corsHeaders });
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ swimId: string }> }
) {
  const ip = getClientIp(request);

  const { limited } = await checkAndIncrement(`swim_member_get:${ip}`, {
    windowMs: 60_000,
    max: 30,
  });
  if (limited) {
    return NextResponse.json(
      { error: "Too many requests" },
      { status: 429, headers: corsHeaders }
    );
  }

  const { swimId } = await params;
  const rawId = swimId.trim();
  const normalizedId = rawId.toUpperCase();

  try {
    let member = await prisma.swimMember.findUnique({
      where: { swimId: normalizedId },
      include: {
        group: {
          include: {
            swimmers: {
              select: {
                id: true,
                swimId: true,
                fullName: true,
                groupStatus: true,
              },
            },
          },
        },
        card: true,
        payments: {
          select: {
            id: true,
            amount: true,
            method: true,
            notes: true,
            paidAt: true,
          },
          orderBy: { paidAt: "desc" },
        },
      },
    });

    // Exact fallback only: full 6-digit number -> SWM-XXXXXX, exact cardCode, exact publicToken, or exact internal id
    if (!member) {
      const cleanDigits = normalizedId.replace(/\D/g, "");
      const formattedSwm = cleanDigits.length === 6 ? `SWM-${cleanDigits}` : null;

      member = await prisma.swimMember.findFirst({
        where: {
          OR: [
            { id: rawId },
            { swimId: { equals: normalizedId, mode: "insensitive" } },
            ...(formattedSwm ? [{ swimId: { equals: formattedSwm, mode: "insensitive" as const } }] : []),
            {
              card: {
                OR: [
                  { cardCode: { equals: normalizedId, mode: "insensitive" } },
                  ...(formattedSwm ? [{ cardCode: { equals: formattedSwm, mode: "insensitive" as const } }] : []),
                  { publicToken: { equals: rawId } },
                ],
              },
            },
          ],
        },
        include: {
          group: {
            include: {
              swimmers: {
                select: {
                  id: true,
                  swimId: true,
                  fullName: true,
                  groupStatus: true,
                },
              },
            },
          },
          card: true,
          payments: {
            select: {
              id: true,
              amount: true,
              method: true,
              notes: true,
              paidAt: true,
            },
            orderBy: { paidAt: "desc" },
          },
        },
      });
    }

    if (!member) {
      return NextResponse.json(
        { error: "Swimmer profile not found" },
        { status: 404, headers: corsHeaders }
      );
    }

    // Auto-create active card if member has none so digital pass card works immediately
    if (!member.card) {
      try {
        const publicToken = generateSwimToken();
        const cardCode = generateSwimCardCode();
        const createdCard = await prisma.swimCard.create({
          data: {
            memberId: member.id,
            publicToken,
            cardCode,
            status: "active",
          },
        });
        member = { ...member, card: createdCard };
      } catch {
        // Continue gracefully if concurrent creation
      }
    }

    const enriched = await enrichMemberGroups(member);

    const subStart = member.subscriptionStart
      ? member.subscriptionStart
      : getEffectiveSubscriptionStart(member.dateOfStart);
    const subEnd = getEffectiveSubscriptionEnd(member);
    const daysLeft = subscriptionDaysLeft(subEnd);
    const subStatus = getSubscriptionStatus(subEnd);

    const paymentSituation = getMemberPaymentSituation({
      ...member,
      priceDA: enriched.effectivePriceDA,
      groups: enriched.allGroups,
      subscriptionEnd: subEnd,
    });
    const effectivePaymentStatus = paymentSituation.isAssigned
      ? paymentSituation.effectivePaymentStatus
      : member.paymentStatus;

    const safeMember: Record<string, unknown> = {
      ...member,
      paymentStatus: effectivePaymentStatus,
      originalPaymentStatus: member.paymentStatus,
      effectivePaymentStatus: paymentSituation.effectivePaymentStatus,
      isAfterCutoff: paymentSituation.isAfterCutoff,
      isNextMonthPaid: paymentSituation.isNextMonthPaid,
      debt: paymentSituation.debt,
      phone: maskPhone(member.phone),
      email: null,
      group: enriched.allGroups[0] ?? null,
      payments: publicPayments(member.payments),
      totalPaid: termPaid(member.payments, member.notes),
    };
    delete safeMember.notes;

    // AQA Apnea & AQA Kids Suivi Physique blocks (additive; other categories unaffected)
    const [apnea, kidsPhysical] = await Promise.all([
      loadApneaProfile(member.id, member.category),
      loadPublicKidsPhysicalProfile(member.id, member.category),
    ]);

    return NextResponse.json(
      {
        ...safeMember,
        ...(apnea ? { apnea } : {}),
        ...(kidsPhysical ? { kidsPhysical } : {}),
        priceDA: enriched.effectivePriceDA,
        groups: enriched.allGroups,
        isOldMember: enriched.isOldMember,
        isSolid: enriched.isSolid,
        teammates: enriched.teammates,
        groupMembers: enriched.groupMembers,
        isAssigned: enriched.isAssigned,
        isDebtOnly: enriched.isDebtOnly,
        debtDetails: enriched.debtDetails,
        subscriptionStart: subStart,
        subscriptionEnd: subEnd,
        subscriptionDaysLeft: daysLeft,
        subscriptionStatus: subStatus,
      },
      { headers: corsHeaders }
    );
  } catch (err: unknown) {
    logger.error("GET public swim member error:", err);
    return NextResponse.json(
      { error: "Failed to fetch swimmer profile" },
      { status: 500, headers: corsHeaders }
    );
  }
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ swimId: string }> }
) {
  const ip = getClientIp(request);

  const { limited } = await checkAndIncrement(`swim_member_post:${ip}`, {
    windowMs: 60_000,
    max: 15,
  });
  if (limited) {
    return NextResponse.json(
      { error: "Too many requests" },
      { status: 429, headers: corsHeaders }
    );
  }

  const { swimId } = await params;
  const rawId = swimId.trim();
  const normalizedId = rawId.toUpperCase();

  try {
    const body = await request.json();
    const { action, reason, preferredDays } = body;

    let member = await prisma.swimMember.findUnique({
      where: { swimId: normalizedId },
    });

    if (!member) {
      const cleanDigits = normalizedId.replace(/\D/g, "");
      const formattedSwm = cleanDigits.length === 6 ? `SWM-${cleanDigits}` : null;
      member = await prisma.swimMember.findFirst({
        where: {
          OR: [
            { id: rawId },
            { swimId: { equals: normalizedId, mode: "insensitive" } },
            ...(formattedSwm ? [{ swimId: { equals: formattedSwm, mode: "insensitive" as const } }] : []),
            {
              card: {
                OR: [
                  { cardCode: { equals: normalizedId, mode: "insensitive" } },
                  { publicToken: { equals: rawId } },
                ],
              },
            },
          ],
        },
      });
    }

    if (!member) {
      return NextResponse.json(
        { error: "Swimmer profile not found" },
        { status: 404, headers: corsHeaders }
      );
    }

    // Many swimmers are "proposed" before staff has placed them in any group.
    if (
      (action === "accept" || action === "reject") &&
      decodeMemberGroupIds(member.notes, member.groupId).length === 0
    ) {
      return NextResponse.json(
        { error: "There is no group to answer. Please contact the club" },
        { status: 409, headers: corsHeaders }
      );
    }

    if (action === "accept") {
      const updated = await prisma.swimMember.update({
        where: { id: member.id },
        data: { groupStatus: "accepted" },
        include: {
          group: {
            include: {
              swimmers: {
                select: {
                  id: true,
                  swimId: true,
                  fullName: true,
                  groupStatus: true,
                },
              },
            },
          },
          card: true,
          payments: {
            select: {
              id: true,
              amount: true,
              method: true,
              notes: true,
              paidAt: true,
            },
            orderBy: { paidAt: "desc" },
          },
        },
      });

      const enriched = await enrichMemberGroups(updated);
      const subEnd = getEffectiveSubscriptionEnd(updated);
      const paymentSituation = getMemberPaymentSituation({
        ...updated,
        priceDA: enriched.effectivePriceDA,
        groups: enriched.allGroups,
        subscriptionEnd: subEnd,
      });
      const effectivePaymentStatus = paymentSituation.isAssigned
        ? paymentSituation.effectivePaymentStatus
        : updated.paymentStatus;
      const safeUpdated: Record<string, unknown> = {
        ...updated,
        paymentStatus: effectivePaymentStatus,
        originalPaymentStatus: updated.paymentStatus,
        effectivePaymentStatus: paymentSituation.effectivePaymentStatus,
        isAfterCutoff: paymentSituation.isAfterCutoff,
        isNextMonthPaid: paymentSituation.isNextMonthPaid,
        debt: paymentSituation.debt,
        subscriptionEnd: subEnd,
        phone: maskPhone(updated.phone),
        email: null,
        group: enriched.allGroups[0] ?? null,
        payments: publicPayments(updated.payments),
        totalPaid: termPaid(updated.payments, updated.notes),
      };
      delete safeUpdated.notes;

      return NextResponse.json(
        {
          success: true,
          member: {
            ...safeUpdated,
            priceDA: enriched.effectivePriceDA,
            groups: enriched.allGroups,
            isOldMember: enriched.isOldMember,
            isSolid: enriched.isSolid,
            teammates: enriched.teammates,
            groupMembers: enriched.groupMembers,
          },
        },
        { headers: corsHeaders }
      );
    } else if (action === "reject") {
      // A refusal answers a proposal: it cannot undo a confirmed or already answered group.
      if (member.groupStatus !== "proposed") {
        return NextResponse.json(
          { error: "There is no group proposal to refuse. Please contact the club" },
          { status: 409, headers: corsHeaders }
        );
      }
      const updated = await prisma.swimMember.update({
        where: { id: member.id },
        data: {
          groupStatus: "rejected",
          rejectionReason: reason ? String(reason).slice(0, 500) : null,
        },
      });

      // Create a lead in wait list for re-inscription with new availability
      await prisma.swimLead.create({
        data: {
          fullName: member.fullName,
          phone: member.phone,
          email: member.email,
          category: member.category,
          level: member.level,
          formula: member.formula,
          duration: member.duration,
          preferredDays: preferredDays ? String(preferredDays).slice(0, 200) : null,
          notes: `Re-inscription request from ${member.swimId} (rejected proposed group: ${reason || "schedule mismatch"})`,
          status: "pending",
        },
      });

      const safeRejected: Record<string, unknown> = {
        ...updated,
        phone: maskPhone(updated.phone),
        email: null,
      };
      delete safeRejected.notes;

      return NextResponse.json(
        { success: true, member: safeRejected, reinscriptionCreated: true },
        { headers: corsHeaders }
      );
    }

    return NextResponse.json(
      { error: "Invalid action" },
      { status: 400, headers: corsHeaders }
    );
  } catch (err: unknown) {
    logger.error("POST public swim member decision error:", err);
    return NextResponse.json(
      { error: "Failed to submit decision" },
      { status: 500, headers: corsHeaders }
    );
  }
}
