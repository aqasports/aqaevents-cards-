import { prisma } from "@/lib/prisma";
import { decodeMemberGroupIds } from "@/lib/swim-groups";

export type CoachRole = "head_coach" | "coach" | "assistant";

export interface CoachContext {
  coachId: string;
  role: CoachRole;
  coachName?: string;
}

function isCoachNameMatch(groupCoachName: string | null | undefined, coachName: string | null | undefined): boolean {
  if (!groupCoachName || !coachName) return false;
  const g = groupCoachName.trim().toLowerCase();
  const c = coachName.trim().toLowerCase();
  if (!g || !c) return false;
  return g === c || c.startsWith(g) || g.startsWith(c);
}

/**
 * Current coaches of a group: staff without an end date, or the coach named on the group.
 * Most groups only have the name, so reading the staff rows alone leaves them without a coach.
 */
export function matchGroupCoaches<C extends { id: string; name: string }>(
  group: { coachName: string | null; staff: Array<{ coachId: string }> },
  coaches: C[]
): C[] {
  const staffIds = new Set(group.staff.map((s) => s.coachId));
  return coaches.filter((c) => staffIds.has(c.id) || isCoachNameMatch(group.coachName, c.name));
}

/** A coach who covered a group keeps access for a week, to finish its evaluations, then loses it. */
const COVERED_GROUP_ACCESS_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Resolves all visible active SwimGroup IDs for a coach according to RBAC,
 * including SwimGroupStaff assignments, accepted replacements, and legacy SwimGroup.coachName matching.
 */
export async function resolveCoachGroupIds(ctx: CoachContext): Promise<string[]> {
  if (ctx.role === "head_coach") {
    const allActive = await prisma.swimGroup.findMany({
      where: { active: true },
      select: { id: true },
    });
    return allActive.map((g) => g.id);
  }

  const recentSession = {
    sessionDate: { gte: new Date(Date.now() - COVERED_GROUP_ACCESS_MS) },
    group: { active: true },
  };

  const coachNamePromise = ctx.coachName
    ? Promise.resolve(ctx.coachName)
    : prisma.coach
        .findUnique({
          where: { id: ctx.coachId },
          select: { name: true },
        })
        .then((c) => c?.name);

  const [allActiveGroups, coachName, staffAssignments, replacementAssignments, actualSessionAssignments] =
    await Promise.all([
      prisma.swimGroup.findMany({
        where: { active: true },
        select: { id: true, coachName: true },
      }),
      coachNamePromise,
      prisma.swimGroupStaff.findMany({
        where: {
          coachId: ctx.coachId,
          endsOn: null,
          group: { active: true },
        },
        select: { groupId: true },
        distinct: ["groupId"],
      }),
      prisma.swimReplacement.findMany({
        where: {
          substituteCoachId: ctx.coachId,
          status: { in: ["accepted", "assigned"] },
          session: recentSession,
        },
        // Only the group id is needed, not the whole replacement row.
        select: { session: { select: { groupId: true } } },
      }),
      // SQL GROUP BY: Prisma applies `distinct` in memory, so findMany + distinct downloaded
      // every session this coach has ever run on each request.
      prisma.swimSession.groupBy({
        by: ["groupId"],
        where: {
          actualCoachId: ctx.coachId,
          ...recentSession,
        },
      }),
    ]);

  const set = new Set<string>();
  staffAssignments.forEach((a) => set.add(a.groupId));
  replacementAssignments.forEach((r) => set.add(r.session.groupId));
  actualSessionAssignments.forEach((s) => set.add(s.groupId));

  // Match legacy SwimGroup.coachName
  for (const g of allActiveGroups) {
    if (isCoachNameMatch(g.coachName, coachName)) {
      set.add(g.id);
    }
  }

  return Array.from(set);
}

/**
 * Checks whether a coach can view a group and its roster.
 * - head_coach: every group
 * - coach: his assigned groups (as lead or assistant) or legacy coachName match
 * - assistant: his assigned groups (as assistant or lead)
 */
export async function canViewSwimGroup(
  ctx: CoachContext,
  groupId: string
): Promise<boolean> {
  if (ctx.role === "head_coach") {
    return true;
  }

  const visibleGroupIds = await resolveCoachGroupIds(ctx);
  return visibleGroupIds.includes(groupId);
}

/**
 * Checks whether a coach can view a specific session and its attendance.
 */
export async function canViewSession(
  ctx: CoachContext,
  session: { id: string; groupId: string; actualCoachId: string | null }
): Promise<boolean> {
  if (ctx.role === "head_coach") {
    return true;
  }

  if (session.actualCoachId === ctx.coachId) {
    return true;
  }

  return canViewSwimGroup(ctx, session.groupId);
}

/**
 * Checks whether a coach can take/submit attendance for a session.
 * Rule (per user specification):
 * - head_coach: all groups/sessions
 * - coach: his assigned group sessions, or a session where he is the accepted replacement
 * - assistant: his assigned group view only (CANNOT edit attendance)
 */
export async function canEditAttendance(
  ctx: CoachContext,
  session: {
    id: string;
    groupId: string;
    sessionDate: Date;
    actualCoachId: string | null;
    status: string;
  }
): Promise<{ allowed: boolean; reason?: string }> {
  if (session.status === "cancelled") {
    return { allowed: false, reason: "Session is cancelled." };
  }

  // Assistants are strictly view-only per user instruction
  if (ctx.role === "assistant") {
    return {
      allowed: false,
      reason: "Assistants have view-only access to attendance.",
    };
  }

  if (ctx.role === "head_coach") {
    return { allowed: true };
  }

  // The session names this coach: older replacements of other coaches no longer count.
  if (session.actualCoachId === ctx.coachId) {
    return { allowed: true };
  }

  // If another coach was assigned as actualCoachId or has an accepted replacement,
  // the original coach has strictly view-only access.
  if (session.actualCoachId) {
    return {
      allowed: false,
      reason: "Cette seance est couverte par un coach remplacant. Acces en lecture seule.",
    };
  }

  const otherAcceptedReplacement = await prisma.swimReplacement.findFirst({
    where: {
      sessionId: session.id,
      status: { in: ["accepted", "assigned"] },
      substituteCoachId: { not: ctx.coachId },
    },
  });

  if (otherAcceptedReplacement) {
    return {
      allowed: false,
      reason: "Cette seance est couverte par un coach remplacant. Acces en lecture seule.",
    };
  }

  // Regular coach: must be the accepted substitute or assigned to the group
  const myAcceptedReplacement = await prisma.swimReplacement.findFirst({
    where: {
      sessionId: session.id,
      substituteCoachId: ctx.coachId,
      status: { in: ["accepted", "assigned"] },
    },
  });

  if (myAcceptedReplacement) {
    return { allowed: true };
  }

  const isLead = await prisma.swimGroupStaff.findFirst({
    where: {
      groupId: session.groupId,
      coachId: ctx.coachId,
      role: "lead",
      endsOn: null,
    },
  });

  if (isLead) {
    return { allowed: true };
  }

  const visibleGroupIds = await resolveCoachGroupIds(ctx);
  if (visibleGroupIds.includes(session.groupId)) {
    return { allowed: true };
  }

  return {
    allowed: false,
    reason: "You are not authorized to edit attendance for this group.",
  };
}

/**
 * Checks whether a coach can create/edit a technical review for a swimmer.
 * Rule:
 * - head_coach: all swimmers
 * - coach: swimmers in his assigned groups
 * - assistant: view only (cannot create/edit reviews)
 */
export async function canManageTechReview(
  ctx: CoachContext,
  memberId: string
): Promise<{ allowed: boolean; reason?: string }> {
  if (ctx.role === "assistant") {
    return {
      allowed: false,
      reason: "Assistants have view-only access to technical follow-up.",
    };
  }

  if (ctx.role === "head_coach") {
    return { allowed: true };
  }

  // Regular coach: check if member belongs to any of coach's active groups
  const member = await prisma.swimMember.findUnique({
    where: { id: memberId },
    select: { groupId: true, notes: true },
  });

  if (!member) {
    return { allowed: false, reason: "Member not found." };
  }

  const visibleGroupIds = await resolveCoachGroupIds(ctx);
  const coachGroupIds = new Set(visibleGroupIds);

  if (decodeMemberGroupIds(member.notes, member.groupId).some((gid) => coachGroupIds.has(gid))) {
    return { allowed: true };
  }

  return {
    allowed: false,
    reason: "Swimmer is not enrolled in your training groups.",
  };
}

